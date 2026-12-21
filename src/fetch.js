import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { summarize } from './catalog.js';
import { downloadSkillFile } from './github.js';
import { cleanLink } from './link.js';
import { scanSkill } from './security.js';
import { fail, frontmatter, isInside, isSafeName, listFiles, readText } from './util.js';

const SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;
const MAX_FILES = 2000;
const MAX_BYTES = 30 * 1024 * 1024;

/** Splits a pasted command into words, honoring quotes. Nothing is ever executed. */
export const words = (text) => [...text.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);

function fromCommand(text) {
  const parts = words(text);
  let i = 0;
  if (['npx', 'bunx'].includes(parts[i])) i += 1;
  else if (['pnpm', 'yarn'].includes(parts[i]) && parts[i + 1] === 'dlx') i += 2;
  while (['-y', '--yes'].includes(parts[i])) i += 1;
  if (!/^(skills|add-skill)(@[\w.-]+)?$/.test(parts[i] || '')) return null;
  const isAlias = parts[i].startsWith('add-skill');
  i += 1;
  if (['add', 'a', 'install', 'i'].includes(parts[i])) i += 1;
  else if (!isAlias) fail('Only "skills add" commands can be read.');
  let source;
  const wanted = [];
  for (; i < parts.length; i += 1) {
    const part = parts[i];
    if (['--skill', '-s'].includes(part)) {
      while (parts[i + 1] && !parts[i + 1].startsWith('-')) wanted.push(parts[(i += 1)]);
    } else if (part.startsWith('--skill=')) wanted.push(part.slice(8));
    else if (['--agent', '-a'].includes(part)) {
      while (parts[i + 1] && !parts[i + 1].startsWith('-')) i += 1;
    } else if (part.startsWith('-')) continue; // install options such as -g or -y do not apply here
    else if (!source) source = part;
    else fail(`Unexpected "${part}" in the command. Paste one install command at a time.`);
  }
  if (!source) fail('The command names no source.');
  return { source, wanted };
}

function decodeSegment(part) {
  try {
    return decodeURIComponent(part);
  } catch {
    return fail(`The address has a broken "%" code: ${part}`);
  }
}

/** A link to one SKILL.md. `folder` is the same link read as "the whole folder". */
function githubFile(owner, repo, ref, file, skills) {
  const name = repo?.replace(/\.git$/, '');
  if (!SEGMENT.test(owner || '') || !SEGMENT.test(name || '') || !SEGMENT.test(ref || '')) fail('Unsupported GitHub address.');
  if (file.some((part) => !part || part === '.' || part === '..' || /[\/]/.test(part))) fail('The file path in the address is not valid.');
  const location = `https://github.com/${owner}/${name}/blob/${ref}/${file.join('/')}`;
  const folder = {
    type: 'git', location: `https://github.com/${owner}/${name}.git`, ref, subpath: file.slice(0, -1).join('/'), skills,
  };
  return { type: 'github-file', location, owner, repo: name, ref, file: file.join('/'), skills, folder };
}

/** Turns what the user typed into { type, location, ref, subpath, skills }. */
export function parseSource(input, cwd = process.cwd()) {
  let text = input.trim();
  if (!text) fail('No source given.');
  // A folder that exists is used as typed; anything else is tidied (quotes, Markdown, missing https://, …).
  if (!fs.existsSync(path.resolve(cwd, text))) text = cleanLink(text).link;
  const command = /^(npx|bunx|pnpm|yarn|skills|add-skill)\s/.test(text) ? fromCommand(text) : null;
  if (!command && /^(npx|bunx|pnpm|yarn|skills|add-skill)\s/.test(text)) {
    fail('VoidSpell reads "npx skills add ..." commands only. It does not run other commands; give it the repository or folder instead.');
  }
  const raw = command ? command.source : text;
  const skills = command ? command.wanted.filter((s) => s !== '*') : [];
  const local = path.resolve(cwd, raw);
  if (/^(\.|\/|\\|[A-Za-z]:)/.test(raw) || (fs.existsSync(local) && !/^[a-z]+:\/\//i.test(raw))) {
    if (!fs.existsSync(local) || !fs.statSync(local).isDirectory()) fail(`Not a folder: ${local}`);
    return { type: 'local', location: local, skills };
  }
  if (raw.startsWith('file://')) return { type: 'git', location: raw, skills };
  const url = /^https:\/\/([^/\s]+)\/(.+?)\/?$/.exec(raw);
  if (url) {
    const [, host, rest] = url;
    if (host.includes('@')) fail('Remove the user name or token from the address.');
    if (host === 'skills.sh') {
      const [owner, repo, skill] = rest.split('/');
      return parseSource(`${owner}/${repo}${skill ? `@${skill}` : ''}`, cwd);
    }
    if (host === 'raw.githubusercontent.com') {
      const parts = rest.split(/[?#]/)[0].split('/').map(decodeSegment);
      const [owner, repo] = parts;
      let tail = parts.slice(2);
      if (tail[0] === 'refs' && ['heads', 'tags'].includes(tail[1])) tail = tail.slice(2);
      const [ref, ...file] = tail;
      if (file.at(-1) !== 'SKILL.md') fail('A raw address must end in SKILL.md.');
      return githubFile(owner, repo, ref, file, skills);
    }
    if (host === 'github.com') {
      const [owner, repo, kind, ref, ...sub] = rest.split(/[?#]/)[0].split('/');
      if (!owner || !repo) fail(`Not a repository address: ${raw}`);
      if (kind && !['tree', 'blob'].includes(kind)) fail(`Use the repository or a folder address, not ${raw}`);
      if (kind && sub.at(-1) === 'SKILL.md') return githubFile(owner, repo, ref, sub.map(decodeSegment), skills);
      let subpath = sub.map(decodeSegment).join('/');
      // Where the branch name ends and the path begins is not in the link (branches can contain "/"), so keep the pieces.
      const split = kind && ref ? { kind, segments: [ref, ...sub].map(decodeSegment) } : null;
      // A link to some other file: the folder it sits in is searched upward for the skill it belongs to.
      let viaFile;
      if (kind === 'blob' && sub.length) {
        viaFile = sub.at(-1);
        subpath = sub.slice(0, -1).map(decodeSegment).join('/');
      }
      if (ref && !SEGMENT.test(ref)) fail(`Unsupported branch name: ${ref}`);
      if (subpath.split('/').includes('..')) fail('The folder path cannot contain "..".');
      return { type: 'git', location: `https://github.com/${owner}/${repo.replace(/\.git$/, '')}.git`, ref, subpath, skills, ...(viaFile ? { viaFile: decodeSegment(viaFile) } : {}), ...(split ? { split } : {}) };
    }
    return { type: 'git', location: raw, skills };
  }
  const short = /^([^/@\s]+)\/([^/@#\s]+)(?:@([^\s#]+))?(?:#([^\s]+))?$/.exec(raw);
  if (short && SEGMENT.test(short[1]) && SEGMENT.test(short[2]) && (!short[4] || SEGMENT.test(short[4]))) {
    const [, owner, repo, skill, ref] = short;
    return { type: 'git', location: `https://github.com/${owner}/${repo}.git`, ref, skills: skill ? [...skills, skill] : skills };
  }
  return fail(`Cannot read "${raw}". Use owner/repo, a repository address, a folder or an "npx skills add" command.`);
}

const GIT_TIMEOUT = 180000;
const gitOptions = () => ({ shell: false, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' } });

export function git(args, options = {}) {
  const result = spawnSync('git', args, { encoding: 'utf8', timeout: GIT_TIMEOUT, ...gitOptions(), ...options });
  if (result.error) fail(`Git could not run: ${result.error.message}`);
  if (result.status !== 0) fail(`Git failed: ${(result.stderr || '').trim().split('\n').pop()}`);
  return result.stdout.trim();
}

// One way to give up for each download under way.
const running = new Set();

/** Stops git and the helpers it started. */
function stop(child) {
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
  else child.kill();
}

/** For Ctrl+C: ends downloads that are still running, so their folders are removed. */
export const cancelDownloads = () => running.forEach((abort) => abort('the download was cancelled.'));

/** Like git(), without holding the process, so a screen can keep moving during a download. */
function gitInBackground(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('git', args, { ...gitOptions(), stdio: ['ignore', 'ignore', 'pipe'] });
    let errors = '';
    let settled = false;
    let timer;
    let abort;
    const end = (problem) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      running.delete(abort);
      if (problem === null) resolve();
      else {
        try { fail(problem); } catch (error) { reject(error); }
      }
    };
    // A helper that outlives the kill can hold the pipe open, so the pipe is dropped, not waited for.
    abort = (why) => {
      stop(child);
      child.stderr.destroy();
      child.unref();
      end(`Git failed: ${why}`);
    };
    running.add(abort);
    timer = setTimeout(() => abort('the download took too long.'), GIT_TIMEOUT);
    child.stderr.on('data', (chunk) => { errors = `${errors}${chunk}`.slice(-4000); });
    child.on('error', (error) => end(`Git could not run: ${error.message}`));
    child.on('close', (code) => end(code === 0 ? null : `Git failed: ${errors.trim().split('\n').pop()}`));
  });
}

/** Downloads (or points at) the source. Call cleanup() when finished. */
export async function stage(source) {
  if (source.type === 'local') return { root: source.location, commit: null, cleanup: () => {} };
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'voidspell-'));
  const cleanup = () => {
    try {
      fs.rmSync(temporary, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      // Left in the system's temporary folder.
    }
  };
  try {
    const repo = path.join(temporary, 'repo');
    await gitInBackground(['-c', 'core.symlinks=false', '-c', 'core.autocrlf=false', 'clone', '--depth', '1', '--quiet',
      ...(source.ref ? ['--branch', source.ref] : []), '--', source.location, repo]);
    return { root: repo, commit: git(['-C', repo, 'rev-parse', 'HEAD']), cleanup };
  } catch (error) {
    cleanup();
    throw error;
  }
}

/** Puts the single downloaded SKILL.md into a temporary folder named like the one it came from. */
export async function stageFile(source, options = {}) {
  const gitFallback = async () => {
    const repo = await stage({ type: 'git', location: `https://github.com/${source.owner}/${source.repo}.git`, ref: source.ref });
    try {
      const file = path.join(repo.root, source.file);
      if (!isInside(repo.root, file) || !fs.existsSync(file)) fail(`${source.file} is not in that repository.`);
      return fs.readFileSync(file);
    } finally {
      repo.cleanup();
    }
  };
  const { data, via } = await downloadSkillFile(source, { gitFallback, ...options });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'voidspell-'));
  const parent = source.file.split('/').at(-2);
  const folder = parent && SEGMENT.test(parent) ? parent : source.repo;
  fs.mkdirSync(path.join(root, folder));
  fs.writeFileSync(path.join(root, folder, 'SKILL.md'), data);
  return {
    root, commit: null, via, text: data.toString('utf8'),
    cleanup: () => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }),
  };
}

/** Every folder with a SKILL.md (not looking inside a skill for more skills). */
const REF_PART = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;

/** Reads a link's pieces again for a branch name that may contain "/": segments after the branch are the path. */
export function applyRef(source, ref) {
  const parts = String(ref).split('/');
  if (!parts.every((part) => REF_PART.test(part))) fail(`"${String(ref).replace(/[\u0000-\u001f\u007f]/g, '')}" is not a usable branch or tag name.`);
  if (!source.split) return { ...source, ref: parts.join('/') };
  const { kind, segments } = source.split;
  if (!parts.every((part, index) => segments[index] === part)) fail(`The link does not start with the branch "${parts.join('/')}".`);
  const rest = segments.slice(parts.length);
  if (kind === 'blob' && !rest.length) fail('The link names a file, so something must follow the branch.');
  const next = { ...source, ref: parts.join('/'), subpath: (kind === 'blob' ? rest.slice(0, -1) : rest).join('/') };
  if (kind === 'blob') next.viaFile = rest.at(-1);
  else delete next.viaFile;
  if (next.subpath.split('/').includes('..')) fail('The folder path cannot contain "..".');
  return next;
}

/** Asks the remote which branches and tags exist, so the longest real name at the start of the link wins. */
export function resolveRef(source) {
  if (source.type !== 'git' || !source.split || source.split.segments.length < 2) return { source, checked: false };
  let lines;
  try {
    lines = git(['ls-remote', '--heads', '--tags', '--refs', source.location], { timeout: 20000 }).split('\n');
  } catch {
    return { source, checked: false };
  }
  const names = new Map();
  for (const line of lines) {
    const found = /^([0-9a-f]{40})\s+refs\/(?:heads|tags)\/(.+)$/.exec(line.trim());
    if (found) names.set(found[2], found[1]);
  }
  const { segments, kind } = source.split;
  // A blob needs at least one segment after the branch: the file.
  for (let size = segments.length - (kind === 'blob' ? 1 : 0); size >= 1; size -= 1) {
    const name = segments.slice(0, size).join('/');
    if (names.has(name)) return { source: applyRef(source, name), checked: true, commit: names.get(name), names: [...names.keys()] };
  }
  return { source, checked: true, commit: null, names: [...names.keys()] };
}

/** Settles the branch and folder of a source from the flags or, failing that, from the remote. */
export function prepareSource(source, flags = {}) {
  let next = source;
  let resolved = { checked: false };
  if (flags.ref) next = applyRef(next, flags.ref);
  else {
    resolved = resolveRef(next);
    next = resolved.source;
  }
  if (flags.path !== undefined && next.type === 'git') {
    const folder = String(flags.path).replace(/^\/+|\/+$/g, '');
    if (folder.split('/').includes('..')) fail('The folder path cannot contain "..".');
    const { viaFile, ...rest } = next;
    next = { ...rest, subpath: folder };
  }
  return { source: next, commit: resolved.commit || null, checked: resolved.checked };
}

/** What a link means, in words a person can check before anything is downloaded. */
export function describeLink(source, extra = {}) {
  const lines = { repository: '', branch: '', commit: extra.commit ? extra.commit.slice(0, 10) : '', folder: '', file: '', takes: '', notes: [...(extra.notes || [])] };
  const location = source.location || '';
  lines.repository = location.replace(/^https:\/\//, '').replace(/\.git$/, '');
  lines.branch = source.ref || 'the default branch';
  if (source.ref && extra.checked === false && source.split?.segments.length > 1) lines.notes.push('The branch could not be checked online. If it is wrong, press 2.');
  lines.folder = source.subpath || '(top of the repository)';
  lines.file = source.viaFile || '';
  lines.takes = source.viaFile ? 'the whole skill that holds this file' : source.subpath ? 'the skills found in this folder' : 'the skills found in the repository';
  if (/[^\u0020-\u007e]/.test(location)) lines.notes.push('The address has unusual characters. Check that the owner and repository are the ones you mean.');
  return lines;
}

/**
 * For a link to a file inside a skill: the skill that holds it. Looks in the file's folder, then each folder above it,
 * never leaving the downloaded source. Returns the folder relative to the root, or null when no SKILL.md is above it.
 */
export function owningFolder(root, subpath = '') {
  let dir = path.resolve(root, subpath || '.');
  if (!isInside(root, dir) || !fs.existsSync(dir)) return null;
  for (;;) {
    if (fs.existsSync(path.join(dir, 'SKILL.md'))) return path.relative(root, dir).split(path.sep).join('/');
    if (path.resolve(dir) === path.resolve(root)) return null;
    dir = path.dirname(dir);
  }
}

/** Says what a file link turned into, or stops when there is nothing to offer. */
export function placeFileLink(root, source) {
  const owner = owningFolder(root, source.subpath);
  const where = [source.subpath, source.viaFile].filter(Boolean).join('/');
  const file = path.resolve(root, source.subpath || '.', source.viaFile || '');
  if (source.viaFile && (!isInside(root, file) || !fs.existsSync(file))) {
    fail(`${where.replace(/[\u0000-\u001f\u007f]/g, '')} was not found in the repository (branch or tag: ${source.ref || 'default'}).`);
  }
  if (owner === null) {
    fail(`${where} is a file, and no SKILL.md was found in its folder or the folders above it. Link to the skill's folder instead.`);
  }
  const { viaFile: rawFile, ...rest } = source;
  const viaFile = String(rawFile).replace(/[\u0000-\u001f\u007f]/g, '');
  const skill = owner || '(the top folder)';
  const unrelated = owner === '' && Boolean(source.subpath);
  const message = unrelated
    ? `${viaFile} is not inside a skill. The repository's own top-level skill is offered instead, which may not be what the link meant.`
    : `${viaFile} is part of the skill in ${skill}, so the whole skill is offered.`;
  return { source: { ...rest, subpath: owner }, owner, unrelated, message };
}

export function discover(root, subpath = '') {
  const start = path.resolve(root, subpath || '.');
  if (!isInside(root, start) || !fs.existsSync(start)) fail(`Folder not found in the source: ${subpath}`);
  const found = [];
  const walk = (dir, depth) => {
    if (fs.existsSync(path.join(dir, 'SKILL.md'))) {
      const meta = frontmatter(readText(path.join(dir, 'SKILL.md')));
      const folder = path.basename(dir);
      found.push({
        dir, relative: path.relative(root, dir).split(path.sep).join('/'),
        name: (meta.name || '').trim(), folder, description: summarize(meta.description, 400),
        useWhen: summarize(meta.when_to_use || meta.description),
      });
      return;
    }
    if (depth >= 6) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory() && !['.git', 'node_modules'].includes(entry.name)) walk(path.join(dir, entry.name), depth + 1);
    }
  };
  walk(start, 0);
  return found.sort((a, b) => a.relative.localeCompare(b.relative));
}

// LICENSE, LICENCE.md, COPYING, LICENSE-some-project and the like, but not license-check.py.
const LICENSE = /(^|\/)(licen[cs]e|copying)([-_][\w-]+)?(\.(md|txt|rst))?$/i;

/**
 * Checks one candidate and collects what a person should read before accepting it.
 * `root` is the whole downloaded source, whose license covers skills without their own.
 */
export function inspect(candidate, as, root) {
  const name = (as || candidate.name).toLowerCase();
  const problems = [];
  if (!candidate.name) problems.push('SKILL.md has no "name".');
  if (!candidate.description) problems.push('SKILL.md has no "description".');
  if (name && !isSafeName(name)) problems.push(`"${name}" is not a usable name (lowercase letters, digits and hyphens). Pass --as <name>.`);
  const links = [];
  const files = listFiles(candidate.dir, { links });
  if (links.length) problems.push(`Contains links, which are not allowed: ${links.slice(0, 5).join(', ')}`);
  let bytes = 0;
  const hosts = new Set();
  for (const file of files) {
    const full = path.join(candidate.dir, file);
    const { size } = fs.statSync(full);
    bytes += size;
    if (size < 2 * 1024 * 1024) {
      for (const m of fs.readFileSync(full, 'utf8').matchAll(/https?:\/\/([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g)) hosts.add(m[1].toLowerCase());
    }
  }
  if (files.length > MAX_FILES || bytes > MAX_BYTES) problems.push(`Too large: ${files.length} files, ${Math.round(bytes / 1024)} KB.`);
  // Nothing over the size limit is read any further.
  const { findings, programs, permissions } = problems.some((p) => p.startsWith('Too large'))
    ? { findings: [], programs: [], permissions: null } : scanSkill(candidate.dir, files);
  const scripts = files.filter((f) => programs.includes(f)
    || /\.(py|sh|bash|ps1|js|mjs|cjs|ts|rb|php|pl|exe|bat|cmd)$/i.test(f) || /(^|\/)scripts\//.test(f));
  const repository = root && path.resolve(root) !== path.resolve(candidate.dir)
    && fs.readdirSync(root).find((f) => LICENSE.test(f) && fs.statSync(path.join(root, f)).isFile());
  const own = files.find((f) => LICENSE.test(f)) || frontmatter(readText(path.join(candidate.dir, 'SKILL.md'))).license;
  // "LICENSE-some-project" covers borrowed material, so the source's own license is named too.
  const partial = own && /(licen[cs]e|copying)[-_]/i.test(own);
  const license = [own, (!own || partial) && repository && `${repository} (for the whole source)`].filter(Boolean).join(', ') || null;
  return { name, files, bytes, scripts, hosts: [...hosts].sort(), license, problems, findings, permissions };
}

/** Picks the requested skills; returns null when the user still has to choose. */
export function choose(candidates, wanted, all) {
  if (!candidates.length) fail('No SKILL.md found in that source.');
  if (wanted.length) {
    return wanted.map((query) => {
      const q = query.toLowerCase();
      return candidates.find((c) => c.name.toLowerCase() === q || c.folder.toLowerCase() === q)
        || fail(`"${query}" is not in that source. It has: ${candidates.map((c) => c.name || c.folder).join(', ')}`);
    });
  }
  return all || candidates.length === 1 ? candidates : null;
}
