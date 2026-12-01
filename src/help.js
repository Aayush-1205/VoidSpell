/** One list of commands, shared by `voidspell help`, the copied guide and the README. */
export const COMMANDS = [
  { group: 'Use skills in a project', rows: [
    ['voidspell', 'Open the command palette'],
    ['voidspell list [--category <c>]', 'List skills and docs'],
    ['voidspell search <words and filters>', 'Filters: tag: category: source: type: is: needs:'],
    ['voidspell show <name>', 'Details and related items'],
    ['voidspell add <name...>', 'Copy here (also --category <c> or --all)'],
    ['voidspell status', 'Copies here: current, outdated or edited'],
    ['voidspell update [name...]', 'Bring copies up to date'],
    ['voidspell remove <name...>', 'Remove copies'],
    ['voidspell guide', 'Rewrite the guide file'],
  ] },
  { group: 'Your own skills and docs', rows: [
    ['voidspell create <name> [--doc]', 'New skill or doc from a template'],
    ['voidspell import <folder or .md> [--doc]', 'Add one you already have'],
    ['voidspell save <name>', 'Save a project copy back to your vault'],
    ['voidspell fork <name>', 'Make your own copy of a built-in item'],
    ['voidspell edit <name>', 'Open in your editor'],
    ['voidspell tag <name> +ui -old', 'Add or remove tags'],
    ['voidspell favorite <name> [--off]', 'Show first in lists'],
    ['voidspell category list|add|rename|remove', 'Manage categories'],
    ['voidspell index [name]', 'Edit an entry or rebuild the index'],
    ['voidspell delete <name>', 'Delete from your vault'],
  ] },
  { group: 'Presets (collections)', rows: [
    ['voidspell preset list', 'Ready-made sets'],
    ['voidspell preset show <name>', 'What a preset contains'],
    ['voidspell preset apply <name> [--setup]', 'Copy a set; --setup also installs packages'],
    ['voidspell preset create <name> --items a,b', 'Make a set (also --npm, --shadcn, --title)'],
    ['voidspell preset save <name>', 'Make a set from this project'],
    ['voidspell preset add <name> <item...>', 'Add items to a set'],
    ['voidspell preset drop <name> <item...>', 'Take items out of a set'],
    ['voidspell preset delete <name>', 'Delete your preset'],
  ] },
  { group: 'Fetch new skills', rows: [
    ['voidspell fetch <source>', 'Look at a skill, then save it to your library'],
    ['voidspell fetch <source> --here', 'Save to this project only'],
    ['voidspell fetch "npx skills add owner/repo@skill"', 'Paste an install command'],
    ['voidspell upstream check', 'Look for newer versions of fetched skills'],
    ['voidspell upstream update [skill...]', 'Update fetched skills'],
  ] },
  { group: 'Check', rows: [
    ['voidspell scan', 'Find items missing from the index'],
    ['voidspell doctor', 'Check libraries and required tools'],
    ['voidspell setup', 'Add name aliases on case-sensitive systems'],
    ['voidspell help', 'Show this list'],
  ] },
];

const OPTIONS = [
  ['--dir <path>', 'Skills folder to use (default .agent/skills)'],
  ['--dry-run', 'Show what would change'],
  ['--yes', 'Confirm without asking (does not overwrite edits)'],
  ['--force', 'Overwrite or remove locally edited files'],
  ['--json', 'Machine-readable output for list, search, show, status and presets'],
  ['--builtin', 'Maintainers: change the built-in library instead of the vault'],
];

const FETCH_OPTIONS = [
  ['--void | --here', 'Save to your library (default), or to this folder'],
  ['--yes', 'No screens: save without asking'],
  ['--folder', 'For a SKILL.md link: always take its whole folder'],
  ['--skill <name> | --all', 'Pick from a source that has several skills'],
  ['--as <name>', 'Save under another name (also import and save)'],
  ['--replace', 'Overwrite an item with the same name'],
  ['--category <c>', 'Category (also --tags, --use-when, --not-for, --related)'],
  ['--no-index', 'Do not add to the index'],
];

export function helpText() {
  const table = (rows) => rows.map(([command, text]) => `  ${command.padEnd(52)}${text}`).join('\n');
  const groups = COMMANDS.map((g) => `${g.group}\n${table(g.rows)}`).join('\n\n');
  return `VoidSpell - agent skills from your terminal\n\n${groups}\n\nOptions\n${table(OPTIONS)}\n\nFetch options\n${table(FETCH_OPTIONS)}\n`;
}

export function helpMarkdown(heading = '###') {
  const escape = (text) => text.replace(/\|/g, '\\|');
  return COMMANDS
    .map((g) => `${heading} ${g.group}\n\n| Command | Does |\n| ------- | ---- |\n${g.rows.map(([c, t]) => `| \`${escape(c)}\` | ${escape(t)} |`).join('\n')}`)
    .join('\n\n');
}
