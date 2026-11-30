/** Layout B: a search-first command palette. State and drawing are pure so they can be tested. */
import fs from 'node:fs';
import readline from 'node:readline';
import { entryFile } from '../catalog.js';
import { parseQuery, search } from '../query.js';
import { clean, isSafeName, readText, UserError } from '../util.js';
import { theme } from './theme.js';

// Collections are presets: the id and the command keep that name.
export const VIEWS = [
  { id: 'library', title: 'Library' }, { id: 'favorites', title: 'Favorites' }, { id: 'mine', title: 'My items' },
  { id: 'presets', title: 'Collections' }, { id: 'installed', title: 'Installed' },
];

export function createState({ categories, items }, installed = new Set(), { presets = [], outdated = new Set() } = {}) {
  return {
    categories, items, presets, installed, outdated, query: '', category: null, tab: 0, cursor: 0, selected: new Set(),
    view: 'list', scroll: 0, preview: [], menu: null, effect: null, message: '', done: null,
    review: null, result: null, copied: [], guide: null,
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

const clamp = (n, max) => Math.max(0, Math.min(n, max));
const BACK = ['escape', 'left', 'backspace'];
const count = (n, noun = 'item') => `${n} ${noun}${n === 1 ? '' : 's'}`;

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
    const entry = { label: `▸ ${remove ? 'Remove from' : 'Add to'} ${preset.name}`, note };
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
      label: `★ ${favorite ? 'Remove from' : 'Add to'} Favorites`, note: '',
      effect: { type: 'favorite', names, on: !favorite },
    },
    ...collections,
    { label: '+ New collection…', note: '', step: 'name' },
    { label: '⇄ Change category…', note: '', step: 'category' },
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
    selected: new Set([...state.selected].filter((name) => names.has(name))), view: 'list', menu: null, effect: null, message,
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
  if (text === 'a') {
    const every = page.related.map((item) => item.name);
    return { ...page, checked: page.checked.length === every.length ? [] : every };
  }
  return null;
}

function reduceReview(state, next, name, text) {
  const page = state.review;
  const moved = onSheet(page, name, text);
  if (moved) return { ...next, review: moved };
  if (text === 's' && page.preset && page.commands.length) return { ...next, review: { ...page, setup: !page.setup } };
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
  if (state.view === 'menu') return reduceMenu(state, next, name, key, text);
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
    if (state.query.split(/[\s,]+/).pop().includes(':')) return typed(`${state.query} `);
    if (!current || presets) return next;
    const selected = new Set(state.selected);
    if (!selected.delete(current.name)) selected.add(current.name);
    return { ...next, selected };
  }
  if (name === 'right') return current ? { ...next, view: 'preview', scroll: 0, preview: loadPreview(current) } : next;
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
  if (text && text.length === 1 && text > ' ' && !key?.ctrl && !key?.meta) return typed(state.query + text);
  return next;
}

const fit = (text, width) => {
  const chars = [...clean(text).replace(/\t/g, '  ')];
  return chars.length > width ? `${chars.slice(0, Math.max(0, width - 1)).join('')}…` : chars.join('');
};

function wrap(text, width, limit) {
  const lines = [''];
  for (const word of clean(text).split(/\s+/)) {
    const line = lines[lines.length - 1];
    if (line && `${line} ${word}`.length > width) lines.push(word);
    else lines[lines.length - 1] = line ? `${line} ${word}` : word;
  }
  const kept = lines.slice(0, limit);
  // Text that does not fit ends in "…" instead of stopping without a sign.
  if (lines.length > limit) kept[limit - 1] = `${kept[limit - 1]} ${lines.slice(limit).join(' ')}`;
  return kept.map((line) => fit(line, width));
}

const SOURCES = { builtin: 'built-in', mine: 'mine', fetched: 'fetched' };

/** The line that says where you are, and how to get back. */
function location(state, list, width) {
  if (tabOf(state) === 'presets') return fit(`Collections · ${count(list.length, 'collection')}`, width);
  const pool = poolOf(state).length;
  const categories = categoriesOf(state);
  const category = activeCategory(state);
  if (!category) {
    const shown = state.query ? `${list.length} of ${count(pool)}` : count(pool);
    const noun = categories.length === 1 ? 'category' : 'categories';
    return fit(`All categories · ${categories.length} ${noun} · ${shown}`, width);
  }
  const total = poolOf(state).filter((item) => item.category === category.id).length;
  const shown = state.query ? `${list.length} of ${count(total)}` : count(total);
  const back = `‹ All (${pool})`;
  const position = `${categories.indexOf(category) + 1} of ${categories.length} · ${shown}`;
  const room = width - back.length - position.length - 6;
  // In a narrow window the position matters more than the title.
  return fit(room >= 8 ? `${back}   ${fit(category.title, room)}   ${position}` : `${back}  ${position}`, width);
}

function itemRow(state, item, width) {
  const nameWidth = Math.max(4, Math.min(28, width - 8));
  const mark = state.selected.has(item.name) ? '◉' : '○';
  const flags = `${state.installed.has(item.name) ? '✓' : ' '}${item.favorite ? '★' : ' '}`;
  const tags = [item.kind === 'doc' ? 'doc' : '', item.source && item.source !== 'builtin' ? item.source : '']
    .filter(Boolean).map((tag) => `[${tag}] `).join('');
  const start = ` ${mark} ${fit(item.name, nameWidth).padEnd(nameWidth)} ${flags}`;
  return fit(width >= 60 || tags ? `${start}  ${tags}${width >= 60 ? item.useWhen || '' : ''}` : start, width);
}

/**
 * The rows of the list: headings and items, cut to `room` lines around the cursor.
 * A cut end says how many items are beyond it.
 */
function listLines(state, list, room, width, { accent, hint, selected }) {
  const presets = tabOf(state) === 'presets';
  const grouped = isGrouped(state);
  const entries = [];
  list.forEach((item, index) => {
    if (grouped && item.category !== list[index - 1]?.category) {
      const title = state.categories.find((c) => c.id === item.category)?.title || item.category;
      const total = list.filter((i) => i.category === item.category).length;
      entries.push({ text: accent(fit(` ${title.toUpperCase()} (${total})`, width)) });
    }
    let row;
    if (presets) {
      const nameWidth = Math.max(4, Math.min(28, width - 8));
      const about = `${item.home === 'vault' ? '[mine] ' : ''}${item.title}`;
      row = fit(` ▸ ${fit(item.name, nameWidth).padEnd(nameWidth)}${width >= 60 ? `  ${about}` : ''}`, width);
    } else row = itemRow(state, item, width);
    entries.push({ item: true, current: index === state.cursor, text: index === state.cursor ? selected(row.padEnd(width)) : row });
  });
  return windowed(entries, room, width, hint);
}

/** At most `room` lines around the current entry, saying how many items a cut end hides. */
function windowed(entries, room, width, hint) {
  const at = entries.findIndex((entry) => entry.current);
  const first = clamp(at - Math.floor(room / 2), Math.max(0, entries.length - room));
  const shown = entries.slice(first, first + room).map((entry) => entry.text);
  if (room >= 3) {
    const items = (part) => part.filter((entry) => entry.item).length;
    if (first > 0) shown[0] = hint(fit(`   ↑ ${items(entries.slice(0, first + 1))} more`, width));
    if (first + room < entries.length) shown[room - 1] = hint(fit(`   ↓ ${items(entries.slice(first + room - 1))} more`, width));
  }
  return shown;
}

/**
 * Joins key hints. In a narrow window whole hints are left out, highest rank first,
 * so that the ways to act and to go back stay readable.
 */
function hintLine(parts, width) {
  let kept = parts.filter(Boolean);
  const text = () => kept.map(([label]) => label).join('  ');
  while (text().length > width && kept.some(([, rank]) => rank)) {
    const highest = Math.max(...kept.map(([, rank]) => rank));
    kept = kept.filter(([, rank]) => rank !== highest);
  }
  return text();
}

function listHints(state, current, width) {
  const escape = [`esc ${state.query ? 'clear search' : activeCategory(state) ? 'back' : 'quit'}`, 0];
  if (tabOf(state) === 'presets') {
    return [
      hintLine([['type to search', 1], ['shift+tab next view', 0], state.selected.size && ['ctrl+a add to', 2]], width),
      hintLine([['↑↓ move', 3], ['→ details', 2], ['enter apply', 0], escape], width),
    ];
  }
  const inside = activeCategory(state);
  return [
    hintLine([['type to search (word,word)', 1], [`tab ${inside ? 'next ' : ''}category`, 0], ['shift+tab view', 0]], width),
    hintLine([
      ['space select', 2], current && ['ctrl+a add to', 1], current && ['→ preview', 4], inside && ['← all categories', 3],
      ['enter copy', 0], escape,
    ], width),
  ];
}

function emptyText(state) {
  if (state.query) return 'Nothing matches. Esc clears the search.';
  if (tabOf(state) === 'favorites') return 'No favorites yet. Highlight an item and press ctrl+a.';
  if (tabOf(state) === 'mine') return 'Nothing of your own yet. Try: voidspell create <name>';
  if (tabOf(state) === 'installed') return 'Nothing copied into this project yet.';
  if (tabOf(state) === 'presets') return 'No collections yet. Select items in Library, then press ctrl+a.';
  return 'Nothing here yet.';
}

/** The view names, with the current one in brackets; only the current one when narrow. */
function tabs(state, width, { accent, hint, bold }) {
  const full = VIEWS.map((v, i) => (i === state.tab ? `[${v.title}]` : v.title)).join('  ');
  if (full.length + 14 > width) return `${accent('◆ VoidSpell')} ${bold(fit(`[${VIEWS[state.tab].title}]`, width - 12))}`;
  return `${accent('◆ VoidSpell')}  ${VIEWS.map((v, i) => (i === state.tab ? bold(`[${v.title}]`) : hint(v.title))).join('  ')}`;
}

const MENU_HINTS = {
  choose: '↑↓ choose  enter confirm  ← back', category: '↑↓ choose  enter move  ← back',
  name: 'enter create  ← back', confirm: 'enter delete  ← keep it',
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
function sheetLines(state, { rows, width, target }, colors, heading, rule) {
  const { accent, hint, selected } = colors;
  const done = state.view === 'result';
  const page = done ? state.result : state.review;
  const nameWidth = Math.max(4, Math.min(28, width - 8));
  const named = (name) => fit(name, nameWidth).padEnd(nameWidth);
  const title = done ? resultTitle(page)
    : page.preset ? `Apply collection ${page.preset}` : `Copy ${count(page.rows.length)}`;
  const lines = [heading(title), rule, hint(fit(`${done ? 'In   ' : 'Into '}  ${target}`, width))];
  if (done && page.guide?.file) lines.push(hint(fit(`Guide  ${page.guide.file.split(/[\\/]/).pop()} lists what is installed`, width)));
  if (done && page.guide?.note) lines.push(...wrap(page.guide.note, width, 2).map((line) => hint(line)));
  lines.push('');

  const entries = [];
  const add = (index, row) => entries.push({
    item: true, current: index === page.cursor, text: index === page.cursor ? selected(row.padEnd(width)) : row,
  });
  page.rows.forEach(({ name, action }, index) => {
    const blocked = action === 'edited' || action === 'conflict';
    const mark = blocked || (done && page.refused) ? '!' : done ? '✔' : '•';
    const label = done && page.refused ? (blocked ? DONE[action] : 'not copied') : (done ? DONE : PLANNED)[action];
    add(index, fit(` ${mark} ${named(name)}  ${label}`, width));
  });
  if (page.related.length) {
    entries.push({ text: '' });
    entries.push({ text: accent(fit(done ? 'Add related skills too?' : 'Also add related skills (optional)', width)) });
    page.related.forEach((item, index) => {
      const mark = page.checked.includes(item.name) ? '◉' : '○';
      add(page.rows.length + index, fit(` ${mark} ${named(item.name)}  ${width >= 60 ? item.useWhen || '' : ''}`, width));
    });
  }

  const setup = [];
  if (page.commands.length) {
    const label = done ? 'Optional setup, not run:' : page.setup ? 'Setup WILL run after you confirm:' : 'Setup is off. It would run:';
    setup.push('', hint(fit(label, width)), ...page.commands.map((command) => fit(`  ${command}`, width)));
  }

  const ticked = page.checked.length;
  const enter = done ? (ticked ? `enter add ${count(ticked, 'skill')}` : 'enter done')
    : `enter copy${ticked ? ` +${ticked} related` : ''}`;
  const keys = [
    hintLine([
      ['↑↓ move', 2], page.related.length && ['space tick related', 0], page.related.length && ['a all', 1],
      !done && page.preset && page.commands.length && ['s setup on/off', 0],
    ], width),
    hintLine([[enter, 0], [done ? '← back to list' : '← back', 0], done && ['ctrl+c quit', 2]], width),
  ];
  if (state.message) keys[0] = state.message;
  const footer = [rule, ...keys.map((line) => hint(fit(line, width)))];
  const body = lines.slice(0, Math.max(2, rows - footer.length - 1));
  const room = Math.max(1, rows - body.length - footer.length - setup.length);
  body.push(...windowed(entries, room, width, hint), ...setup);
  return [...body.slice(0, rows - footer.length), ...footer];
}

/** The "Add to" screen. */
function menuLines(state, { rows, width }, colors, heading, rule) {
  const { hint, selected } = colors;
  const { names, step, cursor } = state.menu;
  const what = names.length === 1 ? names[0] : count(names.length);
  const lines = [heading(`${step === 'category' ? 'Move' : 'Add to'} · ${what}`), rule];
  if (names.length > 1) lines.push(...wrap(names.join(', '), width, 2).map((line) => hint(line)), '');
  const footer = [rule, hint(fit(state.message || MENU_HINTS[step], width))];
  const room = Math.max(1, rows - lines.length - footer.length);
  if (step === 'name') {
    lines.push(fit('Name of the new collection:', width), `› ${fit(`${state.menu.text}▏`, width - 2)}`);
  } else if (step === 'confirm') {
    lines.push(...wrap(`This removes the last of ${state.menu.collection}. Delete the collection?`, width, 2));
    if (state.menu.replaces) lines.push(...wrap('The built-in collection of that name comes back.', width, 2));
  } else {
    const entries = menuEntries(state).map((entry, index) => {
      const row = fit(` ${entry.label.padEnd(36)}${entry.note ? `  ${entry.note}` : ''}`, width);
      return { item: true, current: index === cursor, text: index === cursor ? selected(row.padEnd(width)) : row };
    });
    lines.push(...windowed(entries, room, width, hint));
  }
  // The footer stays on screen, whatever the height.
  return [...lines.slice(0, rows - footer.length), ...footer];
}

export function render(state, { columns = 80, rows = 24, target = '', colors = theme() } = {}) {
  const width = Math.max(20, columns - 2);
  const { accent, hint, selected, bold } = colors;
  const rule = accent('─'.repeat(width));
  const title = (id) => state.categories.find((c) => c.id === id)?.title || id;
  const presets = tabOf(state) === 'presets';
  const heading = (text) => `${accent('◆ VoidSpell ›')} ${bold(fit(text, width - 14))}`;
  const lines = [];
  if (state.view === 'review' || state.view === 'result') {
    lines.push(...sheetLines(state, { rows, width, target }, colors, heading, rule));
  } else if (state.view === 'menu') {
    lines.push(...menuLines(state, { rows, width }, colors, heading, rule));
  } else if (state.view === 'preview') {
    const current = visible(state)[state.cursor];
    lines.push(heading(`${current.name} / ${presets ? 'collection' : current.kind === 'doc' ? 'doc' : 'SKILL.md'}`), rule);
    const room = Math.max(1, rows - 4);
    lines.push(...state.preview.slice(state.scroll, state.scroll + room).map((l) => fit(l, width)));
    const last = Math.min(state.preview.length, state.scroll + room);
    const range = `lines ${Math.min(state.scroll + 1, last)}–${last} of ${state.preview.length}`;
    lines.push(rule, hint(fit(`↑↓ scroll  space page  ← back to list   ${range}`, width)));
  } else {
    const list = visible(state);
    const picked = state.selected.size ? `  ${state.selected.size} selected` : '';
    // A long search shows its end, where the typing happens.
    const typed = [...state.query];
    const space = Math.max(2, width - 18);
    const query = typed.length > space ? `…${typed.slice(1 - space).join('')}` : state.query;
    lines.push(tabs(state, width, colors));
    lines.push(`${accent('›')} ${fit(query, space)}▏${hint(picked)}`);
    lines.push(hint(location(state, list, width)), rule);
    const current = list[state.cursor];
    // Smaller windows give up detail first, so the list keeps its room.
    const details = rows >= 20 ? 2 : rows >= 14 ? 1 : 0;
    const keys = listHints(state, current, width);
    if (rows < 12) keys.shift();
    if (state.message) keys[0] = state.message;
    const reserved = 4 + [0, 3, 6][details] + 1 + keys.length;
    const room = Math.max(1, rows - reserved);
    lines.push(...listLines(state, list, room, width, colors));
    if (!list.length) lines.push(hint(fit(` ${emptyText(state)}`, width)));
    if (details && current && presets) {
      lines.push(rule, ...wrap(`Contains: ${current.items.join(', ')}`, width, details === 2 ? 3 : 1));
      if (current.commands.length) lines.push(hint(fit(`Optional setup: ${current.commands.join(' ; ')}`, width)));
    } else if (details && current) {
      lines.push(rule, ...wrap(`Use when: ${current.useWhen}`, width, details));
      if (details === 2 && current.notFor) lines.push(hint(fit(`Not for: ${current.notFor}`, width)));
      const about = [
        `Source: ${SOURCES[current.source] || (current.home === 'vault' ? 'mine' : 'built-in')}`,
        current.kind === 'doc' ? 'doc' : '', title(current.category),
        current.tags?.length ? `Tags: ${current.tags.join(', ')}` : '',
        current.related?.length ? `Related: ${current.related.join(', ')}` : '',
      ].filter(Boolean).join('  ·  ');
      lines.push(...wrap(about, width, details).map((line) => hint(line)));
    }
    lines.push(rule, ...keys.map((line) => hint(fit(line, width))));
  }
  return lines.slice(0, rows);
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
export function openPalette({ library, installed, outdated, presets, target, organize, copy, reload }) {
  const { stdin, stdout } = process;
  let state = createState(library, installed, { presets, outdated });
  const draw = () => {
    const lines = render(state, { columns: stdout.columns, rows: stdout.rows, target });
    // The cursor is hidden on every draw: some terminals bring it back.
    stdout.write(`\x1b[?25l\x1b[H${lines.map((line) => `${line}\x1b[K`).join('\n')}\x1b[J`);
  };
  // Copies or saves what was asked for and stays open. A refused change is shown, not thrown.
  const apply = (asked) => {
    try {
      if (asked.effect.type === 'copy') {
        const result = copy(asked.effect);
        return copiedState(asked, reload(), result);
      }
      const message = organize(asked.effect);
      return refresh(asked, reload(), message);
    } catch (error) {
      if (!(error instanceof UserError) && !error.code) throw error;
      return refresh(asked, reload(), error.message);
    }
  };
  return new Promise((resolve, reject) => {
    // Order matters on Windows. Leaving raw mode while the keyboard is still being read starts a
    // normal read, and cancelling that one on exit can crash the shell (exit code 259). So reading
    // stops first, and raw mode is switched off once it has stopped.
    const leave = (finish) => {
      stdin.off('keypress', onKey);
      stdout.off('resize', draw);
      stdout.write('\x1b[?25h\x1b[?1049l');
      stdin.pause();
      setImmediate(() => {
        if (stdin.isTTY) stdin.setRawMode(false);
        finish();
      });
    };
    function onKey(text, key) {
      try {
        state = reduce(state, key, text, previewOf, (request) => copy(request, { dry: true }));
        if (state.effect) state = apply(state);
        if (state.done) leave(() => resolve({ ...state.done, copied: state.copied, guide: state.guide }));
        else draw();
      } catch (error) {
        leave(() => reject(error));
      }
    }
    readline.emitKeypressEvents(stdin);
    stdin.setRawMode(true);
    stdin.on('keypress', onKey);
    stdout.on('resize', draw);
    stdin.resume();
    stdout.write('\x1b[?1049h\x1b[?25l');
    draw();
  });
}
