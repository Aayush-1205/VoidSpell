/**
 * VoidSpell's purple theme, the brand color. Each role has one job, so color means something:
 * body text keeps the terminal's own color, `hint` is secondary text, `accent` marks titles,
 * `selected` marks where you are, and `ok` and `warn` report a state.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const rgb = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(';');
const fg = (hex) => `38;2;${rgb(hex)}`;
const bg = (hex) => `48;2;${rgb(hex)}`;

/** Exact shades, for a dark and a light terminal. Tests measure their contrast. */
export const SHADES = {
  dark: { accent: '#c4a7ff', hint: '#a8a0c0', rule: '#51476f', key: '#ded0ff', ok: '#7ee2a8', warn: '#f5b942' },
  light: { accent: '#5b21b6', hint: '#575069', rule: '#cbc2e3', key: '#4c1d95', ok: '#146c35', warn: '#8a3d0b' },
};
export const SELECTION = { background: '#6d28d9', text: '#ffffff' };

const NUMBERS = {
  dark: { accent: 183, hint: 146, rule: 60, key: 189, ok: 115, warn: 214 },
  light: { accent: 55, hint: 60, rule: 183, key: 54, ok: 22, warn: 94 },
};

function schemeFor(mode, tone) {
  if (mode === 'truecolor') {
    const shades = SHADES[tone];
    const codes = Object.fromEntries(Object.entries(shades).map(([role, hex]) => [role, fg(hex)]));
    return { ...codes, selected: `${bg(SELECTION.background)};${fg(SELECTION.text)}` };
  }
  if (mode === '256') {
    const codes = Object.fromEntries(Object.entries(NUMBERS[tone]).map(([role, n]) => [role, `38;5;${n}`]));
    return { ...codes, selected: '48;5;55;38;5;231' };
  }
  // Sixteen colors: the terminal decides the hues. Secondary text stays in its readable default.
  return { accent: '95', hint: '', rule: '35', key: '95', ok: '32', warn: '33', selected: '45;97' };
}

export const COLOR_MODES = ['truecolor', '256', 'basic', 'off'];

/**
 * `depth` is what the output supports: below 4 bits (a pipe, a plain terminal) means no color.
 * `limited` marks a terminal that passes on only sixteen colors, whatever it claims.
 */
export function theme(env = process.env, depth = process.stdout.getColorDepth?.() ?? 1, { limited = false } = {}) {
  const plain = (text) => text;
  const wanted = (env.VOIDSPELL_COLOR || '').toLowerCase();
  if (env.NO_COLOR || env.TERM === 'dumb' || depth < 4 || wanted === 'off') {
    return {
      color: false, brand: plain, accent: plain, hint: plain, rule: plain, key: plain, ok: plain, warn: plain, bold: plain, tab: plain,
      selected: (text) => `\x1b[7m${text}\x1b[0m`,
    };
  }
  const automatic = limited || depth < 8 ? 'basic' : depth < 24 ? '256' : 'truecolor';
  const mode = COLOR_MODES.includes(wanted) ? wanted : automatic;
  const scheme = schemeFor(mode, env.VOIDSPELL_THEME?.toLowerCase() === 'light' ? 'light' : 'dark');
  const paint = (open) => (open ? (text) => `\x1b[${open}m${text}\x1b[0m` : plain);
  const roles = Object.fromEntries(Object.entries(scheme).map(([role, open]) => [role, paint(open)]));
  return {
    color: true, mode, ...roles, brand: paint(`1;${scheme.accent}`), key: paint(`1;${scheme.key}`), bold: paint('1'),
    // The current view is marked like the cursor row.
    tab: paint(`1;${scheme.selected}`),
  };
}

/**
 * Windows editors can run their terminal through winpty, which drops every color beyond
 * the first sixteen. VoidSpell cannot send an exact purple there.
 */
export function usesWinpty(env = process.env, platform = process.platform) {
  if (platform !== 'win32' || env.WT_SESSION) return false;
  // The full path, so a program of the same name in a project folder is never run.
  const tasklist = path.join(env.SystemRoot || 'C:\\Windows', 'System32', 'tasklist.exe');
  const result = spawnSync(tasklist, ['/FI', 'IMAGENAME eq winpty-agent.exe', '/NH'], { encoding: 'utf8', timeout: 5000 });
  return /winpty-agent\.exe/i.test(result.stdout || '');
}

/** The theme for the terminal VoidSpell is running in. */
export function terminalTheme(env = process.env, depth = process.stdout.getColorDepth?.() ?? 1) {
  // Only asked when it can change the answer.
  const limited = depth >= 8 && !env.VOIDSPELL_COLOR && !env.NO_COLOR && usesWinpty(env);
  return { ...theme(env, depth, { limited }), limited };
}
