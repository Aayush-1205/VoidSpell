/** Saving what is already saved, and saving to the library and the project at once. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { openPage, reduceFetch, renderFetch } from '../src/ui/fetch.js';
import { theme } from '../src/ui/theme.js';
import { exists, makeSkill, sandbox } from './helpers.js';

const { folder, world } = sandbox();

test('a second fetch is recognised: same, renamed copy and newer version', () => {
  const { vault, cli } = world();
  const source = folder();
  makeSkill(source, 'skills/twice', 'twice');
  assert.equal(cli('fetch', source, '--yes').code, 0);
  const again = cli('fetch', source, '--yes');
  assert.equal(again.code, 0);
  assert.match(again.out, /nothing new to save[\s\S]*Already saved as twice/);
  const other = folder();
  makeSkill(other, 'skills/twice', 'twice');
  assert.match(cli('fetch', other, '--dry-run').out, /nothing new to save/);
  fs.appendFileSync(path.join(source, 'skills', 'twice', 'SKILL.md'), '\nMore.\n');
  assert.match(cli('fetch', source, '--dry-run').out, /older copy from this source\. Changed: SKILL\.md/);
  assert.ok(exists(vault, 'skills', 'twice', 'SKILL.md'));
});

test('--both saves to the library and the project', () => {
  const { vault, project, cli } = world();
  const source = folder();
  makeSkill(source, 'skills/pair', 'pair');
  const done = cli('fetch', source, '--yes', '--both');
  assert.equal(done.code, 0, done.out);
  assert.ok(exists(vault, 'skills', 'pair', 'SKILL.md'));
  assert.ok(exists(project, '.agent', 'skills', 'pair', 'SKILL.md'));
  assert.equal(cli('fetch', source, '--yes', '--both').code, 0);
  assert.equal(cli('fetch', source, '--here', '--both', '--yes').code, 1);
});

const skill = (extra) => ({
  id: 'a', name: 'a', description: 'About a.', includes: 'SKILL.md', license: null, scripts: [], hosts: [], problems: [],
  missing: [], mentions: [], findings: [], ...extra,
});

function screen(extra = {}, taken = {}) {
  let page = openPage({
    label: 'x', skills: [skill(extra)], picked: ['a'], note: '', destination: 'library', project: true, taken,
    indexed: true, categories: [], collections: [], suggested: {},
  });
  return {
    get page() { return page; },
    press(name, text) { page = reduceFetch(page, { name }, text); return page; },
    show: () => renderFetch(page, { columns: 90, rows: 24 }, theme({}, 1)).join('\n'),
  };
}

test('screen: 5 saves to both after the usual questions', () => {
  const box = screen();
  assert.match(box.show(), /5 save to both/);
  assert.equal(box.press(undefined, '5').step, 'setup');
  assert.match(box.show(), /enter save to library and project/);
  assert.equal(box.press('return').effect.destination, 'both');
});

test('screen: a saved skill is said so, and asks nothing', () => {
  const box = screen({ scripts: ['run.py'], known: { state: 'same', name: 'a', builtin: false } }, { a: 'yours' });
  assert.match(box.show(), /Library +Already in your library/);
  assert.equal(box.press('return').effect.type, 'save');
});
