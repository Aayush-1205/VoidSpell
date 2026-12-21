/** One list of commands, shared by `voidspell help`, the copied guide and the README. */

// Each row: [usage, short text, longer purpose, example]. The guide and README use the first two.
export const COMMANDS = [
  { group: 'Find and use skills', rows: [
    ['voidspell', 'Open the command palette',
      'Browse, search and organize everything on screen with menus. Press ? inside it for every key and what it does.',
      'voidspell'],
    ['voidspell search [words] [filters]', 'Find skills and docs',
      'Words must all match. With no words it lists everything by category. Filters: tag: category: group: collection: source: type: is: needs: text: (inside the files)',
      'voidspell search table tag:react is:favorite'],
    ['voidspell show <name>', 'Read about one item',
      'Shows when to use it, what it is not for, its files, the tools it needs and related items.',
      'voidspell show git-workflow'],
    ['voidspell read <name> [file]', 'Read its text without adding',
      'Prints the main file of a skill or doc, or one file inside it. Nothing is copied or run, so an agent or you can judge it first.',
      'voidspell read git-workflow commits.md'],
    ['voidspell add <name...> [--category <c>] [--all]', 'Copy into this project',
      'Copies skills into .agent/ and rewrites the guide agents read. Local edits are never overwritten.',
      'voidspell add review-code git-workflow'],
    ['voidspell update [name...] [--check]', 'Bring project copies up to date',
      'Re-copies skills whose library version changed. With --check it only reports current, outdated or edited copies and changes nothing.',
      'voidspell update --check'],
    ['voidspell remove <name...>', 'Remove copies from this project',
      'Deletes the copied files and updates the guide. Files you added yourself are kept.',
      'voidspell remove gsap-core'],
  ] },
  { group: 'Your own skills and docs', rows: [
    ['voidspell create <name> [--doc] [--from <path>] [--from-project]', 'Make or import one',
      'Starts a skill (or a doc) from a template. --from imports a folder or .md file you already have. --from-project saves a copy from this project back to your vault.',
      'voidspell create my-table-rules --category frontend'],
    ['voidspell fork <name>', 'Copy a built-in item to edit',
      'Built-in items cannot be changed. A fork is your own copy that you can edit freely.',
      'voidspell fork design-taste-frontend'],
    ['voidspell edit <name>', 'Open in your editor', 'Opens the item in your editor ($VISUAL or $EDITOR).', 'voidspell edit my-table-rules'],
    ['voidspell label <name> [+tag -tag] [--category <c>] [--favorite|--off] [--suggest]', 'Set category, tags, favorite',
      'One place to organize an item. --suggest only shows the best category from its text. Built-in items keep these choices in your vault.',
      'voidspell label my-table-rules +react --category frontend --favorite'],
    ['voidspell category list|add|rename|remove', 'Manage categories',
      'Categories group the library. Your own categories live in your vault; built-in ones cannot be changed.',
      'voidspell category add Data pipelines'],
    ['voidspell delete <name>', 'Delete from your vault', 'Deletes one of your own items. Built-in items cannot be deleted.', 'voidspell delete old-notes'],
  ] },
  { group: 'Collections', rows: [
    ['voidspell collection list|show <name>', 'See your sets of skills',
      'A collection is a named set you can add to a project in one step, such as everything for a Node API.',
      'voidspell collection show node-api'],
    ['voidspell collection new <name> --items a,b [--from-project]', 'Make a collection',
      'Starts a set from a list of items, or from what this project already uses. Also --npm and --shadcn for setup steps, --title for a display name.',
      'voidspell collection new my-stack --items api-design,database-design'],
    ['voidspell collection add|drop <name> <item...>', 'Change what is in a collection',
      'Adds items to a collection or takes them out. Editing a built-in collection saves a copy in your vault.',
      'voidspell collection add my-stack review-code'],
    ['voidspell collection apply <name> [--setup]', 'Add a whole collection to this project',
      'Copies every item in the set. With --setup it also installs the npm packages and shadcn components the set lists, after you confirm.',
      'voidspell collection apply gsap-animation'],
    ['voidspell collection delete <name>', 'Delete your collection', 'Removes a collection you made. The items in it stay.', 'voidspell collection delete my-stack'],
  ] },
  { group: 'Get new skills', rows: [
    ['voidspell fetch <source> [--here]', 'Download, review and save a skill',
      'Takes a GitHub link, owner/repo, a git address, a local folder or a pasted "npx skills add" command; links are tidied first (quotes, Markdown, missing https://). In a terminal, a link that was rewritten or names a file is shown for you to confirm. --ref <branch> and --path <folder> set them yourself. You review it, then choose its category and collection. --here saves to this project only.',
      'voidspell fetch owner/repo@skill-name'],
    ['voidspell fetch --check | --update [skill...]', 'Check fetched skills for updates',
      '--check looks for newer versions of skills you fetched. --update brings them (or the named ones) up to date.',
      'voidspell fetch --check'],
  ] },
  { group: 'Health and setup', rows: [
    ['voidspell doctor [--fix]', 'Check the libraries and tools',
      'Checks categories, "use when" text, tags, links, the index and the tools skills need. --fix rebuilds the index and lists items missing from it.',
      'voidspell doctor --fix'],
    ['voidspell setup', 'Make VoidSpell work in any letter case',
      'On macOS and Linux this lets you type VoidSpell or VOIDSPELL as well as voidspell. Windows already ignores letter case, so nothing is needed there.', 'voidspell setup'],
    ['voidspell help', 'Show this list', 'Same as voidspell -h. Older command names (list, status, tag, preset, ...) still work.', 'voidspell help'],
  ] },
];

const OPTIONS = [
  ['--dir <path>', 'Skills folder to use (default .agent/skills)'],
  ['--dry-run', 'Show what would change, change nothing'],
  ['--yes', 'Confirm without asking (never overwrites edits)'],
  ['--force', 'Overwrite or remove locally edited files'],
  ['--json', 'Machine-readable output for search, show, read, update --check and collections'],
  ['--builtin', 'Maintainers: change the built-in library instead of your vault'],
];

const FETCH_OPTIONS = [
  ['--void | --here', 'Save to your library (default), or to this project only'],
  ['--both', 'Save to your library and add to this project'],
  ['--yes', 'No screens: save without asking (skips skills with high risk findings)'],
  ['--force', 'With --yes, save them anyway'],
  ['--folder', 'For a SKILL.md link: take its whole folder'],
  ['--skill <name> | --all', 'Pick from a source that has several skills'],
  ['--as <name>', 'Save under another name (also create --from)'],
  ['--replace', 'Overwrite an item with the same name'],
  ['--category <c>', 'Category (also --tags, --use-when, --not-for, --related)'],
  ['--no-index', 'Do not add to the index'],
];

const WIDTH = 78;
const wrap = (text, indent) => {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && indent.length + line.length + word.length + 1 > WIDTH) { lines.push(line); line = word; } else line = line ? `${line} ${word}` : word;
  }
  return [...lines, line].map((l) => `${indent}${l}`).join('\n');
};

export function helpText() {
  const table = (rows) => rows.map(([flag, text]) => `  ${flag.padEnd(26)}${text}`).join('\n');
  const groups = COMMANDS.map((g) => {
    const rows = g.rows.map(([usage, short, detail, example]) => [
      `  ${usage}`, `      ${short}.`, wrap(detail, '      '), `      Example: ${example}`,
    ].join('\n')).join('\n\n');
    return `${g.group.toUpperCase()}\n${rows}`;
  }).join('\n\n');
  return `VoidSpell - agent skills from your terminal\n\n${groups}\n\nOPTIONS\n${table(OPTIONS)}\n\nFETCH OPTIONS\n${table(FETCH_OPTIONS)}\n`;
}

export function helpMarkdown(heading = '###') {
  const escape = (text) => text.replace(/\|/g, '\\|');
  return COMMANDS
    .map((g) => `${heading} ${g.group}\n\n| Command | Does |\n| ------- | ---- |\n${g.rows.map(([c, t]) => `| \`${escape(c)}\` | ${escape(t)} |`).join('\n')}`)
    .join('\n\n');
}
