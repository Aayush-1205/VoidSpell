/** Layout B: a search-first command palette. State and drawing are pure so they can be tested. */
import fs from 'node:fs';
import readline from 'node:readline';
import { entryFile } from '../catalog.js';
import { search } from '../query.js';
import { clean, readText } from '../util.js';
import { theme } from './theme.js';

export const VIEWS = [
  { id: 'library', title: 'Library' }, { id: 'mine', title: 'My items' },
  { id: 'presets', title: 'Presets' }, { id: 'installed', title: 'Installed' },
];

export function createState({ categories, items }, installed = new Set(), { presets = [], outdated = new Set() } = {}) {
  return {
    categories: [{ id: null, title: 'All categories' }, ...categories.filter((c) => items.some((i) => i.category === c.id))],
    items, presets, installed, outdated, query: '', category: 0, tab: 0, cursor: 0, selected: new Set(),
    view: 'list', scroll: 0, preview: [], setup: false, message: '', done: null,
  };
}

const tabOf = (state) => VIEWS[state.tab].id;

export function visible(state) {
  const tab = tabOf(state);
  if (tab === 'presets') {
    const words = state.query.toLowerCase().split(/[\s,]+/).filter(Boolean);
    return state.presets.filter((p) => words.every((w) => `${p.name} ${p.title}`.toLowerCase().includes(w)));
  }
  const { id } = state.categories[state.category];
  const pool = state.items.filter((item) => (!id || item.category === id)
    && (tab !== 'mine' || item.home === 'vault') && (tab !== 'installed' || state.installed.has(item.name)));
  return search(pool, state.query, { categories: state.categories.slice(1), installed: state.installed, outdated: state.outdated });
}

const chosen = (state) => {
  if (state.selected.size) return state.items.filter((i) => state.selected.has(i.name));
  const current = visible(state)[state.cursor];
  return current ? [current] : [];
};

const clamp = (n, max) => Math.max(0, Math.min(n, max));
const BACK = ['escape', 'left', 'backspace'];

export function reduce(state, key, text, loadPreview = () => []) {
  const next = { ...state, message: '' };
  const name = key?.name === 'enter' ? 'return' : key?.name;
  if (key?.ctrl && name === 'c') return { ...next, done: { action: 'quit' } };
  const presets = tabOf(state) === 'presets';
  if (state.view === 'review') {
    if (presets) {
      const preset = visible(state)[state.cursor];
      if (name === 'return') return { ...next, done: { action: 'preset', name: preset.name, setup: state.setup } };
      if (text === 's' && preset.commands.length) return { ...next, setup: !state.setup };
    } else if (name === 'return') {
      return { ...next, done: { action: 'add', names: chosen(state).map((i) => i.name) } };
    }
    return BACK.includes(name) ? { ...next, view: 'list', setup: false } : next;
  }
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
  const move = (n) => ({ ...next, cursor: clamp(state.cursor + n, Math.max(0, rows.length - 1)) });
  const typed = (query) => ({ ...next, query, cursor: 0 });
  if (name === 'up') return move(-1);
  if (name === 'down') return move(1);
  if (name === 'pageup') return move(-10);
  if (name === 'pagedown') return move(10);
  if (name === 'tab') {
    if (key.shift) return { ...next, tab: (state.tab + 1) % VIEWS.length, cursor: 0 };
    return { ...next, category: (state.category + 1) % state.categories.length, cursor: 0 };
  }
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
    return ready ? { ...next, view: 'review', setup: false } : { ...next, message: 'Nothing to copy.' };
  }
  if (name === 'escape') return state.query ? typed('') : { ...next, done: { action: 'quit' } };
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
  return lines.slice(0, limit).map((line) => fit(line, width));
}

/** The view names, with the current one in brackets; only the current one when narrow. */
function tabs(state, width, { accent, hint, bold }) {
  const full = VIEWS.map((v, i) => (i === state.tab ? `[${v.title}]` : v.title)).join('  ');
  if (full.length + 14 > width) return `${accent('◆ VoidSpell')} ${bold(fit(`[${VIEWS[state.tab].title}]`, width - 12))}`;
  return `${accent('◆ VoidSpell')}  ${VIEWS.map((v, i) => (i === state.tab ? bold(`[${v.title}]`) : hint(v.title))).join('  ')}`;
}

export function render(state, { columns = 80, rows = 24, target = '', colors = theme() } = {}) {
  const width = Math.max(20, columns - 2);
  const { accent, hint, selected, bold } = colors;
  const rule = accent('─'.repeat(width));
  const title = (id) => state.categories.find((c) => c.id === id)?.title || id;
  const presets = tabOf(state) === 'presets';
  const heading = (text) => `${accent('◆ VoidSpell ›')} ${bold(fit(text, width - 14))}`;
  const lines = [];
  if (state.view === 'preview') {
    const current = visible(state)[state.cursor];
    lines.push(heading(`${current.name} / ${presets ? 'preset' : current.kind === 'doc' ? 'doc' : 'SKILL.md'}`), rule);
    lines.push(...state.preview.slice(state.scroll, state.scroll + Math.max(1, rows - 4)).map((l) => fit(l, width)));
    lines.push(rule, hint(fit('↑↓ scroll  space page  ← back', width)));
  } else if (state.view === 'review' && presets) {
    const preset = visible(state)[state.cursor];
    lines.push(heading(`Apply preset ${preset.name}`), rule, hint(fit(`To ${target}`, width)), '');
    const room = Math.max(1, rows - 12);
    lines.push(...preset.items.slice(0, room).map((n) => fit(`  ◉ ${n}${state.installed.has(n) ? '  (installed: will update)' : ''}`, width)));
    if (preset.items.length > room) lines.push(hint(`  and ${preset.items.length - room} more`));
    if (preset.commands.length) {
      lines.push('', hint(fit(state.setup ? 'Setup WILL run after you confirm:' : 'Setup is off. It would run:', width)));
      lines.push(...preset.commands.map((c) => fit(`  ${c}`, width)));
    }
    lines.push(rule, hint(fit(`enter apply  ${preset.commands.length ? 's setup on/off  ' : ''}← back`, width)));
  } else if (state.view === 'review') {
    const picks = chosen(state);
    const names = new Set(picks.map((i) => i.name));
    const related = [...new Set(picks.flatMap((i) => i.related || []))].filter((n) => !names.has(n) && !state.installed.has(n));
    lines.push(heading(`Copy ${picks.length} item${picks.length === 1 ? '' : 's'}`), rule);
    lines.push(hint(fit(`To ${target}`, width)), '');
    const room = Math.max(1, rows - 11);
    lines.push(...picks.slice(0, room).map((i) => fit(`  ◉ ${i.name}${state.installed.has(i.name) ? '  (installed: will update)' : ''}`, width)));
    if (picks.length > room) lines.push(hint(`  and ${picks.length - room} more`));
    if (related.length) lines.push('', hint('Related, not copied:'), ...wrap(related.join(', '), width - 2, 3).map((l) => `  ${l}`));
    lines.push(rule, hint(fit('enter copy  ← back', width)));
  } else {
    const list = visible(state);
    const count = state.selected.size ? `  ${state.selected.size} selected` : '';
    lines.push(tabs(state, width, colors));
    lines.push(`${accent('›')} ${fit(state.query, width - 18)}▏${hint(count)}`);
    const scope = presets ? 'Presets' : state.categories[state.category].title;
    lines.push(hint(fit(`${scope} · ${list.length} ${presets ? 'presets' : 'items'}`, width)), rule);
    const details = rows >= 16 ? 5 : 0;
    const room = Math.max(1, rows - 6 - details);
    const first = clamp(state.cursor - Math.floor(room / 2), Math.max(0, list.length - room));
    const nameWidth = Math.min(28, width - 6);
    for (const [offset, item] of list.slice(first, first + room).entries()) {
      const mark = presets ? '▸' : state.selected.has(item.name) ? '◉' : '○';
      const here = !presets && state.installed.has(item.name) ? '✓' : ' ';
      let row = ` ${mark} ${fit(item.name, nameWidth).padEnd(nameWidth)} ${here}`;
      if (width >= 70) {
        const extra = presets ? item.title : `${title(item.category).slice(0, 22).padEnd(22)}  ${item.source || ''}${item.favorite ? ' ★' : ''}`;
        row += `  ${extra}`;
      }
      row = fit(row, width);
      lines.push(first + offset === state.cursor ? selected(row.padEnd(width)) : row);
    }
    if (!list.length) lines.push(hint(fit(' Nothing matches. Esc clears the search.', width)));
    const current = list[state.cursor];
    if (details && current && presets) {
      lines.push(rule, ...wrap(`Contains: ${current.items.join(', ')}`, width, 3));
      if (current.commands.length) lines.push(hint(fit(`Optional setup: ${current.commands.join(' ; ')}`, width)));
    } else if (details && current) {
      lines.push(rule, ...wrap(`Use when: ${current.useWhen}`, width, 2));
      if (current.notFor) lines.push(hint(fit(`Not for: ${current.notFor}`, width)));
      const extra = [
        current.kind === 'doc' ? 'doc' : '', current.tags?.length ? `Tags: ${current.tags.join(', ')}` : '',
        current.related?.length ? `Related: ${current.related.join(', ')}` : '',
      ].filter(Boolean).join('  ·  ');
      if (extra) lines.push(hint(fit(extra, width)));
    }
    const keys = presets ? 'shift+tab view  → details  enter apply  esc quit'
      : 'type or tag: filter  tab category  shift+tab view  space select  → preview  enter copy  esc quit';
    lines.push(rule, hint(fit(state.message || keys, width)));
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
export function openPalette({ library, installed, outdated, presets, target }) {
  const { stdin, stdout } = process;
  let state = createState(library, installed, { presets, outdated });
  const draw = () => {
    const lines = render(state, { columns: stdout.columns, rows: stdout.rows, target });
    stdout.write(`\x1b[H${lines.map((line) => `${line}\x1b[K`).join('\n')}\x1b[J`);
  };
  return new Promise((resolve, reject) => {
    const restore = () => {
      stdin.off('keypress', onKey);
      stdout.off('resize', draw);
      if (stdin.isTTY) stdin.setRawMode(false);
      stdin.pause();
      stdout.write('\x1b[?25h\x1b[?1049l');
    };
    function onKey(text, key) {
      try {
        state = reduce(state, key, text, previewOf);
        if (state.done) { restore(); resolve(state.done); } else draw();
      } catch (error) {
        restore();
        reject(error);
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
