#!/usr/bin/env node
/**
 * Draws VoidSpell's own screens into SVG pictures for the README (docs/images/*.svg).
 * The text comes straight from the render functions, so the pictures cannot drift from the tool.
 * Needs the built-in library (library/) and, for the link check picture, a network connection.
 * Run: node scripts/screenshots.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// A throwaway vault, so nothing of the maintainer's own is shown or touched.
process.env.VOIDSPELL_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'voidspell-shots-'));
const load = (file) => import(pathToFileURL(path.join(root, file)).href);

const { library } = await load('src/catalog.js');
const { createState, previewOf, reduce, render } = await load('src/ui/palette.js');
const { openPage, renderFetch, checkLink } = await load('src/ui/fetch.js');
const { openSource } = await load('src/fetching.js');
const { theme } = await load('src/ui/theme.js');

const colors = theme({ COLORTERM: 'truecolor' }, 24);
const out = path.join(root, 'docs', 'images');
fs.mkdirSync(out, { recursive: true });

// ---- ANSI text to SVG ------------------------------------------------------------------------
const BASIC = ['#1c1c28', '#e06c75', '#98c379', '#e5c07b', '#61afef', '#c678dd', '#56b6c2', '#dcdfe4'];
const BRIGHT = ['#5c6370', '#ff7b86', '#b5e890', '#ffd68a', '#82c0ff', '#e29cf5', '#7ad6e0', '#ffffff'];
function xterm(n) {
  if (n < 8) return BASIC[n];
  if (n < 16) return BRIGHT[n - 8];
  if (n < 232) {
    const step = (v) => (v ? 55 + v * 40 : 0);
    const c = n - 16;
    return `rgb(${step(Math.floor(c / 36))},${step(Math.floor(c / 6) % 6)},${step(c % 6)})`;
  }
  const g = 8 + (n - 232) * 10;
  return `rgb(${g},${g},${g})`;
}
const BG = '#14101f';
const FG = '#e6e1f0';
const escapeXml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function parse(line) {
  const runs = [];
  let style = { fg: null, bg: null, bold: false, dim: false, reverse: false };
  let text = '';
  const flush = () => { if (text) runs.push({ text, ...style }); text = ''; };
  const pattern = /\x1b\[([0-9;]*)m|([^\x1b]+)/g;
  for (let m = pattern.exec(line); m; m = pattern.exec(line)) {
    if (m[2] !== undefined) { text += m[2]; continue; }
    flush();
    const codes = m[1] === '' ? [0] : m[1].split(';').map(Number);
    for (let i = 0; i < codes.length; i += 1) {
      const c = codes[i];
      if (c === 0) style = { fg: null, bg: null, bold: false, dim: false, reverse: false };
      else if (c === 1) style = { ...style, bold: true };
      else if (c === 2) style = { ...style, dim: true };
      else if (c === 22) style = { ...style, bold: false, dim: false };
      else if (c === 7) style = { ...style, reverse: true };
      else if (c === 27) style = { ...style, reverse: false };
      else if (c >= 30 && c <= 37) style = { ...style, fg: BASIC[c - 30] };
      else if (c >= 90 && c <= 97) style = { ...style, fg: BRIGHT[c - 90] };
      else if (c >= 40 && c <= 47) style = { ...style, bg: BASIC[c - 40] };
      else if (c >= 100 && c <= 107) style = { ...style, bg: BRIGHT[c - 100] };
      else if (c === 39) style = { ...style, fg: null };
      else if (c === 49) style = { ...style, bg: null };
      else if (c === 38 || c === 48) {
        const key = c === 38 ? 'fg' : 'bg';
        if (codes[i + 1] === 2) { style = { ...style, [key]: `rgb(${codes[i + 2]},${codes[i + 3]},${codes[i + 4]})` }; i += 4; }
        else if (codes[i + 1] === 5) { style = { ...style, [key]: xterm(codes[i + 2]) }; i += 2; }
      }
    }
  }
  flush();
  return runs;
}

function toSvg(lines, columns, title) {
  const cw = 8.4;
  const lh = 19;
  const pad = 18;
  const bar = 34;
  const rows = lines.length;
  const width = Math.round(columns * cw + pad * 2);
  const height = Math.round(rows * lh + pad * 2 + bar);
  const shapes = [];
  const texts = [];
  lines.forEach((line, row) => {
    let col = 0;
    for (const run of parse(line)) {
      const length = [...run.text].length;
      const fg = run.reverse ? (run.bg || BG) : (run.fg || FG);
      const bg = run.reverse ? (run.fg || FG) : run.bg;
      const x = (pad + col * cw).toFixed(1);
      const y = bar + pad + row * lh;
      if (bg) shapes.push(`<rect x="${x}" y="${y}" width="${(length * cw).toFixed(1)}" height="${lh}" fill="${bg}"/>`);
      if (run.text.trim()) {
        texts.push(`<text x="${x}" y="${y + 14}" textLength="${(length * cw).toFixed(1)}" lengthAdjust="spacing" fill="${fg}"${run.bold ? ' font-weight="700"' : ''}${run.dim ? ' opacity=".6"' : ''} xml:space="preserve">${escapeXml(run.text)}</text>`);
      }
      col += length;
    }
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(title)}">
<title>${escapeXml(title)}</title>
<rect width="${width}" height="${height}" rx="10" fill="${BG}"/>
<rect width="${width}" height="${bar}" rx="10" fill="#201a33"/><rect y="${bar - 10}" width="${width}" height="10" fill="#201a33"/>
<circle cx="20" cy="17" r="5.5" fill="#ff5f57"/><circle cx="40" cy="17" r="5.5" fill="#febc2e"/><circle cx="60" cy="17" r="5.5" fill="#28c840"/>
<text x="${width / 2}" y="22" text-anchor="middle" fill="#9a90b8" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="12">${escapeXml(title)}</text>
<g font-family="Cascadia Mono, Cascadia Code, Consolas, Menlo, DejaVu Sans Mono, monospace" font-size="14">
${shapes.join('\n')}
${texts.join('\n')}
</g>
</svg>
`;
}

function save(name, lines, columns, title) {
  // Trailing blank rows are not part of the picture.
  const used = [...lines];
  while (used.length && !used.at(-1).replace(/\x1b\[[0-9;]*m/g, '').trim()) used.pop();
  fs.writeFileSync(path.join(out, `${name}.svg`), toSvg(used, columns, title));
  console.log(`docs/images/${name}.svg  (${used.length} rows)`);
}

// ---- The screens -----------------------------------------------------------------------------
const data = library();
const loadPreview = (item, index = 0) => previewOf(item, index, 96);
const press = (state, name, text) => reduce(state, { name }, text, loadPreview, undefined);
const size = (columns, rows) => ({ columns, rows, colors, target: 'my-project\\.agent' });

// 1. The palette: a category, three things ticked.
let state = createState(data, new Set(['review-code']));
for (let i = 0; i < 4; i += 1) state = press(state, 'down');
state = press(state, 'space', ' ');
state = press(state, 'down');
state = press(state, 'space', ' ');
save('palette', render(state, size(104, 26)), 104, 'voidspell');

// 2. A search with a filter.
let search = createState(data);
for (const c of 'git') search = press(search, c, c);
save('search', render(search, size(104, 20)), 104, 'voidspell: search');

// 3. Preview of a skill.
let preview = createState(data);
preview = press(preview, 'right');
save('preview', render(preview, size(104, 24)), 104, 'voidspell: preview');

// 4. The "/" list of commands, and the examples.
const commands = press(createState(data), '/', '/');
save('commands', render(commands, size(104, 26)), 104, 'voidspell: press /');
const examples = press(commands, 'return');
save('examples', render(examples, size(104, 30)), 104, 'voidspell: examples');

// 5. Fetch: a skill from a folder, as the review screen shows it.
const skillDir = path.join(root, 'library', 'skills', 'git-workflow');
if (fs.existsSync(skillDir)) {
  const session = await openSource(skillDir, {});
  save('fetch', renderFetch(openPage(session.data()), { columns: 104, rows: 22, now: 0 }, colors), 104, 'voidspell fetch');
  session.close();
}

// 6. The link check, for a real public link (needs a network).
try {
  const link = 'https://github.com/cloudflare/security-audit-skill/blob/main/skills/security-audit/AI-AND-LLM.md';
  const page = await checkLink(link, {});
  if (page) save('link-check', renderFetch(page, { columns: 104, rows: 22 }, colors), 104, 'voidspell fetch: check the link');
} catch (error) {
  console.log(`link-check skipped: ${error.message}`);
}
