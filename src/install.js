import fs from 'node:fs';
import path from 'node:path';
import { KINDS } from './catalog.js';
import { writeGuide } from './guide.js';
import {
  assertContained, builtinRoot, fail, hashFile, isInside, isSafeName, isSafeRelative, listFiles, readJson, readText, vaultRoot, writeJson,
} from './util.js';

/** Where skills go: .agent/skills in the current folder unless --dir says otherwise. */
export function resolveTarget(flags = {}, cwd = process.cwd()) {
  const skills = path.resolve(cwd, flags.dir || path.join('.agent', 'skills'));
  if ([builtinRoot(), vaultRoot()].some((root) => isInside(root, skills))) {
    fail('The target is inside a VoidSpell library. Run this from a project, or pass --dir.');
  }
  const base = path.dirname(skills);
  if (base === skills) fail('The target folder cannot be a drive root.');
  const root = flags.dir ? base : cwd;
  return { root, base, skills, docs: path.join(base, 'docs'), lockFile: path.join(base, 'skills.lock.json') };
}

/** Skills go in the skills folder, docs beside it. */
export const dirFor = (target, kind, folder) => path.join(kind === 'doc' ? target.docs : target.skills, folder);

export function loadLock(target) {
  const lock = readJson(target.lockFile, { version: 1, skills: {} });
  for (const [name, entry] of Object.entries(lock.skills || {})) {
    // The lock file lives in the project, so nothing in it is trusted as a path.
    const valid = isSafeName(entry?.folder) && Object.keys(entry.files || {}).every(isSafeRelative)
      && (!entry.kind || Object.hasOwn(KINDS, entry.kind));
    if (!valid) fail(`${target.lockFile} has an unsafe entry for "${name}". Fix or delete that entry.`);
  }
  return { version: 1, skills: lock.skills || {} };
}

const saveLock = (target, lock) => {
  assertContained(target.root, target.lockFile);
  writeJson(target.lockFile, lock);
};

export function libraryCommit() {
  try {
    const head = readText(path.join(builtinRoot(), '.git', 'HEAD')).trim();
    if (!head.startsWith('ref: ')) return head;
    return readText(path.join(builtinRoot(), '.git', head.slice(5))).trim();
  } catch {
    return null;
  }
}

export const hashTree = (dir) => Object.fromEntries(listFiles(dir).map((file) => [file, hashFile(path.join(dir, file))]));

/** Files the user changed or deleted since they were installed. */
export function editedFiles(dir, entry) {
  return Object.entries(entry.files)
    .filter(([file, hash]) => !fs.existsSync(path.join(dir, file)) || hashFile(path.join(dir, file)) !== hash)
    .map(([file]) => file);
}

const sameFiles = (a, b) => Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, v]) => b[k] === v);

/** Decides what installing `source` over the current project would do, without writing. */
export function planInstall(target, lock, skill, source, { force = false } = {}) {
  const dir = dirFor(target, skill.kind, skill.folder);
  assertContained(target.root, dir);
  const incoming = hashTree(source);
  const entry = lock.skills[skill.name];
  const result = { skill, source, dir, incoming, entry };
  const moved = entry && (entry.folder !== skill.folder || (entry.kind || 'skill') !== (skill.kind || 'skill'));
  if (moved && !force) return { ...result, action: 'conflict', files: [`already installed as ${entry.kind || 'skill'} in ${entry.folder}`] };
  if (!fs.existsSync(dir)) return { ...result, action: 'install' };
  const current = hashTree(dir);
  if (!entry) {
    const clash = Object.keys(incoming).filter((f) => current[f] && current[f] !== incoming[f]);
    if (!clash.length && Object.keys(incoming).every((f) => current[f])) return { ...result, action: 'adopt' };
    return force ? { ...result, action: 'update' } : { ...result, action: 'conflict', files: clash.length ? clash : Object.keys(current) };
  }
  const edited = editedFiles(dir, entry);
  // A new library file must not silently replace a file the user created.
  edited.push(...Object.keys(incoming).filter((f) => !(f in entry.files) && current[f] && current[f] !== incoming[f]));
  if (edited.length && !force) return { ...result, action: 'edited', files: edited };
  if (!edited.length && sameFiles(entry.files, incoming)) return { ...result, action: 'current' };
  return { ...result, action: 'update' };
}

function copyFile(from, to, root) {
  assertContained(root, to);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  const temporary = `${to}.voidspell-tmp`;
  fs.copyFileSync(from, temporary);
  fs.renameSync(temporary, to);
}

function removeEmptyFolders(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) removeEmptyFolders(path.join(dir, entry.name));
  }
  if (!fs.readdirSync(dir).length) fs.rmdirSync(dir);
}

export function applyInstall(target, plan, origin) {
  const { dir, source, incoming, entry, action } = plan;
  if (action === 'install') {
    // New items appear all at once: copy beside the destination, then rename.
    const staging = path.join(path.dirname(dir), `.voidspell-staging-${plan.skill.folder}`);
    assertContained(target.root, staging);
    fs.rmSync(staging, { recursive: true, force: true });
    try {
      for (const file of Object.keys(incoming)) copyFile(path.join(source, file), path.join(staging, file), target.root);
      fs.renameSync(staging, dir);
    } finally {
      fs.rmSync(staging, { recursive: true, force: true });
    }
  } else if (action === 'update') {
    for (const file of Object.keys(incoming)) copyFile(path.join(source, file), path.join(dir, file), target.root);
    for (const file of Object.keys(entry?.files || {})) {
      if (!incoming[file]) {
        assertContained(target.root, path.join(dir, file));
        fs.rmSync(path.join(dir, file), { force: true });
      }
    }
  }
  return { folder: plan.skill.folder, ...(plan.skill.kind === 'doc' ? { kind: 'doc' } : {}), files: incoming, ...origin };
}

const originOf = (item) => (item.home === 'vault'
  ? { source: 'mine', commit: null }
  : { source: 'builtin', commit: libraryCommit() });

/**
 * Installs or updates items. Each is { skill, source?, origin? }, where `skill` is
 * a catalog item (skill or doc); the source defaults to its library folder.
 */
export function install(target, items, flags = {}) {
  const lock = loadLock(target);
  const results = items.map(({ skill, source = skill.dir, origin }) => {
    const plan = planInstall(target, lock, skill, source, flags);
    const blocked = plan.action === 'edited' || plan.action === 'conflict';
    if (!blocked && !flags['dry-run']) {
      lock.skills[skill.name] = applyInstall(target, plan, origin || originOf(skill));
      saveLock(target, lock);
    }
    return { name: skill.name, action: plan.action, files: plan.files };
  });
  const guide = flags['dry-run'] || !Object.keys(lock.skills).length ? null : writeGuide(target, lock);
  return { results, guide };
}

/** True for copies that came from the built-in library or the vault (`library` is the old name). */
export const fromLibrary = (entry) => ['builtin', 'mine', 'library'].includes(entry.source);

export function status(target, items) {
  const lock = loadLock(target);
  return Object.entries(lock.skills).map(([name, entry]) => {
    const kind = entry.kind || 'skill';
    const dir = dirFor(target, kind, entry.folder);
    const known = items.find((i) => i.name === name && i.kind === kind);
    let state = 'current';
    if (!fs.existsSync(dir)) state = 'missing';
    else if (editedFiles(dir, entry).length) state = 'edited';
    else if (!fromLibrary(entry)) state = 'external';
    else if (!known) state = 'not in library';
    else if (!sameFiles(entry.files, hashTree(known.dir))) state = 'outdated';
    return { name, kind, folder: entry.folder, state };
  });
}

/** Marks a project copy as matching what is now saved in the vault. */
export function adoptSaved(target, name) {
  const lock = loadLock(target);
  const entry = lock.skills[name];
  if (!entry) return null;
  entry.files = hashTree(dirFor(target, entry.kind || 'skill', entry.folder));
  entry.source = 'mine';
  entry.commit = null;
  saveLock(target, lock);
  return writeGuide(target, lock);
}

export function remove(target, names, flags = {}) {
  const lock = loadLock(target);
  const results = names.map((query) => {
    const name = Object.keys(lock.skills).find((n) => n.toLowerCase() === query.toLowerCase() || lock.skills[n].folder === query.toLowerCase());
    if (!name) return { name: query, action: 'not installed' };
    const entry = lock.skills[name];
    const dir = dirFor(target, entry.kind || 'skill', entry.folder);
    assertContained(target.root, dir);
    const edited = fs.existsSync(dir) ? editedFiles(dir, entry).filter((f) => fs.existsSync(path.join(dir, f))) : [];
    if (edited.length && !flags.force) return { name, action: 'edited', files: edited };
    if (!flags['dry-run']) {
      for (const file of Object.keys(entry.files)) {
        assertContained(target.root, path.join(dir, file));
        fs.rmSync(path.join(dir, file), { force: true });
      }
      removeEmptyFolders(dir);
      delete lock.skills[name];
      saveLock(target, lock);
    }
    return { name, action: 'removed', files: fs.existsSync(dir) ? listFiles(dir) : [] };
  });
  const changed = !flags['dry-run'] && results.some((r) => r.action === 'removed');
  return { results, guide: changed ? writeGuide(target, lock) : null };
}
