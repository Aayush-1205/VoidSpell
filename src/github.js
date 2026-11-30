/**
 * Downloads one SKILL.md from GitHub.
 * Public repositories need no sign-in. Private ones use GH_TOKEN or GITHUB_TOKEN
 * when set, and otherwise the login Git already has.
 */
import { fail } from './util.js';

const MAX_BYTES = 2 * 1024 * 1024;
const encode = (value) => value.split('/').map(encodeURIComponent).join('/');

export const rawUrl = ({ owner, repo, ref, file }) => `https://raw.githubusercontent.com/${owner}/${repo}/${encode(ref)}/${encode(file)}`;
export const apiUrl = ({ owner, repo, ref, file }) => `https://api.github.com/repos/${owner}/${repo}/contents/${encode(file)}?ref=${encodeURIComponent(ref)}`;

async function request(fetchImpl, url, options) {
  try {
    return await fetchImpl(url, { ...options, signal: AbortSignal.timeout(30000) });
  } catch (error) {
    return fail(`Could not reach ${new URL(url).host}: ${error.cause?.message || error.message}`);
  }
}

async function body(response) {
  if (Number(response.headers.get('content-length')) > MAX_BYTES) fail('SKILL.md is larger than 2 MB.');
  const data = Buffer.from(await response.arrayBuffer());
  if (data.length > MAX_BYTES) fail('SKILL.md is larger than 2 MB.');
  return data;
}

function refusal(status) {
  if (status === 401) return 'GitHub rejected the token (401). Check that it is current.';
  if (status === 403 || status === 429) return `GitHub refused the request (${status}): the rate limit is used up, or the token lacks access. A token needs read access to the repository contents.`;
  if (status === 404) return 'GitHub found nothing (404). The token cannot see this repository, or the branch or path is wrong.';
  return `GitHub answered ${status}.`;
}

/**
 * Returns { data, via }. `gitFallback` returns the file using Git's own login,
 * or throws if Git cannot reach the repository either.
 */
export async function downloadSkillFile(source, { fetchImpl = fetch, env = process.env, gitFallback } = {}) {
  const open = await request(fetchImpl, rawUrl(source), {});
  if (open.ok) return { data: await body(open), via: 'public download' };
  // GitHub answers 404 for private repositories too, so only now is a login tried.
  if (open.status !== 404) fail(refusal(open.status));

  const token = env.GH_TOKEN || env.GITHUB_TOKEN;
  let tokenProblem = '';
  if (token) {
    // The token goes to api.github.com only, and is never followed to another address.
    const signed = await request(fetchImpl, apiUrl(source), {
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${token}`, Accept: 'application/vnd.github.raw+json', 'X-GitHub-Api-Version': '2022-11-28',
      },
    });
    if (signed.ok) return { data: await body(signed), via: 'your GitHub token' };
    tokenProblem = refusal(signed.status);
  }
  try {
    return { data: await gitFallback(), via: "Git's saved login" };
  } catch (error) {
    return fail([
      `Could not download ${source.owner}/${source.repo}/${source.file} (branch "${source.ref}").`,
      '  Either the address is wrong, or the repository is private and no login here can read it.',
      tokenProblem ? `  Token: ${tokenProblem}` : '  For a private repository: sign in with Git, or set GH_TOKEN to a token with read access.',
      `  Git: ${error.message}`,
    ].join('\n'));
  }
}

/** Files that SKILL.md points to with a relative path. */
export function referencedFiles(text) {
  const found = new Set();
  const patterns = [/\]\(([^)\s]+)\)/g, /`((?:\.{1,2}\/)?[\w.-]+(?:\/[\w.-]+)+\.\w{1,5})`/g];
  for (const pattern of patterns) {
    for (const [, target] of text.matchAll(pattern)) {
      const file = target.split('#')[0].replace(/^\.\//, '');
      if (file && !/^([a-z]+:|\/|<)/i.test(file) && /\.\w{1,5}$/.test(file) && file !== 'SKILL.md') found.add(file);
    }
  }
  return [...found].sort();
}
