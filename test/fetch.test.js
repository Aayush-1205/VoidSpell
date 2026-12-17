/** The fetch screens: what they offer, what each number does and what gets saved. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { inspect } from '../src/fetch.js';
import { fetchStart, reduceFetch, renderFetch } from '../src/ui/fetch.js';
import { createState, isSource, reduce } from '../src/ui/palette.js';
import { theme } from '../src/ui/theme.js';
import { exists, makeSkill, read, repo, sandbox, write } from './helpers.js';

const { folder, world } = sandbox();
const colors = theme({ NO_COLOR: '1' }, 24);
const screen = (page, size = {}) => renderFetch(page, { columns: 80, rows: 24, ...size }, colors).join('\n').replace(/\x1b\[[\d;]*m/g, '');

test('licenses are found under longer names and in the whole source', () => {
  const root = folder('licensed');
  const dir = makeSkill(root, 'skills/one', 'one');
  const candidate = { dir, name: 'one', description: 'x', folder: 'one' };
  write(dir, 'scripts/license-check.py', 'print(1)\n');
  assert.equal(inspect(candidate, null, root).license, null);
  write(root, 'LICENSE', 'text');
  assert.equal(inspect(candidate, null, root).license, 'LICENSE (for the whole source)');
  write(dir, 'LICENSE-web-quality-skills', 'text');
  assert.equal(inspect(candidate, null, root).license, 'LICENSE-web-quality-skills, LICENSE (for the whole source)');
  for (const name of ['LICENCE.md', 'COPYING', 'License.txt']) {
    const other = makeSkill(folder('named'), 'two', 'two');
    write(other, name, 'text');
    assert.equal(inspect({ ...candidate, dir: other }).license, name);
  }
});

const skill = (id, extra = {}) => ({
  id, name: id, description: `About ${id}.`, includes: 'SKILL.md', license: null, scripts: [], hosts: [], problems: [], missing: [],
  mentions: [], ...extra,
});
const data = (extra = {}) => ({
  label: 'someone/repo', skills: [skill('alpha')], picked: ['alpha'], destination: 'library', builtin: false, project: true,
  canSwitch: false, fileOnly: false, canExpand: false, others: 0, note: '', taken: {}, indexed: true,
  categories: [{ id: 'a', title: 'Alpha' }, { id: 'b', title: 'Beta' }], ...extra,
});

/** A screen as it is after the download, driven key by key. */
function opened(value) {
  const box = {
    page: {
      step: value.picked ? 'preview' : 'choose', data: value, ids: value.picked || [], ticked: value.picked || [], cursor: 0,
      resolved: {}, saved: [], destination: value.destination, allowed: false, message: '',
    },
  };
  box.press = (name, text) => { box.page = reduceFetch(box.page, { name }, text); return box.page; };
  box.number = (n) => box.press(String(n), String(n));
  return box;
}

test('preview: Enter saves, 1 picks the other place, and only real warnings are shown', () => {
  const box = opened(data());
  const shown = screen(box.page);
  assert.match(shown, /alpha +someone\/repo[\s\S]*Includes +SKILL\.md[\s\S]*License +none found[\s\S]*Read it before using/);
  assert.match(shown, /enter save to my library +1 this project instead +esc cancel/);
  assert.doesNotMatch(shown, /Scripts|Web hosts|Missing|3 |4 /);
  assert.equal(box.press('return').step, 'setup', 'saving to the library first asks about category and collection');
  assert.match(screen(box.page), /Before saving[\s\S]*Name +alpha[\s\S]*Category +none yet[\s\S]*listed under Uncategorized[\s\S]*enter save to my library/);
  assert.deepEqual(box.press('return').effect, {
    type: 'save', destination: 'library', ids: ['alpha'], resolved: {}, plan: { category: null, collection: null },
  });
  assert.equal(opened(data()).number(1).effect.destination, 'project');
  assert.equal(opened(data({ destination: 'project' })).press('return').effect.destination, 'project');
  assert.match(opened(data({ project: false })).number(1).message, /no project/);
  assert.equal(opened(data()).press('escape').closed, true);
  for (const letter of ['a', 'f', 'p', 'v', 'y']) {
    const page = opened(data({ canSwitch: true, canExpand: true })).press(letter, letter);
    assert.ok(!page.effect && page.step === 'preview', `${letter} does nothing`);
  }
});

test('scripts need 1, and a used name needs a choice', () => {
  const box = opened(data({ skills: [skill('alpha', { scripts: ['scripts/run.py'] })], taken: { alpha: 'yours', other: 'builtin' } }));
  box.press('return');
  assert.equal(box.press('return').step, 'confirm');
  assert.equal(box.press('return').effect, null, 'Enter alone does not accept scripts');
  assert.match(screen(box.page), /scripts\/run\.py[\s\S]*1 save anyway/);
  assert.equal(box.number(1).step, 'clash');
  assert.match(screen(box.page), /already in your library[\s\S]*1 +Replace it[\s\S]*2 +Save under another name/);
  box.number(2);
  for (const c of 'Other') box.press(c, c);
  assert.match(box.press('return').message, /already used/);
  box.press('backspace');
  for (const c of ' 2') box.press(c, c);
  assert.equal(box.page.text, 'othe-2');
  assert.deepEqual(box.press('return').effect.resolved, { alpha: { as: 'othe-2' } });

  const replace = opened(data({ taken: { alpha: 'builtin' } }));
  replace.press('return');
  replace.press('return');
  assert.match(screen(replace.page), /built-in item/);
  assert.deepEqual(replace.number(1).effect.resolved, { alpha: { replace: true } });
  const doc = opened(data({ taken: { alpha: 'doc' } }));
  doc.press('return');
  doc.press('return');
  assert.equal(doc.number(1).effect, null, 'a doc cannot be replaced');
});

test('before saving: a suggested category, a new or existing category and collection, and a new name', () => {
  const box = opened(data({
    suggested: { alpha: 'b' }, collections: [{ name: 'react-ui', home: 'builtin' }, { name: 'mine', home: 'vault' }],
  }));
  box.press('return');
  assert.match(screen(box.page), /Category +Beta \(suggested\)[\s\S]*Collection +none/);
  assert.doesNotMatch(screen(box.page), /listed under Uncategorized/);

  // 2 picks a category from the list, with a way to make a new one or to leave it out.
  box.number(2);
  assert.match(screen(box.page), /1\. Alpha[\s\S]*2\. Beta[\s\S]*3\. New category…[\s\S]*4\. No category/);
  box.number(1);
  assert.deepEqual(box.page.plan.category, { id: 'a', title: 'Alpha' });
  box.number(2);
  box.number(3);
  for (const c of 'Data Tools') box.press(c === ' ' ? 'space' : c, c);
  assert.match(box.press('return').step, /setup/);
  assert.deepEqual(box.page.plan.category, { create: 'Data Tools', title: 'Data Tools' });
  assert.match(screen(box.page), /Category +Data Tools \(new\)/);
  box.number(2);
  box.number(4);
  assert.equal(box.page.plan.category, null);
  assert.match(screen(box.page), /listed under Uncategorized/);
  box.number(2);
  box.number(3);
  for (const c of 'beta') box.press(c, c);
  assert.match(box.press('return').message, /already exists/);
  box.press('escape');
  box.press('escape');

  // 3 does the same for collections.
  box.number(3);
  assert.match(screen(box.page), /1\. react-ui +built-in, saved as your copy[\s\S]*2\. mine +yours[\s\S]*3\. New collection…[\s\S]*4\. No collection/);
  box.number(1);
  assert.deepEqual(box.page.plan.collection, { name: 'react-ui' });
  box.number(3);
  box.number(3);
  for (const c of 'My Set') box.press(c === ' ' ? 'space' : c, c);
  box.press('return');
  assert.deepEqual(box.page.plan.collection, { create: 'my-set', name: 'my-set' });
  box.number(3);
  box.number(3);
  for (const c of 'mine') box.press(c, c);
  assert.match(box.press('return').message, /already exists/);
  box.press('escape');
  box.press('escape');

  // 1 renames the skill before it is saved.
  box.number(1);
  for (const c of 'Better Name') box.press(c === ' ' ? 'space' : c, c);
  box.press('return');
  assert.match(screen(box.page), /Name +better-name/);
  const saved = box.press('return').effect;
  assert.equal(saved.type, 'save');
  assert.deepEqual(saved.resolved, { alpha: { as: 'better-name' } });
  assert.deepEqual(saved.plan.collection, { create: 'my-set', name: 'my-set' });
  const back = opened(data());
  back.press('return');
  assert.equal(back.press('escape').step, 'preview', 'esc goes back to the preview');
  const taken = opened(data({ taken: { alpha: 'yours', other: 'yours' } }));
  taken.press('return');
  taken.number(1);
  for (const c of 'other') taken.press(c, c);
  assert.match(taken.press('return').message, /already used/);
});

test('choose several, read the files, then change the category', () => {
  const skills = [skill('alpha', { mentions: ['beta'] }), skill('beta'), skill('gamma')];
  const box = opened(data({ skills, picked: null }));
  assert.match(box.press('return').message, /Tick at least one/);
  box.press('space', ' ');
  assert.match(screen(box.page), /● alpha[\s\S]*beta +\[mentioned\][\s\S]*enter continue \(1\)/);
  box.number(1);
  assert.equal(box.page.ticked.length, 3);
  box.press('return');
  assert.deepEqual(box.page.ids, ['alpha', 'beta', 'gamma']);
  assert.deepEqual(box.number(2).effect, { type: 'files', id: 'alpha' });
  box.page = { ...box.page, step: 'files', returnTo: 'preview', file: 0, scroll: 0, files: [
    { name: 'SKILL.md', lines: Array.from({ length: 50 }, (_, i) => `line ${i}`) }, { name: 'extra.md', lines: ['more'] },
  ] };
  box.press('down');
  assert.match(screen(box.page), /SKILL\.md +\(file 1 of 2\)\nline 1\n/);
  box.press('tab');
  assert.match(screen(box.page), /extra\.md +\(file 2 of 2\)\nmore/);
  assert.equal(box.press('escape').step, 'preview');
  assert.equal(box.press('escape').step, 'choose', 'back to the list it came from');

  box.page = { ...box.page, step: 'done', savedTo: 'library', saved: [{ name: 'alpha', status: 'saved' }] };
  assert.match(screen(box.page), /✔ Saved 1 skill[\s\S]*voidspell add alpha[\s\S]*enter done\n 1 add to this project +2 change category/);
  assert.deepEqual(box.number(1).effect, { type: 'project', names: ['alpha'] });
  box.number(2);
  box.press('down');
  assert.deepEqual(box.press('return').effect, { type: 'category', names: ['alpha'], category: 'b' });
});

test('fetch screens fit small windows and strip control codes', () => {
  const long = `\x1b[2J${'word '.repeat(80)}`;
  const bad = skill('alpha', { description: long, includes: long, license: long, scripts: [long], hosts: [long], mentions: ['zeta'] });
  const value = data({ label: long, skills: [bad, skill('beta', { description: long })], picked: ['alpha', 'beta'], note: long, canSwitch: true, canExpand: true });
  const base = opened(value).page;
  const pages = [
    base, fetchStart(long), { ...base, step: 'error', message: `${long}\n${long}` }, { ...base, step: 'choose' },
    { ...base, step: 'confirm' }, { ...base, step: 'clash', target: 'alpha' }, { ...base, step: 'rename', target: 'alpha', text: 'x'.repeat(64) },
    { ...base, step: 'files', file: 0, scroll: 0, files: [{ name: long, lines: [long] }] }, { ...base, step: 'category', message: long },
    { ...base, step: 'done', savedTo: 'library', saved: [{ name: long, status: 'edited' }] },
  ];
  for (const page of pages) {
    for (const [columns, rows] of [[40, 9], [80, 24], [200, 50]]) {
      const lines = renderFetch(page, { columns, rows }, colors);
      assert.ok(lines.length <= rows, page.step);
      for (const line of lines) {
        const plain = line.replace(/\x1b\[[\d;]*m/g, '');
        assert.ok([...plain].length < columns, `${page.step} ${columns}: ${plain}`);
        assert.ok(!plain.includes('\x1b'));
      }
    }
  }
});

test('a link in the palette search offers to fetch it', () => {
  for (const text of [
    'https://github.com/a/b/blob/main/skills/x/SKILL.md', 'owner/repo@skill', 'npx skills add owner/repo', 'C:\\skills\\one',
  ]) assert.ok(isSource(text), text);
  for (const text of ['react', 'tag:react', 'https://', 'npx ', 'a/', 'category:web-ui']) assert.ok(!isSource(text), text);
  let state = createState({ categories: [], items: [] });
  for (const c of 'npx skills add a/b') state = reduce(state, { name: c === ' ' ? 'space' : c }, c);
  assert.equal(state.query, 'npx skills add a/b', 'spaces are typed in an install command');
  state = reduce(state, { name: 'return' }, '\r');
  assert.equal(state.view, 'fetch');
  assert.deepEqual(state.effect, { type: 'fetch' });
});

const git = (dir, ...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { stdio: 'pipe' });

/** A stand-in for GitHub: raw downloads are answered from a local repository that Git also clones. */
function fakeGitHub() {
  const hub = folder('hub');
  const source = path.join(hub, 'someone', 'repo.git');
  write(source, 'skills/ui/SKILL.md', '---\nname: ui\ndescription: UI work. Load with core.\n---\n\n[more](references/MORE.md)\n');
  write(source, 'skills/ui/references/MORE.md', 'More.\n');
  write(source, 'skills/ui/LICENSE-other-project', 'License text.\n');
  write(source, 'skills/core/SKILL.md', '---\nname: core\ndescription: The core.\n---\n\nBody\n');
  git(source, 'init', '-q', '-b', 'main');
  git(source, 'add', '-A');
  git(source, 'commit', '-qm', 'one');
  const preload = path.join(hub, 'fake-fetch.mjs');
  fs.writeFileSync(preload, `import fs from 'node:fs';
globalThis.fetch = async () => new Response(fs.readFileSync(${JSON.stringify(path.join(source, 'skills/ui/SKILL.md'))}));\n`);
  return {
    link: 'https://github.com/someone/repo/blob/main/skills/ui/SKILL.md',
    options: (keys) => ({
      node: ['--import', pathToFileURL(path.join(repo, 'test', 'tty.js')).href, '--import', pathToFileURL(preload).href],
      env: {
        VOIDSPELL_KEYS: JSON.stringify(keys),
        GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: `url.${pathToFileURL(hub).href}/.insteadOf`, GIT_CONFIG_VALUE_0: 'https://github.com/',
      },
    }),
  };
}

const ENTER = '\r';

test('fetch session: a SKILL.md link brings its folder; one Enter saves it', () => {
  const { vault, project, runIn } = world();
  const hub = fakeGitHub();
  const result = runIn(project, ['fetch', hub.link], hub.options([
    { see: 'enter save to my library', key: ENTER }, { see: 'Before saving', key: ENTER },
    { see: 'Saved 1 skill', key: '1' }, { see: 'Added to this project', key: ENTER },
  ]));
  assert.equal(result.code, 0, result.out);
  for (const text of ['1 license file', 'LICENSE-other-project', '3 SKILL.md only', 'Saved to your library: ui', 'Also added to this project.']) {
    assert.ok(result.out.includes(text), text);
  }
  assert.ok(exists(vault, 'skills', 'ui', 'references', 'MORE.md'));
  assert.ok(exists(project, '.agent', 'skills', 'ui', 'references', 'MORE.md'));
  const sources = JSON.parse(read(vault, 'sources.json'));
  assert.deepEqual([sources.ui.type, sources.ui.path], ['git', 'skills/ui']);
  assert.match(read(vault, 'ARCHITECTURE.md'), /`ui` \| UI work/);
  assert.ok(!result.out.includes('RAW-MODE-OFF-WHILE-READING'));
});

test('fetch session: file only, more skills from the source, and cancel', () => {
  const { vault, project, runIn } = world();
  const hub = fakeGitHub();
  const cancelled = runIn(project, ['fetch', hub.link], hub.options([{ see: 'enter save', key: '\x1b' }]));
  assert.match(cancelled.out, /Nothing was saved\./);
  assert.ok(!exists(vault, 'skills'));

  const single = runIn(project, ['fetch', hub.link], hub.options([
    { see: 'enter save', key: '3' }, { see: '3 whole folder', key: ENTER }, { see: 'Before saving', key: ENTER },
    { see: 'Saved 1 skill', key: ENTER },
  ]));
  assert.match(single.out, /Missing +references\/MORE\.md/);
  assert.deepEqual(fs.readdirSync(path.join(vault, 'skills', 'ui')), ['SKILL.md']);

  // 4 lists the whole source, with the chosen skill still ticked and the mentioned one marked.
  const both = runIn(project, ['fetch', hub.link], hub.options([
    { see: 'enter save', key: '4' }, { see: '[mentioned]', key: '1' }, { see: 'enter continue (2)', key: ENTER },
    { see: 'enter save', key: ENTER }, { see: 'Before saving', key: ENTER },
    { see: 'already in your library', key: '1' }, { see: 'Saved 2 skills', key: ENTER },
  ]));
  assert.equal(both.code, 0, both.out);
  assert.ok(exists(vault, 'skills', 'core', 'SKILL.md'));
  assert.ok(exists(vault, 'skills', 'ui', 'references', 'MORE.md'));
});

test('fetch session: --here, a bad source, and the plain output for --yes', () => {
  const { vault, project, runIn, cli } = world();
  const source = folder('source');
  makeSkill(source, 'plain', 'plain');
  const options = (keys) => ({
    node: ['--import', pathToFileURL(path.join(repo, 'test', 'tty.js')).href], env: { VOIDSPELL_KEYS: JSON.stringify(keys) },
  });
  const here = runIn(project, ['fetch', source, '--here'], options([
    { see: 'enter save to this project', key: ENTER }, { see: 'This has scripts', key: '1' }, { see: 'Saved 1 skill', key: ENTER },
  ]));
  assert.match(here.out, /Saved to this project: plain/);
  assert.ok(exists(project, '.agent', 'skills', 'plain', 'SKILL.md'));
  assert.ok(!exists(vault));
  const missing = runIn(project, ['fetch', path.join(source, 'nowhere')], options([]));
  assert.equal(missing.code, 1);
  assert.match(missing.out, /Not a folder/);
  const wrong = runIn(project, ['fetch', folder('empty')], options([{ see: 'No SKILL.md found', key: ENTER }]));
  assert.equal(wrong.code, 1, wrong.out);
  const yes = cli('fetch', source, '--yes');
  assert.equal(yes.code, 0, yes.out);
  assert.doesNotMatch(yes.out, /Web hosts: +none|Scripts: +none|1 files/);
  assert.match(yes.out, /Use in a project: voidspell add plain/);
});

test('fetch session: category, collection and name are chosen before saving', () => {
  const { vault, project, runIn } = world();
  const hub = fakeGitHub();
  const result = runIn(project, ['fetch', hub.link], hub.options([
    { see: 'enter save to my library', key: ENTER },
    // 2 category: 4 is "New category…" in the sample library (three categories come first).
    { see: 'Before saving', key: '2' }, { see: 'New category', key: '4' }, { see: 'Name of the new category', key: 'Data' },
    ' ', 'Tools', ENTER,
    // 3 collection: 2 is "New collection…" after the one sample collection.
    { see: 'Data Tools (new)', key: '3' }, { see: 'New collection', key: '2' }, { see: 'Name of the new collection', key: 'my' },
    ' ', 'stack', ENTER,
    // 1 rename.
    { see: 'my-stack (new)', key: '1' }, { see: 'Save this skill as', key: 'fresh' }, ENTER,
    { see: 'Before saving', key: ENTER }, { see: 'Saved 1 skill', key: ENTER },
  ]));
  assert.equal(result.code, 0, result.out);
  assert.ok(exists(vault, 'skills', 'fresh', 'SKILL.md'));
  const catalog = JSON.parse(read(vault, 'catalog.json'));
  assert.deepEqual(catalog.categories, [{ id: 'data-tools', title: 'Data Tools' }]);
  assert.equal(catalog.skills.find((x) => x.name === 'fresh').category, 'data-tools');
  assert.deepEqual(JSON.parse(read(vault, 'presets', 'my-stack.json')).skills, ['fresh']);
});

test('fetching from the palette keeps it open', () => {
  const { vault, project, runIn } = world();
  const source = folder('source');
  write(source, 'pasted/SKILL.md', '---\nname: pasted\ndescription: Pasted.\n---\n\nBody\n');
  const result = runIn(project, [], {
    node: ['--import', pathToFileURL(path.join(repo, 'test', 'tty.js')).href],
    env: { VOIDSPELL_KEYS: JSON.stringify([
      path.join(source, 'pasted'), { see: 'Press enter to see it', key: ENTER }, { see: 'enter save', key: ENTER },
      { see: 'Before saving', key: ENTER }, { see: 'Saved 1 skill', key: ENTER }, { see: 'Fetched pasted.', key: '\x1b' },
    ]) },
  });
  assert.equal(result.code, 0, result.out);
  assert.match(result.out, /Fetched: pasted/);
  assert.ok(exists(vault, 'skills', 'pasted', 'SKILL.md'));
});
