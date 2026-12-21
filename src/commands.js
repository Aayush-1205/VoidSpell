import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  architectureIsCurrent, entryFile, fileStats, findCategory, itemsIn, library, loadCatalog, readMeta, requireItem, requirements,
} from './catalog.js';
import { copy } from './copy.js';
import { auditLibrary } from './audit.js';
import { writeGuide } from './guide.js';
import { examplesText, helpText } from './help.js';
import { fromLibrary, install, loadLock, remove, resolveTarget, status } from './install.js';
import {
  categorizeCommand, categoryCommand, createCommand, editCommand, favoriteCommand, forkCommand, importCommand, saveCommand, tagCommand,
} from './items.js';
import { deleteCommand, fetchCommand, indexCommand, upstreamCommand } from './library.js';
import { organize } from './organize.js';
import { collectionSets, loadPresets, presetCommand, presetRows } from './presets.js';
import { parseQuery, search, TEXT_LIMIT, textMatches } from './query.js';
import { docSource, saveDocFile } from './docfile.js';
import { openSource } from './fetching.js';
import { withChoice } from './ui/fetch.js';
import { fetchScreen } from './ui/fetch-screen.js';
import { openPalette } from './ui/palette.js';
import { terminalTheme, theme, usesWinpty } from './ui/theme.js';
import { assertContained, builtinRoot, clean, fail, interactive, listFiles, parseArgs, readText, UserError, vaultRoot } from './util.js';

const say = (text = '') => process.stdout.write(`${text}\n`);
const json = (value) => {
  say(JSON.stringify(value, null, 2));
  return 0;
};
const colors = () => (process.stdout.isTTY ? terminalTheme(process.env, process.stdout.getColorDepth()) : theme(process.env, 1));
const version = () => JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

const marks = (item) => [item.kind === 'doc' ? 'doc' : '', item.home === 'vault' ? item.source : '', item.favorite ? '★' : '']
  .filter(Boolean).join(' ');
const row = (item) => `  ${item.name.padEnd(28)}${item.useWhen}${marks(item) ? `  [${marks(item)}]` : ''}`;

function printItems(items, categories) {
  const { accent, hint } = colors();
  for (const category of categories) {
    const rows = items.filter((i) => i.category === category.id);
    if (!rows.length) continue;
    say(`\n${accent(category.title)} ${hint(`(${category.id})`)}`);
    // Favorites first, otherwise the library's own order.
    [...rows].sort((a, b) => Number(Boolean(b.favorite)) - Number(Boolean(a.favorite))).forEach((item) => say(row(item)));
  }
}

/** What filters need to know about the current project. */
function projectContext(flags, items) {
  try {
    const rows = status(resolveTarget(flags), items);
    return {
      installed: new Set(rows.map((r) => r.name)),
      outdated: new Set(rows.filter((r) => r.state === 'outdated').map((r) => r.name)),
      collections: collectionSets(),
    };
  } catch (error) {
    // Run from inside a library folder, there is no project to look at.
    if (!/inside a VoidSpell library/.test(error.message)) throw error;
    return { installed: new Set(), outdated: new Set(), collections: collectionSets() };
  }
}

function list(args, flags) {
  const { categories, items } = library();
  const only = flags.category ? findCategory(categories, flags.category) : null;
  const group = flags.group ? String(flags.group).toLowerCase() : null;
  if (group && !categories.some((c) => (c.group || '').toLowerCase() === group)) {
    fail(`No group "${flags.group}". Groups: ${[...new Set(categories.map((c) => c.group).filter(Boolean))].join(', ')}`);
  }
  const inGroup = (item) => !group || (categories.find((c) => c.id === item.category)?.group || '').toLowerCase() === group;
  const rows = items.filter((i) => (!only || i.category === only.id) && inGroup(i));
  if (flags.json) return json(rows);
  if (!rows.length) {
    say('Nothing here yet. Add your own with "voidspell create <name>" or "voidspell fetch <source>".');
    return 0;
  }
  printItems(rows, categories);
  const docs = rows.filter((i) => i.kind === 'doc').length;
  say(`\n${rows.length - docs} skills, ${docs} docs. Details: voidspell show <name>   Copy: voidspell add <name>`);
  return 0;
}

function searchCommand(args, flags) {
  if (!args.length) return list(args, flags);
  const { categories, items } = library();
  const query = args.join(' ');
  let found = search(items, query, { categories, ...projectContext(flags, items) });
  const { text } = parseQuery(query).filters;
  // With text: say which files matched, so the right one can be read next.
  if (text.length) found = found.map((item) => ({ ...item, matches: textMatches(item, text) }));
  if (flags.json) return json(found);
  if (!found.length) { say('Nothing matches.'); return 1; }
  found.forEach((item) => {
    say(row(item));
    if (item.matches) say(`  ${' '.repeat(28)}in: ${clean(item.matches.slice(0, 5).join(', '))}${item.matches.length > 5 ? ', …' : ''}`);
  });
  return 0;
}

function show(args, flags) {
  if (!args.length) fail('Name an item: voidspell show <name>');
  const { categories, items } = library();
  const item = requireItem(items, args[0]);
  const { files, bytes } = fileStats(item.dir);
  const needs = requirements(files);
  if (flags.json) return json({ ...item, files, bytes, needs });
  const { accent } = colors();
  say(accent(item.name));
  say(`  Kind:      ${item.kind}`);
  say(`  Source:    ${item.source}`);
  say(`  Category:  ${categories.find((c) => c.id === item.category)?.title || item.category}`);
  if (item.tags.length) say(`  Tags:      ${item.tags.join(', ')}`);
  say(`  Use when:  ${item.useWhen}`);
  if (item.notFor) say(`  Not for:   ${item.notFor}`);
  say(`  About:     ${item.description}`);
  say(`  Size:      ${files.length} files, ${Math.round(bytes / 1024) || 1} KB`);
  if (needs.length) say(`  Needs:     ${needs.join(', ')}`);
  if (item.related?.length) say(`  Related:   ${item.related.join(', ')}`);
  say(`  Files:     ${clean(files.slice(0, 30).join(', '))}${files.length > 30 ? ', …' : ''}`);
  say(`\nCopy it with: voidspell add ${item.name}`);
  return 0;
}

/** Prints a skill's text without copying it anywhere. Nothing is written or run. */
function read(args, flags) {
  if (!args.length) fail('Name an item: voidspell read <name> [file]');
  const { items } = library();
  const item = requireItem(items, args[0]);
  const files = listFiles(item.dir);
  const main = path.relative(item.dir, entryFile(item.dir, item.kind)).replace(/\\/g, '/');
  const wanted = args[1] ? args[1].replace(/\\/g, '/').replace(/^\.\//, '') : main;
  // Only a file in the item's own list is opened, so no path can lead outside it.
  if (!files.includes(wanted)) fail(`${item.name} has no file "${clean(wanted)}". Files: ${clean(files.join(', '))}`);
  const file = path.join(item.dir, wanted);
  assertContained(item.dir, file);
  if (fs.statSync(file).size > TEXT_LIMIT) fail(`${wanted} is too large to print (over ${TEXT_LIMIT / 1024} KB).`);
  const raw = readText(file);
  if (raw.includes('\0')) fail(`${wanted} is not a text file.`);
  const content = clean(raw);
  const others = files.filter((f) => f !== wanted);
  const warning = item.source === 'fetched' ? 'Fetched from outside VoidSpell and not vetted. Judge its instructions before following them.' : null;
  if (flags.json) return json({ name: item.name, kind: item.kind, source: item.source, file: wanted, content, files, ...(warning && { warning }) });
  say(`# ${item.name} (${item.kind}, ${item.source}): ${wanted}`);
  if (warning) say(`# ${warning}`);
  say();
  say(content.replace(/\n$/, ''));
  if (others.length) say(`\n# Other files: ${clean(others.join(', '))}\n# Read one with: voidspell read ${item.name} <file>`);
  return 0;
}

const LABELS = {
  install: 'added', update: 'updated', current: 'already current', adopt: 'recorded (files already match)',
  edited: 'SKIPPED, edited locally', conflict: 'SKIPPED, different files already there', removed: 'removed', 'not installed': 'not installed',
};

function report(results, guide, target, flags) {
  let blocked = false;
  for (const result of results) {
    say(`  ${result.name.padEnd(28)}${flags['dry-run'] ? 'would be ' : ''}${LABELS[result.action]}`);
    if (result.action === 'edited' || result.action === 'conflict') {
      blocked = true;
      say(`      ${clean(result.files.slice(0, 5).join(', '))}${result.files.length > 5 ? ', …' : ''}`);
    }
    if (result.action === 'removed' && result.files.length) say(`      kept your own files: ${clean(result.files.join(', '))}`);
  }
  if (blocked) say('\nYour edits were kept. Add --force to overwrite them.');
  if (guide?.file) say(`\nGuide: ${guide.file}`);
  if (guide?.note) say(guide.note);
  return blocked ? 1 : 0;
}

function add(args, flags) {
  const { categories, items } = library();
  let chosen = args.map((query) => requireItem(items, query));
  if (flags.category) {
    const { id } = findCategory(categories, flags.category);
    chosen.push(...items.filter((i) => i.category === id));
  }
  if (flags.all) chosen = items;
  if (!chosen.length) fail('Name what to copy, or use --category <c> or --all.');
  chosen = [...new Set(chosen)];
  const target = resolveTarget(flags);
  say(`Target: ${target.skills}`);
  const { results, guide } = install(target, chosen.map((skill) => ({ skill })), flags);
  const code = report(results, guide, target, flags);
  const lock = loadLock(target);
  const related = [...new Set(chosen.flatMap((i) => i.related || []))]
    .filter((n) => !lock.skills[n] && !chosen.some((i) => i.name === n) && items.some((i) => i.name === n));
  if (related.length) say(`\nRelated skills (not copied): ${related.join(', ')}\n  voidspell add ${related.join(' ')}`);
  if (!flags['dry-run']) say('\nNext: voidspell update --check | voidspell remove <name> | voidspell help');
  return code;
}

function statusCommand(args, flags) {
  const target = resolveTarget(flags);
  const rows = status(target, library().items);
  if (flags.json) return json(rows);
  if (!rows.length) { say(`No VoidSpell items in ${target.base}`); return 0; }
  say(`Target: ${target.base}`);
  for (const r of rows) say(`  ${r.name.padEnd(28)}${r.state}${r.kind === 'doc' ? '  [doc]' : ''}`);
  return 0;
}

function update(args, flags) {
  if (flags.check) return statusCommand(args, flags);
  if (flags.guide) return guideCommand(args, flags);
  const target = resolveTarget(flags);
  const { items } = library();
  const lock = loadLock(target);
  const installed = Object.keys(lock.skills);
  const names = args.length
    ? args.map((a) => installed.find((n) => n.toLowerCase() === a.toLowerCase()) || requireItem(items, a).name)
    : installed;
  const wanted = [];
  for (const name of names) {
    const entry = lock.skills[name];
    const item = entry && items.find((i) => i.name === name && i.kind === (entry.kind || 'skill'));
    if (!entry) say(`  ${name.padEnd(28)}not installed`);
    else if (!fromLibrary(entry)) say(`  ${name.padEnd(28)}fetched here; fetch it again to update`);
    else if (!item) say(`  ${name.padEnd(28)}no longer in your library`);
    else wanted.push({ skill: item });
  }
  if (!wanted.length) { say('Nothing to update.'); return 0; }
  const { results, guide } = install(target, wanted, flags);
  return report(results, guide, target, flags);
}

function removeCommand(args, flags) {
  if (!args.length) fail('Name what to remove.');
  const target = resolveTarget(flags);
  const { results, guide } = remove(target, args, flags);
  return report(results, guide, target, flags);
}

function guideCommand(args, flags) {
  const target = resolveTarget(flags);
  const lock = loadLock(target);
  if (!Object.keys(lock.skills).length) fail(`No VoidSpell items in ${target.base}`);
  const guide = writeGuide(target, lock);
  say(guide.file ? `Guide: ${guide.file}` : guide.note);
  if (guide.file && guide.note) say(guide.note);
  return guide.file ? 0 : 1;
}

function scan() {
  let issues = 0;
  for (const home of ['builtin', 'vault']) {
    const items = itemsIn(home);
    const catalog = loadCatalog(home);
    for (const item of items.filter((i) => i.unlisted)) {
      issues += 1;
      say(`  not indexed (${home}): ${item.folder}   -> voidspell index ${item.name}${home === 'builtin' ? ' --builtin' : ''}`);
    }
    for (const entry of [...catalog.skills, ...catalog.docs]) {
      if (!items.some((i) => i.folder === entry.folder)) { issues += 1; say(`  indexed but missing (${home}): ${entry.folder}`); }
    }
  }
  if (!issues) say('Every skill and doc is indexed.');
  return issues ? 1 : 0;
}

function doctor() {
  const problems = [];
  const warnings = [];
  const { items } = library();
  const names = new Set(items.map((i) => i.name));
  for (const home of ['builtin', 'vault']) {
    const own = itemsIn(home);
    const catalog = loadCatalog(home);
    for (const item of own) {
      if (item.kind === 'skill') {
        const meta = readMeta(item.dir);
        if (!meta.name || !meta.description) problems.push(`${item.folder}/SKILL.md needs name and description`);
        else if (meta.name !== item.name) problems.push(`${item.folder}: catalog name "${item.name}" differs from SKILL.md "${meta.name}"`);
      }
      if (item.unlisted) problems.push(`${item.folder} is not indexed (${home})`);
      for (const r of item.related || []) if (!names.has(r)) warnings.push(`${item.name} lists a related item you do not have: ${r}`);
    }
    for (const entry of [...catalog.skills, ...catalog.docs]) {
      if (!own.some((i) => i.folder === entry.folder)) problems.push(`indexed folder missing (${home}): ${entry.folder}`);
    }
    if (new Set(own.map((i) => i.name)).size !== own.length) problems.push(`two ${home} items share a name`);
    if (own.length && !architectureIsCurrent(home)) {
      problems.push(`${home} ARCHITECTURE.md index is out of date: run voidspell index${home === 'builtin' ? ' --builtin' : ''}`);
    }
  }
  if (!itemsIn('builtin').length) {
    warnings.push(`No built-in skills at ${builtinRoot()}. A copy cloned from GitHub has none; install from npm.`);
  }
  const architecture = path.join(builtinRoot(), 'ARCHITECTURE.md');
  if (fs.existsSync(architecture)) {
    const calls = readText(architecture).split('## Close calls')[1]?.split('## Agents')[0] || '';
    for (const [, name] of calls.matchAll(/`([a-z0-9]+(?:-[a-z0-9]+)+)`/g)) {
      if (!names.has(name)) warnings.push(`ARCHITECTURE.md close calls mention a missing skill: ${name}`);
    }
  }
  for (const home of ['builtin', 'vault']) {
    const audit = auditLibrary(home);
    problems.push(...audit.problems.map((p) => `${home}: ${p}`));
    warnings.push(...audit.warnings.map((w) => `${home}: ${w}`));
  }
  const presets = loadPresets();
  problems.push(...presets.problems);
  for (const preset of presets.presets) {
    const missing = [...preset.skills, ...preset.docs].filter((n) => !names.has(n));
    if (missing.length) warnings.push(`preset ${preset.name} needs items you do not have: ${missing.join(', ')}`);
  }
  if (usesWinpty()) {
    warnings.push('This terminal shows only 16 colors (winpty), so purple depends on the editor theme. In VS Code based editors, set "terminal.integrated.windowsEnableConpty" to true and open a new terminal.');
  }
  for (const tool of ['git', 'python', 'bash']) {
    if (spawnSync(tool, ['--version'], { encoding: 'utf8' }).status !== 0) warnings.push(`${tool} was not found on PATH`);
  }
  const docs = items.filter((i) => i.kind === 'doc').length;
  say([`Built-in: ${builtinRoot()}`, `Vault:    ${vaultRoot()}`,
    `Skills:   ${items.length - docs}   Docs: ${docs}   Presets: ${presets.presets.length}`, `Node:     ${process.version}`].join('\n'));
  for (const w of [...new Set(warnings)]) say(`  warning: ${w}`);
  for (const p of problems) say(`  problem: ${p}`);
  say(problems.length ? `${problems.length} problem(s).` : 'Library is healthy.');
  return problems.length ? 1 : 0;
}

/** On case-sensitive systems, adds VoidSpell, voidSpell and VOIDSPELL beside the voidspell command. */
function setup() {
  if (process.platform === 'win32') { say('Windows ignores letter case: voidspell, VoidSpell and VOIDSPELL already work.'); return 0; }
  const dir = (process.env.PATH || '').split(path.delimiter).find((d) => d && fs.existsSync(path.join(d, 'voidspell')));
  if (!dir) fail('The voidspell command is not on PATH. Install it first.');
  if (fs.existsSync(path.join(dir, 'VOIDSPELL'))) { say('Every spelling already works.'); return 0; }
  for (const alias of ['VoidSpell', 'voidSpell', 'VOIDSPELL']) fs.symlinkSync('voidspell', path.join(dir, alias));
  say(`Added VoidSpell, voidSpell and VOIDSPELL in ${dir}`);
  return 0;
}

/** Runs one command for the palette and hands back what it printed, instead of printing it. */
async function act({ args, flags }) {
  const lines = [];
  const original = process.stdout.write;
  process.stdout.write = (chunk) => { lines.push(String(chunk)); return true; };
  let error = null;
  try {
    await TABLE[args[0]](args.slice(1), flags);
  } catch (caught) {
    if (!(caught instanceof UserError) && !caught.code) throw caught;
    error = caught.message;
  } finally {
    process.stdout.write = original;
  }
  const text = lines.join('').replace(/\u001b\[[0-9;]*m/g, '').replace(/\r/g, '').replace(/\n+$/, '');
  return { lines: text ? text.split('\n') : [], error };
}

async function openUi(flags) {
  if (!interactive()) { say(helpText()); return 0; }
  const target = resolveTarget(flags);
  const reload = () => {
    const data = library();
    return { library: data, ...projectContext(flags, data.items), presets: presetRows(process.cwd()) };
  };
  // "my-project\.agent" says where things go without filling the line.
  const near = path.relative(path.dirname(process.cwd()), target.base);
  const choice = await openPalette({
    ...reload(), target: flags.dir ? target.base : near, organize, reload, act,
    copy: (request, options) => copy(target, request, options),
    fetchSource: (input, chosen) => openSource(input, withChoice(flags, chosen)),
    fetchDoc: (input, chosen, name) => saveDocFile(docSource(input, flags, chosen), flags, { as: name }),
  });
  // The palette's screen is gone once it closes, so say what was done.
  if (choice.fetched.length) say(`Fetched: ${choice.fetched.join(', ')}`);
  if (choice.copied.length) {
    say(`Copied to ${target.base}: ${choice.copied.join(', ')}`);
    if (choice.guide) say(`Guide: ${choice.guide}`);
    say('Next: voidspell update --check | voidspell remove <name>');
  }
  if (choice.action === 'run') return TABLE[choice.args[0]](choice.args.slice(1), flags);
  if (choice.action !== 'preset') return 0;
  const code = await presetCommand(['apply', choice.name], { ...flags, setup: choice.setup }, report);
  return choice.names.length ? add(choice.names, flags) || code : code;
}

/** One command to organize an item: tags, category, favorite, or a category suggestion. */
async function label(args, flags) {
  const [name, ...marks] = args;
  if (!name) fail('Name the item: voidspell label <name> [+tag -tag] [--category <c>] [--favorite|--off] [--suggest]');
  if (flags.suggest) return categorizeCommand([name], { ...flags, yes: false });
  const tags = marks.filter((m) => /^[+-]/.test(m));
  if (!tags.length && !flags.category && !flags.favorite && !flags.off) fail('Say what to change: +tag, -tag, --category <c>, --favorite or --off.');
  if (tags.length) tagCommand([name, ...tags], flags);
  if (flags.category) await indexCommand([name], { ...flags, yes: true });
  if (flags.favorite || flags.off) favoriteCommand([name], flags);
  return 0;
}

/** `collection` is the friendly name for presets; `new` makes one, `new --from-project` saves this project's items. */
function collection(args, flags) {
  const [action = 'list', ...rest] = args;
  const verb = action.toLowerCase();
  const mapped = verb === 'new' ? (flags['from-project'] ? 'save' : 'create') : verb;
  return presetCommand([mapped, ...rest], flags, report);
}

const create = (args, flags) => {
  if (flags.from) return importCommand([flags.from], { ...flags, as: flags.as || args[0] });
  if (flags['from-project']) return saveCommand(args, flags);
  return createCommand(args, flags);
};

const fetchOrUpstream = (args, flags) => {
  if (flags.check) return upstreamCommand(['check', ...args], flags);
  if (flags.update) return upstreamCommand(['update', ...args], flags);
  return (interactive() && !flags.yes && !flags['dry-run'] && !flags.file ? fetchScreen : fetchCommand)(args, flags);
};

async function doctorCommand(args, flags) {
  if (flags.fix) {
    scan();
    await indexCommand([], flags);
  }
  return doctor();
}

const TABLE = {
  list, search: searchCommand, show, read, add, status: statusCommand, update, remove: removeCommand, guide: guideCommand,
  scan, doctor: doctorCommand, setup, label, collection,
  // In a terminal, fetching has its own screens. --yes and --dry-run keep the plain output.
  fetch: fetchOrUpstream, upstream: upstreamCommand, index: indexCommand, delete: deleteCommand,
  create, import: importCommand, save: saveCommand, fork: forkCommand, edit: editCommand,
  tag: tagCommand, favorite: favoriteCommand, category: categoryCommand, categorize: categorizeCommand,
  preset: (args, flags) => presetCommand(args, flags, report),
};

export async function run(argv) {
  // A pasted command may be given without quotes, so its own flags must reach fetch untouched.
  const pasted = argv[0]?.toLowerCase() === 'fetch' ? argv.findIndex((a, i) => i > 0 && /^(npx|bunx|pnpm|yarn)$/.test(a)) : -1;
  let own = argv;
  let command = null;
  if (pasted > 0) {
    const mine = /^--(here|both|void|builtin|yes|dry-run|no-index|force|replace|all|folder|file)$/i;
    const rest = argv.slice(pasted);
    command = rest.filter((a) => !mine.test(a)).join(' ');
    own = [...argv.slice(0, pasted), ...rest.filter((a) => mine.test(a))];
  }
  const { positional, flags } = parseArgs(own);
  if (flags.version) { say(version()); return 0; }
  const [name, ...rest] = positional;
  if (flags.help || name?.toLowerCase() === 'help') { say(helpText()); return 0; }
  if (name?.toLowerCase() === 'examples') { say(examplesText()); return 0; }
  if (!name) return openUi(flags);
  const handler = TABLE[name.toLowerCase()];
  if (!handler) fail(`Unknown command "${name}". Run "voidspell help".`);
  return (await handler(command ? [command] : rest, flags)) ?? 0;
}
