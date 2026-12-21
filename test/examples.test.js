import assert from 'node:assert/strict';
import test from 'node:test';
import { COMMANDS, CREDIT, EXAMPLES, examplesText, exampleLines, helpText } from '../src/help.js';
import { createState, reduce, render } from '../src/ui/palette.js';
import { theme } from '../src/ui/theme.js';
import { parseArgs } from '../src/util.js';
import { sandbox } from './helpers.js';

const { world } = sandbox();

const PLAIN = theme({ NO_COLOR: '1' }, 24);
const screen = (state, size = {}) => render(state, { columns: 90, rows: 30, colors: PLAIN, ...size }).join('\n').replace(/\x1b\[[\d;]*m/g, '');
const press = (state, name, text) => reduce(state, { name }, text, () => ['# Title'], undefined);

const COMMAND_NAMES = new Set(['search', 'show', 'read', 'add', 'update', 'remove', 'create', 'fork', 'edit', 'label', 'category', 'delete', 'collection', 'fetch', 'doctor', 'setup', 'help', 'examples']);
const known = new Set(['all', 'yes', 'force', 'dry-run', 'json', 'here', 'void', 'no-index', 'replace', 'folder', 'doc', 'builtin', 'setup', 'from-project', 'both',
  'check', 'suggest', 'favorite', 'update', 'file', 'fix', 'dir', 'category', 'skill', 'as', 'from', 'items', 'ref', 'path', 'tags', 'off']);

test('every example is a real command with real options', () => {
  assert.ok(EXAMPLES.length >= 6);
  for (const group of EXAMPLES) {
    for (const [what, command] of group.rows) {
      assert.ok(what.length > 5, what);
      if (group.group === 'Inside the palette') continue;
      const words = command.replace(/^[A-Z_]+=\S+\s+/, '').match(/"[^"]*"|\S+/g);
      assert.equal(words[0], 'voidspell', command);
      if (!words[1]) continue;
      assert.ok(COMMAND_NAMES.has(words[1]), `${command}: unknown command ${words[1]}`);
      const { flags } = parseArgs(words.slice(2).map((word) => word.replace(/^"|"$/g, '')));
      for (const name of Object.keys(flags)) assert.ok(known.has(name), `${command}: unknown option --${name}`);
    }
  }
});

test('the examples cover every command in the help', () => {
  const used = new Set(EXAMPLES.flatMap((g) => g.rows).map(([, command]) => command.split(/\s+/)[1]));
  for (const name of ['search', 'show', 'read', 'add', 'update', 'remove', 'create', 'fork', 'label', 'category', 'delete', 'collection', 'fetch', 'doctor', 'setup']) {
    assert.ok(used.has(name), `no example for ${name}`);
  }
  const text = exampleLines().join('\n');
  assert.match(text, /FETCH FROM GITHUB AND ELSEWHERE/);
  assert.match(text, /voidspell fetch owner\/repo --ref feature\/x/);
});

test('voidspell examples and help print them, and name their author', () => {
  const { ok } = world();
  const out = ok('examples');
  assert.match(out, /VoidSpell examples/);
  assert.match(out, /voidspell search table tag:react is:favorite/);
  assert.ok(out.trimEnd().endsWith(CREDIT));
  assert.equal(CREDIT, 'Created by Aayush');
  const help = ok('help');
  assert.match(help, /voidspell examples/);
  assert.ok(help.trimEnd().endsWith(CREDIT));
  assert.ok(helpText().includes('"voidspell examples"'));
  assert.ok(examplesText().includes(exampleLines()[0]));
});

test('"/" has a See examples row that opens the examples, and shows the credit', () => {
  const rows = COMMANDS.flatMap((g) => g.rows.map((r) => r[0]));
  assert.ok(rows.includes('voidspell examples'));
  let state = createState({ categories: [{ id: 'a', title: 'A' }], items: [] });
  state = press(state, '/', '/');
  assert.equal(state.view, 'commands');
  const list = screen(state);
  assert.match(list, /See examples of every command/);
  assert.match(list, /Created by Aayush/);
  // it is the first row, so Enter opens it
  state = press(state, 'return');
  assert.equal(state.view, 'output');
  assert.equal(state.output.title, 'Examples');
  const shown = screen(state, { rows: 40 });
  assert.match(shown, /Examples/);
  assert.match(shown, /FIND AND READ/);
  assert.match(shown, /voidspell search table react/);
  state = press(state, 'down');
  assert.equal(state.output.scroll, 1);
  state = press(state, 'escape');
  assert.equal(state.view, 'list');
});

test('the keys screen points to the examples and shows the credit', () => {
  let state = createState({ categories: [{ id: 'a', title: 'A' }], items: [] });
  state = press(state, '?', '?');
  assert.equal(state.view, 'help');
  const text = screen(state, { rows: 40 });
  assert.match(text, /Want examples\? Press \/ and choose "See examples of every command"/);
  assert.match(text, /Created by Aayush/);
});
