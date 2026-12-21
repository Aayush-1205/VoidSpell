/**
 * What each command in the palette's "/" list does on screen. A task asks for what the
 * command needs (a choice, a name, a yes), then finishes with one result:
 *   { effect }  something to carry out (a change, or a command to run)
 *   { jump }    a place in the palette to go to
 *   { message } an explanation, when the command cannot start yet
 * Pure functions, so every flow can be tested.
 */
import { isSafeName } from '../util.js';

const pick = (key, label, choices, extra = {}) => ({ kind: 'pick', key, label, choices, ...extra });
const multi = (key, label, choices, extra = {}) => ({ kind: 'multi', key, label, choices, ...extra });
const type = (key, label, check, extra = {}) => ({ kind: 'text', key, label, check, ...extra });
const confirm = (label, extra = {}) => ({ kind: 'confirm', label, ...extra });

/** Runs a command quietly inside the palette. `yes` means it never stops to ask. */
const run = (args, flags = {}, extra = {}) => ({ type: 'run', args, flags: { yes: true, ...flags }, ...extra });

const itemChoices = (items, current) => ({
  choices: items.map((item) => ({ label: item.name, note: item.useWhen || '', value: item.name })),
  start: Math.max(0, items.findIndex((item) => item.name === current?.name)),
});
const collectionChoices = (presets) => presets.map((p) => ({
  label: p.name, note: `${p.items.length} items, ${p.home === 'vault' ? 'yours' : 'built-in'}`, value: p.name,
}));

const sentence = (text, values) => (typeof text === 'function' ? text(values) : text);
export { sentence };

const needItems = (ctx, what) => (ctx.names.length ? null
  : { message: `Highlight or select skills in Library first, then run "${what}" again.` });

const BUILDERS = [
  ['voidspell search', () => ({ jump: 'search' })],
  ['voidspell show', () => ({ jump: 'preview' })],
  ['voidspell read', () => ({ jump: 'preview' })],
  ['voidspell add', () => ({ jump: 'add' })],
  ['voidspell label', (ctx) => needItems(ctx, 'label') || ({ jump: 'menu', step: 'choose' })],
  ['voidspell collection list', () => ({ jump: 'presets' })],
  ['voidspell help', () => ({ jump: 'help' })],
  ['voidspell examples', () => ({ jump: 'examples' })],
  ['voidspell setup', () => ({ effect: run(['setup'], {}, { title: 'Setup' }) })],

  ['voidspell update', () => ({
    title: 'Update copies',
    steps: [pick('mode', 'What do you want to do?', [
      { label: 'Check what is out of date', note: 'changes nothing', value: 'check' },
      { label: 'Update everything that is out of date', note: 'edited files are kept', value: 'update' },
    ])],
    finish: (v) => ({ effect: run(['update'], v.mode === 'check' ? { check: true } : {}, { title: 'Update copies' }) }),
  })],

  ['voidspell remove', (ctx) => {
    const own = ctx.items.filter((item) => ctx.installed.has(item.name));
    if (!own.length) return { message: 'Nothing is copied into this project yet.' };
    return {
      title: 'Remove from this project',
      steps: [
        pick('item', 'Which copy do you want to remove?', itemChoices(own, ctx.current).choices, { start: itemChoices(own, ctx.current).start }),
        confirm((v) => `Remove ${v.item} from this project? Files you edited or added are kept.`),
      ],
      finish: (v) => ({ effect: run(['remove', v.item], {}, { title: `Remove ${v.item}` }) }),
    };
  }],

  ['voidspell create', (ctx) => ({
    title: 'New skill or doc',
    steps: [
      type('name', 'Name (letters, digits, hyphens):', (text) => {
        if (!isSafeName(text.replace(/-+$/, ''))) return 'Use letters, digits and hyphens.';
        return ctx.items.some((i) => i.name === text.replace(/-+$/, '')) ? `"${text}" already exists.` : null;
      }),
      pick('kind', 'What is it?', [
        { label: 'A skill', note: 'a SKILL.md with rules agents follow', value: 'skill' },
        { label: 'A doc', note: 'reference notes or a style guide', value: 'doc' },
      ]),
    ],
    finish: (v) => ({ effect: run(['create', v.name.replace(/-+$/, '')], v.kind === 'doc' ? { doc: true } : {}, { title: `Create ${v.name}` }) }),
  })],

  ['voidspell fork', (ctx) => {
    const shipped = ctx.items.filter((item) => item.home === 'builtin');
    if (!shipped.length) return { message: 'There are no built-in items to copy.' };
    const { choices, start } = itemChoices(shipped, ctx.current);
    return {
      title: 'Copy a built-in item',
      steps: [pick('item', 'Which built-in item do you want your own copy of?', choices, { start })],
      finish: (v) => ({ effect: run(['fork', v.item], {}, { title: `Fork ${v.item}` }) }),
    };
  }],

  ['voidspell delete', (ctx) => {
    const own = ctx.items.filter((item) => item.home === 'vault');
    if (!own.length) return { message: 'You have no items of your own to delete.' };
    const { choices, start } = itemChoices(own, ctx.current);
    return {
      title: 'Delete from your vault',
      steps: [
        pick('item', 'Which of your items do you want to delete?', choices, { start }),
        confirm((v) => `Permanently delete ${v.item}? This cannot be undone.`),
      ],
      finish: (v) => ({ effect: run(['delete', v.item], {}, { title: `Delete ${v.item}` }) }),
    };
  }],

  ['voidspell category', (ctx) => {
    const cats = ctx.categories.filter((c) => c.id !== 'uncategorized').map((c) => ({ label: c.title, note: c.id, value: c.id }));
    const is = (...actions) => (v) => actions.includes(v.action);
    return {
      title: 'Categories',
      steps: [
        pick('action', 'What do you want to do?', [
          { label: 'Make a new category', value: 'add' }, { label: 'Rename one of your categories', value: 'rename' },
          { label: 'Remove one of your categories', note: 'its items become Uncategorized', value: 'remove' },
          { label: 'List the categories', value: 'list' },
        ]),
        type('title', 'Name of the new category:', (t) => (t.trim() ? null : 'Type a name.'), { loose: true, when: is('add') }),
        pick('id', 'Which category?', cats, { when: is('rename', 'remove') }),
        type('newTitle', 'New name:', (t) => (t.trim() ? null : 'Type a name.'), { loose: true, when: is('rename') }),
        confirm((v) => `Remove the category "${v.id}"? Its items become Uncategorized.`, { when: is('remove') }),
      ],
      finish: (v) => {
        const args = {
          add: ['category', 'add', v.title], rename: ['category', 'rename', v.id, v.newTitle],
          remove: ['category', 'remove', v.id], list: ['category', 'list'],
        }[v.action];
        return { effect: run(args, {}, { title: 'Categories' }) };
      },
    };
  }],

  ['voidspell collection new', (ctx) => needItems(ctx, 'collection new') || ({
    title: 'New collection',
    steps: [type('name', `Name of the new collection, which will hold ${ctx.names.length === 1 ? ctx.names[0] : `${ctx.names.length} skills`}:`, (text) => {
      const name = text.replace(/-+$/, '');
      if (!isSafeName(name)) return 'Use letters, digits and hyphens.';
      return ctx.presets.some((p) => p.name === name) ? `"${name}" already exists.` : null;
    })],
    finish: (v) => ({ effect: { type: 'create', names: ctx.names, collection: v.name.replace(/-+$/, '') } }),
  })],

  ['voidspell collection add', (ctx) => {
    if (!ctx.presets.length) return { message: 'There are no collections yet. Use "collection new" to make one.' };
    const find = (v) => ctx.presets.find((p) => p.name === v.collection);
    const skills = (names) => names.map((name) => ({ label: name, note: ctx.items.find((i) => i.name === name)?.useWhen || '', value: name }));
    return {
      title: 'Change a collection',
      steps: [
        pick('action', 'What do you want to do?', [
          { label: 'Add skills to a collection', value: 'collect' }, { label: 'Take skills out of a collection', value: 'drop' },
        ]),
        pick('collection', 'Which collection?', collectionChoices(ctx.presets)),
        multi('names', (v) => `Mark the skills to ${v.action === 'drop' ? 'take out of' : 'add to'} ${v.collection}:`,
          (v) => skills(v.action === 'drop' ? find(v).items : ctx.items.map((i) => i.name).filter((n) => !find(v).items.includes(n))),
          { marked: (v) => (v.action === 'collect' ? ctx.names.filter((n) => !find(v).items.includes(n)) : []) }),
        confirm((v) => `Take ${v.names.length === 1 ? v.names[0] : `${v.names.length} skills`} out of ${v.collection}? They stay in the library.`, { when: (v) => v.action === 'drop' }),
      ],
      finish: (v) => ({ effect: { type: v.action, names: v.names, collection: v.collection } }),
    };
  }],

  ['voidspell collection apply', (ctx) => {
    if (!ctx.presets.length) return { message: 'There are no collections yet.' };
    return {
      title: 'Add a collection to this project',
      steps: [pick('collection', 'Which collection?', collectionChoices(ctx.presets))],
      finish: (v) => ({ jump: 'apply', name: v.collection }),
    };
  }],

  ['voidspell collection delete', (ctx) => {
    const own = ctx.presets.filter((p) => p.home === 'vault');
    if (!own.length) return { message: 'You have no collections of your own to delete.' };
    return {
      title: 'Delete a collection',
      steps: [
        pick('collection', 'Which of your collections?', collectionChoices(own)),
        confirm((v) => `Delete the collection ${v.collection}? The skills in it stay.`),
      ],
      finish: (v) => ({ effect: { type: 'delete', collection: v.collection } }),
    };
  }],

  ['voidspell fetch <', () => ({
    title: 'Fetch a skill',
    steps: [type('source', 'Paste a link, owner/repo or a folder path:', (t) => (t.trim() ? null : 'Paste or type where the skill is.'), { loose: true, max: 300 })],
    finish: (v) => ({ jump: 'fetch', input: v.source.trim() }),
  })],

  ['voidspell fetch --check', () => ({
    title: 'Fetched skills',
    steps: [pick('mode', 'What do you want to do?', [
      { label: 'Look for newer versions', note: 'changes nothing', value: 'check' },
      { label: 'Update fetched skills to the newest version', value: 'update' },
    ])],
    finish: (v) => ({ effect: run(['fetch'], v.mode === 'check' ? { check: true } : { update: true }, { title: 'Fetched skills' }) }),
  })],

  ['voidspell doctor', () => ({
    title: 'Health check',
    steps: [pick('mode', 'What do you want to do?', [
      { label: 'Check the libraries and tools', value: 'check' },
      { label: 'Check, and rebuild the index', note: 'writes your vault index', value: 'fix' },
    ])],
    finish: (v) => ({ effect: run(['doctor'], v.mode === 'fix' ? { fix: true } : {}, { title: 'Health check' }) }),
  })],
];

/** The result of choosing a command: a task to go through, or something to do straight away. */
export function startTask(usage, ctx) {
  if (usage === 'voidspell') return { jump: 'list' };
  const found = BUILDERS.find(([prefix]) => usage.startsWith(prefix));
  return found ? found[1](ctx) : { message: `Run in a terminal: ${usage}` };
}
