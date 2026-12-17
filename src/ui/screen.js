/** What every full-screen view shares: fitting text, lists, key hints and the key loop. */
import readline from 'node:readline';
import { clean } from '../util.js';

export const clamp = (n, max) => Math.max(0, Math.min(n, max));
export const count = (n, noun = 'item') => `${n} ${noun}${n === 1 ? '' : 's'}`;

export const fit = (text, width) => {
  const chars = [...clean(text).replace(/\t/g, '  ')];
  return chars.length > width ? `${chars.slice(0, Math.max(0, width - 1)).join('')}…` : chars.join('');
};

export function wrap(text, width, limit) {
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

/**
 * At most `room` lines around the current entry, saying how many items a cut end hides.
 * Entries are { text, item?, current? }.
 */
export function windowed(entries, room, width, hint) {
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

/** Every color role, whatever the theme given: missing ones fall back to the basic four. */
export const roles = (colors) => ({
  brand: colors.accent, rule: colors.accent, key: colors.bold, ok: colors.accent, warn: colors.bold, tab: colors.bold, ...colors,
});

const TAGLINE = 'agent skills from your terminal';

/** The title line of every screen except the home one: where you are on the left, context on the right. */
export function header(title, width, colors, aside = '') {
  const { brand, hint, bold } = roles(colors);
  const name = ' ✦ VoidSpell';
  const left = title ? `${fit(title, Math.max(1, width - name.length - 5))}` : '';
  const used = name.length + (left ? left.length + 5 : 0);
  const right = aside && width - used >= 12 ? fit(aside, width - used - 3) : '';
  return `${brand(name)}${left ? `  ${hint('›')}  ${bold(left)}` : ''}${right ? `${' '.repeat(width - used - right.length)}${hint(right)}` : ''}`;
}

/**
 * The top of the home screen: the name set into a rule, with what the tool is and the project below.
 * Short or narrow windows get a single line instead.
 */
export function homeHeader(width, rows, colors, aside = '') {
  const { brand, hint } = roles(colors);
  // A line of text with the project note pushed to the right edge, when it fits.
  const withNote = (text, note, before = 0) => {
    const room = width - before - [...text].length - 2;
    return note && room >= note.length + 2 ? `${hint(text)}${' '.repeat(room - note.length)}${hint(note)}` : hint(text);
  };
  if (rows < 22 || width < 44) {
    const text = ` ✦ VoidSpell${width >= 76 ? `   ${TAGLINE}` : ''}`;
    return [brand(text.slice(0, 12)) + withNote(text.slice(12), aside, 12)];
  }
  const title = '──── ✦ VoidSpell ';
  return [brand(title + '─'.repeat(Math.max(0, width - title.length))), withNote(` ${TAGLINE}`, aside)];
}

/**
 * Key hints given as [label, rank], where the label starts with the key: "enter copy".
 * In a narrow window whole hints are left out, highest rank first, so that the ways to
 * act and to go back stay readable.
 */
export function keyLine(parts, width, colors) {
  const { key, hint } = roles(colors);
  const room = width - 1;
  let kept = parts.filter(Boolean);
  const text = () => kept.map(([label]) => label).join('   ');
  while (text().length > room && kept.some(([, rank]) => rank)) {
    const highest = Math.max(...kept.map(([, rank]) => rank));
    kept = kept.filter(([, rank]) => rank !== highest);
  }
  if (text().length > room) return ` ${hint(fit(text(), room))}`;
  return ` ${kept.map(([label]) => {
    const [first, ...rest] = label.split(' ');
    return `${key(first)}${rest.length ? ` ${hint(rest.join(' '))}` : ''}`;
  }).join('   ')}`;
}

/**
 * Runs a view on the alternate screen until `state.done` is set, then resolves with the state.
 * `reduce` handles a key. When it leaves `state.effect`, `perform` carries it out; keys
 * pressed meanwhile are dropped, so they cannot act on a screen that was not yet visible.
 */
export function runScreen({ state: initial, reduce, perform, render, cancel = () => {} }) {
  const { stdin, stdout } = process;
  let state = initial;
  let busy = false;
  let over = false;
  const draw = () => {
    const lines = render(state, { columns: stdout.columns, rows: stdout.rows });
    // The cursor is hidden on every draw: some terminals bring it back.
    stdout.write(`\x1b[?25l\x1b[H${lines.map((line) => `${line}\x1b[K`).join('\n')}\x1b[J`);
  };
  return new Promise((resolve, reject) => {
    // Order matters on Windows. Leaving raw mode while the keyboard is still being read starts a
    // normal read, and cancelling that one on exit can crash the shell (exit code 259). So reading
    // stops first, and raw mode is switched off once it has stopped.
    const leave = (finish) => {
      if (over) return;
      over = true;
      stdin.off('keypress', onKey);
      stdout.off('resize', draw);
      stdout.write('\x1b[?25h\x1b[?1049l');
      stdin.pause();
      setImmediate(() => {
        if (stdin.isTTY) stdin.setRawMode(false);
        finish();
      });
    };
    const settle = () => {
      if (state.done) leave(() => resolve(state));
      else draw();
    };
    const work = async () => {
      busy = true;
      draw();
      // Let the screen appear before work that holds the process, such as copying files.
      await new Promise((done) => setTimeout(done, 20));
      // Redrawn while waiting, so progress moves. Work that never yields simply keeps one frame.
      const ticker = setInterval(() => { if (!over) draw(); }, 100);
      try {
        state = await perform(state);
      } finally {
        clearInterval(ticker);
      }
      if (over) return;
      settle();
      // Keys that arrived during the work are read now, while they are still ignored.
      setTimeout(() => { busy = false; }, 120);
    };
    function onKey(text, key) {
      if (busy) {
        if (key?.ctrl && key.name === 'c') {
          cancel();
          leave(() => resolve({ ...state, done: { action: 'quit' } }));
        }
        return;
      }
      try {
        state = reduce(state, key, text);
        if (state.effect && !state.done) work().catch((error) => leave(() => reject(error)));
        else settle();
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
    if (state.effect) work().catch((error) => leave(() => reject(error)));
    else draw();
  });
}
