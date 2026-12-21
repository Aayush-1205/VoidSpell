/** One list of commands, shared by `voidspell help`, the copied guide and the README. */

// Each row: [usage, short text, longer purpose, example]. The guide and README use the first two.
export const COMMANDS = [
  { group: 'Learn', rows: [
    ['voidspell examples', 'See examples of every command',
      'A readable list of ready-to-copy commands, grouped by what you want to do: finding skills, adding them, making your own, fetching from GitHub and keeping things healthy.',
      'voidspell examples'],
  ] },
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
      'Takes a GitHub link, owner/repo, a git address, a local folder or a pasted "npx skills add" command; links are tidied first (quotes, Markdown, missing https://). In a terminal, a link that was rewritten or names a file is shown for you to confirm. --ref <branch> and --path <folder> set them yourself. --file saves only the one linked Markdown file, as a doc. You review it, then choose its category and collection. --here saves to this project only.',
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

/** Created by line shown at the foot of help and of the "/" list. */
export const CREDIT = 'Created by Aayush';

// Each group: [what you want to do, the command]. Real commands only: every line here runs as written.
export const EXAMPLES = [
  { group: 'Find and read', rows: [
    ['Open the command palette', 'voidspell'],
    ['Find skills whose text has both words', 'voidspell search table react'],
    ['Narrow by tag, category or favorites', 'voidspell search table tag:react is:favorite'],
    ['Search inside the files, not just the names', 'voidspell search text:backoff'],
    ['Only the skills you made or fetched', 'voidspell search source:mine'],
    ['See when a skill applies, and what it is not for', 'voidspell show git-workflow'],
    ['Read a skill without adding it', 'voidspell read git-workflow'],
    ['Read one file inside a skill', 'voidspell read git-workflow commits.md'],
    ['Give an AI agent the list as data', 'voidspell search api --json'],
  ] },
  { group: 'Use skills in a project', rows: [
    ['Copy skills into .agent/ with a guide for agents', 'voidspell add review-code git-workflow'],
    ['Add every skill in one category', 'voidspell add --category planning --all'],
    ['See what would happen first', 'voidspell add review-code --dry-run'],
    ['Check which copies are out of date', 'voidspell update --check'],
    ['Bring them up to date (your edits are kept)', 'voidspell update'],
    ['Remove a copy from this project', 'voidspell remove gsap-core'],
    ['Add a whole set in one step', 'voidspell collection apply node-api'],
    ['Same, and install the npm packages it lists', 'voidspell collection apply gsap-animation --setup'],
  ] },
  { group: 'Make your own', rows: [
    ['Start a new skill from a template', 'voidspell create my-table-rules --category frontend'],
    ['Start a doc instead of a skill', 'voidspell create my-style-guide --doc'],
    ['Import a folder or Markdown file you already have', 'voidspell create my-notes --from ./notes'],
    ['Save a project copy you edited back to your library', 'voidspell create my-table-rules --from-project'],
    ['Copy a built-in skill so you can edit it', 'voidspell fork design-taste-frontend'],
    ['Tag it, pick a category, mark a favorite', 'voidspell label my-table-rules +react --category frontend --favorite'],
    ['Only suggest a category', 'voidspell label my-table-rules --suggest'],
    ['Make a category of your own', 'voidspell category add Data pipelines'],
    ['Delete one of your own items', 'voidspell delete old-notes'],
  ] },
  { group: 'Collections', rows: [
    ['List the sets, then look inside one', 'voidspell collection list'],
    ['Make a set from a list of items', 'voidspell collection new my-stack --items api-design,database-design'],
    ['Make a set from what this project already uses', 'voidspell collection new my-stack --from-project'],
    ['Add or take out items', 'voidspell collection add my-stack review-code'],
    ['Remove a set (its items stay)', 'voidspell collection delete my-stack'],
  ] },
  { group: 'Fetch from GitHub and elsewhere', rows: [
    ['A whole repository, as you copied it', 'voidspell fetch https://github.com/owner/repo'],
    ['Short form, one skill from a repository', 'voidspell fetch owner/repo@skill-name'],
    ['A branch or tag (it can contain a slash)', 'voidspell fetch owner/repo --ref feature/x'],
    ['A link to a folder of skills', 'voidspell fetch https://github.com/owner/repo/tree/main/skills'],
    ['A link to one SKILL.md, taking its whole folder', 'voidspell fetch https://github.com/owner/repo/blob/main/skills/x/SKILL.md --folder'],
    ['A link to a file inside a skill: the skill is found for you', 'voidspell fetch https://github.com/owner/repo/blob/main/skills/x/NOTES.md --folder'],
    ['Keep only that one Markdown file, as a doc', 'voidspell fetch https://github.com/owner/repo/blob/main/skills/x/NOTES.md --file'],
    ['Paste an install command (it is read, never run)', 'voidspell fetch "npx skills add owner/repo --skill skill-name"'],
    ['Save to this project only', 'voidspell fetch owner/repo@skill-name --here'],
    ['Save to your library and this project', 'voidspell fetch owner/repo@skill-name --both'],
    ['Pick several skills from one source', 'voidspell fetch owner/repo --skill one,two'],
    ['Rename it on the way in', 'voidspell fetch owner/repo@skill-name --as my-name'],
    ['No screens, for scripts (skips risky skills)', 'voidspell fetch owner/repo@skill-name --yes'],
    ['Check what you fetched for newer versions', 'voidspell fetch --check'],
    ['Bring fetched skills up to date', 'voidspell fetch --update'],
  ] },
  { group: 'Health and setup', rows: [
    ['Check libraries, categories and tools', 'voidspell doctor'],
    ['Fix the index', 'voidspell doctor --fix'],
    ['Type VoidSpell in any letter case (macOS, Linux)', 'voidspell setup'],
    ['Skip online lookups about a repository', 'VOIDSPELL_OFFLINE=1 voidspell fetch owner/repo'],
  ] },
  { group: 'Inside the palette', rows: [
    ['Open the list of commands, including these examples', '/'],
    ['Every key and what it does', '?'],
    ['Add, tag or move the selected items', 'ctrl+a'],
    ['Look inside a skill, switch files with Tab or 1 to 9', 'right arrow'],
    ['Fetch: paste a link in the search box', 'enter'],
  ] },
];

/** The examples as lines of text, the same for the terminal and the palette. */
export function exampleLines() {
  return EXAMPLES.flatMap((g, index) => [
    ...(index ? [''] : []), g.group.toUpperCase(),
    ...g.rows.flatMap(([what, command]) => [`  ${what}`, `    ${command}`]),
  ]);
}

export const examplesText = () => `VoidSpell examples\n\n${exampleLines().join('\n')}\n\nMore detail on each command: voidspell help\n\n${CREDIT}\n`;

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
  return `VoidSpell - agent skills from your terminal\n\nNew here? Run "voidspell examples" (or press / in the palette and choose "See examples of every command") to see real commands you can copy.\n\n${groups}\n\nOPTIONS\n${table(OPTIONS)}\n\nFETCH OPTIONS\n${table(FETCH_OPTIONS)}\n\n${CREDIT}\n`;
}

export function helpMarkdown(heading = '###') {
  const escape = (text) => text.replace(/\|/g, '\\|');
  return COMMANDS
    .map((g) => `${heading} ${g.group}\n\n| Command | Does |\n| ------- | ---- |\n${g.rows.map(([c, t]) => `| \`${escape(c)}\` | ${escape(t)} |`).join('\n')}`)
    .join('\n\n');
}
