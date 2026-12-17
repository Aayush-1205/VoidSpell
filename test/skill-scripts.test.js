// Checks the scripts bundled with library skills. Skipped without library/ or Python.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const skills = fileURLToPath(new URL('../library/skills/', import.meta.url));
const python = ['python3', 'python', 'py'].find((bin) => spawnSync(bin, ['-c', '']).status === 0);
const options = { skip: !(python && fs.existsSync(skills)) && 'needs library/ and Python' };

const SCRIPTS = {
  api: 'api-design/scripts/api_validator.py',
  schema: 'database-design/scripts/schema_validator.py',
  i18n: 'i18n-localization/scripts/i18n_checker.py',
  mobile: 'mobile-design/scripts/mobile_audit.py',
  seo: 'search-visibility/scripts/seo_checker.py',
  geo: 'search-visibility/scripts/geo_checker.py',
};

/** Writes the files under a temporary folder; `root` is a subfolder of it. */
function project(t, files, root = '') {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-script-'));
  t.after(() => fs.rmSync(top, { recursive: true, force: true }));
  const dir = path.join(top, root);
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

function run(name, ...args) {
  const result = spawnSync(python, ['-B', path.join(skills, SCRIPTS[name]), ...args], { encoding: 'utf8' });
  return { code: result.status, out: result.stdout + result.stderr };
}

test('a path that does not exist is an error, not a pass', options, () => {
  for (const name of Object.keys(SCRIPTS)) {
    assert.equal(run(name, path.join(os.tmpdir(), 'vs-missing-folder')).code, 2, name);
  }
});

test('folder names are skipped by whole name, inside the project only', options, (t) => {
  const page = '<html><head></head><body><h1>Hi</h1></body></html>';
  const dir = project(t, {
    'pages/capital.html': page,
    'src/latest/Builder.tsx': '<p>Welcome to the shop</p>',
    'routes/distance.api.ts': 'export const a = 1;',
    'node_modules/x/pages/no.html': page,
  }, 'build/test/app-root');
  assert.match(run('seo', dir).out, /"files_checked": 1\b/);
  assert.match(run('geo', dir).out, /capital\.html/);
  assert.match(run('i18n', dir).out, /Builder\.tsx/);
  const api = run('api', dir).out;
  assert.equal(api.match(/\[FILE\].*distance\.api\.ts/g)?.length, 1, 'listed once');
});

test('schema: ids and indexes are judged per model', options, (t) => {
  const dir = project(t, {
    'prisma/schema.prisma': `
model User {
  id String @id
  meta Json @default("{}")
  userId String
  createdAt DateTime
  @@index([userId, createdAt])
}
model Post {
  userId String
  width Int
  createdAt DateTime
}
model Tag {
  id String @id
  userId String @unique
  createdAt DateTime
}
`,
  });
  const out = run('schema', dir).out;
  assert.match(out, /'Post' might be missing @id/);
  assert.match(out, /@@index\(\[userId\]\).* in Post/);
  assert.doesNotMatch(out, /in User|in Tag|'User'/);
});

test('i18n: flat locale files are compared and get() is not translation', options, (t) => {
  const dir = project(t, {
    'locales/en.json': '{"a": "A", "b": "B"}',
    'locales/fr.json': '{"a": "A"}',
    'src/Home.tsx': 'api.get("/x"); export default () => <p>Welcome to the shop</p>;',
  });
  const { code, out } = run('i18n', dir);
  assert.equal(code, 1);
  assert.match(out, /fr.*Missing 1 keys/);
  assert.match(out, /Home\.tsx/);
});

test('mobile: large sizes and pixel line heights are not reported', options, (t) => {
  const dir = project(t, {
    'A.tsx': `import {Pressable} from 'react-native';
const s = { width: 300, height: 120, lineHeight: 24, margin: 4 };`,
  });
  const { out } = run('mobile', '--json', dir);
  const report = JSON.parse(out);
  assert.equal(report.files_checked, 1);
  assert.doesNotMatch(out, /Touch Target\]|lineHeight 24/);
  assert.match(out, /spacing 4px/);
});

test('seo: metadata export, empty alt and arrow functions are fine', options, (t) => {
  const dir = project(t, {
    'app/layout.tsx': `export const metadata = { title: 'A', description: 'B', openGraph: {} };
export default () => <html><head /><body><img onClick={() => go()} alt="" /></body></html>;`,
  });
  assert.equal(run('seo', dir).code, 0);
});

test('seo: a title attribute or an empty Head is not a page title', options, (t) => {
  const dir = project(t, {
    'pages/a.tsx': '<Head><meta name="description" content="x"/><meta property="og:title"/></Head><a title="x"/>',
  });
  assert.match(run('seo', dir).out, /Missing <title>/);
});

test('render-graphs reads CRLF files, runs outside ESM projects and takes a file', options, (t) => {
  const script = path.join(skills, 'skill-system/writing/render-graphs.mjs');
  const dir = project(t, { 'package.json': '{}', 'guide.md': '```dot\r\ndigraph a { x -> y }\r\n```\r\n' });
  const copy = path.join(dir, 'render-graphs.mjs');
  fs.copyFileSync(script, copy);
  const result = spawnSync(process.execPath, [copy, path.join(dir, 'guide.md')], { encoding: 'utf8' });
  const text = result.stdout + result.stderr;
  // Without graphviz it stops at the dot check, which comes after reading the file.
  assert.match(text, /Found 1 diagram|graphviz \(dot\) not found/);
});

test('installed skills in tool folders are not audited', options, (t) => {
  const bad = '<html><head></head><body><h1>Hi</h1></body></html>';
  const dir = project(t, {
    '.agent/skills/x/pages/a.html': bad,
    '.claude/skills/x/routes/a.ts': 'export const a = 1;',
    '.agent/skills/x/locales/en.json': '{',
    '.agent/skills/x/App.tsx': "import {View} from 'react-native'; <p>Welcome to the shop</p>",
  });
  for (const name of ['api', 'i18n', 'seo', 'geo']) assert.doesNotMatch(run(name, dir).out, /a\.html|a\.ts|en\.json|App\.tsx/, name);
  assert.equal(JSON.parse(run('mobile', '--json', dir).out).files_checked, 0);
});

test('i18n: command-line prints and raised errors are not interface text', options, (t) => {
  const dir = project(t, { 'tool.py': 'print("Starting the build")\nraise ValueError("Missing file name")\n' });
  assert.equal(run('i18n', dir).code, 0);
});

test('geo and api leave out components and tests', options, (t) => {
  const dir = project(t, {
    'app/components/Button.tsx': '<button />',
    'app/loading.tsx': '<p />',
    'routes/users.test.ts': 'it()',
  });
  assert.match(run('geo', dir).out, /No public web pages/);
  assert.match(run('api', dir).out, /No API files/);
});
