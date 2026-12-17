/** The progress shown while a fetch works. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { cancelDownloads, stage } from '../src/fetch.js';
import { openSource } from '../src/fetching.js';
import { begin, finish, retitle, track } from '../src/progress.js';
import { fetchDriver, fetchStart, renderFetch } from '../src/ui/fetch.js';
import { theme } from '../src/ui/theme.js';
import { makeSkill, sandbox } from './helpers.js';

const { folder } = sandbox();

test('the screen shows finished steps and a moving one', () => {
  const page = fetchStart('owner/repo');
  track(page.progress);
  begin('Downloading owner/repo', 'Downloaded');
  finish();
  begin('Checking', 'Checked 2 skills');
  retitle('Checking 1 of 2: alpha');
  const at = (now) => renderFetch(page, { columns: 60, rows: 12, now }, theme({}, 1)).join('\n');
  const start = page.progress[1].from;
  assert.match(at(start), /✔ Downloaded[\s\S]*Checking 1 of 2: alpha/);
  assert.notEqual(at(start), at(start + 100), 'the spinner moves');
  track(null);
});

test('opening a source records real stages', async () => {
  const source = folder();
  makeSkill(source, 'skills/alpha', 'alpha');
  makeSkill(source, 'skills/beta', 'beta');
  const driver = fetchDriver((input) => openSource(input, { all: true }));
  const start = fetchStart(source);
  const page = await driver.perform(start);
  driver.close();
  assert.equal(page.step, 'preview', page.message);
  assert.deepEqual(start.progress.map((s) => s.done), ['Downloaded', 'Checked 2 skills']);
});

test('a git download does not hold the process, and can be cancelled', async () => {
  const source = folder();
  makeSkill(source, 'skills/alpha', 'alpha');
  const run = (...args) => execFileSync('git', ['-C', source, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args]);
  run('init', '-q');
  run('add', '-A');
  run('commit', '-qm', 'one');
  const location = pathToFileURL(path.resolve(source)).href;
  let turns = 0;
  const timer = setInterval(() => { turns += 1; }, 1);
  const staged = await stage({ type: 'git', location });
  clearInterval(timer);
  staged.cleanup();
  assert.ok(turns > 0, 'timers ran while git worked');
  const pending = stage({ type: 'git', location });
  cancelDownloads();
  await assert.rejects(pending, /Git failed/);
});
