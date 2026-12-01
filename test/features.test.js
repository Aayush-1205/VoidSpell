/** Your own items, categories, filters, presets and the palette. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { setupCommands, validatePreset } from '../src/presets.js';
import { parseQuery, search } from '../src/query.js';
import { copiedState, createState, menuEntries, reduce, refresh, render, VIEWS, visible } from '../src/ui/palette.js';
import { SELECTION, SHADES, theme, usesWinpty } from '../src/ui/theme.js';
import { exists, read, repo, sandbox, write } from './helpers.js';

const { folder, world } = sandbox();
const names = (out) => JSON.parse(out).map((i) => i.name);

test('create a skill and a doc, then reuse them in a second project', () => {
  const { vault, project, ok, runIn } = world();
  ok('create', 'my-table', '--description', 'Rules for tables', '--category', 'web-ui', '--tags', 'react,ui', '--yes');
  ok('create', 'house-style', '--doc', '--description', 'Our style', '--yes');
  assert.match(read(vault, 'skills', 'my-table', 'SKILL.md'), /name: my-table\ndescription: "Rules for tables"/);
  assert.deepEqual(names(ok('search', 'source:mine', '--json')), ['my-table', 'house-style']);
  const second = folder('project');
  assert.equal(runIn(second, ['add', 'my-table', 'house-style', 'react-icons']).code, 0);
  assert.ok(exists(second, '.agent', 'docs', 'house-style', 'house-style.md'));
  const guide = read(second, '.agent', 'ARCHITECTURE.md');
  assert.match(guide, /## Reference docs/);
  assert.match(guide, /`docs\/react-icons\/react-icons\.md`/);
  assert.match(guide, /## Installed skills \(1\)/);
  assert.ok(!exists(project, '.agent'));
  assert.match(runIn(second, ['status']).out, /house-style +current +\[doc\]/);
  assert.equal(runIn(second, ['remove', 'house-style']).code, 0);
  assert.ok(!exists(second, '.agent', 'docs', 'house-style'));
});

test('import a folder, a plain file and a doc', () => {
  const { vault, cli, ok } = world();
  const source = folder('mine');
  write(source, 'Plain Notes.md', '# Plain notes\n\nDo this.\n');
  write(source, 'tokens.md', '# Design tokens\n');
  write(source, 'whole/SKILL.md', '---\nname: whole\ndescription: A whole skill.\n---\nBody\n');
  write(source, 'whole/extra.md', 'more\n');
  assert.equal(cli('import', path.join(source, 'whole')).code, 1, 'needs confirmation without a terminal');
  ok('import', path.join(source, 'whole'), '--yes');
  ok('import', path.join(source, 'Plain Notes.md'), '--yes');
  ok('import', path.join(source, 'tokens.md'), '--doc', '--yes');
  assert.ok(exists(vault, 'skills', 'whole', 'extra.md'));
  assert.match(read(vault, 'skills', 'plain-notes', 'SKILL.md'), /^---\nname: plain-notes\ndescription: "Plain notes"\n---\n\n# Plain notes/);
  assert.ok(exists(vault, 'docs', 'tokens', 'tokens.md'));
  assert.equal(cli('import', path.join(vault, 'skills', 'whole'), '--yes').code, 1);
  assert.equal(cli('create', '../escape', '--yes').code, 1);
});

test('built-in names are only taken over on purpose; fork, edit and delete', () => {
  const { library, vault, project, cli, ok } = world();
  assert.match(cli('create', 'debugging', '--yes').out, /built-in name/);
  assert.match(cli('edit', 'debugging').out, /fork debugging/);
  assert.equal(cli('delete', 'debugging', '--yes').code, 1);
  ok('fork', 'debugging');
  fs.appendFileSync(path.join(vault, 'skills', 'debugging', 'triage.md'), 'my change\n');
  assert.match(ok('show', 'debugging'), /Source: +mine/);
  assert.match(ok('edit', 'debugging'), /Open this file/);
  ok('add', 'debugging');
  assert.match(read(project, '.agent', 'skills', 'debugging', 'triage.md'), /my change/);
  assert.doesNotMatch(read(library, 'skills', 'debugging', 'triage.md'), /my change/);
  assert.match(ok('delete', 'debugging', '--yes'), /built-in one is available again/);
  assert.match(ok('show', 'debugging'), /Source: +builtin/);
  assert.match(ok('status'), /outdated/);
});

test('save a changed project copy back to the vault', () => {
  const { vault, project, cli, ok, runIn } = world();
  ok('add', 'debugging');
  const file = path.join(project, '.agent', 'skills', 'debugging', 'triage.md');
  fs.appendFileSync(file, 'learned here\n');
  assert.equal(cli('save', 'debugging', '--yes').code, 1, 'a built-in name needs --replace or --as');
  ok('save', 'debugging', '--as', 'my-debugging', '--yes');
  assert.match(read(vault, 'skills', 'my-debugging', 'SKILL.md'), /^name: my-debugging$/m);
  assert.match(ok('status'), /edited/, 'saved under another name: this copy is unchanged');
  ok('save', 'debugging', '--replace', '--yes');
  assert.match(ok('status'), /debugging +current/);
  const second = folder('project');
  runIn(second, ['add', 'debugging']);
  assert.match(read(second, '.agent', 'skills', 'debugging', 'triage.md'), /learned here/);
});

test('tags, favorites and categories never change built-in files', () => {
  const { library, cli, ok } = world();
  const before = read(library, 'catalog.json');
  ok('tag', 'git-workflow', '+vcs', '+daily');
  ok('tag', 'git-workflow', '-daily');
  ok('favorite', 'git-workflow');
  ok('category', 'add', 'My', 'Stuff');
  ok('index', 'git-workflow', '--category', 'my-stuff');
  assert.equal(read(library, 'catalog.json'), before);
  assert.deepEqual(names(ok('search', 'tag:vcs', 'is:favorite', 'category:my-stuff', '--json')), ['git-workflow']);
  assert.equal(names(ok('list', '--json')).length, 5);
  assert.match(cli('index', 'git-workflow', '--use-when', 'x').out, /is built in/);
  assert.equal(cli('category', 'rename', 'quality', 'x').code, 1);
  assert.equal(cli('tag', 'git-workflow', '+Bad Tag!').code, 1);
  ok('category', 'rename', 'my-stuff', 'Mine');
  assert.match(ok('category', 'list'), /my-stuff +Mine +\(1\)/);
  ok('category', 'remove', 'my-stuff');
  assert.match(ok('show', 'git-workflow'), /Category: +Backend/);
});

test('filters', () => {
  assert.deepEqual(parseQuery('table tag:react,type:doc tag: x:y').words, ['table', 'x:y']);
  const items = [
    { name: 'a', kind: 'skill', source: 'builtin', category: 'web-ui', tags: ['react', 'ui'], needs: ['python'] },
    { name: 'b', kind: 'doc', source: 'mine', category: 'web-ui', tags: ['react'], needs: [], favorite: true },
    { name: 'c', kind: 'skill', source: 'fetched', category: 'quality', tags: [], needs: ['bash'] },
  ];
  const find = (text, context) => search(items, text, context).map((i) => i.name).join('');
  assert.equal(find(''), 'bac', 'favorites first');
  assert.equal(find('tag:react tag:ui'), 'a');
  assert.equal(find('source:mine source:fetched'), 'bc');
  assert.equal(find('type:skill needs:bash'), 'c');
  assert.equal(find('category:web', {}), 'ba');
  assert.equal(find('is:installed', { installed: new Set(['c']) }), 'c');
  assert.equal(find('is:nonsense'), '');
});

test('presets copy items and never run setup unless asked', () => {
  const { project, cli, ok } = world();
  assert.match(ok('preset', 'list'), /react-ui/);
  assert.match(ok('preset', 'apply', 'react-ui', '--dry-run'), /npm install react-icons/);
  assert.ok(!exists(project, '.agent'));
  assert.equal(cli('preset', 'apply', 'react-ui', '--setup', '--yes').code, 1, 'setup needs a package.json');
  assert.ok(!exists(project, '.agent'));
  const out = ok('preset', 'apply', 'react-ui', '--yes');
  assert.match(out, /Not run\./);
  assert.ok(exists(project, '.agent', 'docs', 'react-icons', 'react-icons.md'));
  assert.ok(exists(project, '.agent', 'skills', 'nextjs-react-expert', 'SKILL.md'));
});

test('setup runs the listed commands after confirmation, with the project package manager', () => {
  const { project, cli, runIn } = world();
  const bin = folder('bin');
  const log = path.join(bin, 'ran.txt');
  write(bin, 'pnpm.cmd', `@echo %* >> "${log}"\r\n`);
  write(bin, 'pnpm', `#!/bin/sh\necho "$@" >> "${log}"\n`);
  fs.chmodSync(path.join(bin, 'pnpm'), 0o755);
  write(project, 'package.json', {});
  write(project, 'pnpm-lock.yaml', '');
  // A program planted in the project folder must not be picked up.
  write(project, 'pnpm.cmd', '@echo planted >> planted.txt\r\n');
  const key = Object.keys(process.env).find((k) => k.toLowerCase() === 'path');
  const env = { [key]: `${bin}${path.delimiter}${process.env[key]}` };
  assert.equal(cli('preset', 'apply', 'react-ui', '--setup').code, 1, 'asks for confirmation');
  assert.ok(!exists(log));
  const done = runIn(project, ['preset', 'apply', 'react-ui', '--setup', '--yes'], { env });
  assert.equal(done.code, 0, done.out);
  assert.match(read(log), /add react-icons/);
  assert.ok(!exists(project, 'planted.txt'));
});

test('presets cannot carry commands', () => {
  const base = { skills: ['a'] };
  for (const setup of [
    { run: ['rm -rf /'] }, { npm: ['x && y'] }, { npm: ['--global'] }, { npm: ['git+https://x.test/y'] }, { npm: ['a|b'] },
    { npm: ['../x'] }, { npm: ['x@^1'] }, { shadcn: ['https://x.test/r.json'] }, { shadcn: ['-y'] },
  ]) assert.throws(() => validatePreset({ ...base, setup }, 'p'), undefined, JSON.stringify(setup));
  assert.throws(() => validatePreset({ ...base, postinstall: 'x' }, 'p'));
  assert.throws(() => validatePreset({ skills: ['../a'] }, 'p'));
  assert.throws(() => validatePreset({}, 'p'));
  const good = validatePreset({ ...base, setup: { npm: ['@gsap/react', 'react-icons@5.4.0'], shadcn: ['button'] } }, 'p');
  assert.deepEqual(setupCommands(good, folder('empty')), ['npm install @gsap/react react-icons@5.4.0', 'npx shadcn@latest add button']);
});

test('create, save and delete presets; missing items stop the whole preset', () => {
  const { vault, project, cli, ok } = world();
  ok('preset', 'create', 'mine', '--items', 'debugging,react-icons', '--npm', 'zod', '--title', 'Mine');
  assert.match(read(vault, 'presets', 'mine.json'), /"docs": \[\n +"react-icons"/);
  assert.equal(cli('preset', 'create', 'mine', '--items', 'debugging').code, 1);
  ok('add', 'git-workflow');
  ok('preset', 'save', 'from-project');
  assert.match(ok('preset', 'show', 'from-project'), /Skills: git-workflow/);
  write(vault, 'presets/broken.json', { skills: ['debugging', 'not-here'] });
  const result = cli('preset', 'apply', 'broken');
  assert.equal(result.code, 1);
  assert.match(result.out, /not-here.*Nothing was copied/);
  assert.ok(!exists(project, '.agent', 'skills', 'debugging'));
  write(vault, 'presets/evil.json', { skills: ['debugging'], setup: { run: ['x'] } });
  assert.equal(cli('preset', 'list').code, 1);
  assert.match(cli('preset', 'apply', 'evil').out, /not run|only list/i);
  ok('preset', 'delete', 'mine', '--yes');
  assert.ok(!exists(vault, 'presets', 'mine.json'));
});

const data = {
  categories: [{ id: 'a', title: 'Alpha' }, { id: 'b', title: 'Beta' }],
  items: [
    { name: 'debugging', folder: 'debugging', kind: 'skill', home: 'builtin', category: 'a', useWhen: 'x'.repeat(300), related: ['testing'], tags: ['qa'] },
    { name: 'testing', folder: 'testing', kind: 'skill', home: 'vault', category: 'b', useWhen: 'tests', tags: [] },
  ],
};
const presets = [{ name: 'set', title: 'A set', items: ['debugging'], commands: ['npm install zod'] }];

function pressing(state) {
  const box = { state };
  box.press = (name, text, extra = {}) => { box.state = reduce(box.state, { name, ...extra }, text, () => ['# Title', 'line']); };
  box.type = (text) => { for (const c of text) box.press(c === ' ' ? 'space' : c, c); };
  return box;
}

test('palette: search, filters, select, preview, review and copy', () => {
  const box = pressing(createState(data));
  box.type('tag:qa ');
  assert.equal(box.state.query, 'tag:qa ', 'a space after a filter continues the search');
  assert.deepEqual(visible(box.state).map((i) => i.name), ['debugging']);
  box.press('space', ' ');
  assert.ok(box.state.selected.has('debugging'));
  box.press('right');
  assert.equal(box.state.view, 'preview');
  box.press('left');
  box.press('escape');
  box.press('tab');
  assert.equal(visible(box.state).length, 1);
  box.press('return');
  assert.match(render(box.state, { colors: theme({ NO_COLOR: '1' }, 24) }).join('\n'), /Also add related skills \(optional\)\n.*○ testing/);
  box.press('return');
  assert.deepEqual(box.state.effect, { type: 'copy', names: ['debugging'] }, 'related are added only when ticked');
  assert.equal(box.state.done, null, 'copying keeps the palette open');
});

test('palette views and presets, with setup off until switched on', () => {
  const box = pressing(createState(data, new Set(['testing']), { presets }));
  const shown = () => visible(box.state).map((i) => i.name);
  box.press('tab', undefined, { shift: true });
  assert.deepEqual(shown(), [], 'Favorites');
  box.press('tab', undefined, { shift: true });
  assert.deepEqual(shown(), ['testing'], 'My items');
  box.press('tab', undefined, { shift: true });
  assert.deepEqual(shown(), ['set'], 'Presets');
  box.press('return');
  assert.match(render(box.state, { colors: theme({ NO_COLOR: '1' }, 24) }).join('\n'), /Setup is off/);
  box.press('2', '2');
  box.press('return');
  assert.deepEqual(box.state.done, { action: 'preset', name: 'set', setup: true, names: [] });
  const installed = pressing(createState(data, new Set(['testing'])));
  for (let i = 0; i < 4; i += 1) installed.press('tab', undefined, { shift: true });
  assert.deepEqual(visible(installed.state).map((i) => i.name), ['testing']);
});

test('colors: exact purple where the terminal can show it, readable fallbacks elsewhere', () => {
  const codes = (env, depth = 24, options) => {
    const { accent, hint, selected } = theme(env, depth, options);
    return [accent, hint, selected].map((paint) => /^\x1b\[([\d;]+)m/.exec(paint('x'))?.[1] || '-').join(' ');
  };
  const exact = '38;2;196;167;255 38;2;168;160;192 48;2;109;40;217;38;2;255;255;255';
  const indexed = '38;5;183 38;5;146 48;5;55;38;5;231';
  // Sixteen colors: secondary text keeps the terminal's own color, so it stays readable.
  const basic = '95 - 45;97';
  assert.equal(codes({}, 24), exact);
  assert.equal(codes({}, 8), indexed);
  assert.equal(codes({}, 4), basic);
  assert.equal(codes({}, 24, { limited: true }), basic);
  assert.equal(codes({ VOIDSPELL_COLOR: 'TrueColor' }, 24, { limited: true }), exact, 'a chosen mode wins');
  assert.equal(codes({ VOIDSPELL_COLOR: 'constructor' }), exact);
  assert.equal(codes({ VOIDSPELL_COLOR: '256' }), indexed);
  assert.match(codes({ VOIDSPELL_THEME: 'light' }), /^38;2;91;33;182 /);
  // Without color only the selected row is marked, by swapping foreground and background.
  for (const [env, depth] of [
    [{ VOIDSPELL_COLOR: 'off' }, 24], [{ NO_COLOR: '1', VOIDSPELL_COLOR: 'truecolor' }, 24], [{ TERM: 'dumb' }, 24],
    [{ VOIDSPELL_COLOR: 'truecolor' }, 1],
  ]) assert.equal(codes(env, depth), '- - 7', JSON.stringify(env));
  assert.equal(usesWinpty({}, 'linux'), false);
  assert.equal(usesWinpty({ WT_SESSION: '1' }, 'win32'), false);
});

test('colors: every text shade is readable against its background', () => {
  const light = (hex) => {
    const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
  for (const [tone, backgrounds] of [['dark', ['#000000', '#1e1e1e', '#282c34']], ['light', ['#ffffff', '#f3f3f3']]]) {
    for (const [role, shade] of Object.entries(SHADES[tone])) {
      if (role === 'rule') continue; // lines carry no text
      for (const background of backgrounds) {
        assert.ok(contrast(shade, background) >= 4.5, `${tone} ${role} on ${background}: ${contrast(shade, background).toFixed(2)}`);
      }
    }
  }
  assert.ok(contrast(SELECTION.text, SELECTION.background) >= 4.5);
});

const screen = (state, size = {}) => render(state, { columns: 80, rows: 24, colors: theme({ NO_COLOR: '1' }, 24), ...size })
  .join('\n').replace(/\x1b\[[\d;]*m/g, '');

test('palette shows where you are and goes back one step at a time', () => {
  const box = pressing(createState(data));
  assert.match(screen(box.state), /All  ·  2 items in 2 categories/);
  box.press('left');
  assert.equal(box.state.category, null);
  box.press('tab');
  assert.match(screen(box.state), /‹ All +Alpha +· +1 of 2 +· +1 item\n/);
  assert.match(screen(box.state), /tab next +← all +\? help +esc back/);
  box.press('tab');
  assert.match(screen(box.state), /Beta +· +2 of 2 +· +1 item/);
  box.press('tab');
  assert.match(screen(box.state), /All  ·/, 'the last category leads back to all');
  box.press('tab');
  box.press('left');
  assert.match(screen(box.state), /All  ·/);
  box.press('tab');
  box.type('qa');
  assert.match(screen(box.state), /1 of 2 +· +1 of 1 item/);
  box.press('escape');
  assert.equal(box.state.query, '');
  assert.equal(box.state.category, 'a', 'the first esc only clears the search');
  box.press('escape');
  assert.equal(box.state.category, null);
  assert.equal(box.state.done, null);
  box.press('escape');
  assert.deepEqual(box.state.done, { action: 'quit' });
});

test('a view without the chosen category shows all, and keeps the choice', () => {
  const box = pressing(createState(data));
  const nextView = (times) => { for (let i = 0; i < times; i += 1) box.press('tab', undefined, { shift: true }); };
  box.press('tab');
  nextView(2);
  assert.match(screen(box.state), /All  ·  1 item in 1 category/);
  nextView(3);
  assert.match(screen(box.state), /Alpha +· +1 of 2/);
  nextView(4);
  assert.match(screen(box.state), /Nothing copied here yet/);
});

test('palette list: headings, source marks and a sign when rows are hidden', () => {
  const items = Array.from({ length: 40 }, (_, i) => ({
    name: `item-${i}`, folder: `item-${i}`, kind: 'skill', home: i === 1 ? 'vault' : 'builtin', source: i === 1 ? 'mine' : 'builtin',
    category: i % 2 ? 'b' : 'a', useWhen: 'a long explanation '.repeat(20), tags: [],
  }));
  const box = pressing(createState({ categories: data.categories, items }));
  const first = screen(box.state);
  assert.match(first, /Alpha +20/);
  assert.match(first, /› +item-0[\s\S]*Use it for +a long explanation/);
  assert.match(first, /↓ \d+ more/);
  assert.doesNotMatch(first, /↑ \d+ more|builtin/);
  assert.equal(visible(box.state)[20].name, 'item-1', 'items follow their category');
  box.press('pagedown');
  box.press('pagedown');
  assert.match(screen(box.state), /item-1 +mine/);
  assert.match(screen(box.state), /Your own/);
  for (let i = 0; i < 5; i += 1) box.press('pagedown');
  assert.match(screen(box.state), /↑ \d+ more/);
  assert.doesNotMatch(screen(box.state), /↓ \d+ more/);
  box.type('item');
  assert.doesNotMatch(screen(box.state), /Alpha +20/, 'search results are ranked, not grouped');
  const narrow = screen({ ...box.state, query: '', category: 'a' }, { columns: 46 });
  assert.match(narrow, /enter copy .*esc back$/);
  // Every position stays on screen, and the hidden counts add up.
  for (const rows of [10, 14, 20, 40]) {
    for (let cursor = 0; cursor < 40; cursor += 1) {
      const state = { ...box.state, query: '', cursor };
      const lines = render(state, { columns: 80, rows, colors: { accent: String, hint: String, bold: String, selected: (t) => `>${t}` } });
      assert.ok(lines.length <= rows);
      assert.ok(lines.some((l) => l.startsWith('>›')), `cursor ${cursor} hidden at ${rows} rows`);
      assert.ok(lines.some((l) => /esc quit/.test(l)), `hints cut at ${rows} rows`);
      const count = (pattern) => Number(lines.map((l) => pattern.exec(l)?.[1]).find(Boolean) || 0);
      const shown = lines.filter((l) => /^(>›| ) [ ●] item-/.test(l)).length;
      assert.equal(shown + count(/↑ (\d+) more/) + count(/↓ (\d+) more/), 40, `counts at ${rows} rows, cursor ${cursor}`);
    }
  }
});

test('palette fits small windows and strips control codes', () => {
  const evil = {
    categories: [{ id: 'a', title: 'Alpha' }],
    items: [{ name: 'evil', folder: 'evil', kind: 'skill', home: 'vault', source: 'mine', category: 'a', useWhen: `\x1b[2J${'long '.repeat(80)}`, tags: [] }],
  };
  const bad = [{ name: 'p', title: `\x1b[2J${'t'.repeat(200)}`, items: ['evil'], commands: [`npm install ${'x'.repeat(200)}`] }];
  const menus = ['choose', 'category', 'name', 'confirm'].map((step) => ({
    view: 'menu', menu: { names: ['evil', 'evil'], step, cursor: 0, text: 'x'.repeat(64), collection: 'p', replaces: true },
  }));
  const long = 'y'.repeat(200);
  const page = {
    preset: 'p', setup: true, cursor: 3, checked: ['r1'], commands: [`npm install ${long}`], refused: false,
    rows: ['install', 'update', 'edited'].map((action) => ({ name: `\x1b[2J${long}`, action })),
    related: [{ name: 'r1', useWhen: long }], guide: { file: `C:\\${long}\\SKILLS.md`, note: long },
  };
  const sheets = [{ view: 'review', review: page }, { view: 'result', result: page }];
  for (let tab = 0; tab < VIEWS.length; tab += 1) {
    for (const extra of [{ view: 'list' }, ...sheets, ...menus]) {
      const { view } = extra;
      const state = { ...createState(evil, new Set(['evil']), { presets: bad }), tab, ...extra };
      for (const [columns, rows] of [[40, 10], [80, 24], [200, 50]]) {
        const lines = render(state, { columns, rows, target: 'x'.repeat(300), colors: theme({ NO_COLOR: '1' }, 24) });
        assert.ok(lines.length <= rows);
        for (const line of lines) {
          const plain = line.replace(/\x1b\[[\d;]*m/g, '');
          assert.ok([...plain].length < columns, `${tab} ${view} ${columns}: ${plain}`);
          assert.ok(!plain.includes('\x1b'));
        }
      }
    }
  }
});

const ctrlA = (box) => box.press('a', '\x01', { ctrl: true });
const sets = [
  { name: 'both', title: 'Both', home: 'builtin', items: ['debugging', 'testing'], commands: [] },
  { name: 'solo', title: 'Solo', home: 'vault', replaces: true, items: ['debugging'], commands: [] },
  { name: 'fixed', title: 'Fixed', home: 'builtin', items: ['debugging'], commands: [] },
];

test('add to: the menu offers adding or removing, and asks before emptying', () => {
  const box = pressing(createState(data, new Set(), { presets: sets }));
  ctrlA(box);
  assert.deepEqual(menuEntries(box.state).map((e) => e.label), [
    'Add to Favorites', 'Remove from both', 'Remove from solo', 'Remove from fixed', 'New collection…', 'Change category…',
  ]);
  assert.match(screen(box.state), /Add to · debugging/);
  box.press('return');
  assert.deepEqual(box.state.effect, { type: 'favorite', names: ['debugging'], on: true });
  assert.equal(box.state.view, 'list');

  const at = (row) => {
    box.state = { ...box.state, effect: null };
    ctrlA(box);
    for (let i = 0; i < row; i += 1) box.press('down');
    box.press('return');
  };
  at(1);
  assert.deepEqual(box.state.effect, { type: 'drop', names: ['debugging'], collection: 'both' });
  at(3);
  assert.equal(box.state.effect, null);
  assert.match(screen(box.state), /A built-in collection cannot be emptied\./);
  box.press('escape');
  at(2);
  assert.match(screen(box.state), /removes the last of solo[\s\S]*comes back/);
  box.press('left');
  assert.equal(box.state.menu.step, 'choose');
  assert.equal(box.state.menu.cursor, 2, 'back returns to the same row');
  box.press('return');
  box.press('return');
  assert.deepEqual(box.state.effect, { type: 'delete', collection: 'solo' });
});

test('add to: new collection names, categories and several items', () => {
  const box = pressing(createState(data, new Set(), { presets: sets }));
  box.press('space', ' ');
  box.press('down');
  box.press('space', ' ');
  ctrlA(box);
  assert.match(screen(box.state), /Add to · 2 items\n.*\n debugging, testing/);
  assert.equal(menuEntries(box.state)[2].label, 'Add to solo');
  assert.match(menuEntries(box.state)[2].note, /mine, has 1 of 2/);
  assert.match(menuEntries(box.state)[3].note, /saved as your copy/);
  for (let i = 0; i < 4; i += 1) box.press('down');
  box.press('return');
  box.press('return');
  assert.match(screen(box.state), /Type a name/);
  box.type('My Set!');
  assert.equal(box.state.menu.text, 'my-set');
  box.press('backspace');
  box.type('t-');
  box.press('return');
  assert.deepEqual(box.state.effect, { type: 'create', names: ['debugging', 'testing'], collection: 'my-set' });

  box.state = { ...box.state, effect: null };
  ctrlA(box);
  for (let i = 0; i < 4; i += 1) box.press('down');
  box.press('return');
  box.type('solo');
  box.press('return');
  assert.match(screen(box.state), /"solo" already exists/);
  box.press('escape');
  box.press('down');
  box.press('return');
  assert.match(screen(box.state), /Move · 2 items/);
  box.press('down');
  box.press('return');
  assert.deepEqual(box.state.effect, { type: 'category', names: ['debugging', 'testing'], category: 'b' });
});

test('add to: after saving, the list keeps its place; nothing to add is said', () => {
  const start = { ...createState(data), cursor: 1 };
  const changed = data.items.map((item) => ({ ...item, favorite: item.name === 'testing' }));
  const after = refresh(start, { library: { ...data, items: changed }, installed: new Set(), outdated: new Set(), presets }, 'Done.');
  assert.equal(visible(after)[after.cursor].name, 'testing');
  assert.match(screen(after), /Done\./);
  const box = pressing(createState(data, new Set(), { presets }));
  box.press('tab', undefined, { shift: true });
  assert.match(screen(box.state), /No favorites yet/);
  ctrlA(box);
  assert.match(screen(box.state), /Nothing to add/);
  for (let i = 0; i < 2; i += 1) box.press('tab', undefined, { shift: true });
  assert.match(screen(box.state), / 1 collection\n/);
  ctrlA(box);
  assert.equal(box.state.view, 'list');
  assert.match(screen(box.state), /Select items in Library first/);
});

test('collections from the command line: add, drop and built-in names', () => {
  const { library, vault, cli, ok } = world();
  const shipped = read(library, 'presets', 'react-ui.json');
  assert.match(cli('preset', 'create', 'react-ui', '--items', 'debugging').out, /built-in preset/);
  assert.match(ok('preset', 'add', 'react-ui', 'debugging,git-workflow'), /Added 2 .*\n.*your own copy/);
  assert.match(ok('preset', 'add', 'react-ui', 'debugging'), /already has these/);
  assert.match(read(vault, 'presets', 'react-ui.json'), /"debugging"[\s\S]*"setup"/);
  assert.equal(cli('preset', 'add', 'react-ui', 'nothing-here').code, 1);
  assert.equal(cli('preset', 'add', 'react-ui').code, 1);
  ok('preset', 'drop', 'react-ui', 'git-workflow');
  assert.equal(cli('preset', 'drop', 'react-ui', 'git-workflow').code, 1);
  assert.doesNotMatch(read(vault, 'presets', 'react-ui.json'), /git-workflow/);
  const all = ['preset', 'drop', 'react-ui', 'debugging', 'react-best-practices', 'react-icons'];
  assert.equal(cli(...all).code, 1, 'asks before deleting');
  assert.match(ok(...all, '--yes'), /built-in one is available again/);
  assert.ok(!exists(vault, 'presets', 'react-ui.json'));
  assert.equal(cli(...all, '--yes').code, 1, 'a built-in preset cannot be emptied');
  assert.equal(read(library, 'presets', 'react-ui.json'), shipped);
});

test('a palette session: real key presses save to the vault and keep it open', () => {
  const { library, vault, project, runIn } = world();
  const before = read(library, 'catalog.json');
  const CTRL_A = '\x01';
  const ENTER = '\r';
  const DOWN = '\x1b[B';
  const keys = [
    CTRL_A, ENTER,
    CTRL_A, DOWN, DOWN, ENTER, 'my', ' ', 'stack', ENTER,
    CTRL_A, DOWN, ENTER,
    CTRL_A, DOWN, DOWN, DOWN, DOWN, ENTER, DOWN, ENTER,
    '\x1b',
  ];
  const result = runIn(project, [], {
    node: ['--import', pathToFileURL(path.join(repo, 'test', 'tty.js')).href], env: { VOIDSPELL_KEYS: JSON.stringify(keys) },
  });
  assert.equal(result.code, 0, result.out);
  for (const message of [
    'Added debugging to Favorites.', 'Created my-stack with debugging.', 'Added debugging to react-ui. Saved as your copy.',
    'Moved debugging to Backend.',
  ]) assert.ok(result.out.includes(message), message);
  const catalog = JSON.parse(read(vault, 'catalog.json'));
  assert.deepEqual(catalog.overlays.debugging, { favorite: true, category: 'backend' });
  assert.deepEqual(JSON.parse(read(vault, 'presets', 'my-stack.json')).skills, ['debugging']);
  assert.match(read(vault, 'presets', 'react-ui.json'), /"debugging"/);
  assert.equal(read(library, 'catalog.json'), before);
  assert.ok(!exists(project, '.agent'), 'organizing copies nothing');
});

test('copy screens: tick related items, see the result, add more or go back', () => {
  const box = pressing(createState(data));
  box.press('return');
  assert.match(screen(box.state), /Copy 1 item\n[\s\S]*• debugging +new/);
  assert.match(screen(box.state), /enter copy +esc back/);
  box.press('space', ' ');
  assert.match(screen(box.state), /● testing[\s\S]*enter copy \+1 related/);
  box.press('1', '1');
  assert.deepEqual(box.state.review.checked, []);
  box.press('1', '1');
  box.press('return');
  assert.deepEqual(box.state.effect, { type: 'copy', names: ['debugging', 'testing'] });

  const after = (rows, related = [], extra = {}) => copiedState(
    { ...box.state, selected: new Set(['debugging']) },
    { library: data, installed: new Set(['debugging']), outdated: new Set(), presets },
    { rows, related, commands: [], refused: false, guide: { file: 'C:\\p\\.agent\\ARCHITECTURE.md' }, ...extra },
  );
  const done = pressing(after([{ name: 'debugging', action: 'install' }], [data.items[1]]));
  assert.match(screen(done.state), /✔ Copied 1 item\n[\s\S]*Guide +ARCHITECTURE\.md[\s\S]*✔ debugging +added[\s\S]*Add related skills too\?/);
  assert.match(screen(done.state), /enter done +esc back to list/);
  assert.equal(done.state.selected.size, 0);
  assert.deepEqual(done.state.copied, ['debugging']);
  done.press('space', ' ');
  assert.match(screen(done.state), /enter add 1 skill/);
  done.press('return');
  assert.deepEqual(done.state.effect, { type: 'copy', names: ['testing'] });
  const empty = { rows: [{ name: 'other', action: 'install' }], related: [], commands: [], refused: false, guide: null };
  const here = { library: data, installed: new Set(['debugging']), outdated: new Set(), presets };
  assert.deepEqual(copiedState(after([], [data.items[1]]), here, empty).result.related.map((i) => i.name), ['testing'],
    'related skills not taken are offered again');
  const back = pressing(after([{ name: 'debugging', action: 'current' }]));
  assert.match(screen(back.state), /✔ Everything is already up to date/);
  back.press('return');
  assert.equal(back.state.view, 'list');
  assert.equal(back.state.done, null);
  assert.match(screen(after([{ name: 'debugging', action: 'edited' }])), /Nothing copied, kept 1 of yours/);
  const refused = after([{ name: 'testing', action: 'install' }, { name: 'debugging', action: 'edited' }], [], { refused: true });
  assert.match(screen(refused), /Nothing was copied[\s\S]*testing +not copied[\s\S]*debugging +kept: you edited it/);
  assert.deepEqual(refused.copied, []);
});

const CTRL_C = '\x03';
const session = (runIn, project, keys) => runIn(project, [], {
  node: ['--import', pathToFileURL(path.join(repo, 'test', 'tty.js')).href], env: { VOIDSPELL_KEYS: JSON.stringify(keys) },
});

test('a palette session copies, offers related skills and stays open', () => {
  const { project, cli, ok, runIn } = world();
  const result = session(runIn, project, ['\r', '\r', ' ', '\r', '\r', '\x1b']);
  assert.equal(result.code, 0, result.out);
  for (const text of ['✔ Copied 1 item', 'Add related skills too?', 'Copied to ', 'debugging, test-strategy']) {
    assert.ok(result.out.includes(text), text);
  }
  assert.ok(exists(project, '.agent', 'skills', 'debugging', 'SKILL.md'));
  assert.ok(exists(project, '.agent', 'skills', 'test-strategy', 'SKILL.md'));
  assert.match(ok('status'), /test-strategy +current/);
  assert.ok(result.out.includes('RAW-MODE-OFF'));
  assert.ok(!result.out.includes('RAW-MODE-OFF-WHILE-READING'));

  // Edited copies are kept, and a collection is never half applied.
  fs.appendFileSync(path.join(project, '.agent', 'skills', 'debugging', 'triage.md'), 'mine\n');
  const kept = session(runIn, project, ['\r', '\r', CTRL_C]);
  assert.ok(kept.out.includes('Nothing copied, kept 1 of yours'), kept.out);
  assert.match(read(project, '.agent', 'skills', 'debugging', 'triage.md'), /mine/);
  assert.ok(!kept.out.includes('RAW-MODE-OFF-WHILE-READING'), 'ctrl+c leaves in the safe order too');
  assert.equal(cli('preset', 'create', 'pair', '--items', 'debugging,git-workflow').code, 0);
  const shiftTab = '\x1b[Z';
  // The second collection is "pair", which holds the edited skill.
  const preset = session(runIn, project, [shiftTab, shiftTab, shiftTab, '\x1b[B', '\r', '\r', CTRL_C]);
  assert.ok(preset.out.includes('Nothing can be copied while edited files are in the way.'), preset.out);
  assert.ok(!exists(project, '.agent', 'skills', 'git-workflow'));
});

test('wide windows show names beside the details; narrow ones put details below', () => {
  const box = pressing(createState(data));
  const wide = screen(box.state, { columns: 110 });
  assert.match(wide, /│ debugging\n› +debugging +│ Alpha/);
  assert.match(wide, /│ Use it for\n/);
  assert.doesNotMatch(screen(box.state, { columns: 70 }), /│/);
  assert.match(screen(box.state, { columns: 70 }), /Use it for  x/);
  assert.match(wide, /Search, or paste a link/);
});

test('every screen draws in every color mode, within the window', () => {
  const sheet = { rows: [{ name: 'debugging', action: 'edited' }], related: [data.items[1]], cursor: 1, checked: [], commands: ['npm install x'], refused: false, preset: 'p' };
  const menu = { names: ['debugging'], step: 'choose', cursor: 0, text: '' };
  const views = [
    { view: 'list' }, { view: 'list', tab: 3 }, { view: 'list', query: 'owner/repo' }, { view: 'review', review: sheet },
    { view: 'result', result: sheet }, { view: 'menu', menu }, { view: 'help' }, { view: 'preview', preview: ['x'.repeat(200)] },
    { view: 'fetch', fetch: { step: 'loading', input: 'x'.repeat(200) } },
  ];
  for (const mode of ['truecolor', '256', 'basic', 'off']) {
    for (const extra of views) {
      for (const [columns, rows] of [[40, 10], [90, 24], [160, 40]]) {
        const state = { ...createState(data, new Set(['testing']), { presets }), ...extra };
        const lines = render(state, { columns, rows, target: 't', colors: theme({ VOIDSPELL_COLOR: mode }, 24) });
        assert.ok(lines.length <= rows);
        for (const line of lines) {
          const plain = line.replace(/\x1b\[[\d;]*m/g, '');
          assert.ok([...plain].length < columns, `${mode} ${extra.view} ${columns}: ${plain}`);
        }
      }
    }
  }
});

test('? lists the keys, scrolls in a short window and closes', () => {
  const box = pressing(createState(data));
  box.press('?', '?');
  assert.match(screen(box.state, { rows: 40 }), /Keys[\s\S]*Find[\s\S]*Act[\s\S]*Marks[\s\S]*Leave[\s\S]*esc back/);
  assert.match(screen(box.state, { rows: 12 }), /↓ more[\s\S]*↑↓ scroll/);
  for (let i = 0; i < 40; i += 1) box.press('down');
  assert.match(screen(box.state, { rows: 12 }), /ctrl\+c +quit at once/);
  box.press('escape');
  assert.equal(box.state.view, 'list');
  box.type('a?');
  assert.equal(box.state.query, 'a?', 'inside a search it is typed');
});
