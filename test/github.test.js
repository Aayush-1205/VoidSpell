import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { parseSource } from '../src/fetch.js';
import { downloadSkillFile, referencedFiles } from '../src/github.js';
import { sandbox } from './helpers.js';

const { folder, world } = sandbox();

const BLOB = 'https://github.com/miqdadbadjuber/anti-slop/blob/main/skills/antislop-ui/SKILL.md';
const RAW = 'https://raw.githubusercontent.com/miqdadbadjuber/anti-slop/main/skills/antislop-ui/SKILL.md';

test('a SKILL.md link means that one file', () => {
  for (const link of [BLOB, `${BLOB}?plain=1`, RAW, RAW.replace('/main/', '/refs/heads/main/')]) {
    const source = parseSource(link);
    assert.deepEqual(
      [source.type, source.owner, source.repo, source.ref, source.file],
      ['github-file', 'miqdadbadjuber', 'anti-slop', 'main', 'skills/antislop-ui/SKILL.md'], link,
    );
    assert.equal(source.folder.subpath, 'skills/antislop-ui');
  }
  assert.equal(parseSource(BLOB.replace('/SKILL.md', '')).type, 'git', 'a folder link is still the folder');
  for (const bad of [BLOB.replace('skills/', '%2e%2e/'), BLOB.replace('skills/', 'a%2Fb/'), RAW.replace('SKILL.md', 'other.md')]) {
    assert.throws(() => parseSource(bad), undefined, bad);
  }
});

/** A stand-in for GitHub that records every request. */
function fakeGitHub(answers) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    const [status, text = ''] = answers[new URL(url).host] || [404];
    return new Response(text, { status });
  };
  return { calls, fetchImpl };
}

const source = parseSource(BLOB);
const noGit = async () => { throw new Error('authentication failed'); };

test('public repository: one request, no sign-in', async () => {
  const { calls, fetchImpl } = fakeGitHub({ 'raw.githubusercontent.com': [200, 'content'] });
  const result = await downloadSkillFile(source, { fetchImpl, env: { GITHUB_TOKEN: 'secret' }, gitFallback: noGit });
  assert.deepEqual([result.data.toString(), result.via], ['content', 'public download']);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, RAW);
  assert.equal(calls[0].options.headers, undefined, 'the token is not sent for public files');
});

test('private repository: the token goes to the API only', async () => {
  const { calls, fetchImpl } = fakeGitHub({ 'api.github.com': [200, 'private'] });
  const result = await downloadSkillFile(source, { fetchImpl, env: { GH_TOKEN: 'secret' }, gitFallback: noGit });
  assert.equal(result.via, 'your GitHub token');
  assert.equal(calls[1].url, 'https://api.github.com/repos/miqdadbadjuber/anti-slop/contents/skills/antislop-ui/SKILL.md?ref=main');
  assert.equal(calls[1].options.redirect, 'error');
  assert.equal(calls[0].options.headers, undefined);
});

test('private repository without a token uses the Git login', async () => {
  const { calls, fetchImpl } = fakeGitHub({});
  const result = await downloadSkillFile(source, { fetchImpl, env: {}, gitFallback: async () => Buffer.from('from git') });
  assert.deepEqual([result.data.toString(), result.via, calls.length], ['from git', "Git's saved login", 1]);
});

test('failures are explained and never show the token', async () => {
  const run = (answers, env = {}) => downloadSkillFile(source, { ...fakeGitHub(answers), env, gitFallback: noGit });
  await assert.rejects(run({}), /private and no login here can read it[\s\S]*set GH_TOKEN/);
  await assert.rejects(run({ 'api.github.com': [401] }, { GH_TOKEN: 'secret' }), (e) => /rejected the token/.test(e.message) && !e.message.includes('secret'));
  await assert.rejects(run({ 'raw.githubusercontent.com': [429] }), /rate limit/);
  await assert.rejects(downloadSkillFile(source, { fetchImpl: async () => { throw new Error('offline'); }, env: {}, gitFallback: noGit }), /Could not reach/);
});

test('relative references are found', () => {
  const text = '[a](references/A.md) [web](https://x.test/y.md) [top](#x) `scripts/run.py` [b](./b.md#part) `npm test`';
  assert.deepEqual(referencedFiles(text), ['b.md', 'references/A.md', 'scripts/run.py']);
});

test('fetching a SKILL.md link saves one file, indexes it and follows changes', () => {
  const { vault: home, project, runIn } = world();
  const scratch = folder('fake');
  const content = path.join(scratch, 'remote.md');
  const preload = path.join(scratch, 'fake-fetch.mjs');
  fs.writeFileSync(preload, `import fs from 'node:fs';\nglobalThis.fetch = async () => new Response(fs.readFileSync(${JSON.stringify(content)}));\n`);
  const publish = (body) => fs.writeFileSync(content, `---\nname: antislop-ui\ndescription: UI skill.\n---\n\n${body}\n[extra](references/A.md)\n`);
  const cli = (...args) => runIn(project, args, { node: ['--import', pathToFileURL(preload).href] });
  publish('v1');
  const done = cli('fetch', BLOB, '--void', '--yes', '--category', 'web-ui');
  assert.equal(done.code, 0, done.out);
  assert.match(done.out, /SKILL\.md only \(public download\)/);
  assert.match(done.out, /not downloaded: references\/A\.md/);
  assert.deepEqual(fs.readdirSync(path.join(home, 'skills', 'antislop-ui')), ['SKILL.md']);
  assert.match(fs.readFileSync(path.join(home, 'ARCHITECTURE.md'), 'utf8'), /`antislop-ui`/);
  assert.match(cli('upstream', 'check').out, /up to date/);
  publish('v2');
  assert.match(cli('upstream', 'check').out, /newer version/);
  assert.equal(cli('upstream', 'update', '--yes').code, 0);
  assert.match(fs.readFileSync(path.join(home, 'skills', 'antislop-ui', 'SKILL.md'), 'utf8'), /v2/);

  const here = cli('fetch', RAW, '--here', '--yes');
  assert.equal(here.code, 0, here.out);
  assert.ok(fs.existsSync(path.join(project, '.agent', 'skills', 'antislop-ui', 'SKILL.md')));
});
