/** Layout B: a search-first command palette. State and drawing are pure so they can be tested. */
import fs from 'node:fs';
import { entryFile } from '../catalog.js';
import { parseQuery, search } from '../query.js';
import { isSafeName, readText, UserError } from '../util.js';
import { fetchDriver, fetchStart, reduceFetch, renderFetch } from './fetch.js';
import { clamp, count, fit, header, keyLine, roles, runScreen, windowed, wrap } from './screen.js';
import { terminalTheme, theme } from './theme.js';

// Collections are presets: the id and the command keep that name.
export const VIEWS = [
  { id: 'library', title: 'Library' }, { id: 'favorites', title: 'Favorites' }, { id: 'mine', title: 'My items' },
  { id: 'presets', title: 'Collections' }, { id: 'installed', title: 'Installed' },
];

export function createState({ categories, items }, installed = new Set(), { presets = [], outdated = new Set() } = {}) {
  return {
    categories, items, presets, installed, outdated, query: '', category: null, tab: 0, cursor: 0, selected: new Set(),
    view: 'list', scroll: 0, preview: [], menu: null, effect: null, message: '', done: null,
    review: null, result: null, fetch: null, copied: [], fetched: [], guide: null,
  };
}

const tabOf = (state) => VIEWS[state.tab].id;

/** The items the current view holds, before the category and the search. */
function poolOf(state) {
  const tab = tabOf(state);
  return state.items.filter((item) => (tab !== 'mine' || item.home === 'vault')
    && (tab !== 'favorites' || item.favorite) && (tab !== 'installed' || state.installed.has(item.name)));
}

/** Categories that have something in this view, in the library's order. */
function categoriesOf(state) {
  const used = new Set(poolOf(state).map((item) => item.category));
  return state.categories.filter((c) => used.has(c.id));
}

/** The chosen category, or null for all of them: also when this view has nothing in the chosen one. */
function activeCategory(state) {
  if (tabOf(state) === 'presets') return null;
  return categoriesOf(state).find((c) => c.id === state.category) || null;
}

/** All categories are shown under headings, unless search words rank the results. */
const isGrouped = (state) => tabOf(state) !== 'presets' && !activeCategory(state) && !parseQuery(state.query).words.length;

export function visible(state) {
  if (tabOf(state) === 'presets') {
    const words = state.query.toLowerCase().split(/[\s,]+/).filter(Boolean);
    return state.presets.filter((p) => words.every((w) => `${p.name} ${p.title}`.toLowerCase().includes(w)));
  }
  const category = activeCategory(state);
  const pool = poolOf(state).filter((item) => !category || item.category === category.id);
  const found = search(pool, state.query, { categories: state.categories, installed: state.installed, outdated: state.outdated });
  if (!isGrouped(state)) return found;
  const order = new Map(state.categories.map((c, index) => [c.id, index]));
  return found.sort((a, b) => order.get(a.category) - order.get(b.category));
}

const chosen = (state) => {
  if (state.selected.size) return state.items.filter((i) => state.selected.has(i.name));
  const current = visible(state)[state.cursor];
  return current ? [current] : [];
};

const BACK = ['escape', 'left', 'backspace'];
const HELP_LINES = 24;

/** A link, owner/repo, folder path or install command typed or pasted into the search box. */
export const isSource = (query) => /^(https:\/\/|file:\/\/)\S+$|^(npx|bunx|pnpm|yarn) \S|^[A-Za-z]:\\\S|^[\w.-]+\/[\w.-]+(@[\w.-]+)?$/
  .test(query.trim());

/** What "Add to" offers for the chosen items, at the current step. */
export function menuEntries(state) {
  const { names, step } = state.menu;
  const picked = state.items.filter((item) => names.includes(item.name));
  if (step === 'category') {
    return state.categories.map((c) => ({
      label: c.title, note: picked.every((i) => i.category === c.id) ? 'current' : '',
      effect: { type: 'category', names, category: c.id },
    }));
  }
  const favorite = picked.every((item) => item.favorite);
  const collections = state.presets.map((preset) => {
    const inside = names.filter((name) => preset.items.includes(name)).length;
    const remove = inside === names.length;
    const note = [
      preset.home === 'vault' ? 'mine' : `built-in${remove ? '' : ', saved as your copy'}`,
      !remove && inside ? `has ${inside} of ${names.length}` : '',
    ].filter(Boolean).join(', ');
    const entry = { label: `${remove ? 'Remove from' : 'Add to'} ${preset.name}`, note };
    if (!remove) return { ...entry, effect: { type: 'collect', names, collection: preset.name } };
    // A collection cannot be empty: removing the last items means deleting it.
    if (preset.items.every((name) => names.includes(name))) {
      return preset.home === 'vault' ? { ...entry, confirm: preset }
        : { ...entry, refuse: 'A built-in collection cannot be emptied.' };
    }
    return { ...entry, effect: { type: 'drop', names, collection: preset.name } };
  });
  return [
    {
      label: `${favorite ? 'Remove from' : 'Add to'} Favorites`, note: '',
      effect: { type: 'favorite', names, on: !favorite },
    },
    ...collections,
    { label: 'New collection…', note: '', step: 'name' },
    { label: 'Change category…', note: '', step: 'category' },
  ];
}

function reduceMenu(state, next, name, key, text) {
  const { menu } = state;
  const stay = (changes) => ({ ...next, menu: { ...menu, ...changes } });
  const close = (effect) => ({ ...next, view: 'list', menu: null, effect });
  // Back goes to the first step, then to the list.
  const back = () => (menu.step === 'choose' ? close(null) : stay({ step: 'choose', cursor: menu.from, text: '' }));
  if (menu.step === 'name') {
    if (name === 'escape' || name === 'left') return back();
    if (name === 'backspace') return stay({ text: menu.text.slice(0, -1) });
    if (name === 'return') {
      const collection = menu.text.replace(/-+$/, '');
      if (!isSafeName(collection)) return { ...next, message: 'Type a name using letters, digits and hyphens.' };
      if (state.presets.some((p) => p.name === collection)) return { ...next, message: `"${collection}" already exists.` };
      return close({ type: 'create', names: menu.names, collection });
    }
    if (!text || text.length !== 1 || key?.ctrl || key?.meta) return next;
    const letter = text === ' ' ? '-' : text.toLowerCase();
    if (!/^[a-z0-9-]$/.test(letter)) return { ...next, message: 'Use letters, digits and hyphens.' };
    return stay({ text: `${menu.text}${letter}`.replace(/^-+/, '').slice(0, 64) });
  }
  if (menu.step === 'confirm') {
    if (name === 'return') return close({ type: 'delete', collection: menu.collection });
    return BACK.includes(name) ? back() : next;
  }
  const entries = menuEntries(state);
  const move = (n) => stay({ cursor: clamp(menu.cursor + n, entries.length - 1) });
  if (name === 'up') return move(-1);
  if (name === 'down') return move(1);
  if (name === 'pageup') return move(-10);
  if (name === 'pagedown') return move(10);
  if (BACK.includes(name)) return back();
  if (name !== 'return') return next;
  const entry = entries[menu.cursor];
  if (entry.step) return stay({ step: entry.step, from: menu.cursor, cursor: 0 });
  if (entry.confirm) {
    return stay({ step: 'confirm', from: menu.cursor, collection: entry.confirm.name, replaces: entry.confirm.replaces });
  }
  return entry.refuse ? { ...next, message: entry.refuse } : close(entry.effect);
}

/** The state after a change was saved: new data, the same place and selection. */
export function refresh(state, { library, installed, outdated, presets }, message = '') {
  const before = visible(state)[state.cursor]?.name;
  const names = new Set(library.items.map((item) => item.name));
  const next = {
    ...state, categories: library.categories, items: library.items, installed, outdated, presets, review: null, result: null,
    selected: new Set([...state.selected].filter((name) => names.has(name))), view: 'list', menu: null, fetch: null, effect: null, message,
  };
  const rows = visible(next);
  const at = rows.findIndex((row) => row.name === before);
  return { ...next, cursor: at >= 0 ? at : clamp(state.cursor, Math.max(0, rows.length - 1)) };
}

/** What copying would do, judged from the screen's own data. The running palette asks the project instead. */
function guessPlan(state, { names = [], preset }) {
  const collection = state.presets.find((p) => p.name === preset);
  const all = [...new Set([...(collection?.items || []), ...names])];
  const picked = state.items.filter((item) => all.includes(item.name));
  const related = [...new Set(picked.flatMap((item) => item.related || []))]
    .filter((name) => !all.includes(name) && !state.installed.has(name))
    .map((name) => state.items.find((item) => item.name === name))
    .filter(Boolean);
  return {
    rows: all.map((name) => ({ name, action: state.installed.has(name) ? 'update' : 'install' })),
    related, commands: collection?.commands || [], refused: false,
  };
}

/** A review or result screen: the rows can be scrolled, and related items ticked. */
const sheet = (data) => ({ ...data, cursor: data.related.length ? data.rows.length : 0, checked: [] });

/** Moving and ticking on a review or result screen; null when the key means something else. */
function onSheet(page, name, text) {
  const last = page.rows.length + page.related.length - 1;
  const move = (n) => ({ ...page, cursor: clamp(page.cursor + n, Math.max(0, last)) });
  if (name === 'up') return move(-1);
  if (name === 'down') return move(1);
  if (name === 'pageup') return move(-10);
  if (name === 'pagedown') return move(10);
  if (name === 'space') {
    const item = page.related[page.cursor - page.rows.length];
    if (!item) return page;
    const checked = page.checked.includes(item.name) ? page.checked.filter((n) => n !== item.name) : [...page.checked, item.name];
    return { ...page, checked };
  }
  if (text === '1') {
    const every = page.related.map((item) => item.name);
    return { ...page, checked: page.checked.length === every.length ? [] : every };
  }
  return null;
}

function reduceReview(state, next, name, text) {
  const page = state.review;
  const moved = onSheet(page, name, text);
  if (moved) return { ...next, review: moved };
  if (text === '2' && page.preset && page.commands.length) return { ...next, review: { ...page, setup: !page.setup } };
  if (BACK.includes(name)) return { ...next, view: 'list', review: null };
  if (name !== 'return') return next;
  if (page.refused) return { ...next, message: 'Nothing can be copied while edited files are in the way.' };
  if (!page.preset) return { ...next, effect: { type: 'copy', names: [...page.names, ...page.checked] } };
  // Setup runs third-party tools and asks first, so it needs the plain terminal.
  if (page.setup) return { ...next, done: { action: 'preset', name: page.preset, setup: true, names: page.checked } };
  return { ...next, effect: { type: 'copy', preset: page.preset, names: page.checked } };
}

function reduceResult(state, next, name, text) {
  const page = state.result;
  const moved = onSheet(page, name, text);
  if (moved) return { ...next, result: moved };
  if (name === 'return' && page.checked.length) return { ...next, effect: { type: 'copy', names: page.checked } };
  return name === 'return' || BACK.includes(name) ? { ...next, view: 'list', result: null } : next;
}

/** The state after copying: the result screen, over fresh project data. */
export function copiedState(state, data, result) {
  const added = result.rows.filter((row) => !result.refused && (row.action === 'install' || row.action === 'update'));
  // Related skills offered on the last result and not taken are still offered.
  const known = new Set([...result.related.map((item) => item.name), ...result.rows.map((row) => row.name)]);
  const earlier = (state.result?.related || []).filter((item) => !known.has(item.name) && !data.installed.has(item.name));
  return {
    ...refresh(state, data), view: 'result', result: sheet({ ...result, related: [...result.related, ...earlier] }), selected: new Set(),
    copied: [...new Set([...state.copied, ...added.map((row) => row.name)])], guide: result.guide?.file || state.guide,
  };
}

export function reduce(state, key, text, loadPreview = () => [], plan = (request) => guessPlan(state, request)) {
  const next = { ...state, message: '' };
  const name = key?.name === 'enter' ? 'return' : key?.name;
  if (key?.ctrl && name === 'c') return { ...next, done: { action: 'quit' } };
  const presets = tabOf(state) === 'presets';
  if (state.view === 'fetch') {
    const page = reduceFetch(state.fetch, key, text);
    if (!page.closed) return { ...next, fetch: page, effect: page.effect ? { type: 'fetch' } : null };
    return { ...next, view: 'list', fetch: null, query: '', cursor: 0, effect: { type: 'fetched', page } };
  }
  if (state.view === 'menu') return reduceMenu(state, next, name, key, text);
  if (state.view === 'help') {
    if (name === 'up') return { ...next, scroll: clamp(state.scroll - 1, HELP_LINES) };
    if (name === 'down') return { ...next, scroll: clamp(state.scroll + 1, HELP_LINES) };
    return BACK.includes(name) || name === 'return' || text === '?' ? { ...next, view: 'list' } : next;
  }
  if (state.view === 'review') return reduceReview(state, next, name, text);
  if (state.view === 'result') return reduceResult(state, next, name, text);
  if (state.view === 'preview') {
    const last = Math.max(0, state.preview.length - 1);
    if (name === 'up') return { ...next, scroll: clamp(state.scroll - 1, last) };
    if (name === 'down') return { ...next, scroll: clamp(state.scroll + 1, last) };
    if (name === 'pageup') return { ...next, scroll: clamp(state.scroll - 10, last) };
    if (name === 'pagedown' || name === 'space') return { ...next, scroll: clamp(state.scroll + 10, last) };
    return BACK.includes(name) ? { ...next, view: 'list' } : next;
  }
  const rows = visible(state);
  const current = rows[state.cursor];
  if (key?.ctrl && name === 'a') {
    // Collections themselves cannot be put in collections, only selected items.
    const names = presets && !state.selected.size ? [] : chosen(state).map((item) => item.name);
    if (!names.length) {
      return { ...next, message: presets ? 'Select items in Library first, then press ctrl+a.' : 'Nothing to add.' };
    }
    return { ...next, view: 'menu', menu: { names, step: 'choose', cursor: 0, from: 0, text: '' } };
  }
  const move = (n) => ({ ...next, cursor: clamp(state.cursor + n, Math.max(0, rows.length - 1)) });
  const typed = (query) => ({ ...next, query, cursor: 0 });
  if (name === 'up') return move(-1);
  if (name === 'down') return move(1);
  if (name === 'pageup') return move(-10);
  if (name === 'pagedown') return move(10);
  if (name === 'tab') {
    if (key.shift) return { ...next, tab: (state.tab + 1) % VIEWS.length, cursor: 0 };
    if (presets) return next;
    // All, then each category in turn, then All again.
    const ids = [null, ...categoriesOf(state).map((c) => c.id)];
    const at = ids.indexOf(activeCategory(state)?.id ?? null);
    return { ...next, category: ids[(at + 1) % ids.length], cursor: 0 };
  }
  const toAll = () => ({ ...next, category: null, cursor: 0 });
  if (name === 'left') return activeCategory(state) ? toAll() : next;
  if (name === 'space') {
    // Right after a filter such as tag:react, a space starts the next search word.
    // The same goes for an install command being typed.
    if (state.query.split(/[\s,]+/).pop().includes(':') || /^(npx|bunx|pnpm|yarn)( |$)/.test(state.query)) {
      return typed(`${state.query} `);
    }
    if (!current || presets) return next;
    const selected = new Set(state.selected);
    if (!selected.delete(current.name)) selected.add(current.name);
    return { ...next, selected };
  }
  if (name === 'right') return current ? { ...next, view: 'preview', scroll: 0, preview: loadPreview(current) } : next;
  if (name === 'return' && isSource(state.query)) {
    return { ...next, view: 'fetch', fetch: fetchStart(state.query.trim()), effect: { type: 'fetch' } };
  }
  if (name === 'return') {
    const ready = presets ? current : chosen(state).length;
    if (!ready) return { ...next, message: 'Nothing to copy.' };
    const request = presets ? { preset: current.name } : { names: chosen(state).map((item) => item.name) };
    try {
      return { ...next, view: 'review', review: { names: [], ...request, setup: false, ...sheet(plan(request)) } };
    } catch (error) {
      // A collection naming a missing item, for example.
      if (!(error instanceof UserError)) throw error;
      return { ...next, message: error.message };
    }
  }
  if (name === 'escape') {
    // One step back at a time: the search, then the category, then out.
    if (state.query) return typed('');
    return activeCategory(state) ? toAll() : { ...next, done: { action: 'quit' } };
  }
  if (name === 'backspace') return typed(state.query.slice(0, -1));
  // "?" starts no search, so it opens the list of keys. Inside a link it is typed.
  if (text === '?' && !state.query) return { ...next, view: 'help', scroll: 0 };
  if (text && text.length === 1 && text > ' ' && !key?.ctrl && !key?.meta) return typed(state.query + text);
  return next;
}

const SOURCES = { builtin: 'Built in', mine: 'Your own', fetched: 'Fetched' };
const plainLength = (text) => [...text.replace(/\x1b\[[\d;]*m/g, '')].length;
const padTo = (text, width) => `${text}${' '.repeat(Math.max(0, width - plainLength(text)))}`;

/** The line that says where you are, and how to get back. */
function location(state, list, width) {
  if (tabOf(state) === 'presets') return fit(` ${count(list.length, 'collection')}`, width);
  const pool = poolOf(state).length;
  const categories = categoriesOf(state);
  const category = activeCategory(state);
  if (!category) {
    if (state.query) return fit(` ${list.length} of ${count(pool)} match`, width);
    const noun = categories.length === 1 ? 'category' : 'categories';
    return fit(` All  ·  ${count(pool)} in ${categories.length} ${noun}`, width);
  }
  const total = poolOf(state).filter((item) => item.category === category.id).length;
  const shown = state.query ? `${list.length} of ${count(total)}` : count(total);
  const position = `${categories.indexOf(category) + 1} of ${categories.length}  ·  ${shown}`;
  const room = width - position.length - 16;
  // In a narrow window the position matters more than the title.
  return fit(room >= 8 ? ` ‹ All   ${fit(category.title, room)}  ·  ${position}` : ` ‹ All   ${position}`, width);
}

/** One row of the list: cursor, selection, name, then what is worth knowing at a glance. */
function itemRow(state, item, current, width, { accent, hint, ok, selected }) {
  const presets = tabOf(state) === 'presets';
  const chosenMark = !presets && state.selected.has(item.name) ? '●' : ' ';
  const flags = presets ? [item.home === 'vault' ? 'mine' : '', count(item.items.length)] : [
    item.kind === 'doc' ? 'doc' : '', item.source && item.source !== 'builtin' ? item.source : '',
    item.favorite ? '★' : '', state.installed.has(item.name) ? '✓' : '',
  ];
  const aside = fit(flags.filter(Boolean).join(' '), Math.max(0, width - 12));
  const nameWidth = Math.max(4, width - 6 - aside.length);
  const name = fit(item.name, nameWidth).padEnd(nameWidth);
  if (current) return selected(fit(`› ${chosenMark} ${name} ${aside}`, width).padEnd(width));
  const colored = aside.endsWith('✓') ? `${hint(aside.slice(0, -1))}${ok('✓')}` : hint(aside);
  return `  ${accent(chosenMark)} ${name} ${colored}`;
}

/**
 * The rows of the list: headings and items, cut to `room` lines around the cursor.
 * A cut end says how many items are beyond it.
 */
function listLines(state, list, room, width, colors) {
  const { accent, hint, bold } = colors;
  const grouped = isGrouped(state);
  const entries = [];
  list.forEach((item, index) => {
    if (grouped && item.category !== list[index - 1]?.category) {
      const title = state.categories.find((c) => c.id === item.category)?.title || item.category;
      const total = list.filter((i) => i.category === item.category).length;
      // Space between groups, when there is room to spare.
      if (index && room >= 12) entries.push({ text: '' });
      const label = fit(` ${title}`, Math.max(1, width - 5));
      entries.push({ text: `${accent(bold(label))}  ${hint(String(total))}` });
    }
    const current = index === state.cursor;
    entries.push({ item: true, current, text: itemRow(state, item, current, width, colors) });
  });
  return windowed(entries, room, width, hint);
}

/** What is known about the highlighted item, as short labelled blocks. */
function detailLines(state, item, width, height, { brand, accent, hint, ok }) {
  const room = Math.max(1, width - 1);
  if (tabOf(state) === 'presets') {
    const items = item.items.map((name) => (state.installed.has(name) ? ` ${fit(name, room - 3)} ${ok('✓')}` : ` ${fit(name, room - 1)}`));
    if (height <= 6) {
      return [brand(fit(item.title, room)), ...wrap(`Contains  ${item.items.join(', ')}`, room, 3),
        item.commands.length ? hint(fit(`Optional setup  ${item.commands.join(' ; ')}`, room)) : ''].filter(Boolean).slice(0, height);
    }
    const setup = item.commands.length
      ? ['', accent('Optional setup'), ...item.commands.flatMap((c) => wrap(c, room - 1, 2)).map((l) => hint(` ${l}`))] : [];
    return [brand(fit(item.title, room)), hint(count(item.items.length)), '', accent('Contains'), ...items, ...setup].slice(0, height);
  }
  const category = state.categories.find((c) => c.id === item.category)?.title || item.category;
  const related = (item.related || []).join(', ');
  const facts = [
    SOURCES[item.source] || (item.home === 'vault' ? 'Your own' : 'Built in'), item.kind === 'doc' ? 'Doc' : '',
    item.favorite ? 'Favorite' : '', item.tags?.length ? `Tags: ${item.tags.join(', ')}` : '',
  ].filter(Boolean).join('  ·  ');
  const here = state.installed.has(item.name) ? [ok('✓ Already in this project')] : [];
  if (height <= 6) {
    const lines = wrap(item.useWhen || '', Math.max(1, room - 12), height >= 6 ? 2 : 1)
      .map((l, i) => `${hint((i ? '' : 'Use it for').padEnd(12))}${l}`);
    return [
      `${brand(fit(item.name, room))}${plainLength(item.name) + category.length + 5 <= room ? hint(`  ·  ${category}`) : ''}`,
      ...lines, item.notFor && `${hint('Not for     ')}${fit(item.notFor, Math.max(1, room - 12))}`,
      related && `${hint('Goes with   ')}${fit(related, Math.max(1, room - 12))}`, hint(fit(facts, room)),
    ].filter(Boolean).slice(0, height);
  }
  const block = (label, text, limit) => (text ? ['', accent(label), ...wrap(text, room, limit)] : []);
  return [
    brand(fit(item.name, room)), hint(fit(category, room)),
    ...block('Use it for', item.useWhen, 4), ...block('Not for', item.notFor, 3), ...block('Goes well with', related, 3),
    '', ...wrap(facts, room, 2).map((l) => hint(l)), ...here,
  ].slice(0, height);
}

function emptyText(state) {
  if (state.query) return 'Nothing matches. Press esc to clear the search.';
  if (tabOf(state) === 'favorites') return 'No favorites yet. Highlight an item and press ctrl+a.';
  if (tabOf(state) === 'mine') return 'Nothing of your own yet. Paste a link above to fetch a skill.';
  if (tabOf(state) === 'installed') return 'Nothing copied here yet. Pick one in Library and press enter.';
  if (tabOf(state) === 'presets') return 'No collections yet. Select items in Library, then press ctrl+a.';
  return 'Nothing here yet.';
}

/** The view names, the current one marked by shape as well as color. */
function tabs(state, width, { color, hint, bold, tab }) {
  const label = (view, active) => (color ? ` ${view.title} ` : active ? `[${view.title}]` : view.title);
  const gap = color ? ' ' : '  ';
  const paint = (view, i) => (i === state.tab ? (color ? tab(label(view, true)) : bold(label(view, true))) : hint(label(view, false)));
  const length = VIEWS.map((v, i) => label(v, i === state.tab)).join(gap).length + 1;
  if (length > width) {
    const current = VIEWS[state.tab];
    return ` ${paint(current, state.tab)} ${hint(fit(`${state.tab + 1} of ${VIEWS.length}`, Math.max(1, width - current.title.length - 5)))}`;
  }
  return ` ${VIEWS.map(paint).join(gap)}`;
}

function listKeys(state, current) {
  const escape = [`esc ${state.query ? 'clear' : activeCategory(state) ? 'back' : 'quit'}`, 0];
  if (isSource(state.query)) return [['enter fetch', 0], escape];
  if (tabOf(state) === 'presets') {
    return [
      current && ['enter apply', 0], current && ['→ details', 3], state.selected.size && ['ctrl+a organize', 2],
      ['shift+tab next view', 1], ['? help', 1], escape,
    ];
  }
  return [
    current && ['enter copy', 0], current && ['space select', 2], current && ['ctrl+a organize', 4],
    [`tab ${activeCategory(state) ? 'next' : 'category'}`, 3], activeCategory(state) && ['← all', 1], ['? help', 1], escape,
  ];
}

/** The main screen: views, search, the list and what the highlighted item is for. */
function listScreen(state, { rows, width, target }, colors) {
  const { hint, accent, rule, ok } = colors;
  const line = rule('─'.repeat(width));
  // A link in the search box is not a search: offer to fetch it.
  const link = isSource(state.query);
  const list = link ? [] : visible(state);
  const current = list[state.cursor];
  const picked = state.selected.size ? `${state.selected.size} selected` : '';
  // A long search shows its end, where the typing happens.
  const typed = [...state.query];
  const space = Math.max(2, width - 6 - (picked ? picked.length + 2 : 0));
  const query = typed.length > space ? `…${typed.slice(1 - space).join('')}` : state.query;
  const prompt = ` ${accent('›')} ${fit(query, space)}▏${state.query ? '' : hint(fit('Search, or paste a link', Math.max(1, space - 2)))}`;
  const head = [
    header('', width, colors, target ? `Project: ${target.replace(/[\\/]\.agent$/, '')}` : ''),
    tabs(state, width, colors),
    ...(rows >= 22 ? [''] : []),
    picked ? `${padTo(prompt, width - picked.length - 1)}${accent(picked)}` : prompt,
    hint(location(state, list, width)),
    line,
  ];
  const foot = [line, ...(state.message ? [` ${ok(fit(state.message, width - 1))}`] : []), keyLine(listKeys(state, current), width, colors)];
  const room = Math.max(1, rows - head.length - foot.length);
  const nothing = hint(fit(link ? ' This looks like a link. Press enter to see it before saving.' : ` ${emptyText(state)}`, width));

  let body;
  if (!current) body = [nothing];
  else if (width >= 84) {
    // Wide: names on the left, everything about the highlighted one on the right.
    const left = Math.min(44, Math.floor(width * 0.44));
    const names = listLines(state, list, room, left, colors);
    const about = detailLines(state, current, width - left - 3, room, colors);
    body = Array.from({ length: room }, (_, i) => `${padTo(names[i] || '', left)} ${rule('│')} ${about[i] || ''}`);
  } else {
    // Narrow: details go under the list, and give up height before the list does.
    const height = rows >= 20 ? 6 : rows >= 14 ? 3 : 0;
    const names = listLines(state, list, Math.max(1, room - (height ? height + 1 : 0)), width, colors);
    const about = height ? detailLines(state, current, width, height, colors).map((l) => ` ${l}`) : [];
    body = [...names, ...(about.length ? [line, ...about] : [])].slice(0, room);
  }
  return [...head, ...body, ...foot];
}

const HELP = [
  ['Find', [['type', 'search by words; add filters such as tag:react'], ['paste', 'a link, then enter, to fetch a skill'],
    ['tab', 'next category'], ['←', 'back to all categories'], ['shift+tab', 'next view']]],
  ['Act', [['↑ ↓', 'move'], ['space', 'select several'], ['enter', 'review, then copy'], ['→', 'read the skill'],
    ['ctrl+a', 'favorite, collection or category']]],
  ['Marks', [['●', 'selected'], ['✓', 'already in this project'], ['★', 'favorite']]],
  ['Leave', [['esc', 'one step back, then quit'], ['ctrl+c', 'quit at once']]],
];

function helpScreen({ rows, width, scroll }, colors) {
  const { accent, key, hint, rule, bold } = colors;
  const line = rule('─'.repeat(width));
  const head = [header('Keys', width, colors), line];
  const room = Math.max(1, rows - head.length - 2);
  const all = HELP.flatMap(([title, entries]) => [
    ` ${accent(bold(title))}`,
    ...entries.map(([name, what]) => `   ${key(name.padEnd(11))}${hint(fit(what, Math.max(1, width - 15)))}`),
    '',
  ]).slice(0, -1);
  // Blank lines between groups go first when space is short.
  const body = all.length > room ? all.filter(Boolean) : all;
  const first = clamp(scroll, Math.max(0, body.length - room));
  const shown = body.slice(first, first + room);
  const more = first + room < body.length;
  if (more) shown[shown.length - 1] = hint('   ↓ more');
  const foot = [line, keyLine([['esc back', 0], (more || first > 0) && ['↑↓ scroll', 1]], width, colors)];
  return [...head, ...shown, ...foot];
}

const MENU_HINTS = {
  choose: [['enter confirm', 0], ['↑↓ choose', 1], ['esc back', 0]], category: [['enter move', 0], ['↑↓ choose', 1], ['esc back', 0]],
  name: [['enter create', 0], ['esc back', 0]], confirm: [['enter delete', 0], ['esc keep it', 0]],
};

const PLANNED = {
  install: 'new', update: 'will update', current: 'already up to date', adopt: 'already here',
  edited: 'edited here, will be kept', conflict: 'other files here, will be kept',
};
const DONE = {
  install: 'added', update: 'updated', current: 'already up to date', adopt: 'recorded',
  edited: 'kept: you edited it', conflict: 'kept: other files there',
};
const changes = (rows) => rows.filter((row) => row.action === 'install' || row.action === 'update').length;
const kept = (rows) => rows.filter((row) => row.action === 'edited' || row.action === 'conflict').length;

function resultTitle({ rows, refused }) {
  if (refused) return 'Nothing was copied';
  const added = changes(rows);
  const skipped = kept(rows) ? `, kept ${kept(rows)} of yours` : '';
  if (added) return `✔ Copied ${count(added)}${skipped}`;
  return skipped ? `Nothing copied${skipped}` : '✔ Everything is already up to date';
}

/** The review before copying, and the result after it. */
function sheetLines(state, { rows, width, target }, colors) {
  const { accent, hint, selected, bold, ok, warn, rule } = colors;
  const line = rule('─'.repeat(width));
  const done = state.view === 'result';
  const page = done ? state.result : state.review;
  const nameWidth = Math.max(4, Math.min(30, width - 8));
  const named = (name) => fit(name, nameWidth).padEnd(nameWidth);
  const title = done ? resultTitle(page)
    : page.preset ? `Apply collection ${page.preset}` : `Copy ${count(page.rows.length)}`;
  const lines = [header(title, width, colors), line, hint(fit(` ${done ? 'In   ' : 'Into '}  ${target}`, width))];
  if (done && page.guide?.file) lines.push(hint(fit(` Guide  ${page.guide.file.split(/[\\/]/).pop()} lists what is installed`, width)));
  if (done && page.guide?.note) lines.push(...wrap(page.guide.note, width - 1, 2).map((l) => hint(` ${l}`)));
  lines.push('');

  const entries = [];
  /** A row is plain under the cursor, so the highlight stays unbroken; colored elsewhere. */
  const add = (index, start, aside, paint) => {
    const current = index === page.cursor;
    const plain = fit(`${current ? '›' : ' '} ${start}  ${aside}`, width);
    const text = current ? selected(plain.padEnd(width))
      : plain.length > start.length + 4 ? `${plain.slice(0, start.length + 4)}${paint(plain.slice(start.length + 4))}` : plain;
    entries.push({ item: true, current, text });
  };
  page.rows.forEach(({ name, action }, index) => {
    const blocked = action === 'edited' || action === 'conflict';
    const mark = blocked || (done && page.refused) ? '!' : done ? '✔' : '•';
    const label = done && page.refused ? (blocked ? DONE[action] : 'not copied') : (done ? DONE : PLANNED)[action];
    add(index, `${mark} ${named(name)}`, label, blocked ? warn : done ? ok : hint);
  });
  if (page.related.length) {
    entries.push({ text: '' });
    entries.push({ text: accent(bold(fit(done ? ' Add related skills too?' : ' Also add related skills (optional)', width))) });
    page.related.forEach((item, index) => {
      const mark = page.checked.includes(item.name) ? '●' : '○';
      add(page.rows.length + index, `${mark} ${named(item.name)}`, width >= 60 ? item.useWhen || '' : '', hint);
    });
  }

  const setup = [];
  if (page.commands.length) {
    const label = done ? 'Optional setup, not run:' : page.setup ? 'Setup WILL run after you confirm:' : 'Setup is off. It would run:';
    setup.push('', (page.setup && !done ? warn : hint)(fit(` ${label}`, width)), ...page.commands.map((command) => fit(`   ${command}`, width)));
  }

  const ticked = page.checked.length;
  const enter = done ? (ticked ? `enter add ${count(ticked, 'skill')}` : 'enter done')
    : `enter copy${ticked ? ` +${ticked} related` : ''}`;
  const keys = [
    keyLine([[enter, 0], [done ? 'esc back to list' : 'esc back', 0], done && ['ctrl+c quit', 2]], width, colors),
    keyLine([
      page.related.length && ['space tick related', 0], page.related.length && ['1 all', 1],
      !done && page.preset && page.commands.length && ['2 setup on/off', 0], ['↑↓ move', 2],
    ], width, colors),
  ];
  if (state.message) keys[1] = ` ${warn(fit(state.message, width - 1))}`;
  const footer = [line, ...keys];
  const body = lines.slice(0, Math.max(2, rows - footer.length - 1));
  const room = Math.max(1, rows - body.length - footer.length - setup.length);
  body.push(...windowed(entries, room, width, hint), ...setup);
  return [...body.slice(0, rows - footer.length), ...footer];
}

/** The "Add to" screen. */
function menuLines(state, { rows, width }, colors) {
  const { hint, selected, warn, rule } = colors;
  const line = rule('─'.repeat(width));
  const { names, step, cursor } = state.menu;
  const what = names.length === 1 ? names[0] : count(names.length);
  const lines = [header(`${step === 'category' ? 'Move' : 'Add to'} · ${what}`, width, colors), line];
  if (names.length > 1) lines.push(...wrap(names.join(', '), width - 1, 2).map((l) => hint(` ${l}`)), '');
  const footer = [line, state.message ? ` ${warn(fit(state.message, width - 1))}` : keyLine(MENU_HINTS[step], width, colors)];
  const room = Math.max(1, rows - lines.length - footer.length);
  if (step === 'name') {
    lines.push(fit(' Name of the new collection:', width), ` › ${fit(`${state.menu.text}▏`, width - 3)}`);
  } else if (step === 'confirm') {
    lines.push(...wrap(`This removes the last of ${state.menu.collection}. Delete the collection?`, width - 1, 2).map((l) => ` ${l}`));
    if (state.menu.replaces) lines.push(...wrap('The built-in collection of that name comes back.', width - 1, 2).map((l) => ` ${l}`));
  } else {
    const entries = menuEntries(state).map((entry, index) => {
      const current = index === cursor;
      const start = `${current ? '›' : ' '} ${entry.label.padEnd(36)}`;
      const row = fit(`${start}${entry.note ? `  ${entry.note}` : ''}`, width);
      const text = current ? selected(row.padEnd(width))
        : row.length > start.length ? `${row.slice(0, start.length)}${hint(row.slice(start.length))}` : row;
      return { item: true, current, text };
    });
    lines.push(...windowed(entries, room, width, hint));
  }
  // The footer stays on screen, whatever the height.
  return [...lines.slice(0, rows - footer.length), ...footer];
}

export function render(state, { columns = 80, rows = 24, target = '', colors: given = theme() } = {}) {
  const width = Math.max(20, columns - 2);
  const colors = roles(given);
  const { hint, rule } = colors;
  const line = rule('─'.repeat(width));
  let lines;
  if (state.view === 'fetch') {
    lines = renderFetch(state.fetch, { columns, rows }, colors);
  } else if (state.view === 'review' || state.view === 'result') {
    lines = sheetLines(state, { rows, width, target }, colors);
  } else if (state.view === 'menu') {
    lines = menuLines(state, { rows, width }, colors);
  } else if (state.view === 'help') {
    lines = helpScreen({ rows, width, scroll: state.scroll }, colors);
  } else if (state.view === 'preview') {
    const current = visible(state)[state.cursor];
    const kind = tabOf(state) === 'presets' ? 'collection' : current.kind === 'doc' ? 'doc' : 'SKILL.md';
    const room = Math.max(1, rows - 4);
    const last = Math.min(state.preview.length, state.scroll + room);
    const range = `lines ${Math.min(state.scroll + 1, last)}–${last} of ${state.preview.length}`;
    lines = [
      header(`${current.name} / ${kind}`, width, colors), line,
      ...state.preview.slice(state.scroll, state.scroll + room).map((l) => fit(` ${l}`, width)), line,
      keyLine([['esc back to list', 0], ['↑↓ scroll', 1], ['space page', 2], [range, 3]], width, colors),
    ];
  } else {
    lines = listScreen(state, { rows, width, target }, colors);
  }
  return lines.slice(0, rows).map((l) => l ?? hint(''));
}

function previewOf(item) {
  if (!item.kind) {
    return [item.title, '', 'Items:', ...item.items.map((n) => `  ${n}`),
      ...(item.commands.length ? ['', 'Optional setup:', ...item.commands.map((c) => `  ${c}`)] : [])];
  }
  const file = entryFile(item.dir, item.kind);
  return fs.existsSync(file) ? readText(file).split('\n') : ['Nothing to preview'];
}

/** Runs the palette on the alternate screen and resolves with what the user chose. */
export function openPalette({ library, installed, outdated, presets, target, organize, copy, reload, fetchSource }) {
  const driver = fetchDriver(fetchSource);
  // Copies, saves or fetches what was asked for and stays open. A refused change is shown, not thrown.
  const apply = async (asked) => {
    const { effect } = asked;
    if (effect.type === 'fetch') {
      const page = await driver.perform(asked.fetch);
      return { ...asked, fetch: page, effect: null };
    }
    try {
      if (effect.type === 'fetched') {
        driver.close();
        const { saved, savedTo, added } = effect.page;
        const names = saved.map((s) => s.name);
        return {
          ...refresh(asked, reload(), names.length ? `Fetched ${names.join(', ')}.` : 'Nothing was saved.'),
          fetched: [...asked.fetched, ...(savedTo === 'library' ? names : [])],
          copied: [...new Set([...asked.copied, ...(savedTo === 'project' || added ? names : [])])],
        };
      }
      if (effect.type === 'copy') {
        const result = copy(effect);
        return copiedState(asked, reload(), result);
      }
      const message = organize(effect);
      return refresh(asked, reload(), message);
    } catch (error) {
      if (!(error instanceof UserError) && !error.code) throw error;
      return refresh(asked, reload(), error.message);
    }
  };
  const colors = terminalTheme();
  const start = createState(library, installed, { presets, outdated });
  return runScreen({
    state: colors.limited ? { ...start, message: 'Only basic colors in this terminal. Run "voidspell doctor" for the fix.' } : start,
    reduce: (state, key, text) => reduce(state, key, text, previewOf, (request) => copy(request, { dry: true })),
    perform: apply,
    render: (state, size) => render(state, { ...size, target, colors }),
  }).then((state) => ({ ...state.done, copied: state.copied, fetched: state.fetched, guide: state.guide }))
    .finally(() => driver.close());
}
