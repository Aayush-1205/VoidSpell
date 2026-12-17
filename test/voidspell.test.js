/** Copying into projects, fetching, and the safety rules around both. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { parseSource } from '../src/fetch.js';
import { frontmatter } from '../src/util.js';
import { exists, makeSkill, read, sandbox, write } from './helpers.js';

const { folder, world } = sandbox();

test('sources: accepted forms', () => {
  const github = 'https://github.com/owner/repo.git';
  assert.equal(parseSource('owner/repo').location, github);
  assert.deepEqual(parseSource('owner/repo@my-skill').skills, ['my-skill']);
  const pasted = parseSource('npx -y skills@latest add owner/repo --skill a b -a claude-code -g -y');
  assert.deepEqual([pasted.location, pasted.skills], [github, ['a', 'b']]);
  const tree = parseSource('https://github.com/owner/repo/tree/main/skills/x');
  assert.deepEqual([tree.ref, tree.subpath], ['main', 'skills/x']);
  assert.deepEqual(parseSource('https://skills.sh/owner/repo/x').skills, ['x']);
});

test('sources: other commands and unsafe input are refused', () => {
  for (const bad of [
    'npx some-other-tool init', 'npx skills remove x', 'npx skills add a/b && rm -rf /', '-upload-pack=x/y',
    'https://user:token@github.com/a/b', 'owner/repo#--upload-pack=x', 'ext::sh -c x', 'git@github.com:a/b',
  ]) assert.throws(() => parseSource(bad), undefined, bad);
});

test('frontmatter reads quoted and block values', () => {
  const meta = frontmatter('---\nname: "x"\ndescription: >-\n  one\n  two\nallowed-tools: Read\n---\n');
  assert.deepEqual([meta.name, meta.description, meta['allowed-tools']], ['x', 'one two', 'Read']);
});

test('list, search and show, in any letter case', () => {
  const { cli, ok } = world();
  assert.equal(JSON.parse(ok('LIST', '--json')).length, 5);
  assert.match(ok('Search', 'flaky'), /debugging/);
  assert.match(ok('show', 'React-Best-Practices'), /Needs: +python/);
  assert.equal(cli('show', 'nothing-like-this').code, 1);
  assert.match(ok('help'), /voidspell collection apply/);
  assert.match(ok(), /FIND AND USE SKILLS/, 'no terminal: prints help');
  assert.match(ok('doctor'), /Library is healthy/);
});

test('add copies only what was chosen and writes a guide', () => {
  const { project, ok } = world();
  const out = ok('add', 'debugging', 'git-workflow');
  assert.match(out, /Related skills \(not copied\):.*test-strategy/);
  assert.deepEqual(fs.readdirSync(path.join(project, '.agent', 'skills')).sort(), ['debugging', 'git-workflow']);
  const guide = read(project, '.agent', 'SKILL-GUIDE.md');
  assert.ok(guide.startsWith('<!-- voidspell:generated -->'));
  const indexed = [...guide.matchAll(/`(skills\/[\w-]+\/SKILL\.md)`/g)].map((m) => m[1]).sort();
  assert.deepEqual(indexed, ['skills/debugging/SKILL.md', 'skills/git-workflow/SKILL.md']);
  assert.match(guide, /voidspell add test-strategy/);
  assert.match(ok('add', 'debugging'), /already current/);
});

test('local edits survive add, update and remove unless forced', () => {
  const { library, project, cli, ok } = world();
  ok('add', 'debugging');
  const file = path.join(project, '.agent', 'skills', 'debugging', 'SKILL.md');
  const mine = path.join(project, '.agent', 'skills', 'debugging', 'my-notes.md');
  fs.appendFileSync(file, 'MY EDIT\n');
  fs.writeFileSync(mine, 'mine');
  fs.appendFileSync(path.join(library, 'skills', 'debugging', 'triage.md'), 'library change\n');
  assert.match(ok('status'), /edited/);
  for (const args of [['update'], ['add', 'debugging', '--yes'], ['remove', 'debugging', '--yes']]) {
    assert.equal(cli(...args).code, 1, args.join(' '));
    assert.match(read(file), /MY EDIT/);
  }
  ok('update', '--force');
  assert.doesNotMatch(read(file), /MY EDIT/);
  assert.match(read(project, '.agent', 'skills', 'debugging', 'triage.md'), /library change/);
  ok('remove', 'debugging');
  assert.ok(!exists(file));
  assert.ok(exists(mine), 'files the user created are kept');
});

test('outdated copies are reported, filtered and updated', () => {
  const { library, ok } = world();
  ok('add', 'debugging', 'git-workflow');
  fs.appendFileSync(path.join(library, 'skills', 'debugging', 'triage.md'), 'newer\n');
  assert.match(ok('status'), /debugging +outdated/);
  const found = JSON.parse(ok('search', 'is:outdated', '--json'));
  assert.deepEqual(found.map((i) => i.name), ['debugging']);
  ok('update', '--dry-run');
  assert.match(ok('status'), /outdated/);
  ok('update');
  assert.doesNotMatch(ok('status'), /outdated/);
});

test('copies made under the old lock format still update', () => {
  const { library, project, ok } = world();
  ok('add', 'debugging');
  const file = path.join(project, '.agent', 'skills.lock.json');
  fs.writeFileSync(file, read(file).replace('"builtin"', '"library"'));
  fs.appendFileSync(path.join(library, 'skills', 'debugging', 'triage.md'), 'newer\n');
  assert.match(ok('status'), /outdated/);
  assert.match(ok('update'), /updated/);
});

test('files the tool did not make are left alone', () => {
  const { project, cli, ok } = world();
  write(project, '.agent/SKILL-GUIDE.md', '# Mine\n');
  write(project, '.agent/skills/debugging/SKILL.md', 'hand made');
  assert.equal(cli('add', 'debugging').code, 1);
  assert.equal(read(project, '.agent', 'skills', 'debugging', 'SKILL.md'), 'hand made');
  ok('add', 'git-workflow');
  assert.equal(read(project, '.agent', 'SKILL-GUIDE.md'), '# Mine\n');
  assert.ok(exists(project, '.agent', 'SKILLS.md'));
});

test('writes cannot leave the project', () => {
  const { library, vault, project, cli, runIn } = world();
  const outside = folder('outside');
  fs.symlinkSync(outside, path.join(project, '.agent'), 'junction');
  assert.equal(cli('add', 'debugging').code, 1);
  assert.deepEqual(fs.readdirSync(outside), []);

  const other = folder('project');
  write(other, 'keep.txt', 'keep');
  write(other, '.agent/skills.lock.json', { skills: { x: { folder: 'x', files: { '../../../keep.txt': 'h' } } } });
  assert.equal(runIn(other, ['remove', 'x', '--force']).code, 1);
  write(other, '.agent/skills.lock.json', { skills: { x: { folder: 'x', kind: '../..', files: {} } } });
  assert.equal(runIn(other, ['status']).code, 1);
  assert.ok(exists(other, 'keep.txt'));

  assert.equal(runIn(library, ['add', 'debugging']).code, 1, 'the built-in library is never a target');
  fs.mkdirSync(vault, { recursive: true });
  assert.equal(runIn(vault, ['add', 'debugging']).code, 1, 'the vault is never a target');
});

test('fetch saves to the vault and leaves the built-in library alone', () => {
  const { library, vault, cli, ok } = world();
  const source = folder('source');
  makeSkill(source, 'brand-new', 'brand-new');
  const before = read(library, 'ARCHITECTURE.md');
  assert.equal(cli('fetch', source).code, 1, 'needs confirmation without a terminal');
  assert.ok(!exists(vault, 'skills', 'brand-new'));
  const out = ok('fetch', source, '--void', '--yes', '--category', 'quality', '--use-when', 'Testing | pipes', '--tags', 'x,y');
  assert.match(out, /example\.com/);
  assert.match(out, /scripts\/run\.py/);
  assert.match(read(vault, 'ARCHITECTURE.md'), /\| `brand-new` \| Testing \\\| pipes \|/);
  assert.equal(read(library, 'ARCHITECTURE.md'), before);
  assert.match(ok('search', 'source:fetched', 'tag:x'), /brand-new/);
  assert.match(ok('fetch', source, '--yes'), /Already saved as brand-new/);
  assert.equal(cli('fetch', source, '--yes', '--tags', 'z').code, 1, 'changing a saved skill needs --replace');
  fs.appendFileSync(path.join(source, 'brand-new', 'SKILL.md'), '\nNewer.\n');
  assert.equal(cli('fetch', source, '--yes').code, 1, 'other content under a used name needs --replace');
  ok('fetch', source, '--yes', '--replace');
  ok('fetch', source, '--yes', '--as', 'renamed');
  assert.match(read(vault, 'skills', 'renamed', 'SKILL.md'), /^name: renamed$/m);
  assert.match(read(source, 'brand-new', 'SKILL.md'), /^name: brand-new$/m, 'the source is untouched');
  ok('delete', 'renamed', '--yes');
  assert.doesNotMatch(read(vault, 'ARCHITECTURE.md'), /`renamed`/);
  ok('doctor');
});

test('--builtin fetches into the built-in library', () => {
  const { library, vault, ok } = world();
  const source = folder('source');
  makeSkill(source, 'shipped', 'shipped');
  ok('fetch', source, '--builtin', '--yes', '--category', 'quality');
  assert.ok(exists(library, 'skills', 'shipped', 'SKILL.md'));
  assert.ok(!exists(vault, 'skills'));
  assert.match(read(library, 'ARCHITECTURE.md'), /`shipped`/);
});

test('fetch --no-index, scan and index', () => {
  const { vault, cli, ok } = world();
  const source = folder('source');
  makeSkill(source, 'quiet', 'quiet');
  ok('fetch', source, '--yes', '--no-index');
  assert.ok(!exists(vault, 'ARCHITECTURE.md'));
  const scan = cli('scan');
  assert.equal(scan.code, 1);
  assert.match(scan.out, /not indexed \(vault\): quiet/);
  ok('index', 'quiet', '--category', 'backend');
  assert.match(read(vault, 'ARCHITECTURE.md'), /`quiet`/);
  ok('scan');
});

test('fetch --here changes only the current project', () => {
  const { vault, project, ok } = world();
  const source = folder('source');
  makeSkill(source, 'local-only', 'local-only');
  ok('fetch', source, '--here', '--yes');
  assert.ok(exists(project, '.agent', 'skills', 'local-only', 'SKILL.md'));
  assert.match(read(project, '.agent', 'SKILL-GUIDE.md'), /`local-only`/);
  assert.ok(!exists(vault));
  assert.match(ok('status'), /external/);
  ok('remove', 'local-only');
});

test('bad skills are rejected', () => {
  const { vault, cli } = world();
  const source = folder('source');
  write(source, 'broken/SKILL.md', '# no header\n');
  assert.equal(cli('fetch', source, '--yes').code, 1);
  assert.ok(!exists(vault, 'skills', 'broken'));
  const linked = folder('source');
  makeSkill(linked, 'linky', 'linky');
  fs.symlinkSync(folder('outside'), path.join(linked, 'linky', 'out'), 'junction');
  assert.equal(cli('fetch', linked, '--yes').code, 1);
  assert.equal(cli('import', path.join(linked, 'linky'), '--yes').code, 1);
  assert.ok(!exists(vault, 'skills', 'linky'));
});

test('fetch from a git repository, then follow upstream changes', () => {
  const { vault, cli, ok } = world();
  const source = folder('repo');
  const git = (...args) => execFileSync('git', ['-C', source, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { stdio: 'pipe' });
  git('init', '-q');
  makeSkill(source, 'skills/alpha', 'alpha', 'v1');
  makeSkill(source, 'skills/beta', 'beta');
  git('add', '-A');
  git('commit', '-qm', 'one');
  const url = pathToFileURL(source).href;
  const ambiguous = cli('fetch', url, '--yes');
  assert.equal(ambiguous.code, 1);
  assert.match(ambiguous.out, /--skill <name>/);
  ok('fetch', url, '--skill', 'alpha', '--yes');
  assert.ok(!exists(vault, 'skills', 'beta'));
  assert.match(ok('upstream', 'check'), /alpha: up to date/);
  makeSkill(source, 'skills/alpha', 'alpha', 'v2');
  git('commit', '-qam', 'two');
  assert.match(ok('upstream', 'check'), /alpha: newer version/);
  const file = path.join(vault, 'skills', 'alpha', 'SKILL.md');
  fs.appendFileSync(file, 'EDIT\n');
  assert.equal(cli('upstream', 'update', '--yes').code, 1);
  assert.match(read(file), /EDIT/);
  ok('upstream', 'update', '--yes', '--force');
  assert.match(read(file), /v2/);
});

test('a pasted command works without quotes', () => {
  const { cli } = world();
  assert.match(cli('fetch', 'npx', 'skills', 'remove', 'x', '--yes').out, /Only "skills add" commands/);
});

test('guides from the earlier name are rewritten, and the old flag is explained', () => {
  const { project, cli, ok } = world();
  write(project, '.agent/ARCHITECTURE.md', '<!-- devcraft:generated -->\nold\n');
  ok('add', 'debugging');
  assert.ok(read(project, '.agent', 'SKILL-GUIDE.md').startsWith('<!-- voidspell:generated -->'));
  assert.ok(!exists(project, '.agent', 'ARCHITECTURE.md'), 'the guide under its old name is removed');
  assert.ok(!exists(project, '.agent', 'SKILLS.md'));
  const old = cli('fetch', 'owner/repo', '--skills', '--yes');
  assert.equal(old.code, 1);
  assert.match(old.out, /--skills was replaced by --void/);
});

test('a copy without the built-in library still works', () => {
  const { runIn, project } = world();
  const empty = folder('empty');
  const env = { VOIDSPELL_LIBRARY: empty };
  assert.match(runIn(project, ['list'], { env }).out, /Nothing here yet/);
  assert.equal(runIn(project, ['create', 'first', '--yes'], { env }).code, 0);
  assert.match(runIn(project, ['doctor'], { env }).out, /No built-in skills/);
});

test('read prints a skill without copying it, and only its own files', () => {
  const { project, cli, ok } = world();
  assert.match(cli('read', 'debugging').out, /# debugging \(skill, builtin\): SKILL\.md/);
  const data = JSON.parse(cli('read', 'debugging', '--json').out);
  assert.equal(data.file, 'SKILL.md');
  assert.ok(data.content.length && data.files.includes('SKILL.md'));
  assert.ok(!exists(project, '.agent'), 'nothing is written');
  for (const file of ['../../catalog.json', 'nope.md']) {
    const bad = cli('read', 'debugging', file);
    assert.equal(bad.code, 1, file);
    assert.match(bad.out, /has no file/);
  }
});

test('something unreadable at a guide path does not break adding', () => {
  const { project, ok } = world();
  write(project, '.agent/ARCHITECTURE.md/keep.txt', 'x');
  ok('add', 'debugging');
  assert.ok(exists(project, '.agent', 'SKILL-GUIDE.md'));
  assert.ok(exists(project, '.agent', 'ARCHITECTURE.md', 'keep.txt'));
});

test('search text: looks inside files and names the ones that matched', () => {
  const { cli } = world();
  const word = 'zebrafinch';
  assert.match(cli('search', `text:${word}`).out, /Nothing matches/);
  cli('fork', 'debugging');
  const show = JSON.parse(cli('show', 'debugging', '--json').out);
  fs.writeFileSync(path.join(show.dir, 'notes.md'), `The ${word.toUpperCase()} case.`);
  const [found] = JSON.parse(cli('search', `text:${word}`, '--json').out);
  assert.deepEqual([found.name, found.matches], ['debugging', ['notes.md']]);
  assert.match(cli('search', `text:${word}`).out, /in: notes\.md/);
});
