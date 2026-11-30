/** Loaded before the CLI in tests: a pretend terminal that types the keys in VOIDSPELL_KEYS. */
import { PassThrough } from 'node:stream';

const keys = JSON.parse(process.env.VOIDSPELL_KEYS);
const input = new PassThrough();
input.isTTY = true;
input.setRawMode = () => {};
Object.defineProperty(process, 'stdin', { value: input, configurable: true });
Object.assign(process.stdout, { isTTY: true, columns: 80, rows: 24, getColorDepth: () => 1 });

// A lone Escape is only recognized after a pause, so every key waits a little longer than that.
const type = () => {
  if (!keys.length) return;
  input.write(keys.shift());
  setTimeout(type, 600);
};
input.once('resume', () => setTimeout(type, 50));
