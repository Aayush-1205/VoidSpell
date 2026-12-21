import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSource } from '../src/fetch.js';
import { cleanLink, readAs } from '../src/link.js';
import { isSource } from '../src/ui/palette.js';

const REPO = 'https://github.com/cloudflare/security-audit-skill';

test('pasted links are tidied into plain addresses', () => {
  const cases = [
    ['github.com/cloudflare/security-audit-skill', REPO],
    [`<${REPO}>`, REPO],
    [`"${REPO}"`, REPO],
    [`\`${REPO}\``, REPO],
    [`[the repo](${REPO})`, REPO],
    [`${REPO}.`, REPO],
    [`(${REPO})`, REPO],
    [`${REPO}/`, REPO],
    [`${REPO}?tab=readme-ov-file#install`, REPO],
    [`http://www.github.com/cloudflare/security-audit-skill`, REPO],
    [`${REPO}/releases/tag/v1.0`, REPO],
    [`${REPO}/issues/3`, REPO],
    [`see ${REPO}/tree/main/skills/security-audit, thanks`, `${REPO}/tree/main/skills/security-audit`],
    ['git@github.com:cloudflare/security-audit-skill.git', `${REPO}.git`],
    [`git clone --depth 1 ${REPO}.git my-copy`, `${REPO}.git`],
    [`${REPO}/blob/main/skills/security-audit/AI-AND-LLM.md#L5`, `${REPO}/blob/main/skills/security-audit/AI-AND-LLM.md`],
  ];
  for (const [input, expected] of cases) assert.equal(cleanLink(input).link, expected, input);
});

test('links that need no tidying, commands and paths are left alone', () => {
  for (const input of ['owner/repo', 'owner/repo@skill', 'npx skills add owner/repo --skill x', 'C:\\Users\\me\\skills', './skills', 'hello world', REPO]) {
    assert.equal(cleanLink(input).link, input);
    assert.deepEqual(cleanLink(input).notes, [], input);
  }
  assert.equal(readAs(REPO), null);
});

test('a rewritten link says what was changed', () => {
  const note = readAs(`<${REPO}/>`);
  assert.equal(note.to, REPO);
  assert.ok(note.notes.length > 0);
});

test('parseSource reads the tidied forms', () => {
  const plain = parseSource(REPO);
  for (const input of ['github.com/cloudflare/security-audit-skill', `<${REPO}>`, `[x](${REPO})`, 'git@github.com:cloudflare/security-audit-skill.git', `git clone ${REPO}.git`, `${REPO}/releases`]) {
    assert.deepEqual(parseSource(input), plain, input);
  }
});

test('the palette treats tidied links as links, and ordinary words as searches', () => {
  for (const input of ['github.com/o/r', '<https://github.com/o/r>', 'git clone https://github.com/o/r.git', 'git@github.com:o/r.git']) assert.equal(isSource(input), true, input);
  for (const input of ['react hooks', 'security audit', 'github.com', 'a b c']) assert.equal(isSource(input), false, input);
});

test('a link to a file inside a skill is read as that file in its folder', () => {
  const source = parseSource(`${REPO}/blob/main/skills/security-audit/AI-AND-LLM.md`);
  assert.equal(source.type, 'git');
  assert.equal(source.subpath, 'skills/security-audit');
  assert.equal(source.viaFile, 'AI-AND-LLM.md');
  assert.equal(parseSource(`${REPO}/tree/main/skills/security-audit`).viaFile, undefined);
  assert.equal(parseSource(`${REPO}/blob/main/LICENSE`).viaFile, 'LICENSE');
});

test('a file link finds the skill that owns it, without leaving the source', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { owningFolder, placeFileLink } = await import('../src/fetch.js');
  const root = mkdtempSync(join(tmpdir(), 'vs-owner-'));
  try {
    mkdirSync(join(root, 'skills', 'audit', 'deep'), { recursive: true });
    mkdirSync(join(root, 'loose'), { recursive: true });
    writeFileSync(join(root, 'skills', 'audit', 'SKILL.md'), '---\nname: audit\ndescription: x\n---\n');
    writeFileSync(join(root, 'skills', 'audit', 'deep', 'AI.md'), 'x');
    writeFileSync(join(root, 'loose', 'x.md'), 'x');
    assert.equal(owningFolder(root, 'skills/audit'), 'skills/audit');
    assert.equal(owningFolder(root, 'skills/audit/deep'), 'skills/audit');
    assert.equal(owningFolder(root, 'loose'), null);
    assert.equal(owningFolder(root, '../elsewhere'), null);
    const placed = placeFileLink(root, { type: 'git', subpath: 'skills/audit/deep', viaFile: 'AI.md', skills: [] });
    assert.equal(placed.source.subpath, 'skills/audit');
    assert.equal(placed.source.viaFile, undefined);
    assert.match(placed.message, /AI\.md is part of the skill in skills\/audit/);
    assert.throws(() => placeFileLink(root, { type: 'git', subpath: 'loose', viaFile: 'x.md', skills: [] }), /no SKILL\.md was found/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('audit: folders with dots, raw links and skills.sh queries', () => {
  assert.equal(parseSource(`${REPO}/tree/main/skills/next.js`).viaFile, undefined);
  assert.equal(parseSource(`${REPO}/tree/main/skills/next.js`).subpath, 'skills/next.js');
  assert.equal(cleanLink(`${REPO}/raw/main/skills/x/AI.md`).link, `${REPO}/blob/main/skills/x/AI.md`);
  assert.deepEqual(parseSource('https://skills.sh/o/r/skill?ref=x').skills, ['skill']);
  assert.equal(cleanLink('o/r\u001b[31m').link, 'o/r[31m');
});

test('audit: a file link to a file that does not exist stops with a clear message', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { placeFileLink } = await import('../src/fetch.js');
  const root = mkdtempSync(join(tmpdir(), 'vs-missing-'));
  try {
    mkdirSync(join(root, 'a'), { recursive: true });
    writeFileSync(join(root, 'a', 'SKILL.md'), '---\nname: a\ndescription: x\n---\n');
    assert.throws(() => placeFileLink(root, { type: 'git', subpath: 'a', viaFile: 'nope.md', ref: 'main', skills: [] }), /was not found in the repository/);
    assert.throws(() => placeFileLink(root, { type: 'git', subpath: 'a', viaFile: '../../x.md', skills: [] }), /was not found/);
    writeFileSync(join(root, 'a', 'real.md'), 'x');
    assert.equal(placeFileLink(root, { type: 'git', subpath: 'a', viaFile: 'real.md', skills: [] }).owner, 'a');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
