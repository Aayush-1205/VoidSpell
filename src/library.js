/** Writing to a library: fetch, upstream, index and delete. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  findCategory, itemsIn, KINDS, kindDir, library, loadCatalog, loadSources, readMeta, requireItem, requireMaintainer, rootOf,
  saveCatalog, saveSources, summarize, UNCATEGORIZED, writeArchitecture,
} from './catalog.js';
import { choose, discover, git, inspect, parseSource, stage, stageFile } from './fetch.js';
import { referencedFiles } from './github.js';
import { hashTree, install, resolveTarget } from './install.js';
import { ask, assertContained, clean, confirm, fail, frontmatter, interactive, isSafeName } from './util.js';

const say = (text = '') => process.stdout.write(`${text}\n`);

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

function review(candidate, report) {
  say(`\n${report.name}  (${report.files.length} files, ${Math.round(report.bytes / 1024) || 1} KB)`);
  say(`  Description: ${candidate.description}`);
  say(`  License:     ${clean(report.license || 'none found')}`);
  say(`  Scripts:     ${report.scripts.length ? clean(report.scripts.join(', ')) : 'none'}`);
  say(`  Web hosts:   ${report.hosts.join(', ') || 'none'}`);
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
    const answer = await ask(`${message} Type "replace", a new name, or press Enter to cancel: `);
    if (!answer) return null;
    if (answer !== 'replace') return { rename: answer };
  }
  return { existing: own || null };
}

async function chooseDestination(flags) {
  if (flags.here && (flags.void || flags.builtin)) fail('Choose either --here or --void.');
  if (flags.here) return 'here';
  if (flags.void || flags.builtin || flags.yes || !interactive()) return homeFor(flags);
  say('Where should it go?\n  1. Your VoidSpell vault (all projects can copy it)\n  2. This folder only');
  return (await ask('Choose 1 or 2 [1]: ')) === '2' ? 'here' : 'vault';
}

const download = async (source) => (source.type === 'github-file' ? stageFile(source) : stage(source));

export async function fetchCommand(args, flags) {
  let input = args.join(' ');
  if (!input && interactive()) input = await ask('Paste a source or "npx skills add" command: ');
  let source = parseSource(input);
  if (flags.folder && source.type === 'github-file') source = source.folder;
  const where = await chooseDestination(flags);
  const target = where === 'here' ? resolveTarget(flags) : null;
  say(source.type === 'local' ? `Reading ${source.location} …` : `Downloading ${source.location} …`);
  let staged = await download(source);
  try {
    if (source.type === 'github-file') {
      say(`Downloaded SKILL.md only (${staged.via}).`);
      const mentioned = referencedFiles(staged.text);
      if (mentioned.length) {
        say(`It mentions files that were not downloaded: ${clean(mentioned.join(', '))}`);
        if (interactive() && !flags.yes && /^y(es)?$/i.test(await ask('Download the whole folder instead? [y/N] '))) {
          staged.cleanup();
          source = source.folder;
          staged = await download(source);
        } else say('To include them, run the same command with --folder.');
      }
    }
    const candidates = discover(staged.root, source.subpath);
    const wanted = [...source.skills, ...(flags.skill ? flags.skill.split(',') : [])];
    let chosen = choose(candidates, wanted, flags.all);
    if (!chosen) {
      say(`\nThis source has ${candidates.length} skills:`);
      candidates.forEach((c, i) => say(`  ${i + 1}. ${c.name || c.folder} - ${summarize(c.description, 80)}`));
      if (!interactive()) fail('Name one with --skill <name>, or pass --all.');
      const answer = await ask('Numbers to fetch (for example 1,3): ');
      chosen = answer.split(/[,\s]+/).map((n) => candidates[Number(n) - 1]).filter(Boolean);
      if (!chosen.length) fail('Nothing chosen.');
    }
    if (flags.as && chosen.length > 1) fail('--as works with one skill at a time.');
    let imported = 0;
    for (const candidate of chosen) {
      const report = inspect(candidate, flags.as);
      review(candidate, report);
      if (report.problems.length) {
        report.problems.forEach((p) => say(`  Problem: ${p}`));
        process.exitCode = 1;
        continue;
      }
      if (flags['dry-run']) continue;
      const done = where === 'here'
        ? await importHere(target, candidate, report, source, staged, flags)
        : await importFetched(where, candidate, report, source, staged, flags);
      if (done) imported += 1;
    }
    say(flags['dry-run'] ? '\nDry run: nothing was written.' : `\nFetched ${imported} of ${chosen.length}.`);
  } finally {
    staged.cleanup();
  }
  return process.exitCode || 0;
}

async function importHere(target, candidate, report, source, staged, flags) {
  if (!(await confirm(`Add "${report.name}" to ${target.skills}?`, flags))) return false;
  const skill = { name: report.name, folder: report.name, kind: 'skill' };
  const origin = { source: source.location, commit: staged.commit };
  // Work on a copy so a local source folder is never modified.
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'voidspell-import-'));
  let outcome;
  try {
    const copy = path.join(temporary, report.name);
    copySkill(candidate.dir, copy, report.files, report.name);
    outcome = install(target, [{ skill, source: copy, origin }], flags);
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
  const { results, guide } = outcome;
  const [result] = results;
  if (result.action === 'edited' || result.action === 'conflict') {
    say(`Skipped ${result.name}: ${path.join(target.skills, skill.folder)} has different or edited files. Use --force to overwrite.`);
    process.exitCode = 1;
    return false;
  }
  say(`Added ${result.name} to ${target.skills}`);
  if (guide?.file) say(`Guide: ${guide.file}`);
  if (guide?.note) say(guide.note);
  return true;
}

async function importFetched(home, candidate, report, source, staged, flags) {
  const claim = await claimName(home, report.name, flags);
  if (!claim) return false;
  if (claim.rename) return importFetched(home, candidate, inspect(candidate, claim.rename), source, staged, flags);
  if (report.problems.length) fail(report.problems.join(' '));
  const { name } = report;
  const { existing } = claim;
  if (existing && existing.kind !== 'skill') fail(`"${name}" is a doc. Use --as <name>.`);
  const folder = existing?.folder || name;
  const destination = path.join(kindDir(home, 'skill'), folder);
  const dropped = existing ? Object.keys(hashTree(destination)).filter((file) => !report.files.includes(file)) : [];
  if (dropped.length) say(`  Replacing removes these files from the library copy: ${clean(dropped.join(', '))}`);
  const where = home === 'vault' ? 'your vault' : 'the built-in library';
  if (!(await confirm(`Add "${name}" to ${where}?`, flags))) return false;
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
  say(`Saved to ${destination}`);
  if (flags['no-index']) {
    say(`Not indexed. Run: voidspell index ${name}`);
    return true;
  }
  const categories = categoriesFor(home);
  const entry = await describeEntry(
    existing && !existing.unlisted
      ? { ...existing, name }
      : { name, folder, category: UNCATEGORIZED.id, useWhen: candidate.useWhen, notFor: '', related: [] },
    categories, flags,
  );
  saveEntry(home, 'skill', entry);
  say(`Indexed under "${[...categories, UNCATEGORIZED].find((c) => c.id === entry.category)?.title}".`);
  return true;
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

async function refresh(home, name, record, sources, action, flags) {
  const staged = await download(record);
  try {
    const dir = path.join(staged.root, record.path || '.');
    const candidate = discover(staged.root, record.path).find((c) => path.resolve(c.dir) === path.resolve(dir));
    if (!candidate) fail('The skill is no longer at its source path.');
    const report = inspect(candidate, name);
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
