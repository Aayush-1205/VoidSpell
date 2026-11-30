/** Your own items, categories, filters, presets and the palette. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { setupCommands, validatePreset } from '../src/presets.js';
import { parseQuery, search } from '../src/query.js';
import { createState, reduce, render, visible } from '../src/ui/palette.js';
import { theme } from '../src/ui/theme.js';
import { exists, read, sandbox, write } from './helpers.js';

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
  assert.match(render(box.state, { colors: theme({ NO_COLOR: '1' }, 24) }).join('\n'), /Related, not copied:\n +testing/);
  box.press('return');
  assert.deepEqual(box.state.done, { action: 'add', names: ['debugging'] });
});

test('palette views and presets, with setup off until switched on', () => {
  const box = pressing(createState(data, new Set(['testing']), { presets }));
  const shown = () => visible(box.state).map((i) => i.name);
  box.press('tab', undefined, { shift: true });
  assert.deepEqual(shown(), ['testing'], 'My items');
  box.press('tab', undefined, { shift: true });
  assert.deepEqual(shown(), ['set'], 'Presets');
  box.press('return');
  assert.match(render(box.state, { colors: theme({ NO_COLOR: '1' }, 24) }).join('\n'), /Setup is off/);
  box.press('s', 's');
  box.press('return');
  assert.deepEqual(box.state.done, { action: 'preset', name: 'set', setup: true });
  const installed = pressing(createState(data, new Set(['testing'])));
  for (let i = 0; i < 3; i += 1) installed.press('tab', undefined, { shift: true });
  assert.deepEqual(visible(installed.state).map((i) => i.name), ['testing']);
});

test('palette fits small windows and strips control codes', () => {
  const evil = {
    categories: [{ id: 'a', title: 'Alpha' }],
    items: [{ name: 'evil', folder: 'evil', kind: 'skill', home: 'vault', source: 'mine', category: 'a', useWhen: `\x1b[2J${'long '.repeat(80)}`, tags: [] }],
  };
  const bad = [{ name: 'p', title: `\x1b[2J${'t'.repeat(200)}`, items: ['evil'], commands: [`npm install ${'x'.repeat(200)}`] }];
  for (let tab = 0; tab < 4; tab += 1) {
    for (const view of ['list', 'review']) {
      const state = { ...createState(evil, new Set(['evil']), { presets: bad }), tab, view };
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
