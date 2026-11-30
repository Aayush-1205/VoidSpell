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
        found.set(name, { ...validatePreset(JSON.parse(readText(path.join(dir, file))), name), home });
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
    say(`Not run. These install third-party packages. To run them: voidspell preset apply ${preset.name} --setup`);
    return code;
  }
  if (!(await confirm('Run these commands? They download and may execute third-party code.', flags))) return code;
  return runSetup(commands, process.cwd()) || code;
}

function write(name, data, flags) {
  const home = homeFor(flags);
  if (!isSafeName(name)) fail(`"${name}" is not a usable preset name.`);
  const preset = validatePreset(data, name);
  const file = path.join(folderOf(home), `${name}.json`);
  assertContained(rootOf(home), file);
  if (fs.existsSync(file) && !flags.replace) fail(`Preset "${name}" exists. Pass --replace to overwrite it.`);
  const setup = Object.fromEntries(Object.entries(preset.setup).filter(([, v]) => v.length));
  writeJson(file, {
    name, title: preset.title, skills: preset.skills, ...(preset.docs.length ? { docs: preset.docs } : {}),
    ...(Object.keys(setup).length ? { setup } : {}),
  });
  say(`Saved preset "${name}" to ${file}`);
  return 0;
}

const split = (items) => ({
  skills: items.filter((i) => i.kind === 'skill').map((i) => i.name),
  docs: items.filter((i) => i.kind === 'doc').map((i) => i.name),
});

export async function presetCommand(args, flags, report) {
  const [action = 'list', name] = args;
  const verb = action.toLowerCase();
  if (verb === 'list') {
    const { presets, problems } = loadPresets();
    if (flags.json) { say(JSON.stringify(presets, null, 2)); return 0; }
    for (const p of presets) say(`  ${p.name.padEnd(24)}${p.title}${p.home === 'vault' ? '  (mine)' : ''}`);
    if (!presets.length) say('No presets yet. Make one with: voidspell preset create <name> --items a,b');
    problems.forEach((p) => say(`  problem: ${p}`));
    return problems.length ? 1 : 0;
  }
  if (!['show', 'apply', 'create', 'save', 'delete'].includes(verb)) fail('Use: voidspell preset list | show | apply | create | save | delete');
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
  if (verb === 'delete') {
    const home = homeFor(flags);
    const file = path.join(folderOf(home), `${chosenName}.json`);
    if (!isSafeName(chosenName) || !fs.existsSync(file)) fail(`No preset "${chosenName}" ${home === 'vault' ? 'in your vault' : 'in the library'}.`);
    if (!(await confirm(`Delete preset "${chosenName}"?`, flags))) return 1;
    fs.rmSync(file);
    say(`Deleted preset "${chosenName}".`);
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
