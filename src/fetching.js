/** One fetch from the fetch screen: download, look, then save what was chosen. */
import fs from 'node:fs';
import path from 'node:path';
import { addCategory, findCategory, itemsIn, library, requireItem } from './catalog.js';
import { copy } from './copy.js';
import { choose, discover, inspect, parseSource, placeFileLink, prepareSource } from './fetch.js';
import { readAs } from './link.js';
import { referencedFiles } from './github.js';
import { resolveTarget } from './install.js';
import { knownAs, savedSkills } from './known.js';
import { begin, breathe, finish, retitle } from './progress.js';
import {
  categoriesFor, describeEntry, download, fetchedEntry, homeFor, installHere, saveEntry, saveFetched, updateItem,
} from './library.js';
import { addToPreset, createPreset, loadPresets } from './presets.js';
import { suggestCategory } from './suggest.js';
import { fail, isSafeName, listFiles, readText } from './util.js';

const READ_LIMIT = 200 * 1024;
const idOf = (candidate) => candidate.relative || '.';
const header = (candidate) => readText(path.join(candidate.dir, 'SKILL.md'));

/** "SKILL.md, 2 reference files, 1 license file" */
function contents(files) {
  const groups = [
    ['license file', (f) => /(^|\/)(licen[cs]e|copying)[^/]*$/i.test(f)],
    ['script', (f) => /\.(py|sh|bash|ps1|js|mjs|cjs|ts|rb|exe|bat|cmd)$/i.test(f) || /(^|\/)scripts\//.test(f)],
    ['reference file', (f) => /(^|\/)references?\//i.test(f)],
    ['other file', () => true],
  ];
  const rest = files.filter((f) => f !== 'SKILL.md');
  const found = new Map();
  for (const file of rest) {
    const [label] = groups.find(([, test]) => test(file));
    found.set(label, (found.get(label) || 0) + 1);
  }
  return ['SKILL.md', ...groups.filter(([label]) => found.has(label))
    .map(([label]) => `${found.get(label)} ${label}${found.get(label) === 1 ? '' : 's'}`)].join(', ');
}

/** Names of other skills in the source that this one's text mentions. */
function mentions(candidate, others) {
  const text = header(candidate);
  return others.filter((other) => other.dir !== candidate.dir && isSafeName(other.name)
    && new RegExp(`(^|[^\\w-])${other.name}($|[^\\w-])`, 'i').test(text)).map((other) => other.name);
}

/** The repository or folder a source is, in a few words. */
function labelOf(source) {
  if (source.type === 'github-file') return `${source.owner}/${source.repo}`;
  if (source.type === 'local') return path.basename(source.location);
  return source.location.replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '');
}

export async function openSource(input, flags = {}) {
  let original = parseSource(input);
  if (original.type === 'git') original = prepareSource(original, flags).source;
  const rewritten = readAs(input);
  let source = flags.folder && original.type === 'github-file' ? original.folder : original;
  begin(`Downloading ${labelOf(source)}`, 'Downloaded');
  let staged = await download(source);
  finish();
  let note = rewritten ? `Reading as ${rewritten.to}` : '';
  let expanded = false;

  /** Replaces the download, keeping the old one if the new one fails. */
  async function change(next) {
    begin(`Downloading ${labelOf(next)}`, 'Downloaded');
    const fresh = await download(next);
    finish();
    staged.cleanup();
    staged = fresh;
    source = next;
  }

  // A SKILL.md that names other files is incomplete on its own, so take its folder.
  if (source.type === 'github-file' && source.folder.subpath && referencedFiles(staged.text).length) {
    try {
      await change(source.folder);
    } catch (error) {
      note = `Only SKILL.md could be downloaded: ${error.message.split('\n')[0]}`;
    }
  }

  if (source.viaFile) {
    // The screen that follows is where the person decides, so the whole skill is shown rather than guessed at.
    const placed = placeFileLink(staged.root, source);
    source = placed.source;
    original = placed.source;
    note = placed.message;
  }

  let candidates;
  let picked;
  function look() {
    candidates = discover(staged.root, expanded ? '' : source.subpath);
    const wanted = [...source.skills, ...(flags.skill ? flags.skill.split(',') : [])];
    const chosen = choose(candidates, expanded ? [] : wanted, flags.all);
    picked = chosen ? chosen.map(idOf) : null;
  }
  const reports = new Map();
  const reportOf = (candidate) => {
    const key = `${staged.root}\n${candidate.dir}`;
    if (!reports.has(key)) reports.set(key, inspect(candidate, flags.as, staged.root));
    return reports.get(key);
  };
  /** Checks the skills about to be shown, one at a time, so the screen can say which. */
  async function check() {
    begin('Checking', `Checked ${candidates.length === 1 ? '1 skill' : `${candidates.length} skills`}`);
    for (const [index, candidate] of candidates.entries()) {
      retitle(`Checking ${index + 1} of ${candidates.length}: ${candidate.name || candidate.folder}`);
      await breathe();
      reportOf(candidate);
    }
    finish();
  }

  try {
    look();
    await check();
  } catch (error) {
    staged.cleanup();
    throw error;
  }

  let target = null;
  try {
    target = resolveTarget(flags);
  } catch (error) {
    // Run from inside a library folder, there is no project to add to.
    if (!/inside a VoidSpell library/.test(error.message)) throw error;
  }
  const home = () => homeFor(flags);

  /** What a name would collide with in the library it is saved to. */
  function taken() {
    const names = {};
    const own = itemsIn(home());
    const shipped = home() === 'vault' ? itemsIn('builtin') : [];
    for (const [list, kind] of [[shipped, 'builtin'], [own, 'yours']]) {
      for (const item of list) {
        const value = kind === 'yours' && item.kind === 'doc' ? 'doc' : kind;
        names[item.name] = value;
        names[item.folder] = value;
      }
    }
    return names;
  }

  function describe(candidate, all, saved) {
    const report = reportOf(candidate);
    const missing = source.type === 'github-file'
      ? referencedFiles(header(candidate)).filter((file) => !fs.existsSync(path.join(candidate.dir, file))) : [];
    return {
      id: idOf(candidate), name: report.name || candidate.folder, description: candidate.description,
      includes: contents(report.files), license: report.license, scripts: report.scripts, hosts: report.hosts,
      findings: report.findings, permissions: report.permissions, known: knownAs(saved, candidate, source),
      // A name that cannot be used is solved on screen by choosing another.
      problems: report.problems.filter((p) => !p.includes('not a usable name')), missing, mentions: mentions(candidate, all),
    };
  }

  function data() {
    // A cloned source shows every skill it holds, without another download.
    const all = source.type === 'github-file' ? candidates : discover(staged.root);
    const saved = savedSkills(home());
    const skills = candidates.map((candidate) => describe(candidate, all, saved));
    return {
      label: labelOf(original), skills, picked, note,
      destination: flags.here ? 'project' : flags.both ? 'both' : 'library', builtin: Boolean(flags.builtin), project: Boolean(target),
      canSwitch: original.type === 'github-file' && !expanded, fileOnly: source.type === 'github-file',
      canExpand: !expanded && original.type !== 'local' && (source.type === 'github-file' || all.length > candidates.length),
      others: source.type === 'github-file' ? 0 : all.length - candidates.length,
      taken: taken(), indexed: !flags['no-index'],
      categories: library().categories.map(({ id, title }) => ({ id, title })),
      collections: loadPresets().presets.map(({ name, home: place }) => ({ name, home: place })),
      suggested: Object.fromEntries(candidates.map((candidate, index) => {
        const found = suggestCategory({ name: skills[index].name, useWhen: candidate.useWhen, description: candidate.description }, library().categories);
        return [skills[index].id, found?.confident ? found.category.id : null];
      })),
    };
  }

  const find = (id) => candidates.find((c) => idOf(c) === id) || fail(`"${id}" is no longer in the download.`);

  return {
    data,
    async switchMode() {
      await change(source.type === 'github-file' ? original.folder : original);
      note = '';
      look();
      await check();
      return data();
    },
    async expand() {
      const before = candidates.filter((c) => picked?.includes(idOf(c))).map((c) => c.name);
      if (source.type === 'github-file') await change(original.folder);
      expanded = true;
      look();
      await check();
      // The skills already chosen stay chosen in the full list.
      const kept = candidates.filter((c) => before.includes(c.name)).map(idOf);
      return { ...data(), picked: kept.length ? kept : null };
    },
    files(id) {
      const { dir } = find(id);
      const files = listFiles(dir).sort((a, b) => Number(b === 'SKILL.md') - Number(a === 'SKILL.md'));
      return files.map((name) => {
        const file = path.join(dir, name);
        const { size } = fs.statSync(file);
        const text = size > READ_LIMIT ? null : fs.readFileSync(file, 'utf8');
        const lines = text === null ? ['Too large to show here.']
          : text.includes('\0') ? ['This is not a text file.'] : text.replace(/\r\n/g, '\n').split('\n');
        return { name, lines };
      });
    },
    /** Saves the chosen skills. Everything is checked first, so a choice is never half saved. */
    async save({ destination, ids, resolved = {}, plan: wanted = null }) {
      const library_ = destination !== 'project';
      if (destination === 'both' && !target) fail('There is no project here to add to.');
      const saved_ = library_ ? savedSkills(home()) : [];
      const plan = ids.map((id) => {
        const candidate = find(id);
        const answer = resolved[id] || {};
        const report = inspect(candidate, answer.as || flags.as, staged.root);
        if (report.problems.length) fail(`${report.name || candidate.folder}: ${report.problems.join(' ')}`);
        if (!library_) return { candidate, report };
        const found = knownAs(saved_, candidate, source);
        // Saved already: kept as it is, unless another name was typed.
        if (found?.state === 'same' && !answer.as && !answer.replace) return { candidate, report: { ...report, name: found.name }, already: true };
        const replace = answer.replace || flags.replace;
        const existing = itemsIn(home()).find((i) => i.name === report.name || i.folder === report.name) || null;
        if (existing?.kind === 'doc') fail(`"${report.name}" is a doc. Choose another name.`);
        if (taken()[report.name] && !replace) fail(`"${report.name}" already exists.`);
        return { candidate, report, existing };
      });
      if (new Set(plan.map((p) => p.report.name)).size !== plan.length) fail('Two of these skills have the same name.');
      const indexed = library_ && !flags['no-index'];
      // A category is made before anything is saved, so a skill never points at a missing one.
      const categoryId = indexed && wanted?.category
        ? (wanted.category.create ? addCategory(home(), wanted.category.create) : wanted.category.id) : null;
      const saved = [];
      for (const { candidate, report, existing, already } of plan) {
        const { name } = report;
        if (already) {
          saved.push({ name, status: 'already' });
          continue;
        }
        if (destination === 'project') {
          if (!target) fail('There is no project here to add to.');
          const { result } = installHere(target, candidate, report, source, staged, { force: flags.force });
          saved.push({ name, status: result.action });
          continue;
        }
        const { folder } = saveFetched(home(), candidate, report, source, staged, existing);
        if (!flags['no-index']) {
          const categories = categoriesFor(home());
          const entry = await describeEntry(
            fetchedEntry(candidate, name, folder, existing, categories), categories, { ...flags, yes: true },
          );
          saveEntry(home(), 'skill', categoryId ? { ...entry, category: categoryId } : entry);
        }
        saved.push({ name, status: 'saved' });
      }
      if (indexed && wanted?.collection && saved.length) {
        const names = saved.map((s) => s.name);
        if (wanted.collection.create) createPreset(wanted.collection.create, names);
        else addToPreset(wanted.collection.name, names);
      }
      return saved;
    },
    addToProject(names) {
      if (!target) fail('There is no project here to add to.');
      return copy(target, { names }).rows;
    },
    setCategory(names, category) {
      const { categories, items } = library();
      const found = findCategory(categories, category);
      for (const name of names) updateItem(requireItem(items, name), { category: found.id }, { builtin: flags.builtin });
      return found.title;
    },
    close: () => staged.cleanup(),
  };
}
