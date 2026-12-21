/**
 * The fetch screens: choose, preview, read, save. State and drawing are pure.
 * Choices are numbers; Enter, Esc, Tab, Space and the arrows keep their usual meaning.
 */
import { docNameOf } from '../docfile.js';
import { applyRef, describeLink, parseSource, prepareSource } from '../fetch.js';
import { readAs } from '../link.js';
import { gatherFacts } from '../linkinfo.js';
import { describeKnown } from '../known.js';
import { track } from '../progress.js';
import { describeFinding, isHigh } from '../security.js';
import { isSafeName, UserError } from '../util.js';
import { clamp, count, fit, header, keyLine, roles, windowed, wrap } from './screen.js';

const BACK = ['escape', 'left', 'backspace'];

/** The screen before a download that asks whether the link was understood. `info` is what describeLink gave. */
export const linkStart = (input, source, info = {}) => ({
  step: 'link', input, saved: [], progress: [], link: { source, ...info }, text: '',
});

/**
 * The first screen for a link: the check screen when the link was rewritten, names a file, may hide a branch with "/",
 * or the owner or repository deserves a look (first time, look-alike name, fork, archived, new),
 * otherwise null (go straight to the download). Asks the remote about branches and GitHub about the repository, so it is not pure.
 */
export async function checkLink(input, flags = {}) {
  const parsed = parseSource(input);
  if (flags.yes || parsed.type !== 'git') return null;
  const rewritten = readAs(input);
  const ambiguous = parsed.split?.segments.length > 1 && !flags.ref;
  const facts = await gatherFacts(parsed.location);
  if (!rewritten && !parsed.viaFile && !ambiguous && !facts?.attention) return null;
  const prepared = prepareSource(parsed, flags);
  return linkStart(input, prepared.source, { commit: prepared.commit, checked: prepared.checked, rewritten: rewritten?.to, facts });
}

/** What to download, from the person's answers on the check screen, on top of the command's own flags. */
export const withChoice = (flags, chosen) => ({
  ...flags, ...(chosen?.ref ? { ref: chosen.ref } : {}), ...(chosen?.path !== undefined ? { path: chosen.path } : {}),
});

/** The screen's own answer to what to download: the branch and folder it ended up with. */
const choice = (page) => ({ ref: page.link.source.ref, path: page.link.pathEdited ? page.link.source.subpath ?? '' : undefined });

/** The first screen, which asks for the download. */
export const fetchStart = (input) => ({ step: 'loading', input, saved: [], progress: [], effect: { type: 'open', input } });

// Work that can take a while, so the screen shows its steps instead of standing still.
const SLOW = new Set(['open', 'switch', 'expand', 'doc']);
const FRAMES = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';

/** The steps so far: finished ones with their time, the current one with a spinner. */
function progressLines(page, width, { ok, accent, hint }, now) {
  const seconds = (ms) => `${(Math.max(0, ms) / 1000).toFixed(1)}s`;
  const steps = page.progress || [];
  if (!steps.length) return [hint(fit(`Downloading ${page.input} …`, width))];
  return steps.map((step) => {
    const mark = step.to ? ok('✔') : accent(FRAMES[Math.floor(now / 100) % FRAMES.length]);
    const time = seconds((step.to || now) - step.from);
    const text = fit(step.to ? step.done : step.doing, Math.max(1, width - time.length - 5));
    return ` ${mark} ${text.padEnd(Math.max(0, width - time.length - 4))} ${hint(time)}`;
  });
}

export function openPage(data, extra = {}) {
  const picked = data.picked || [];
  return {
    step: data.picked ? 'preview' : 'choose', data, ids: picked, ticked: picked, cursor: 0, resolved: {}, saved: [],
    destination: data.destination, allowed: false, message: '', progress: [], ...extra,
  };
}

const selected = (page) => page.data.skills.filter((skill) => page.ids.includes(skill.id));
const nameOf = (page, skill) => page.resolved[skill.id]?.as || skill.name;
const highOf = (skill) => (skill.findings || []).filter(isHigh);
const toLibrary = (destination) => destination !== 'project';
/** Already saved under this name, and not being renamed. */
const isSaved = (page, skill) => skill.known?.state === 'same' && !page.resolved[skill.id]?.as;
/** Enter alone does not save these: scripts can run later, and flagged text steers an agent now. */
const needsYes = (skill) => skill.scripts.length > 0 || highOf(skill).length > 0;

/** The category every chosen skill was suggested for, if they agree. */
function suggestedPlan(page) {
  const ids = new Set(selected(page).map((skill) => page.data.suggested?.[skill.id] || null));
  const [only] = [...ids];
  const found = ids.size === 1 && only ? page.data.categories.find((c) => c.id === only) : null;
  return { category: found ? { ...found, suggested: true } : null, collection: null };
}

/** The screen that asks for name, category and collection before a skill is saved to the library. */
const toSetup = (page) => ({ ...page, step: 'setup', plan: page.plan || suggestedPlan(page), text: '' });

const categoryChoices = (page) => [
  ...page.data.categories.filter((c) => c.id !== 'uncategorized').map((c) => ({ label: c.title, value: { id: c.id, title: c.title } })),
  { label: 'New category…', create: true }, { label: 'No category (Uncategorized)', none: true },
];
const collectionChoices = (page) => [
  ...(page.data.collections || []).map((c) => ({ label: c.name, note: c.home === 'builtin' ? 'built-in, saved as your copy' : 'yours', value: { name: c.name } })),
  { label: 'New collection…', create: true }, { label: 'No collection', none: true },
];

/** Adds one typed character. Names use letters, digits and hyphens; a category title is free text. */
function typing(page, name, text, key, loose) {
  if (name === 'backspace') return { ...page, text: page.text.slice(0, -1) };
  if (!text || text.length !== 1 || key?.ctrl || key?.meta || text < ' ') return page;
  if (loose) return { ...page, text: `${page.text}${text}`.replace(/^\s+/, '').slice(0, 40) };
  const letter = text === ' ' ? '-' : text.toLowerCase();
  if (!/^[a-z0-9-]$/.test(letter)) return { ...page, message: 'Use letters, digits and hyphens.' };
  return { ...page, text: `${page.text}${letter}`.replace(/^-+/, '').slice(0, 64) };
}

/** A numbered list step: arrows and enter, or a digit for the first nine. */
function pickFrom(page, name, text, choices, choose, back) {
  const move = (n) => ({ ...page, cursor: clamp(page.cursor + n, choices.length - 1) });
  if (name === 'up') return move(-1);
  if (name === 'down') return move(1);
  if (name === 'pageup') return move(-10);
  if (name === 'pagedown') return move(10);
  if (BACK.includes(name)) return back(page);
  const quick = /^[1-9]$/.test(text || '') ? Number(text) - 1 : -1;
  if (name === 'return') return choose(choices[page.cursor]);
  return quick >= 0 && quick < choices.length ? choose(choices[quick]) : page;
}

/** Goes through what still needs an answer before saving, then asks to save. */
function resolveNext(page, destination) {
  const used = new Set();
  for (const skill of selected(page)) {
    const name = nameOf(page, skill);
    if (!isSafeName(name) || used.has(name)) return { ...page, step: 'rename', target: skill.id, pending: destination, text: '' };
    used.add(name);
    if (toLibrary(destination) && page.data.taken[name] && !page.resolved[skill.id]?.replace && !isSaved(page, skill)) {
      return { ...page, step: 'clash', target: skill.id, pending: destination };
    }
  }
  return {
    ...page, step: 'preview', pending: destination,
    effect: { type: 'save', destination, ids: page.ids, resolved: page.resolved, plan: toLibrary(destination) ? page.plan : null },
  };
}

function startSave(page, destination) {
  if (destination !== 'library' && !page.data.project) return { ...page, message: 'There is no project here to add to.' };
  const broken = selected(page).find((skill) => skill.problems.length);
  if (broken) return { ...page, message: `${broken.name} cannot be saved: ${broken.problems.join(' ')}` };
  // What is saved already was accepted then; only new text needs the extra yes.
  if (!page.allowed && selected(page).some((skill) => needsYes(skill) && !(toLibrary(destination) && isSaved(page, skill)))) {
    return { ...page, step: 'confirm', pending: destination };
  }
  return resolveNext(page, destination);
}

function readFiles(page, id) {
  return id ? { ...page, effect: { type: 'files', id } } : page;
}

/** One typed character of free text, such as a branch or folder. */
function typedLine(page, name, text, key) {
  if (name === 'backspace') return { ...page, text: page.text.slice(0, -1) };
  if (!text || text.length !== 1 || key?.ctrl || key?.meta || text < ' ') return page;
  return { ...page, text: `${page.text}${text}`.slice(0, 200) };
}

const STEPS = {
  link(page, name, text) {
    if (name === 'return' || text === '1') return { ...page, step: 'loading', progress: [], effect: { type: 'open', input: page.input, link: choice(page) } };
    if (text === '2') return { ...page, step: 'link-ref', text: '' };
    if (text === '3') return { ...page, step: 'link-path', text: '' };
    const file = page.link.source.viaFile;
    if (text === '4' && file) return { ...page, step: 'doc-name', text: '' };
    if (text === (file ? '5' : '4') || BACK.includes(name)) return { ...page, closed: true, cancelled: true };
    return page;
  },
  'doc-name'(page, name, text, key) {
    const file = page.link.source.viaFile;
    if (name === 'escape') return { ...page, step: 'link' };
    if (name === 'return') {
      const chosen = page.text.replace(/-+$/, '') || docNameOf(file);
      if (!isSafeName(chosen)) return { ...page, message: 'Type a name using letters, digits and hyphens.' };
      return { ...page, effect: { type: 'doc', link: choice(page), name: chosen } };
    }
    return typing(page, name, text, key, false);
  },
  'doc-done'(page) {
    return { ...page, closed: true };
  },
  'link-ref'(page, name, text, key) {
    if (name === 'escape') return { ...page, step: 'link' };
    if (name === 'return') {
      try {
        const source = applyRef(page.link.source, page.text.trim());
        return { ...page, step: 'link', link: { ...page.link, source, commit: null, notes: [] } };
      } catch (error) {
        if (!(error instanceof UserError)) throw error;
        return { ...page, message: error.message };
      }
    }
    return typedLine(page, name, text, key);
  },
  'link-path'(page, name, text, key) {
    if (name === 'escape') return { ...page, step: 'link' };
    if (name === 'return') {
      const folder = page.text.trim().replace(/^\/+|\/+$/g, '');
      if (folder.split('/').includes('..')) return { ...page, message: 'The folder path cannot contain "..".' };
      const { viaFile, ...rest } = page.link.source;
      return { ...page, step: 'link', link: { ...page.link, pathEdited: true, source: { ...rest, subpath: folder } } };
    }
    return typedLine(page, name, text, key);
  },
  error(page, name) {
    return name === 'return' || BACK.includes(name) ? { ...page, closed: true } : page;
  },
  choose(page, name, text) {
    const { skills } = page.data;
    const move = (n) => ({ ...page, cursor: clamp(page.cursor + n, skills.length - 1) });
    if (name === 'up') return move(-1);
    if (name === 'down') return move(1);
    if (name === 'pageup') return move(-10);
    if (name === 'pagedown') return move(10);
    if (name === 'space') {
      const { id } = skills[page.cursor];
      return { ...page, ticked: page.ticked.includes(id) ? page.ticked.filter((x) => x !== id) : [...page.ticked, id] };
    }
    if (text === '1') return { ...page, ticked: page.ticked.length === skills.length ? [] : skills.map((s) => s.id) };
    if (text === '2') return readFiles(page, skills[page.cursor].id);
    if (name === 'return') {
      if (!page.ticked.length) return { ...page, message: 'Tick at least one skill with space.' };
      const ids = skills.filter((s) => page.ticked.includes(s.id)).map((s) => s.id);
      return { ...page, step: 'preview', ids, cursor: 0, fromChoose: true, allowed: false };
    }
    return BACK.includes(name) ? { ...page, closed: true } : page;
  },
  preview(page, name, text) {
    const { data } = page;
    const nothingNew = selected(page).every((skill) => isSaved(page, skill));
    const go = (destination) => (toLibrary(destination) && data.indexed && !nothingNew
      ? toSetup({ ...page, destination }) : startSave(page, destination));
    if (name === 'return') return go(page.destination);
    if (text === '1') return page.destination === 'library' ? startSave(page, 'project') : go('library');
    if (text === '5' && page.destination !== 'both') return go('both');
    if (text === '2') return readFiles(page, page.ids[page.cursor]);
    if (text === '3' && data.canSwitch) return { ...page, effect: { type: 'switch' } };
    if (text === '4' && data.skills.length > 1) return { ...page, step: 'choose', cursor: 0, ticked: page.ids };
    if (text === '4' && data.canExpand) return { ...page, effect: { type: 'expand' } };
    if (name === 'up') return { ...page, cursor: clamp(page.cursor - 1, page.ids.length - 1) };
    if (name === 'down') return { ...page, cursor: clamp(page.cursor + 1, page.ids.length - 1) };
    if (!BACK.includes(name)) return page;
    return page.fromChoose ? { ...page, step: 'choose', cursor: 0 } : { ...page, closed: true };
  },
  confirm(page, name, text) {
    if (text === '1') return resolveNext({ ...page, allowed: true }, page.pending);
    if (BACK.includes(name)) return { ...page, step: 'preview' };
    if (text === '2') return readFiles(page, (selected(page).find(needsYes) || selected(page)[0]).id);
    return name === 'return' ? { ...page, message: 'Press 1 to save after reading what is listed.' } : page;
  },
  clash(page, name, text) {
    const skill = page.data.skills.find((s) => s.id === page.target);
    if (text === '1' && page.data.taken[nameOf(page, skill)] !== 'doc') {
      const resolved = { ...page.resolved, [page.target]: { ...page.resolved[page.target], replace: true } };
      return resolveNext({ ...page, resolved }, page.pending);
    }
    if (text === '2') return { ...page, step: 'rename', text: '' };
    return BACK.includes(name) ? { ...page, step: 'preview', resolved: {} } : page;
  },
  rename(page, name, text, key) {
    if (name === 'escape' || name === 'left') return { ...page, step: 'preview', resolved: {} };
    if (name === 'backspace') return { ...page, text: page.text.slice(0, -1) };
    if (name === 'return') {
      const typed = page.text.replace(/-+$/, '');
      if (!isSafeName(typed)) return { ...page, message: 'Type a name using letters, digits and hyphens.' };
      const others = selected(page).filter((s) => s.id !== page.target).map((s) => nameOf(page, s));
      const exists = toLibrary(page.pending) && page.data.taken[typed];
      if (exists || others.includes(typed)) return { ...page, message: `"${typed}" is already used.` };
      return resolveNext({ ...page, resolved: { ...page.resolved, [page.target]: { as: typed } } }, page.pending);
    }
    if (!text || text.length !== 1 || key?.ctrl || key?.meta) return page;
    const letter = text === ' ' ? '-' : text.toLowerCase();
    if (!/^[a-z0-9-]$/.test(letter)) return { ...page, message: 'Use letters, digits and hyphens.' };
    return { ...page, text: `${page.text}${letter}`.replace(/^-+/, '').slice(0, 64) };
  },
  setup(page, name, text) {
    const picks = selected(page);
    if (name === 'return') return startSave(page, page.destination);
    if (text === '1' && picks.length === 1) return { ...page, step: 'setup-name', target: picks[0].id, text: '' };
    if (text === '2') return { ...page, step: 'setup-category', cursor: 0 };
    if (text === '3') return { ...page, step: 'setup-collection', cursor: 0 };
    return BACK.includes(name) ? { ...page, step: 'preview' } : page;
  },
  'setup-name'(page, name, text, key) {
    if (name === 'escape' || name === 'left') return { ...page, step: 'setup' };
    if (name === 'return') {
      const typed = page.text.replace(/-+$/, '');
      if (!isSafeName(typed)) return { ...page, message: 'Type a name using letters, digits and hyphens.' };
      const exists = page.data.taken[typed] && typed !== nameOf(page, selected(page)[0]);
      if (exists) return { ...page, message: `"${typed}" is already used in your library.` };
      return { ...page, step: 'setup', resolved: { ...page.resolved, [page.target]: { as: typed } } };
    }
    return typing(page, name, text, key, false);
  },
  'setup-category'(page, name, text) {
    return pickFrom(page, name, text, categoryChoices(page), (choice) => {
      if (choice.create) return { ...page, step: 'setup-category-new', text: '' };
      return { ...page, step: 'setup', plan: { ...page.plan, category: choice.none ? null : choice.value } };
    }, (p) => ({ ...p, step: 'setup' }));
  },
  'setup-category-new'(page, name, text, key) {
    if (name === 'escape' || name === 'left') return { ...page, step: 'setup-category', cursor: 0 };
    if (name === 'return') {
      const title = page.text.trim();
      if (!title) return { ...page, message: 'Type a name for the category.' };
      if (page.data.categories.some((c) => c.title.toLowerCase() === title.toLowerCase())) return { ...page, message: `"${title}" already exists. Pick it from the list.` };
      return { ...page, step: 'setup', plan: { ...page.plan, category: { create: title, title } } };
    }
    return typing(page, name, text, key, true);
  },
  'setup-collection'(page, name, text) {
    return pickFrom(page, name, text, collectionChoices(page), (choice) => {
      if (choice.create) return { ...page, step: 'setup-collection-new', text: '' };
      return { ...page, step: 'setup', plan: { ...page.plan, collection: choice.none ? null : choice.value } };
    }, (p) => ({ ...p, step: 'setup' }));
  },
  'setup-collection-new'(page, name, text, key) {
    if (name === 'escape' || name === 'left') return { ...page, step: 'setup-collection', cursor: 0 };
    if (name === 'return') {
      const typed = page.text.replace(/-+$/, '');
      if (!isSafeName(typed)) return { ...page, message: 'Type a name using letters, digits and hyphens.' };
      if ((page.data.collections || []).some((c) => c.name === typed)) return { ...page, message: `"${typed}" already exists. Pick it from the list.` };
      return { ...page, step: 'setup', plan: { ...page.plan, collection: { create: typed, name: typed } } };
    }
    return typing(page, name, text, key, false);
  },
  files(page, name) {
    const { lines } = page.files[page.file];
    const scroll = (n) => ({ ...page, scroll: clamp(page.scroll + n, Math.max(0, lines.length - 1)) });
    if (name === 'up') return scroll(-1);
    if (name === 'down') return scroll(1);
    if (name === 'pageup') return scroll(-10);
    if (name === 'pagedown' || name === 'space') return scroll(10);
    if (name === 'tab') return { ...page, file: (page.file + 1) % page.files.length, scroll: 0 };
    return BACK.includes(name) ? { ...page, step: page.returnTo, files: null } : page;
  },
  done(page, name, text) {
    if (text === '1' && canAdd(page)) return { ...page, effect: { type: 'project', names: page.saved.map((s) => s.name) } };
    if (text === '2' && canMove(page)) return { ...page, step: 'category', cursor: 0 };
    return name === 'return' || BACK.includes(name) ? { ...page, closed: true } : page;
  },
  category(page, name) {
    const { categories } = page.data;
    if (name === 'up') return { ...page, cursor: clamp(page.cursor - 1, categories.length - 1) };
    if (name === 'down') return { ...page, cursor: clamp(page.cursor + 1, categories.length - 1) };
    if (name === 'return') {
      return { ...page, effect: { type: 'category', names: page.saved.map((s) => s.name), category: categories[page.cursor].id } };
    }
    return BACK.includes(name) ? { ...page, step: 'done' } : page;
  },
};

const canAdd = (page) => page.savedTo === 'library' && page.data.project && !page.added;
const canMove = (page) => page.savedTo === 'library' && page.data.indexed;

export function reduceFetch(page, key, text) {
  const name = key?.name === 'enter' ? 'return' : key?.name;
  const next = { ...page, message: '', effect: null };
  return STEPS[page.step]?.(next, name, text, key) ?? next;
}

/** Carries out what a screen asked for. `open` starts a fetch session. */
export function fetchDriver(open, saveDoc) {
  let session = null;
  const run = {
    async open(page, effect) {
      session = await open(page.input, effect.link);
      return openPage(session.data());
    },
    async doc(page, effect) {
      const saved = await saveDoc(page.input, effect.link, effect.name);
      return { ...page, step: 'doc-done', saved: [{ name: saved.name, status: 'saved' }], savedTo: 'library', added: false };
    },
    async switch(page) {
      const data = await session.switchMode();
      return openPage(data, { fromChoose: page.fromChoose });
    },
    async expand(page) {
      const data = await session.expand();
      // Back from the full list returns to where it was opened.
      return openPage(data, { step: 'choose', resolved: page.resolved });
    },
    async files(page, { id }) {
      return { ...page, step: 'files', returnTo: page.step, files: session.files(id), file: 0, scroll: 0 };
    },
    async save(page, effect) {
      const saved = await session.save(effect);
      const both = effect.destination === 'both';
      const done = { ...page, step: 'done', saved, savedTo: both ? 'library' : effect.destination, added: false };
      if (!both) return done;
      // The library copy is already saved, so a problem here is shown on the result screen.
      try {
        return await run.project(done, { names: saved.map((s) => s.name) });
      } catch (error) {
        if (!(error instanceof UserError) && !error.code) throw error;
        return { ...done, message: error.message };
      }
    },
    async project(page, { names }) {
      const rows = session.addToProject(names);
      const kept = rows.filter((r) => r.action === 'edited' || r.action === 'conflict').map((r) => r.name);
      const message = kept.length ? `Kept your files for ${kept.join(', ')}.` : 'Added to this project.';
      return { ...page, added: !kept.length, message };
    },
    async category(page, { names, category }) {
      const title = session.setCategory(names, category);
      return { ...page, step: 'done', message: `Moved to ${title}.`, plan: { ...page.plan, category: { id: category, title } } };
    },
  };
  return {
    async perform(page) {
      const { effect } = page;
      const calm = { ...page, effect: null, message: '' };
      if (SLOW.has(effect.type)) track(page.progress);
      try {
        return await run[effect.type](calm, effect);
      } catch (error) {
        if (!(error instanceof UserError) && !error.code) throw error;
        // Without anything downloaded there is no screen to go back to.
        return effect.type === 'open' ? { ...calm, step: 'error', message: error.message } : { ...calm, message: error.message };
      } finally {
        track(null);
      }
    },
    close() {
      session?.close();
      session = null;
    },
  };
}

const PLACE = { library: 'my library', project: 'this project', both: 'library and project' };
const OUTCOME = {
  saved: 'saved to your library', already: 'already in your library', install: 'added to this project', update: 'updated in this project',
  current: 'already up to date', adopt: 'recorded', edited: 'kept: you edited it', conflict: 'kept: other files there',
};

function title(page) {
  if (page.step === 'done') {
    const kept = page.saved.every((s) => s.status === 'edited' || s.status === 'conflict');
    if (page.saved.every((s) => s.status === 'already')) return '✔ Already saved';
    return kept ? 'Nothing was saved' : `✔ Saved ${count(page.saved.length, 'skill')}`;
  }
  if (page.step === 'confirm') return selected(page).some((s) => highOf(s).length) ? 'Check before saving' : 'This has scripts';
  return {
    loading: 'Fetch', link: 'Check the link', 'doc-name': 'Save as a doc', 'doc-done': '✔ Saved a doc', 'link-ref': 'Branch or tag', 'link-path': 'Folder', error: 'Could not fetch', choose: 'Choose skills',
    clash: 'Name already used', rename: 'New name', category: 'Move to category', setup: 'Before saving',
    'setup-name': 'Name', 'setup-category': 'Category', 'setup-category-new': 'New category',
    'setup-collection': 'Collection', 'setup-collection-new': 'New collection',
  }[page.step] || 'Fetch';
}

/** The lines and key hints of one step. `room` is the height left for lines. */
function body(page, { width, room }, { accent, hint, ok, warn, bold, selected: marked }) {
  const { data, step, cursor } = page;
  // Labels are quiet and values plain; a value that asks for care is colored.
  const field = (label, value, limit = 2, paint = (text) => text) => wrap(value, Math.max(10, width - 13), limit)
    .map((line, i) => ` ${hint((i ? '' : label).padEnd(10))}  ${paint(line)}`);
  const list = (rows, at) => windowed(
    rows.map((row, index) => ({
      item: true, current: index === at,
      text: index === at ? marked(fit(`›${row.slice(1)}`, width).padEnd(width)) : fit(row, width),
    })), Math.max(1, room), width, hint,
  );
  const nameWidth = Math.max(4, Math.min(28, width - 8));

  if (step === 'loading') return { lines: progressLines(page, width, { ok, accent, hint }, Date.now()), keys: [['ctrl+c quit', 0]] };
  if (step === 'error') {
    const lines = String(page.message).split('\n').flatMap((line) => wrap(line, width, 4));
    return { lines, keys: [['enter close', 0]] };
  }
  if (step === 'choose') {
    const mentioned = new Set(data.skills.filter((s) => page.ticked.includes(s.id)).flatMap((s) => s.mentions));
    const rows = data.skills.map((skill) => {
      const mark = page.ticked.includes(skill.id) ? '●' : '○';
      const have = { same: '[saved] ', copy: '[saved] ', update: '[update] ' }[skill.known?.state] || '';
      const tag = `${have}${mentioned.has(skill.name) && !page.ticked.includes(skill.id) ? '[mentioned] ' : ''}`;
      return ` ${mark} ${fit(skill.name, nameWidth).padEnd(nameWidth)}  ${tag}${width >= 60 ? skill.description : ''}`;
    });
    return {
      lines: list(rows, cursor),
      keys: [['space tick', 0], ['1 all', 2], ['2 read files', 1]],
      more: [[`enter continue${page.ticked.length ? ` (${page.ticked.length})` : ''}`, 0], ['esc cancel', 0]],
    };
  }
  if (step === 'preview') {
    const picks = selected(page);
    const current = picks[cursor] || picks[0];
    const lines = [];
    if (picks.length > 1) {
      lines.push(...windowed(picks.map((skill, index) => {
        const row = fit(` • ${fit(nameOf(page, skill), nameWidth).padEnd(nameWidth)}  ${skill.scripts.length ? '[has scripts] ' : ''}${skill.description}`, width);
        return { item: true, current: index === cursor, text: index === cursor ? marked(row.padEnd(width)) : row };
      }), Math.max(1, Math.min(picks.length, room - 9)), width, hint), '');
    }
    const from = fit(data.label, Math.max(0, width - 34));
    lines.push(`${accent(bold(fit(` ${nameOf(page, current)}`, 32).padEnd(32)))}  ${hint(from)}`);
    lines.push(...wrap(current.description, width - 2, picks.length > 1 ? 1 : 3).map((line) => ` ${line}`), '');
    lines.push(...field('Includes', current.includes));
    lines.push(...field('License', current.license || 'none found'));
    if (current.scripts.length) lines.push(...field('Scripts', `${current.scripts.join(', ')} (these can run code)`, 2, warn));
    const findings = current.findings || [];
    if (findings.length) {
      const high = highOf(current).length;
      const total = [high && `${high} high`, findings.length - high && count(findings.length - high, 'note')].filter(Boolean).join(', ');
      lines.push(...field('Risks', `${total}: ${describeFinding(findings[0])}`, 2, high ? warn : (t) => t));
    }
    if (current.permissions) lines.push(...field('Allows', current.permissions, 1));
    if (current.hosts.length) lines.push(...field('Web hosts', current.hosts.join(', '), 1));
    if (current.missing.length) lines.push(...field('Missing', current.missing.join(', '), 2, warn));
    if (current.known) lines.push(...field('Library', describeKnown(current.known), 2, current.known.state === 'same' ? (t) => t : warn));
    if (data.taken[nameOf(page, current)] && toLibrary(page.destination) && current.known?.state !== 'same') {
      lines.push(...field('Note', 'This name is already used; you will be asked what to do.', 2, warn));
    }
    const unpicked = current.mentions.filter((name) => !picks.some((s) => s.name === name));
    if (unpicked.length && (data.skills.length > 1 || data.canExpand)) {
      lines.push(...field('Mentions', `${unpicked.join(', ')} (4 to choose more)`, 1));
    }
    if (data.note) lines.push(...wrap(data.note, width, 2).map((line) => hint(line)));
    lines.push(hint(fit(' Read it before using: agents follow what a skill says.', width)));
    const other = page.destination === 'library' ? 'project' : 'library';
    const place = page.destination === 'both' ? 'my library only' : `${PLACE[other]} instead`;
    const more = data.skills.length > 1 ? '4 choose skills'
      : data.canExpand ? `4 more skills${data.others ? ` (${data.others})` : ''}` : null;
    return {
      lines,
      keys: [
        data.project && page.destination !== 'both' && ['5 save to both', 0], ['2 read files', 0], data.canSwitch && [data.fileOnly ? '3 whole folder' : '3 SKILL.md only', 1],
        more && [more, 2],
      ],
      more: [
        [`enter save to ${PLACE[page.destination]}`, 0], data.project && [`1 ${place}`, 1],
        [page.fromChoose ? 'esc back' : 'esc cancel', 0],
      ],
    };
  }
  if (step === 'confirm') {
    const flagged = selected(page).filter(needsYes);
    const found = flagged.flatMap((s) => highOf(s).map((f) => fit(` ${s.name}: ${describeFinding(f)}`, width)));
    const scripts = flagged.filter((s) => s.scripts.length).flatMap((s) => field(fit(s.name, 10), s.scripts.join(', '), 2));
    const why = wrap(found.length
      ? 'An agent follows what a skill says. Read the flagged lines first. These are pattern matches and can be wrong.'
      : 'Scripts can run code when an agent uses the skill. Nothing runs while saving.', width, 3);
    // The explanation and the count of hidden lines stay, however many findings there are.
    const space = Math.max(1, room - scripts.length - why.length - 2);
    const shown = found.length > space
      ? [...found.slice(0, space - 1), ` … and ${found.length - space + 1} more`] : found;
    return {
      lines: [...shown.map(warn), ...scripts, '', ...why],
      keys: [['1 save anyway', 0], ['2 read files', 0], ['esc back', 0]],
    };
  }
  if (step === 'clash') {
    const skill = data.skills.find((s) => s.id === page.target);
    const name = nameOf(page, skill);
    const kind = data.taken[name];
    const text = kind === 'builtin' ? `"${name}" is the name of a built-in item.`
      : kind === 'doc' ? `"${name}" is one of your docs.` : `"${name}" is already in your library.`;
    const choices = kind === 'doc' ? [] : [` 1  ${kind === 'builtin' ? 'Use this one instead of the built-in' : 'Replace it'}`];
    return { lines: [...wrap(text, width, 2), '', ...choices, ' 2  Save under another name'], keys: [['esc back', 0]] };
  }
  if (step === 'link') {
    const info = describeLink(page.link.source, page.link);
    const rows = [
      ...field('Repository', info.repository),
      ...field('Branch', info.branch + (info.commit ? ` (${info.commit})` : '')),
      ...field('Folder', info.folder),
      ...(info.file ? field('File', info.file) : []),
      ...field('Takes', info.takes, 2, accent),
      ...(page.link.facts?.rows || []).flatMap(([label, value]) => field(label, value, label === 'About' ? 2 : 1, label === 'History' && !/before|fetched \d/.test(value) ? hint : (t) => t)),
    ];
    const notes = [...info.notes, ...(page.link.facts?.notes || [])].flatMap((note) => wrap(note, width - 3, 3).map((line, i) => ` ${i ? ' ' : warn('!')} ${line}`));
    const read = page.link.rewritten ? [` ${hint(fit(`Link read as ${page.link.rewritten}`, width - 1))}`] : [];
    return {
      lines: [fit('Is this what you meant?', width), '', ...rows, ...(notes.length ? ['', ...notes] : []), ...(read.length ? ['', ...read] : [])],
      keys: [['enter looks right', 0], ['2 change branch', 1], ['3 change folder', 1]],
      more: [...(info.file ? [['4 only this file, as a doc', 0]] : []), [`${info.file ? 5 : 4} cancel`, 0]],
    };
  }
  if (step === 'doc-name') {
    const file = page.link.source.viaFile;
    return {
      lines: [fit(`Save only ${file} as a doc. The skill around it is not taken.`, width), fit(`Name (Enter keeps "${docNameOf(file)}"):`, width), `› ${fit(`${page.text}▏`, width - 2)}`],
      keys: [['enter save', 0], ['esc back', 0]],
    };
  }
  if (step === 'doc-done') {
    const [saved] = page.saved;
    return {
      lines: [` ${ok('✔')} Saved the doc "${saved.name}" to your library.`, '', ` ${hint(fit(`Use it in a project: voidspell add ${saved.name}`, width - 2))}`],
      keys: [['enter close', 0]],
    };
  }
  if (step === 'link-ref' || step === 'link-path') {
    const what = step === 'link-ref' ? 'Branch or tag name (it can contain "/"):' : 'Folder in the repository (empty = the top):';
    return { lines: [fit(what, width), `› ${fit(`${page.text}▏`, width - 2)}`], keys: [['enter use', 0], ['esc back', 0]] };
  }
  if (step === 'rename') {
    const skill = data.skills.find((s) => s.id === page.target);
    return {
      lines: [fit(`Save "${skill.name}" as:`, width), `› ${fit(`${page.text}▏`, width - 2)}`],
      keys: [['enter save', 0], ['esc back', 0]],
    };
  }
  if (step === 'setup') {
    const picks = selected(page);
    const { plan } = page;
    const category = !plan.category ? 'none yet'
      : plan.category.create ? `${plan.category.title} (new)` : `${plan.category.title}${plan.category.suggested ? ' (suggested)' : ''}`;
    const collection = !plan.collection ? 'none' : plan.collection.create ? `${plan.collection.name} (new)` : plan.collection.name;
    const lines = [
      ...field('Name', picks.length === 1 ? nameOf(page, picks[0]) : count(picks.length, 'skill')),
      ...field('Category', category, 2, plan.category ? (t) => t : warn),
      ...field('Collection', collection),
      '',
      ...(plan.category ? [] : wrap('Without a category this skill is listed under Uncategorized. Press 2 to choose one.', width - 2, 2).map((l) => ` ${warn(l)}`)),
      ...wrap('A collection is a set you can add to any project in one step.', width - 2, 2).map((l) => ` ${hint(l)}`),
    ];
    return {
      lines,
      keys: [picks.length === 1 && ['1 rename', 1], ['2 category', 0], ['3 collection', 1]],
      more: [[`enter save to ${PLACE[page.destination]}`, 0], ['esc back', 0]],
    };
  }
  if (step === 'setup-category' || step === 'setup-collection') {
    const choices = step === 'setup-category' ? categoryChoices(page) : collectionChoices(page);
    const rows = choices.map((c, i) => ` ${i < 9 ? `${i + 1}.` : '  '} ${c.label}${c.note ? `  ${c.note}` : ''}`);
    return { lines: list(rows, cursor), keys: [['↑↓ move', 1], ['1-9 quick pick', 2]], more: [['enter choose', 0], ['esc back', 0]] };
  }
  if (step === 'setup-name' || step === 'setup-category-new' || step === 'setup-collection-new') {
    const prompt = { 'setup-name': 'Save this skill as (letters, digits, hyphens):', 'setup-category-new': 'Name of the new category:', 'setup-collection-new': 'Name of the new collection (letters, digits, hyphens):' }[step];
    return { lines: [fit(prompt, width), `› ${fit(`${page.text}▏`, width - 2)}`], keys: [['enter use this name', 0], ['esc back', 0]] };
  }
  if (step === 'files') {
    const file = page.files[page.file];
    const shown = file.lines.slice(page.scroll, page.scroll + Math.max(1, room - 1));
    const last = Math.min(file.lines.length, page.scroll + Math.max(1, room - 1));
    return {
      lines: [accent(fit(`${file.name}  (file ${page.file + 1} of ${page.files.length})`, width)), ...shown.map((line) => fit(line, width))],
      keys: [['↑↓ scroll', 1], page.files.length > 1 && ['tab next file', 0], ['esc back', 0], [`line ${last} of ${file.lines.length}`, 2]],
    };
  }
  if (step === 'category') {
    return { lines: list(data.categories.map((c) => ` ${c.title}`), cursor), keys: [['↑↓ choose', 1], ['enter move', 0], ['esc back', 0]] };
  }
  const rows = page.saved.map((s) => {
    const kept = s.status === 'edited' || s.status === 'conflict';
    const row = fit(` ${kept ? '!' : '✔'} ${fit(s.name, nameWidth).padEnd(nameWidth)}  ${OUTCOME[s.status]}`, width);
    return (kept ? warn : ok)(row);
  });
  const summary = page.savedTo === 'library' && page.plan ? [
    '',
    ...(page.plan.category ? [hint(fit(` Category    ${page.plan.category.title}`, width))]
      : data.indexed ? [warn(fit(' ! No category: listed under Uncategorized. Press 2 to choose one.', width))] : []),
    ...(page.plan.collection ? [hint(fit(` Collection  ${page.plan.collection.name}`, width))] : []),
  ] : [];
  const hintRows = page.savedTo === 'library' && !page.added && !data.builtin
    ? ['', hint(fit(` Later, in any project: voidspell add ${page.saved.map((s) => s.name).join(' ')}`, width))] : [];
  return {
    lines: [...rows.slice(0, Math.max(1, room - hintRows.length - summary.length)), ...summary, ...hintRows],
    keys: [canAdd(page) && ['1 add to this project', 0], canMove(page) && ['2 change category', 1]],
    more: [['enter done', 0]],
  };
}

export function renderFetch(page, { columns = 80, rows = 24, now = Date.now() } = {}, given) {
  const width = Math.max(20, columns - 2);
  const colors = roles(given);
  const { rule, warn, ok } = colors;
  const line = rule('─'.repeat(width));
  const head = [header(SLOW.has(page.effect?.type) ? 'Fetch' : title(page), width, colors), line];
  // Room is what the two header lines and a three line footer leave.
  const busy = SLOW.has(page.effect?.type);
  const { lines, keys, more } = busy
    ? { lines: progressLines(page, width, colors, now), keys: [['ctrl+c quit', 0]] }
    : body(page, { width, room: Math.max(1, rows - 5) }, colors);
  // The main actions come first, the rest below them.
  const footer = [line, ...[more, keys].filter((parts) => parts?.some(Boolean)).map((parts) => keyLine(parts, width, colors))];
  if (page.message && page.step !== 'error') {
    const good = /^(Added|Moved)/.test(page.message);
    footer.splice(1, 0, ` ${(good ? ok : warn)(fit(page.message, width - 1))}`);
  }
  const room = Math.max(0, rows - footer.length);
  // The footer stays on screen, whatever the height.
  return [...[...head, ...lines].slice(0, room), ...footer].slice(0, rows);
}
