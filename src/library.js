/** Writing to a library: fetch, upstream, index and delete. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  findCategory, itemsIn, KINDS, kindDir, library, loadCatalog, loadSources, readMeta, requireItem, requireMaintainer, rootOf,
  saveCatalog, saveSources, summarize, UNCATEGORIZED, writeArchitecture,
} from './catalog.js';
import { saveDocFile } from './docfile.js';
import { readAs } from './link.js';
import { choose, discover, git, inspect, parseSource, placeFileLink, prepareSource, stage, stageFile } from './fetch.js';
import { referencedFiles } from './github.js';
import { changedLines, describeFinding, isHigh, scanSkill } from './security.js';
import { suggestCategory } from './suggest.js';
import { copy } from './copy.js';
import { hashTree, install, resolveTarget } from './install.js';
import { describeKnown, knownAs, savedSkills } from './known.js';
import { ask, assertContained, clean, confirm, fail, frontmatter, interactive, isSafeName, listFiles } from './util.js';

const say = (text = '') => process.stdout.write(`${text}\n`);
const count = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`;

/** Where changes go: the user's vault, or the built-in library with --builtin. */
export function homeFor(flags) {
  if (!flags.builtin) return 'vault';
  requireMaintainer();
  return 'builtin';
}

export const listOf = (value) => (value || '').split(',').map((s) => s.trim()).filter(Boolean);

export function tagList(value) {
  const tags = listOf(value).map((t) => t.toLowerCase());
  for (const tag of tags) if (!isSafeName(tag)) fail(`"${tag}" is not a usable tag (lowercase letters, digits and hyphens).`);
  return [...new Set(tags)];
}

function review(candidate, report, found) {
  say(`\n${report.name}  (${count(report.files.length, 'file')}, ${Math.round(report.bytes / 1024) || 1} KB)`);
  say(`  Description: ${candidate.description}`);
  say(`  License:     ${clean(report.license || 'none found')}`);
  if (report.scripts.length) say(`  Scripts:     ${clean(report.scripts.join(', '))}`);
  if (report.hosts.length) {
    const shown = report.hosts.slice(0, 12).join(', ');
    say(`  Web hosts:   ${shown}${report.hosts.length > 12 ? ` … and ${report.hosts.length - 12} more` : ''}`);
  }
  if (found) say(`  Library:     ${clean(describeKnown(found))}`);
  if (report.permissions) say(`  Allows:      ${report.permissions}`);
  for (const finding of report.findings) say(`  Risk:        ${describeFinding(finding)}`);
  say(`  Files:       ${clean(report.files.slice(0, 20).join(', '))}${report.files.length > 20 ? ', …' : ''}`);
  say('  Agents follow what a skill says. Read it before accepting. No script is run during import.');
}

/** Copies the listed files and, for a skill, writes the accepted name into its header. */
export function copySkill(source, destination, files, name) {
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(destination, file)), { recursive: true });
    fs.copyFileSync(path.join(source, file), path.join(destination, file));
  }
  // Folder, catalog and SKILL.md must agree on the name.
  const header = path.join(destination, 'SKILL.md');
  if (!name || !fs.existsSync(header)) return;
  const text = fs.readFileSync(header, 'utf8');
  if (frontmatter(text).name !== name) fs.writeFileSync(header, text.replace(/^name:[^\r\n]*/m, `name: ${name}`));
}

/** Replaces a library folder with the new copy, keeping the old one until the new one is in place. */
export function replaceFolder(home, source, destination, files, name) {
  assertContained(rootOf(home), destination);
  const staging = `${destination}.voidspell-new`;
  const backup = `${destination}.voidspell-old`;
  fs.rmSync(staging, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  copySkill(source, staging, files, name);
  if (fs.existsSync(destination)) fs.renameSync(destination, backup);
  try {
    fs.renameSync(staging, destination);
  } catch (error) {
    if (fs.existsSync(backup)) fs.renameSync(backup, destination);
    throw error;
  }
  fs.rmSync(backup, { recursive: true, force: true });
}

/** Fills in category, tags and descriptions from options, asking when there is a terminal. */
export async function describeEntry(entry, categories, flags) {
  const next = { ...entry };
  if (flags.category) next.category = findCategory([...categories, UNCATEGORIZED], flags.category).id;
  if (flags['use-when'] !== undefined) next.useWhen = flags['use-when'];
  if (flags['not-for'] !== undefined) next.notFor = flags['not-for'];
  if (flags.related !== undefined) next.related = listOf(flags.related);
  if (flags.tags !== undefined) next.tags = tagList(flags.tags);
  if (!interactive() || flags.yes) return next;
  if (!flags.category) {
    say('\nCategories:');
    categories.forEach((c, i) => say(`  ${i + 1}. ${c.title}`));
    const answer = await ask(`Category number or name [${next.category}]: `);
    if (answer) next.category = categories[Number(answer) - 1]?.id ?? findCategory([...categories, UNCATEGORIZED], answer).id;
  }
  if (flags.tags === undefined) {
    const answer = await ask(`Tags, comma separated [${(next.tags || []).join(', ') || '-'}]: `);
    if (answer) next.tags = tagList(answer);
  }
  if (flags['use-when'] === undefined) next.useWhen = (await ask(`Use when [${next.useWhen}]: `)) || next.useWhen;
  if (flags['not-for'] === undefined) next.notFor = (await ask(`Not for [${next.notFor || '-'}]: `)) || next.notFor;
  return next;
}

/** Categories an item in this place may use. */
export const categoriesFor = (home) => (home === 'builtin' ? loadCatalog('builtin').categories : library().categories);

/** Writes an item's catalog entry and the place's ARCHITECTURE.md index. */
export function saveEntry(home, kind, entry) {
  const catalog = loadCatalog(home);
  const stored = {};
  for (const key of ['name', 'folder', 'category', 'useWhen', 'notFor', 'related', 'tags', 'favorite']) {
    const value = entry[key];
    const empty = value === undefined || value === false || value === '' || (Array.isArray(value) && !value.length);
    if (!empty) stored[key] = value;
  }
  // The vault may use built-in category ids without copying their titles.
  if (stored.category !== UNCATEGORIZED.id && !categoriesFor(home).some((c) => c.id === stored.category)) {
    fail(`Unknown category "${stored.category}".`);
  }
  const list = catalog[KINDS[kind].list];
  const at = list.findIndex((s) => s.folder === stored.folder);
  if (at < 0) list.push(stored);
  else list[at] = stored;
  saveCatalog(home, catalog);
  writeArchitecture(home);
}

/**
 * Checks that `name` can be saved in `home`. Returns the item it would replace.
 * A built-in name is only taken over when the user asks with --replace.
 */
export async function claimName(home, name, flags) {
  const own = itemsIn(home).find((i) => i.name === name || i.folder === name);
  const shipped = home === 'vault' && !own && itemsIn('builtin').find((i) => i.name === name || i.folder === name);
  if ((own || shipped) && !flags.replace) {
    const message = own ? `"${name}" already exists.` : `"${name}" is a built-in name.`;
    if (!interactive() || flags.yes) fail(`${message} Pass --replace to use your copy instead, or --as <name> to rename.`);
    const answer = await ask(`${message} Type 1 to replace it, a new name, or press Enter to cancel: `);
    if (!answer) return null;
    if (answer !== '1' && answer !== 'replace') return { rename: answer };
  }
  return { existing: own || null };
}

function chooseDestination(flags) {
  if (flags.here && (flags.void || flags.builtin)) fail('Choose either --here or --void.');
  if (flags.here && flags.both) fail('Choose either --here or --both.');
  return flags.here ? 'here' : homeFor(flags);
}

export const download = async (source) => (source.type === 'github-file' ? stageFile(source) : stage(source));

export async function fetchCommand(args, flags) {
  let input = args.join(' ');
  if (!input && interactive()) input = await ask('Paste a link, owner/repo or "npx skills add" command: ');
  let source = parseSource(input);
  const rewritten = readAs(input);
  if (rewritten) say(`Reading as ${rewritten.to}`);
  if (source.type === 'git') {
    const prepared = prepareSource(source, flags);
    if (prepared.source.ref !== source.ref || prepared.source.subpath !== source.subpath) {
      say(`Branch ${prepared.source.ref || 'default'}${prepared.source.subpath ? `, folder ${prepared.source.subpath}` : ''}`);
    }
    source = prepared.source;
  }
  if (flags.folder && source.type === 'github-file') source = source.folder;
  const where = chooseDestination(flags);
  // Found before anything is saved, so --both cannot stop half way for want of a project.
  const target = where === 'here' || flags.both ? resolveTarget(flags) : null;
  if (flags.file) {
    if (!source.viaFile) fail('--file needs a link to one Markdown file, for example .../blob/main/docs/guide.md');
    if (flags.here || flags.both) fail('--file saves to your library. Add it to a project afterwards with voidspell add <name>.');
    say(`Saving ${source.viaFile} as a doc …`);
    const saved = await saveDocFile(source, flags, { as: flags.as });
    say(`Saved doc "${saved.name}" to ${saved.home === 'vault' ? 'your library' : 'the built-in library'}.`);
    say(`Use in a project: voidspell add ${saved.name}`);
    return 0;
  }
  say(source.type === 'local' ? `Reading ${source.location} …` : `Downloading ${source.location} …`);
  const staged = await download(source);
  try {
    if (source.type === 'github-file') {
      say(`Downloaded SKILL.md only (${staged.via}).`);
      const mentioned = referencedFiles(staged.text);
      if (mentioned.length) {
        say(`It mentions files that were not downloaded: ${clean(mentioned.join(', '))}`);
        say('To include them, run the same command with --folder.');
      }
    }
    if (source.viaFile) {
      const placed = placeFileLink(staged.root, source);
      // Taking a whole skill is more than a link to one file asked for, so it is never done silently.
      if (!flags.folder && (flags.yes || !interactive())) {
        fail(`${placed.message} Run again with --folder to take the whole skill, or link to the skill's folder.`);
      }
      if (!flags.folder && !(await confirm(`${placed.message} Continue?`, flags))) fail('Nothing saved.');
      say(placed.message);
      source = placed.source;
    }
    const candidates = discover(staged.root, source.subpath);
    const wanted = [...source.skills, ...(flags.skill ? flags.skill.split(',') : [])];
    const chosen = choose(candidates, wanted, flags.all);
    if (!chosen) {
      say(`\nThis source has ${candidates.length} skills:`);
      candidates.forEach((c, i) => say(`  ${i + 1}. ${c.name || c.folder} - ${summarize(c.description, 80)}`));
      fail('Name one with --skill <name>, or pass --all.');
    }
    if (flags.as && chosen.length > 1) fail('--as works with one skill at a time.');
    const imported = [];
    for (const candidate of chosen) {
      const report = inspect(candidate, flags.as, staged.root);
      const found = where === 'here' ? null : knownAs(savedSkills(where), candidate, source);
      review(candidate, report, found);
      if (report.problems.length) {
        report.problems.forEach((p) => say(`  Problem: ${p}`));
        process.exitCode = 1;
        continue;
      }
      if (flags['dry-run']) continue;
      // --yes must not accept flagged text that nobody has read.
      if (report.findings.some(isHigh) && !flags.force) {
        say(`Skipped ${report.name}: it has high risk findings. Read them, then fetch without --yes, or add --force.`);
        process.exitCode = 1;
        continue;
      }
      // Options that would change the saved entry are not dropped without a word: they need --replace.
      const changes = ['category', 'tags', 'use-when', 'not-for', 'related'].some((name) => flags[name] !== undefined);
      if (found?.state === 'same' && !flags.replace && !flags.as && !changes) {
        say(`Already saved as ${found.name}.`);
        imported.push(found.name);
        continue;
      }
      const done = where === 'here'
        ? await importHere(target, candidate, report, source, staged, flags)
        : await importFetched(where, candidate, report, source, staged, flags);
      if (done) imported.push(done);
    }
    if (flags['dry-run']) say('\nDry run: nothing was written.');
    else if (!imported.length) say('\nNothing was saved.');
    else {
      say(`\nFetched ${imported.length} of ${chosen.length}.`);
      if (flags.both && where !== 'here') addBoth(target, imported);
      else if (where !== 'here') say(`Use in a project: voidspell add ${imported.join(' ')}`);
    }
  } finally {
    staged.cleanup();
  }
  return process.exitCode || 0;
}

/** The second half of --both: copies what is now in the library into the project. */
function addBoth(target, names) {
  const { rows, guide } = copy(target, { names });
  for (const { name, action } of rows) {
    if (action === 'edited' || action === 'conflict') {
      say(`Kept your files for ${name} in ${target.skills}.`);
      process.exitCode = 1;
    } else say(`Added ${name} to ${target.skills}`);
  }
  if (guide?.file) say(`Guide: ${guide.file}`);
  if (guide?.note) say(guide.note);
}

/** Copies one fetched skill into a project. Returns the install result and guide. */
export function installHere(target, candidate, report, source, staged, flags = {}) {
  const skill = { name: report.name, folder: report.name, kind: 'skill' };
  const origin = { source: source.location, commit: staged.commit };
  // Work on a copy so a local source folder is never modified.
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'voidspell-import-'));
  try {
    const copy = path.join(temporary, report.name);
    copySkill(candidate.dir, copy, report.files, report.name);
    const { results, guide } = install(target, [{ skill, source: copy, origin }], flags);
    return { result: results[0], guide };
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

async function importHere(target, candidate, report, source, staged, flags) {
  if (!(await confirm(`Add "${report.name}" to ${target.skills}?`, flags))) return null;
  const { result, guide } = installHere(target, candidate, report, source, staged, flags);
  if (result.action === 'edited' || result.action === 'conflict') {
    say(`Skipped ${result.name}: ${path.join(target.skills, report.name)} has different or edited files. Use --force to overwrite.`);
    process.exitCode = 1;
    return null;
  }
  say(`Added ${result.name} to ${target.skills}`);
  if (guide?.file) say(`Guide: ${guide.file}`);
  if (guide?.note) say(guide.note);
  return result.name;
}

/** Writes a fetched skill into a library and records where it came from. */
export function saveFetched(home, candidate, report, source, staged, existing) {
  const { name } = report;
  const folder = existing?.folder || name;
  const destination = path.join(kindDir(home, 'skill'), folder);
  if (!existing && fs.existsSync(destination)) fail(`${destination} exists but is not a skill. Move it first.`);
  replaceFolder(home, candidate.dir, destination, report.files, name);
  const sources = loadSources(home);
  sources[name] = {
    folder, type: source.type, location: source.location, ref: source.ref || null,
    ...(source.type === 'github-file' ? { owner: source.owner, repo: source.repo, file: source.file } : {}),
    path: candidate.relative, commit: staged.commit,
    sourceFiles: hashTree(candidate.dir), files: hashTree(destination), fetchedAt: new Date().toISOString(),
  };
  saveSources(home, sources);
  return { folder, destination };
}

/** The catalog entry a fetched skill starts with: its own description, nothing to answer. */
export function fetchedEntry(candidate, name, folder, existing, categories = []) {
  if (existing && !existing.unlisted) return { ...existing, name };
  const entry = { name, folder, category: UNCATEGORIZED.id, useWhen: candidate.useWhen, notFor: '', related: [] };
  const suggestion = suggestCategory({ ...entry, description: candidate.description }, categories);
  return suggestion?.confident ? { ...entry, category: suggestion.category.id, suggested: true } : entry;
}

async function importFetched(home, candidate, report, source, staged, flags) {
  const claim = await claimName(home, report.name, flags);
  if (!claim) return null;
  if (claim.rename) {
    return importFetched(home, candidate, inspect(candidate, claim.rename, staged.root), source, staged, flags);
  }
  if (report.problems.length) fail(report.problems.join(' '));
  const { name } = report;
  const { existing } = claim;
  if (existing && existing.kind !== 'skill') fail(`"${name}" is a doc. Use --as <name>.`);
  const current = existing ? path.join(kindDir(home, 'skill'), existing.folder) : null;
  const dropped = current ? Object.keys(hashTree(current)).filter((file) => !report.files.includes(file)) : [];
  if (dropped.length) say(`  Replacing removes these files from the library copy: ${clean(dropped.join(', '))}`);
  const where = home === 'vault' ? 'your library' : 'the built-in library';
  if (!(await confirm(`Add "${name}" to ${where}?`, flags))) return null;
  const { folder, destination } = saveFetched(home, candidate, report, source, staged, existing);
  say(`Saved to ${destination}`);
  if (flags['no-index']) {
    say(`Not indexed. Run: voidspell index ${name}`);
    return name;
  }
  // Category and tags come from options; nothing is asked.
  const categories = categoriesFor(home);
  const entry = await describeEntry(fetchedEntry(candidate, name, folder, existing, categories), categories, { ...flags, yes: true });
  saveEntry(home, 'skill', entry);
  say(`Indexed under "${[...categories, UNCATEGORIZED].find((c) => c.id === entry.category)?.title}".`);
  return name;
}

/**
 * Changes fields of an item. For a built-in item without --builtin, only the
 * category, tags and favorite are stored, as an overlay in the vault.
 */
export function updateItem(item, changes, flags) {
  if (item.home === 'builtin' && !flags.builtin) {
    const extra = Object.keys(changes).filter((key) => !['category', 'tags', 'favorite'].includes(key));
    if (extra.length) fail(`"${item.name}" is built in. Run "voidspell fork ${item.name}" to change its ${extra.join(', ')}.`);
    const vault = loadCatalog('vault');
    vault.overlays[item.name] = { ...vault.overlays[item.name], ...changes };
    saveCatalog('vault', vault);
    return;
  }
  const home = homeFor({ builtin: item.home === 'builtin' });
  // Overlay values must not be written into the built-in entry.
  const stored = itemsIn(home).find((i) => i.name === item.name);
  saveEntry(home, stored.kind, { ...stored, ...changes });
}

export async function indexCommand(args, flags) {
  if (!args.length) {
    const home = homeFor(flags);
    writeArchitecture(home);
    say(`Index rebuilt in ${rootOf(home)}`);
    return 0;
  }
  const item = requireItem(flags.builtin ? itemsIn(homeFor(flags)) : library().items, args[0]);
  if (item.kind === 'skill' && !readMeta(item.dir).name) fail(`${item.folder}/SKILL.md needs a "name" in its header.`);
  const own = item.home === 'vault' || flags.builtin;
  // An overlay on a built-in item may use the user's own categories.
  const categories = own ? categoriesFor(item.home) : library().categories;
  const next = await describeEntry(item, categories, own ? flags : { ...flags, yes: true });
  if (own) saveEntry(item.home, item.kind, next);
  else {
    const keys = ['category', 'useWhen', 'notFor', 'related', 'tags'];
    const changes = Object.fromEntries(keys.filter((k) => JSON.stringify(next[k]) !== JSON.stringify(item[k])).map((k) => [k, next[k]]));
    updateItem(item, changes, flags);
  }
  say(`${next.name} is indexed under "${next.category}".`);
  return 0;
}

export async function deleteCommand(args, flags) {
  if (!args.length) fail('Name what to delete.');
  for (const query of args) {
    const home = homeFor(flags);
    const item = requireItem(flags.builtin ? itemsIn(home) : library().items, query);
    if (item.home !== home) fail(`"${item.name}" is built in and cannot be deleted from your vault.`);
    assertContained(rootOf(home), item.dir);
    if (flags['dry-run']) { say(`Would delete ${item.dir}`); continue; }
    if (!(await confirm(`Permanently delete ${item.dir}?`, flags))) continue;
    fs.rmSync(item.dir, { recursive: true, force: true });
    const catalog = loadCatalog(home);
    const list = KINDS[item.kind].list;
    catalog[list] = catalog[list].filter((s) => s.folder !== item.folder);
    const replaced = home === 'vault' && itemsIn('builtin').some((i) => i.name === item.name);
    if (!replaced) {
      delete catalog.overlays[item.name];
      for (const other of catalog.skills) if (other.related) other.related = other.related.filter((n) => n !== item.name);
    }
    saveCatalog(home, catalog);
    const sources = loadSources(home);
    if (sources[item.name]) { delete sources[item.name]; saveSources(home, sources); }
    writeArchitecture(home);
    say(`Deleted ${item.name}.${replaced ? ' The built-in one is available again.' : ''}`);
  }
  return 0;
}

function remoteCommit(record) {
  const out = git(['ls-remote', '--', record.location, record.ref || 'HEAD']);
  const lines = out.split('\n');
  // For an annotated tag the "^{}" line holds the commit.
  return (lines.find((l) => l.endsWith('^{}')) || lines[0] || '').split('\t')[0] || null;
}

export async function upstreamCommand(args, flags) {
  const [action = 'check', ...names] = args;
  if (!['check', 'update'].includes(action.toLowerCase())) fail('Use "voidspell upstream check" or "voidspell upstream update".');
  const home = homeFor(flags);
  const sources = loadSources(home);
  const chosen = names.length ? names.map((n) => n.toLowerCase()) : Object.keys(sources);
  if (!chosen.length) { say('No fetched skills are recorded.'); return 0; }
  for (const name of chosen) {
    const record = sources[name];
    if (!record) { say(`${name}: no recorded source`); continue; }
    try {
      if (action.toLowerCase() === 'check' && record.type === 'git') {
        say(`${name}: ${remoteCommit(record) === record.commit ? 'up to date' : 'newer version available'}`);
        continue;
      }
      await refresh(home, name, record, sources, action.toLowerCase(), flags);
    } catch (error) {
      say(`${name}: ${error.message}`);
      process.exitCode = 1;
    }
  }
  return process.exitCode || 0;
}

const CHANGE_LIMIT = 40;

/** Prints the lines an update would add and remove, so they are read before it is accepted. */
function showChanges(current, incoming, files) {
  const textOf = (dir, file) => {
    const full = path.join(dir, file);
    if (!fs.existsSync(full) || fs.statSync(full).size > 512 * 1024) return '';
    const text = fs.readFileSync(full, 'utf8').replace(/\r\n/g, '\n');
    return text.includes('\0') ? '' : text;
  };
  const lines = files.flatMap((file) => {
    const changes = changedLines(textOf(current, file), textOf(incoming, file));
    return changes.length ? [`  ${clean(file)}`, ...changes.map((c) => `    ${c}`)] : [];
  });
  lines.slice(0, CHANGE_LIMIT).forEach((line) => say(line));
  if (lines.length > CHANGE_LIMIT) say(`  … ${lines.length - CHANGE_LIMIT} more changed lines`);
}

async function refresh(home, name, record, sources, action, flags) {
  const staged = await download(record);
  try {
    const dir = path.join(staged.root, record.path || '.');
    const candidate = discover(staged.root, record.path).find((c) => path.resolve(c.dir) === path.resolve(dir));
    if (!candidate) fail('The skill is no longer at its source path.');
    const report = inspect(candidate, name, staged.root);
    const incoming = hashTree(candidate.dir);
    const changed = [...new Set([...Object.keys(incoming), ...Object.keys(record.sourceFiles)])]
      .filter((f) => incoming[f] !== record.sourceFiles[f]).sort();
    if (!changed.length) { say(`${name}: up to date`); return; }
    if (action === 'check') { say(`${name}: newer version available`); return; }
    if (report.problems.length) fail(report.problems.join(' '));
    const destination = path.join(kindDir(home, 'skill'), record.folder);
    assertContained(rootOf(home), destination);
    const local = fs.existsSync(destination) ? hashTree(destination) : {};
    const edited = [...new Set([...Object.keys(local), ...Object.keys(record.files)])].filter((f) => local[f] !== record.files[f]);
    review(candidate, report);
    say(`  Changed:     ${clean(changed.join(', '))}`);
    showChanges(destination, candidate.dir, changed);
    const known = new Set((fs.existsSync(destination) ? scanSkill(destination, listFiles(destination)).findings : [])
      .filter(isHigh).map((f) => `${f.file} ${f.text}`));
    const added = report.findings.filter((f) => isHigh(f) && !known.has(`${f.file} ${f.text}`));
    if (added.length && flags.yes && !flags.force) {
      say(`${name}: skipped, this update adds high risk findings. Run it without --yes to review, or add --force.`);
      process.exitCode = 1;
      return;
    }
    if (edited.length && !flags.force) {
      say(`${name}: skipped, you edited ${clean(edited.join(', '))}. Use --force to overwrite.`);
      process.exitCode = 1;
      return;
    }
    if (flags['dry-run'] || !(await confirm(`Update "${name}"?`, flags))) return;
    replaceFolder(home, candidate.dir, destination, report.files, name);
    sources[name] = {
      ...record, commit: staged.commit, sourceFiles: incoming, files: hashTree(destination), fetchedAt: new Date().toISOString(),
    };
    saveSources(home, sources);
    writeArchitecture(home);
    say(`${name}: updated`);
  } finally {
    staged.cleanup();
  }
}
