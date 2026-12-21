/**
 * What can be said about a repository before anything is downloaded, so a person can judge the link:
 * who owns it, whether they have fetched from that owner before, a name that imitates a well-known one,
 * and the repository's public facts from api.github.com (fork, archived, age, stars, license, size).
 * Nothing here downloads the repository or runs anything. The token, if set, goes only to api.github.com.
 */
import { loadSources } from './catalog.js';

const API_TIMEOUT = 6000;
// Owners many people fetch skills from. A name that is one slip away from one of these deserves a second look.
const WELL_KNOWN = [
  'anthropics', 'anthropic', 'vercel', 'vercel-labs', 'cloudflare', 'microsoft', 'google', 'github', 'openai', 'obra',
  'facebook', 'meta', 'aws', 'awslabs', 'hashicorp', 'stripe', 'supabase', 'shadcn-ui', 'shadcn', 'mui', 'tailwindlabs', 'expressjs',
];

const OWNER_RE = /^https:\/\/github\.com\/([^/]+)\/([^/.][^/]*?)(?:\.git)?$/i;

/** The owner and repository of a GitHub address, or null for any other host. */
export function githubOf(location) {
  const found = OWNER_RE.exec(String(location || ''));
  return found ? { owner: found[1], repo: found[2] } : null;
}

// Letters that look like others, so "cloudfIare" and "rnicrosoft" read as the names they imitate.
const SAME = { 0: 'o', 1: 'l', i: 'l', 5: 's', $: 's' };
const squint = (name) => name.toLowerCase().replace(/rn/g, 'm').replace(/vv/g, 'w').replace(/[01i5$]/g, (c) => SAME[c]).replace(/[-_.]/g, '');

function edits(a, b) {
  if (Math.abs(a.length - b.length) > 1) return 2;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const above = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[b.length];
}

/** A well-known owner this name imitates, or null. An exact match is never a look-alike. */
export function lookAlike(owner, known = WELL_KNOWN) {
  const name = owner.toLowerCase();
  if (known.includes(name)) return null;
  return known.find((other) => squint(other) === squint(name) || (other.length >= 6 && edits(name, other) === 1)) || null;
}

/** Owners already fetched from, with how many skills each gave. Reads sources.json of both libraries. */
export function ownersFetched(homes = ['vault', 'builtin']) {
  const counts = new Map();
  for (const home of homes) {
    let sources = {};
    try {
      sources = loadSources(home);
    } catch {
      continue;
    }
    for (const record of Object.values(sources)) {
      const found = githubOf(record?.location) || (record?.owner ? { owner: record.owner } : null);
      if (found) counts.set(found.owner.toLowerCase(), (counts.get(found.owner.toLowerCase()) || 0) + 1);
    }
  }
  return counts;
}

const ago = (iso, now) => {
  const days = Math.floor((now - Date.parse(iso)) / 86400000);
  if (!Number.isFinite(days) || days < 0) return null;
  if (days < 1) return 'today';
  if (days < 60) return `${days} days ago`;
  if (days < 700) return `${Math.round(days / 30)} months ago`;
  return `${(days / 365).toFixed(1)} years ago`;
};
const stars = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(n));
const megabytes = (kb) => (kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`);

/** Reads the public repository record. Returns null when offline, rate limited, private or missing. */
export async function readRepository({ owner, repo }, env = process.env, fetcher = globalThis.fetch) {
  if (env.VOIDSPELL_OFFLINE === '1' || typeof fetcher !== 'function') return null;
  const token = env.GH_TOKEN || env.GITHUB_TOKEN;
  const control = new AbortController();
  const timer = setTimeout(() => control.abort(), API_TIMEOUT);
  try {
    const response = await fetcher(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, {
      signal: control.signal, redirect: 'follow',
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'voidspell', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Rows to show and notes to warn about for a GitHub source.
 * `attention` is true when something deserves a person's eyes: a warning, or an owner not fetched from before.
 */
export async function gatherFacts(location, { env = process.env, fetcher, now = Date.now(), homes } = {}) {
  const found = githubOf(location);
  if (!found || env.VOIDSPELL_OFFLINE === '1') return null;
  const rows = [];
  const notes = [];
  const owners = ownersFetched(homes);
  const before = owners.get(found.owner.toLowerCase()) || 0;
  const record = await readRepository(found, env, fetcher);

  const type = record?.owner?.type === 'Organization' ? 'organization' : record?.owner?.type === 'User' ? 'person' : '';
  rows.push(['Owner', `${found.owner}${type ? ` (${type})` : ''}`]);
  rows.push(['History', before ? `You have fetched ${before} ${before === 1 ? 'skill' : 'skills'} from this owner` : 'First time fetching from this owner']);

  const imitated = lookAlike(found.owner);
  if (imitated) notes.push(`The owner "${found.owner}" is very close to "${imitated}". Check that it is the one you mean.`);

  if (!record) {
    notes.push('Repository details could not be read online (offline, private, or rate limited).');
  } else {
    const facts = [
      record.stargazers_count !== undefined && `${stars(record.stargazers_count)} stars`,
      record.license?.spdx_id && record.license.spdx_id !== 'NOASSERTION' ? record.license.spdx_id : 'no license listed',
      record.pushed_at && `updated ${ago(record.pushed_at, now)}`,
      record.size !== undefined && megabytes(record.size),
    ].filter(Boolean);
    rows.push(['Facts', facts.join(' · ')]);
    if (record.full_name && record.full_name.toLowerCase() !== `${found.owner}/${found.repo}`.toLowerCase()) {
      notes.push(`The repository has moved or been renamed. It is now ${record.full_name}.`);
    }
    if (record.fork) notes.push(`This is a copy (fork) of ${record.parent?.full_name || 'another repository'}. The original may be what you want.`);
    if (record.archived) notes.push('The owner archived this repository, so it will not be updated.');
    const created = Date.parse(record.created_at);
    if (Number.isFinite(created) && now - created < 30 * 86400000) notes.push(`This repository is new (created ${ago(record.created_at, now)}).`);
    const pushed = Date.parse(record.pushed_at);
    if (Number.isFinite(pushed) && now - pushed > 730 * 86400000) notes.push(`Last updated ${ago(record.pushed_at, now)}.`);
    if (record.description) rows.push(['About', String(record.description).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 160)]);
  }
  return { rows, notes, attention: notes.some((n) => !/could not be read online/.test(n)) || before === 0 };
}
