/**
 * Loaded before the CLI in tests: a pretend terminal that types the keys in VOIDSPELL_KEYS.
 * A key is a string, or { see, key } to type it only once that text has appeared.
 */
import { PassThrough } from 'node:stream';

const keys = JSON.parse(process.env.VOIDSPELL_KEYS);
const input = new PassThrough();
input.isTTY = true;
// On Windows, leaving raw mode before reading has stopped can crash the shell (exit code 259).
let stopped = false;
input.on('pause', () => process.nextTick(() => { stopped = true; }));
input.on('resume', () => { stopped = false; });
input.setRawMode = (on) => {
  if (!on) process.stdout.write(stopped ? 'RAW-MODE-OFF' : 'RAW-MODE-OFF-WHILE-READING');
};
Object.defineProperty(process, 'stdin', { value: input, configurable: true });
Object.assign(process.stdout, { isTTY: true, columns: 80, rows: 24, getColorDepth: () => 1 });

// Everything shown since the last key.
let seen = '';
const write = process.stdout.write.bind(process.stdout);
process.stdout.write = (chunk, ...rest) => {
  seen += String(chunk);
  return write(chunk, ...rest);
};

// A lone Escape is only recognized after a pause, so every key waits a little longer than that.
let waited = 0;
const type = () => {
  if (!keys.length) return;
  const next = keys[0];
  if (next.see && !seen.includes(next.see)) {
    waited += 100;
    if (waited > 60000) throw new Error(`The screen never showed "${next.see}".`);
    setTimeout(type, 100);
    return;
  }
  keys.shift();
  waited = 0;
  // Keys pressed the instant a screen appears are ignored on purpose, so a person's pause is added.
  setTimeout(() => {
    seen = '';
    input.write(next.see ? next.key : next);
    setTimeout(type, 600);
  }, next.see ? 400 : 0);
};
input.once('resume', () => setTimeout(type, 50));
