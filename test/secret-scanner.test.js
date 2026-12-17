// The git-workflow skill's secret scanner. Skipped without library/ or Python.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../library/skills/git-workflow/scripts/secret_scanner.py', import.meta.url));
const python = ['python3', 'python', 'py'].find((bin) => spawnSync(bin, ['-c', '']).status === 0);
const options = { skip: !(python && fs.existsSync(script)) && 'needs library/ and Python' };

// Joined so this file holds nothing that looks like a real credential.
const awsKey = 'AKIA' + 'ABCDEFGHIJKLMNOP';
const password = 'hunter2' + 'hunter2';

function repo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-secret-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => assert.equal(spawnSync('git', ['-C', dir, ...args]).status, 0, args.join(' '));
  git('init', '-q');
  const put = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  };
  const scan = (...args) => {
    const result = spawnSync(python, ['-B', script, dir, ...args], { encoding: 'utf8' });
    return { code: result.status, out: result.stdout + result.stderr };
  };
  return { git, put, scan };
}

test('staged secrets and .env files are reported without the value', options, (t) => {
  const { git, put, scan } = repo(t);
  put('src/a.js', `ok\nconst k = "${awsKey}";\nconst password = "${password}";\n`);
  put('.env', 'A=1\n');
  git('add', '-A');
  const { code, out } = scan();
  assert.equal(code, 1);
  assert.match(out, /src\/a\.js:2: AWS access key/);
  assert.match(out, /src\/a\.js:3: Hardcoded secret/);
  assert.match(out, /\.env: environment file/);
  assert.ok(!out.includes(awsKey) && !out.includes(password));
});

test('placeholders, templates, allowed lines and unstaged files pass', options, (t) => {
  const { git, put, scan } = repo(t);
  put('a.js', `const password = "your-password-here";\nconst t = process.env.TOKEN;\nconst k = "${awsKey}"; // secret-scan:allow\n`);
  put('.env.example', 'TOKEN=\n');
  git('add', '-A');
  put('loose.js', `"${awsKey}"\n`);
  assert.equal(scan().code, 0);
  assert.match(scan('--all').out, /loose\.js:1/);
});

test('outside a repository it cannot scan', options, (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-norepo-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const result = spawnSync(python, ['-B', script, dir], { env: { ...process.env, GIT_CEILING_DIRECTORIES: os.tmpdir() } });
  assert.equal(result.status, 2);
});
