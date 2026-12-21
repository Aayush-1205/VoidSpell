/**
 * Turns whatever was pasted into the plain address VoidSpell reads. Only the spelling changes:
 * the repository, branch and path stay as they were, and nothing is downloaded or run here.
 * Returns { link, notes }, where `notes` says in words what was changed.
 */

const HOSTS = ['github.com', 'www.github.com', 'raw.githubusercontent.com', 'skills.sh', 'www.skills.sh', 'gitlab.com', 'bitbucket.org', 'codeberg.org'];
// Pages of a repository that are not a folder or a file. The repository itself is what is meant.
const REPO_PAGES = new Set([
  'releases', 'issues', 'pull', 'pulls', 'commits', 'commit', 'actions', 'wiki', 'discussions', 'security', 'graphs', 'network',
  'stargazers', 'forks', 'projects', 'tags', 'branches', 'compare', 'pulse', 'archive', 'search', 'packages', 'settings',
]);
const COMMAND = /^(npx|bunx|pnpm|yarn|skills|add-skill)\s/;

/** Splits "a (b) c" style trailing punctuation off a link, keeping a ")" that belongs to it. */
function trimEnd(text) {
  let out = text;
  for (;;) {
    const last = out.at(-1);
    const unbalanced = last === ')' && (out.match(/\)/g) || []).length > (out.match(/\(/g) || []).length;
    if (last && (/[.,;:!?'"`>\]}]/.test(last) || unbalanced)) out = out.slice(0, -1);
    else return out;
  }
}

export function cleanLink(raw) {
  const notes = [];
  const done = (link) => ({ link, notes });
  let text = String(raw ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200D\u2060\uFEFF]/g, '').trim();
  if (!text) return done(text);
  const start = text;

  // A pasted command is read by its own rules, except a plain "git clone".
  if (COMMAND.test(text)) return done(text);
  const clone = /^git\s+clone\s+(.*)$/i.exec(text);
  if (clone) {
    const address = clone[1].split(/\s+/).find((word) => /^(?:[a-z+]+:\/\/|git@)/i.test(word) || /^[\w.-]+\.[a-z]+\/[\w.-]+\/[\w.-]+/i.test(word));
    if (address) {
      text = address;
      notes.push('took the address out of the git clone command');
    }
  }

  // [name](https://…) from a README or chat
  const markdown = /\[[^\]]*\]\(\s*<?([^)\s>]+)>?\s*\)/.exec(text);
  if (markdown) {
    text = markdown[1];
    notes.push('took the address out of the Markdown link');
  }

  // A sentence around a link: take the link.
  if (/\s/.test(text)) {
    const url = /(?:https?:\/\/|git@|ssh:\/\/|git\+https?:\/\/)\S+/i.exec(text);
    if (!url) return done(start);
    text = url[0];
    notes.push('took the address out of the surrounding text');
  }

  const wrapped = text.replace(/^[<"'`(\[{]+/, '');
  if (wrapped !== text) notes.push('removed quotes or brackets around it');
  text = trimEnd(wrapped);

  // git@github.com:owner/repo.git, ssh://git@github.com/owner/repo, git+https://…
  const ssh = /^(?:ssh:\/\/)?git@([^:/\s]+)[:/](.+)$/i.exec(text);
  if (ssh) {
    text = `https://${ssh[1]}/${ssh[2]}`;
    notes.push('turned the SSH address into a web address');
  } else if (/^git\+https?:\/\//i.test(text)) {
    text = text.slice(4);
    notes.push('removed "git+"');
  }

  // github.com/owner/repo without https://
  const bare = /^([A-Za-z0-9.-]+)\//.exec(text);
  if (bare && HOSTS.includes(bare[1].toLowerCase()) && !/^[a-z]+:\/\//i.test(text)) {
    text = `https://${text}`;
    notes.push('added https://');
  }

  const url = /^(https?):\/\/([^/\s?#]+)(.*)$/i.exec(text);
  if (!url) return done(notes.length || text !== start ? text : start);
  let [, scheme, host, rest] = url;
  if (scheme.toLowerCase() === 'http') notes.push('used https');
  host = host.toLowerCase().replace(/^www\.(github\.com)$/, (m, name) => { notes.push('removed "www."'); return name; });
  text = `https://${host}${rest}`;

  if (host === 'github.com') {
    // Query and #anchors never name a different file; ".git" and the closing slash are noise.
    const [path, ...tail] = rest.split(/[?#]/);
    if (tail.length) notes.push('removed the part after ? or #');
    const parts = path.split('/').filter(Boolean);
    if (parts[2]?.toLowerCase() === 'raw' && parts.length > 4) {
      parts[2] = 'blob';
      notes.push('used the normal file address instead of /raw/');
    }
    if (parts.length >= 3 && REPO_PAGES.has(parts[2].toLowerCase())) {
      notes.push(`used the repository, because /${parts[2]} is not a folder or file`);
      parts.length = 2;
    }
    if (parts.length >= 2) {
      const trimmed = `/${parts.join('/')}`;
      if (trimmed !== path && path.replace(/\/+$/, '') !== trimmed && !notes.some((n) => n.startsWith('used the repository'))) notes.push('tidied the path');
      else if (path !== trimmed && path === `${trimmed}/`) notes.push('removed the closing slash');
      text = `https://github.com${trimmed}`;
    }
  } else if (host === 'skills.sh' || host === 'www.skills.sh') {
    const [path] = rest.split(/[?#]/);
    if (path !== rest) notes.push('removed the part after ? or #');
    text = `https://skills.sh${path.replace(/\/+$/, '')}`;
  } else if (/\/$/.test(rest) && !/[?#]/.test(rest)) {
    text = text.replace(/\/+$/, '');
    notes.push('removed the closing slash');
  }

  const owner = /^[\w.-]+\/[\w.-]+\/$/.test(text);
  if (owner) text = text.replace(/\/$/, '');
  return done(text);
}

/** "Read as …" for screens and the command line, or null when nothing was changed. */
export function readAs(raw) {
  const { link, notes } = cleanLink(raw);
  return link !== String(raw ?? '').trim() && notes.length ? { from: String(raw).trim(), to: link, notes } : null;
}
