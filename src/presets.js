/** Presets: named sets of skills and docs, with optional, confirmed project setup. */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { findItem, library, rootOf } from './catalog.js';
import { install, loadLock, resolveTarget } from './install.js';
import { homeFor, listOf } from './library.js';
import { ask, assertContained, clean, confirm, fail, interactive, isSafeName, readText, writeJson } from './util.js';

const say = (text = '') => process.stdout.write(`${text}\n`);

// Only these characters ever reach a command line, so a preset cannot add commands.
const PACKAGE = /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*(@(latest|[0-9][0-9A-Za-z.-]*))?$/;
const folderOf = (home) => path.join(rootOf(home), 'presets');

/** Returns the preset in a normal form, or throws with the reason it is not allowed. */
export function validatePreset(data, name) {
  const bad = (reason) => fail(`Preset "${name}": ${reason}`);
  if (!data || typeof data !== 'object' || Array.isArray(data)) bad('not an object.');
  const unknown = Object.keys(data).filter((k) => !['name', 'title', 'skills', 'docs', 'setup'].includes(k));
  if (unknown.length) bad(`unknown field ${unknown.join(', ')}.`);
  const strings = (value, label, pattern) => {
    if (value === undefined) return [];
    if (!Array.isArray(value) || !value.every((v) => typeof v === 'string' && pattern(v))) bad(`${label} has a value that is not allowed.`);
    return value;
  };
  const setup = data.setup ?? {};
  const extra = Object.keys(setup).filter((k) => !['npm', 'shadcn'].includes(k));
  if (extra.length) bad(`setup may only list "npm" packages and "shadcn" components, not ${extra.join(', ')}.`);
  const skills = strings(data.skills, 'skills', isSafeName);
  const docs = strings(data.docs, 'docs', isSafeName);
  if (!skills.length && !docs.length) bad('it lists no skills or docs.');
  return {
    name, title: clean(typeof data.title === 'string' ? data.title : name), skills, docs,
    setup: {
      npm: strings(setup.npm, 'setup.npm', (v) => PACKAGE.test(v)),
      shadcn: strings(setup.shadcn, 'setup.shadcn', isSafeName),
    },
  };
}

/** All presets; a vault preset replaces a built-in one of the same name. */
export function loadPresets() {
  const found = new Map();
  const problems = [];
  for (const home of ['builtin', 'vault']) {
    const dir = folderOf(home);
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
      const name = file.slice(0, -5);
      try {
        if (!isSafeName(name)) fail(`Preset file "${file}" needs a lowercase-with-hyphens name.`);
        const preset = { ...validatePreset(JSON.parse(readText(path.join(dir, file))), name), home };
        // A vault preset that stands in for a built-in one gives it back when deleted.
        if (found.has(name)) preset.replaces = true;
        found.set(name, preset);
      } catch (error) {
        problems.push(error.message.startsWith('Preset') ? error.message : `Preset "${name}": ${error.message}`);
      }
    }
  }
  return { presets: [...found.values()], problems };
}

export function packageManager(cwd) {
  const locks = [['pnpm', 'pnpm-lock.yaml'], ['yarn', 'yarn.lock'], ['bun', 'bun.lock'], ['bun', 'bun.lockb']];
  return locks.find(([, file]) => fs.existsSync(path.join(cwd, file)))?.[0] || 'npm';
}

/** The exact command lines setup would run in this project. */
export function setupCommands(preset, cwd) {
  const manager = packageManager(cwd);
  const commands = [];
  if (preset.setup.npm.length) commands.push(`${manager} ${manager === 'npm' ? 'install' : 'add'} ${preset.setup.npm.join(' ')}`);
  if (preset.setup.shadcn.length) {
    const runner = { npm: 'npx', pnpm: 'pnpm dlx', yarn: 'yarn dlx', bun: 'bunx' }[manager];
    commands.push(`${runner} shadcn@latest add ${preset.setup.shadcn.join(' ')}`);
  }
  return commands;
}

/** Preset name to the names of its skills and docs, for the `collection:` filter. */
export const collectionSets = () => new Map(loadPresets().presets.map((p) => [p.name, new Set([...p.skills, ...p.docs])]));

/** Presets with the fields the palette shows. */
export const presetRows = (cwd) => loadPresets().presets
  .map((p) => ({ ...p, items: [...p.skills, ...p.docs], commands: setupCommands(p, cwd) }));

function requirePreset(name) {
  const { presets, problems } = loadPresets();
  const found = presets.find((p) => p.name === name?.toLowerCase());
  if (found) return found;
  const broken = problems.find((p) => p.startsWith(`Preset "${name}"`));
  return fail(broken || `No preset "${name}". Presets: ${presets.map((p) => p.name).join(', ') || 'none'}`);
}

function resolveItems(preset, items) {
  const wanted = [...preset.skills.map((n) => ['skill', n]), ...preset.docs.map((n) => ['doc', n])];
  const missing = [];
  const found = wanted.map(([kind, name]) => {
    const item = findItem(items.filter((i) => i.kind === kind), name);
    if (!item) missing.push(`${kind} ${name}`);
    return item;
  });
  if (missing.length) fail(`Preset "${preset.name}" needs items you do not have: ${missing.join(', ')}. Nothing was copied.`);
  return found;
}

/** A preset's items, which must all exist, and the setup commands it would run here. */
export function presetItems(name, cwd) {
  const preset = requirePreset(name);
  return { items: resolveItems(preset, library().items), commands: setupCommands(preset, cwd) };
}

function runSetup(commands, cwd) {
  for (const command of commands) {
    say(`\n> ${command}`);
    // On Windows, never pick up a program of the same name from the project folder.
    const result = spawnSync(command, {
      cwd, shell: true, stdio: 'inherit', env: { ...process.env, NoDefaultCurrentDirectoryInExePath: '1' },
    });
    if (result.status !== 0) {
      say(`Setup stopped: "${command}" failed. The skills and docs are already copied.`);
      return 1;
    }
  }
  say('\nSetup finished.');
  return 0;
}

async function apply(name, flags, report) {
  const preset = requirePreset(name);
  const chosen = resolveItems(preset, library().items).map((skill) => ({ skill }));
  const target = resolveTarget(flags);
  const commands = setupCommands(preset, process.cwd());
  if (flags.setup && commands.length && !fs.existsSync(path.join(process.cwd(), 'package.json'))) {
    fail('Setup needs a package.json in this folder. Nothing was copied.');
  }
  say(`Preset: ${preset.title}\nTarget: ${target.skills}`);
  // Check everything first so a preset is never half applied.
  const check = install(target, chosen, { ...flags, 'dry-run': true });
  if (flags['dry-run'] || check.results.some((r) => r.action === 'edited' || r.action === 'conflict')) {
    const code = report(check.results, null, target, { ...flags, 'dry-run': true });
    say(code ? 'Nothing was copied.' : 'Dry run: nothing was written.');
    if (commands.length) say(`Setup would run:\n${commands.map((c) => `  ${c}`).join('\n')}`);
    return code;
  }
  const { results, guide } = install(target, chosen, flags);
  const code = report(results, guide, target, flags);
  if (!commands.length) return code;
  say(`\nOptional setup:\n${commands.map((c) => `  ${c}`).join('\n')}`);
  if (!flags.setup) {
    say(`Not run. These install third-party packages. To run them: voidspell collection apply ${preset.name} --setup`);
    return code;
  }
  if (!(await confirm('Run these commands? They download and may execute third-party code.', flags))) return code;
  return runSetup(commands, process.cwd()) || code;
}

/** Writes a preset to the vault (or the built-in library) and returns its file. */
function savePreset(name, data, flags) {
  const home = homeFor(flags);
  if (!isSafeName(name)) fail(`"${name}" is not a usable preset name.`);
  const preset = validatePreset(data, name);
  const file = path.join(folderOf(home), `${name}.json`);
  assertContained(rootOf(home), file);
  if (!flags.replace) {
    if (fs.existsSync(file)) fail(`Preset "${name}" exists. Pass --replace to overwrite it.`);
    if (home === 'vault' && fs.existsSync(path.join(folderOf('builtin'), `${name}.json`))) {
      fail(`"${name}" is a built-in preset. Pass --replace to use yours instead.`);
    }
  }
  const setup = Object.fromEntries(Object.entries(preset.setup).filter(([, v]) => v.length));
  writeJson(file, {
    name, title: preset.title, skills: preset.skills, ...(preset.docs.length ? { docs: preset.docs } : {}),
    ...(Object.keys(setup).length ? { setup } : {}),
  });
  return file;
}

const split = (items) => ({
  skills: items.filter((i) => i.kind === 'skill').map((i) => i.name),
  docs: items.filter((i) => i.kind === 'doc').map((i) => i.name),
});

function itemsNamed(names) {
  const all = library().items;
  return names.map((n) => findItem(all, n) || fail(`Nothing named "${n}".`));
}

/** The preset to change: yours or the built-in one; with --builtin, the library's own file. */
function presetToChange(name, flags) {
  if (!flags.builtin) return requirePreset(name);
  homeFor(flags);
  const file = path.join(folderOf('builtin'), `${name}.json`);
  if (!isSafeName(name) || !fs.existsSync(file)) fail(`No preset "${name}" in the library.`);
  return { ...validatePreset(JSON.parse(readText(file)), name), home: 'builtin' };
}

/** A new set of items, without setup steps. */
export function createPreset(name, names, flags = {}) {
  const items = itemsNamed(names);
  savePreset(name, { title: name, ...split(items) }, flags);
  return items.map((i) => i.name);
}

/** Adds items to a preset. A built-in preset is saved as your own copy. */
export function addToPreset(name, names, flags = {}) {
  const preset = presetToChange(name, flags);
  const { title, skills, docs, setup } = preset;
  const added = split(itemsNamed(names).filter((i) => !(i.kind === 'doc' ? docs : skills).includes(i.name)));
  const count = added.skills.length + added.docs.length;
  if (count) {
    savePreset(preset.name, {
      title, setup, skills: [...new Set([...skills, ...added.skills])], docs: [...new Set([...docs, ...added.docs])],
    }, { ...flags, replace: true });
  }
  return { preset: preset.name, added: count, copied: count > 0 && !flags.builtin && preset.home === 'builtin' };
}

/** Takes items out of a preset. It never empties one: the caller offers to delete it. */
export function dropFromPreset(name, names, flags = {}) {
  const preset = presetToChange(name, flags);
  const { title, setup } = preset;
  const gone = new Set(names.map((n) => n.toLowerCase()));
  const keep = (list) => list.filter((n) => !gone.has(n));
  const skills = keep(preset.skills);
  const docs = keep(preset.docs);
  const dropped = preset.skills.length + preset.docs.length - skills.length - docs.length;
  const result = { preset: preset.name, dropped, empties: dropped > 0 && !skills.length && !docs.length, copied: false };
  if (dropped && !result.empties) {
    savePreset(preset.name, { title, setup, skills, docs }, { ...flags, replace: true });
    result.copied = !flags.builtin && preset.home === 'builtin';
  }
  return result;
}

/** Deletes a preset of yours. Says whether a built-in one of that name remains. */
export function deletePreset(name, flags = {}) {
  const home = homeFor(flags);
  const file = path.join(folderOf(home), `${name}.json`);
  if (!isSafeName(name) || !fs.existsSync(file)) {
    fail(`No preset "${name}" ${home === 'vault' ? 'of yours to delete' : 'in the library'}.`);
  }
  assertContained(rootOf(home), file);
  fs.rmSync(file);
  return { restored: home === 'vault' && fs.existsSync(path.join(folderOf('builtin'), `${name}.json`)) };
}

function write(name, data, flags) {
  const file = savePreset(name, data, flags);
  say(`Saved preset "${name}" to ${file}`);
  return 0;
}

export async function presetCommand(args, flags, report) {
  const [action = 'list', name, ...rest] = args;
  const verb = action.toLowerCase();
  if (verb === 'list') {
    const { presets, problems } = loadPresets();
    if (flags.json) { say(JSON.stringify(presets, null, 2)); return 0; }
    for (const p of presets) say(`  ${p.name.padEnd(24)}${p.title}${p.home === 'vault' ? '  (mine)' : ''}`);
    if (!presets.length) say('No presets yet. Make one with: voidspell collection new <name> --items a,b');
    problems.forEach((p) => say(`  problem: ${p}`));
    return problems.length ? 1 : 0;
  }
  if (!['show', 'apply', 'create', 'save', 'add', 'drop', 'delete'].includes(verb)) {
    fail('Use: voidspell collection list | show | new | apply | add | drop | delete');
  }
  const chosenName = name || (interactive() ? await ask('Preset name: ') : '') || fail('Name the preset.');
  if (verb === 'show') {
    const preset = requirePreset(chosenName);
    if (flags.json) { say(JSON.stringify(preset, null, 2)); return 0; }
    say(`${preset.name}: ${preset.title}`);
    if (preset.skills.length) say(`  Skills: ${preset.skills.join(', ')}`);
    if (preset.docs.length) say(`  Docs:   ${preset.docs.join(', ')}`);
    const commands = setupCommands(preset, process.cwd());
    if (commands.length) say(`  Optional setup here:\n${commands.map((c) => `    ${c}`).join('\n')}`);
    return 0;
  }
  if (verb === 'apply') return apply(chosenName, flags, report);
  const COPIED = 'It was built in, so your own copy was saved and is used from now on.';
  const deleted = (preset, { restored }) => say(`Deleted preset "${preset}".${restored ? ' The built-in one is available again.' : ''}`);
  if (verb === 'add' || verb === 'drop') {
    const names = rest.flatMap(listOf);
    if (!names.length) fail(`Name the items: voidspell collection ${verb} ${chosenName} <item...>`);
    const result = (verb === 'add' ? addToPreset : dropFromPreset)(chosenName, names, flags);
    const { preset } = result;
    if (result.empties) {
      if (!(await confirm(`That removes every item. Delete preset "${preset}"?`, flags))) return 1;
      deleted(preset, deletePreset(preset, flags));
      return 0;
    }
    if (verb === 'add') say(result.added ? `Added ${result.added} to preset "${preset}".` : `Preset "${preset}" already has these.`);
    else if (result.dropped) say(`Removed ${result.dropped} from preset "${preset}".`);
    else {
      say(`Preset "${preset}" does not have these.`);
      return 1;
    }
    if (result.copied) say(COPIED);
    return 0;
  }
  if (verb === 'delete') {
    const home = homeFor(flags);
    const file = path.join(folderOf(home), `${chosenName}.json`);
    if (!isSafeName(chosenName) || !fs.existsSync(file)) fail(`No preset "${chosenName}" ${home === 'vault' ? 'in your vault' : 'in the library'}.`);
    if (!(await confirm(`Delete preset "${chosenName}"?`, flags))) return 1;
    deleted(chosenName, deletePreset(chosenName, flags));
    return 0;
  }
  const setup = { npm: listOf(flags.npm), shadcn: listOf(flags.shadcn) };
  let items;
  if (verb === 'create') {
    const names = listOf(flags.items || (interactive() ? await ask('Skills and docs, comma separated: ') : ''));
    if (!names.length) fail('Pass --items <name,name>.');
    const all = library().items;
    items = names.map((n) => findItem(all, n) || fail(`Nothing named "${n}".`));
  } else {
    const installed = Object.keys(loadLock(resolveTarget(flags)).skills);
    const all = library().items;
    items = installed.map((n) => all.find((i) => i.name === n)).filter(Boolean);
    const skipped = installed.filter((n) => !items.some((i) => i.name === n));
    if (skipped.length) say(`Left out (not in your library; use "voidspell save" first): ${skipped.join(', ')}`);
    if (!items.length) fail('This project has nothing from your library.');
  }
  return write(chosenName, { title: flags.title || chosenName, ...split(items), setup }, flags);
}
