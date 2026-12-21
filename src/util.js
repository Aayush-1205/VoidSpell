import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

export class UserError extends Error {}

export function fail(message) {
  throw new UserError(message);
}

export const packageRoot = () => path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Skills shipped with VoidSpell. VOIDSPELL_LIBRARY points tests at sample skills. */
export const builtinRoot = () => path.resolve(process.env.VOIDSPELL_LIBRARY || path.join(packageRoot(), 'library'));

/** The user's own skills, docs and presets. It lives outside the package, so updates keep it. */
export const vaultRoot = () => path.resolve(process.env.VOIDSPELL_HOME || path.join(os.homedir(), '.voidspell'));

const BOOLEAN_FLAGS = new Set([
  'all', 'yes', 'force', 'dry-run', 'json', 'here', 'void', 'no-index', 'help', 'version', 'replace', 'folder', 'doc', 'builtin', 'setup', 'off',
  'from-project', 'both', 'file', 'check', 'fix', 'suggest', 'favorite', 'guide', 'update',
]);

export function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h') flags.help = true;
    else if (arg === '-v') flags.version = true;
    else if (arg === '-y') flags.yes = true;
    else if (!arg.startsWith('--')) positional.push(arg);
    else {
      const [rawName, ...rest] = arg.slice(2).split('=');
      const name = rawName.toLowerCase();
      // Removed flags must not be read as taking the next word as a value.
      if (name === 'skills' || name === 'library') fail(`--${name} was replaced by --void.`);
      if (BOOLEAN_FLAGS.has(name)) flags[name] = true;
      else {
        const value = rest.length ? rest.join('=') : argv[++i];
        if (value === undefined) fail(`--${name} needs a value.`);
        flags[name] = value;
      }
    }
  }
  return { positional, flags };
}

export const readText = (file) => fs.readFileSync(file, 'utf8').replace(/^﻿/, '').replace(/\r\n/g, '\n');

export function readJson(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  try {
    return JSON.parse(readText(file));
  } catch (error) {
    return fail(`${file} is not valid JSON: ${error.message}`);
  }
}

export function writeFileAtomic(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.voidspell-tmp`;
  fs.writeFileSync(temporary, content);
  fs.renameSync(temporary, file);
}

export const writeJson = (file, value) => writeFileAtomic(file, `${JSON.stringify(value, null, 2)}\n`);

export const hashFile = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

const IGNORED = new Set(['.git', '__pycache__', 'node_modules', '.DS_Store', 'Thumbs.db']);

/** Every file under dir as sorted, slash-separated relative paths. Links are reported, never followed. */
export function listFiles(dir, { links } = {}) {
  const found = [];
  const walk = (current, prefix) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (IGNORED.has(entry.name) || entry.name.endsWith('.pyc')) continue;
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) links?.push(relative);
      else if (entry.isDirectory()) walk(path.join(current, entry.name), relative);
      else if (entry.isFile()) found.push(relative);
    }
  };
  walk(dir, '');
  return found.sort();
}

export const isSafeName = (name) => /^[a-z0-9][a-z0-9-]{0,63}$/.test(name);

export function isSafeRelative(relative) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative) || relative.includes('\\')) return false;
  return relative.split('/').every((part) => part && part !== '.' && part !== '..' && !part.includes(':'));
}

export function isInside(parent, child) {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

/** Refuses a target whose existing part resolves (through a link or junction) outside root. */
export function assertContained(root, target) {
  if (!isInside(root, target)) fail(`Refusing to write outside ${root}: ${target}`);
  if (!fs.existsSync(root)) return;
  let existing = target;
  while (!fs.existsSync(existing)) existing = path.dirname(existing);
  if (!isInside(fs.realpathSync(root), fs.realpathSync(existing))) {
    fail(`Refusing to write through a link that leaves ${root}: ${existing}`);
  }
}

/** Reads the simple YAML used in SKILL.md headers: plain, quoted and block values. */
export function frontmatter(text) {
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(text.replace(/^﻿/, '').replace(/\r\n/g, '\n'));
  if (!match) return {};
  const result = {};
  const lines = match[1].split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const pair = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(lines[i]);
    if (!pair) continue;
    let value = pair[2].trim();
    const block = /^[>|][+-]?$/.test(value);
    if (block) value = '';
    while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1]) && (block || value)) {
      value = `${value} ${lines[(i += 1)].trim()}`.trim();
    }
    if (/^".*"$/.test(value) || /^'.*'$/.test(value)) value = value.slice(1, -1);
    result[pair[1]] = value;
  }
  return result;
}

/** Strips terminal control sequences from text that came from a skill file. */
export const clean = (text) => String(text).replace(/\x1b\[[0-?]*[ -\/]*[@-~]/g, '').replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '');

export const interactive = () => Boolean(process.stdin.isTTY && process.stdout.isTTY);

export async function ask(question) {
  const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await prompt.question(question)).trim();
  } finally {
    prompt.close();
  }
}

export async function confirm(question, flags) {
  if (flags.yes) return true;
  if (!interactive()) fail(`${question} Run again with --yes to confirm.`);
  return /^(1|y(es)?)$/i.test(await ask(`${question} (1 = yes, Enter = no) `));
}
