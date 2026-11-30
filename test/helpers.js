/** Sample libraries for tests, so the tests never read or change the real one. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after } from 'node:test';
import { fileURLToPath } from 'node:url';

export const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const read = (...parts) => fs.readFileSync(path.join(...parts), 'utf8');
export const exists = (...parts) => fs.existsSync(path.join(...parts));

export function write(root, relative, content) {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n`);
  return file;
}

export function makeSkill(root, relative, name, body = 'Body') {
  write(root, `${relative}/SKILL.md`, `---\nname: ${name}\ndescription: Test skill ${name}. See https://example.com/docs\n---\n\n${body}\n`);
  write(root, `${relative}/scripts/run.py`, 'print("never run during import")\n');
  return path.join(root, relative);
}

function makeLibrary(root) {
  const skills = [
    ['debugging', 'debugging', 'quality', 'A test fails or something is flaky', ['test-strategy'], []],
    ['test-strategy', 'test-strategy', 'quality', 'Writing tests', [], []],
    ['git-workflow', 'git-workflow', 'backend', 'Commits and branches', ['test-strategy'], []],
    ['react-best-practices', 'nextjs-react-expert', 'web-ui', 'React and Next.js performance', [], ['react']],
  ];
  for (const [name, folder] of skills) {
    write(root, `skills/${folder}/SKILL.md`, `---\nname: ${name}\ndescription: About ${name}.\n---\n\n# ${name}\n`);
  }
  write(root, 'skills/debugging/triage.md', 'Reproduce first.\n');
  write(root, 'skills/nextjs-react-expert/scripts/check.py', 'print("x")\n');
  write(root, 'docs/react-icons/react-icons.md', '# Using React Icons\n\nImport by name.\n');
  write(root, 'catalog.json', {
    categories: [
      { id: 'quality', title: 'Code quality' }, { id: 'backend', title: 'Backend' }, { id: 'web-ui', title: 'Web UI' },
    ],
    skills: skills.map(([name, folder, category, useWhen, related, tags]) => ({ name, folder, category, useWhen, related, tags })),
    docs: [{ name: 'react-icons', folder: 'react-icons', category: 'web-ui', useWhen: 'Adding icons', tags: ['react', 'icons'] }],
  });
  write(root, 'ARCHITECTURE.md', [
    '# Sample', '', '<!-- voidspell:index:start -->', '<!-- voidspell:index:end -->', '', '## Close calls', '',
    '| If the task is | Use | Instead of |', '| --- | --- | --- |', '| Unknown failure | `debugging` | `test-strategy` |', '', '## Agents', '',
  ].join('\n'));
  write(root, 'presets/react-ui.json', {
    name: 'react-ui', title: 'React UI', skills: ['react-best-practices'], docs: ['react-icons'], setup: { npm: ['react-icons'] },
  });
}

/** A temporary world with its own built-in library, vault and projects. */
export function sandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'voidspell-test-'));
  after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  let counter = 0;
  const folder = (label) => {
    const dir = path.join(root, `${label}-${(counter += 1)}`);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  };
  const world = () => {
    const library = folder('library');
    const vault = path.join(folder('home'), '.voidspell');
    const project = folder('project');
    makeLibrary(library);
    const env = { ...process.env, VOIDSPELL_LIBRARY: library, VOIDSPELL_HOME: vault, VISUAL: '', EDITOR: '' };
    const runIn = (cwd, args, options = {}) => {
      const result = spawnSync(process.execPath, [...(options.node || []), path.join(repo, 'bin', 'voidspell.js'), ...args], {
        cwd, encoding: 'utf8', input: '', env: { ...env, ...options.env },
      });
      return { code: result.status, out: result.stdout + result.stderr };
    };
    const cli = (...args) => runIn(project, args);
    /** Runs a command that must succeed. */
    const ok = (...args) => {
      const result = cli(...args);
      assert.equal(result.code, 0, `${args.join(' ')}\n${result.out}`);
      return result.out;
    };
    ok('index', '--builtin');
    return { library, vault, project, cli, ok, runIn };
  };
  return { folder, world };
}
