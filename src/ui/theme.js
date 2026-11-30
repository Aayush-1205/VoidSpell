/**
 * Purple and white. Body text keeps the terminal's own color so light terminals stay readable.
 *
 * The default uses the terminal's own magenta. Some terminals turn exact purple shades into
 * their basic blue while reporting that they support them, so those are opt-in.
 */
const SCHEMES = {
  basic: { accent: '95', hint: '35', selected: '45;97' },
  256: { accent: '38;5;99', hint: '38;5;141', selected: '48;5;92;38;5;231' },
  truecolor: { accent: '38;2;139;92;246', hint: '38;2;167;139;250', selected: '48;2;124;58;237;38;2;255;255;255' },
};

export const COLOR_MODES = [...Object.keys(SCHEMES), 'off'];

/** `depth` is what the output supports: below 4 bits (a pipe, a plain terminal) means no color. */
export function theme(env = process.env, depth = process.stdout.getColorDepth?.() ?? 1) {
  const paint = (open) => (text) => `\x1b[${open}m${text}\x1b[0m`;
  const wanted = (env.VOIDSPELL_COLOR || '').toLowerCase();
  if (env.NO_COLOR || env.TERM === 'dumb' || depth < 4 || wanted === 'off') {
    const plain = (text) => text;
    return { accent: plain, hint: plain, selected: paint('7'), bold: plain };
  }
  const scheme = Object.hasOwn(SCHEMES, wanted) ? SCHEMES[wanted] : SCHEMES.basic;
  return { accent: paint(scheme.accent), hint: paint(scheme.hint), selected: paint(scheme.selected), bold: paint('1') };
}
