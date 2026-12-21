import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSource } from '../src/fetch.js';
import { cleanLink, readAs } from '../src/link.js';
import { isSource } from '../src/ui/palette.js';
import { theme } from '../src/ui/theme.js';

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

test('branch names with a slash are found by asking the remote', async () => {
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { applyRef, prepareSource, resolveRef } = await import('../src/fetch.js');
  const repo = mkdtempSync(join(tmpdir(), 'vs-ref-'));
  const run = (...args) => execFileSync('git', ['-C', repo, ...args], { stdio: 'pipe' });
  try {
    run('init', '-q', '-b', 'main');
    run('config', 'user.email', 'a@b.c');
    run('config', 'user.name', 'a');
    mkdirSync(join(repo, 'skills'));
    writeFileSync(join(repo, 'skills', 'x.md'), 'x');
    run('add', '-A');
    run('commit', '-q', '-m', 'one');
    run('branch', 'feature/x');
    const source = { type: 'git', location: repo, ref: 'feature', subpath: 'x/skills', skills: [], split: { kind: 'tree', segments: ['feature', 'x', 'skills'] } };
    const found = resolveRef(source);
    assert.equal(found.source.ref, 'feature/x');
    assert.equal(found.source.subpath, 'skills');
    assert.match(found.commit, /^[0-9a-f]{40}$/);
    assert.equal(found.checked, true);
    // a plain branch still works, and an unknown one keeps the first guess
    assert.equal(resolveRef({ ...source, split: { kind: 'tree', segments: ['main', 'skills'] }, ref: 'main' }).source.subpath, 'skills');
    assert.equal(resolveRef({ ...source, split: { kind: 'tree', segments: ['gone', 'skills'] }, ref: 'gone' }).source.ref, 'gone');
    // the person's own answer wins and is checked against the link
    const blob = { type: 'git', location: repo, split: { kind: 'blob', segments: ['feature', 'x', 'skills', 'x.md'] }, skills: [] };
    const chosen = applyRef(blob, 'feature/x');
    assert.deepEqual([chosen.ref, chosen.subpath, chosen.viaFile], ['feature/x', 'skills', 'x.md']);
    assert.throws(() => applyRef(blob, 'other/branch'), /does not start with the branch/);
    assert.throws(() => applyRef(blob, '--upload-pack=x'), /not a usable branch/);
    assert.throws(() => applyRef(blob, 'feature/x/skills/x.md'), /something must follow/);
    // --ref and --path from the command line
    assert.equal(prepareSource(blob, { ref: 'feature/x', path: 'other' }).source.subpath, 'other');
    assert.equal(prepareSource(blob, { ref: 'feature/x', path: 'other' }).source.viaFile, undefined);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('the check-the-link screen shows what was understood and lets the person change it', async () => {
  const { applyRef, describeLink, parseSource } = await import('../src/fetch.js');
  const { fetchStart, linkStart, reduceFetch, renderFetch } = await import('../src/ui/fetch.js');
  const source = parseSource(`${REPO}/blob/main/skills/security-audit/AI-AND-LLM.md`);
  let page = linkStart('x', source, { commit: 'abcdef0123456789abcdef0123456789abcdef01', checked: true });
  const text = renderFetch(page, { columns: 80, rows: 24 }, theme({}, 1)).join('\n').replace(/\x1b\[[\d;]*m/g, '');
  for (const part of ['Check the link', 'cloudflare/security-audit-skill', 'main', 'abcdef0123', 'skills/security-audit', 'AI-AND-LLM.md', 'whole skill']) assert.match(text, new RegExp(part), part);
  assert.equal(describeLink(source, { checked: true }).notes.length, 0);
  assert.match(describeLink(source, { checked: false }).notes[0], /could not be checked online/);
  // edit the branch, wrongly then rightly
  page = reduceFetch(page, { name: '2' }, '2');
  assert.equal(page.step, 'link-ref');
  for (const char of 'nope') page = reduceFetch(page, { name: char }, char);
  page = reduceFetch(page, { name: 'return' });
  assert.equal(page.step, 'link-ref');
  assert.match(page.message, /does not start with the branch/);
  page = reduceFetch(page, { name: 'escape' });
  assert.equal(page.step, 'link');
  // confirming asks to open, with the branch and no folder override
  page = reduceFetch(page, { name: 'return' });
  assert.equal(page.step, 'loading');
  assert.deepEqual(page.effect, { type: 'open', input: 'x', link: { ref: 'main', path: undefined } });
  // cancelling closes
  assert.equal(reduceFetch(linkStart('x', source), { name: 'escape' }).closed, true);
  // every color mode draws it
  for (const level of [0, 1, 2, 3]) assert.ok(renderFetch(linkStart('x', source), { columns: 60, rows: 12 }, theme({}, level)).length > 0);
  assert.equal(fetchStart('x').step, 'loading');
  assert.equal(applyRef(source, 'main').viaFile, 'AI-AND-LLM.md');
});

test('checkLink asks only when there is something to check', async () => {
  const { checkLink, withChoice } = await import('../src/ui/fetch.js');
  assert.equal(checkLink('owner/repo'), null);
  assert.equal(checkLink(REPO), null);
  assert.equal(checkLink(`${REPO}/tree/main`), null);
  assert.equal(checkLink(`<${REPO}>`, { yes: true }), null);
  assert.equal(checkLink('npx skills add owner/repo'), null);
  const file = checkLink(`${REPO}/blob/main/skills/security-audit/AI-AND-LLM.md`);
  assert.equal(file.step, 'link');
  assert.equal(file.link.source.viaFile, 'AI-AND-LLM.md');
  assert.equal(checkLink(`<${REPO}>`).link.rewritten, REPO);
  assert.equal(checkLink(`${REPO}/tree/main/skills`, { ref: 'main' }), null);
  assert.deepEqual(withChoice({ yes: false }, { ref: 'a/b', path: undefined }), { yes: false, ref: 'a/b' });
  assert.deepEqual(withChoice({}, { path: '' }), { path: '' });
  assert.deepEqual(withChoice({ x: 1 }, undefined), { x: 1 });
});
