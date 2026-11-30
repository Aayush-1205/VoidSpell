/** Purple and white. Body text keeps the terminal's own color so light terminals stay readable. */
export function theme(env = process.env, depth = process.stdout.getColorDepth?.() ?? 1) {
  const level = env.NO_COLOR || env.TERM === 'dumb' ? 1 : depth;
  const paint = (open) => (text) => `\x1b[${open}m${text}\x1b[0m`;
  if (level >= 24) {
    return {
      accent: paint('38;2;139;92;246'), hint: paint('38;2;167;139;250'),
      selected: paint('48;2;124;58;237;38;2;255;255;255'), bold: paint('1'),
    };
  }
  if (level >= 8) {
    return { accent: paint('38;5;99'), hint: paint('38;5;141'), selected: paint('48;5;92;38;5;231'), bold: paint('1') };
  }
  if (level >= 4) return { accent: paint('35'), hint: paint('35'), selected: paint('45;97'), bold: paint('1') };
  const plain = (text) => text;
  return { accent: plain, hint: plain, selected: paint('7'), bold: plain };
}
