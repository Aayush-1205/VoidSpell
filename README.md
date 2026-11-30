# VoidSpell

**Cast the right skill into any project. A terminal grimoire for AI coding agents.**

Keep your agent skills and style docs in one place, find them with search and filters, and copy what each project needs. `voidspell`, `VoidSpell` and `VOIDSPELL` all work on Windows.

## Install

Needs Node 20 or later. Fetching from a repository also needs Git.

```powershell
npm install -g voidspell
```

The skill library ships inside the npm package, not in this repository. A copy cloned from GitHub runs, but starts with no built-in skills.

## Quick start

In the project that should get the skills:

```powershell
voidspell
```

| Key | Does |
| --- | ---- |
| type | Search; filters such as `tag:react` work too. Separate words with commas |
| `Tab` | Next category; after the last one, all categories |
| `←` | Back to all categories |
| `Shift+Tab` | Next view: Library, Favorites, My items, Collections, Installed |
| `Ctrl+A` | Add the selected items, or the highlighted one, to Favorites, a collection or a category |
| `Space` | Select. Right after a filter, it starts the next search word; press again to select |
| `→` | Preview |
| `Enter` | Review, then copy or apply |
| `a` | On the review and result screens: tick or clear all related skills |
| `Esc` | One step back: clear the search, leave the category, then quit |

The line above the list shows where you are, such as the category's position and item count. In the list, `✓` marks items already in this project, `★` favorites, and `[mine]`, `[fetched]` or `[doc]` anything that is not a built-in skill. `↑ 3 more` and `↓ 9 more` show that the list continues.

Skills go to `.agent/skills/`, docs to `.agent/docs/`, with a guide in `.agent/ARCHITECTURE.md`. If the project already has its own `ARCHITECTURE.md`, the guide is written to `.agent/SKILLS.md`.

## Colors

VoidSpell uses your terminal's own magenta for its purple theme. Set `VOIDSPELL_COLOR` to change it:

| Value | Colors |
| ----- | ------ |
| `basic` (default) | The terminal's magenta |
| `256` | Violet shades from the 256-color set |
| `truecolor` | Exact violet shades |
| `off` | None; `NO_COLOR` does the same |

```powershell
$env:VOIDSPELL_COLOR = "truecolor"; voidspell
```

If another color shows instead of violet, your terminal does not display those shades; use the default.

## Where things live

| Place | Holds | Changed by |
| ----- | ----- | ---------- |
| Built-in library (inside the package) | Skills, docs and presets shipped with VoidSpell | Updates to the package |
| Your vault, `~/.voidspell/` | Your own and fetched skills, docs, presets, tags | You. Package updates leave it alone |
| A project's `.agent/` | Copies used by that project | VoidSpell and you |

### Copying from the palette

1. **Review.** Each item shows whether it is new, will be updated, or has edits that will be kept. Related skills are listed below; tick the ones you also want with `Space`.
2. **Result.** After `Enter`, the palette stays open and shows what was copied. Related skills you have not added are offered again: tick them and press `Enter`, or press `←` to go back to the list.
3. When you quit, the terminal lists what was copied.

A collection with package setup switched on (`s`) closes the palette first, because the setup asks for confirmation and prints its own output.

## Your own skills and docs

```powershell
voidspell create my-table-rules --category web-ui --tags react,ui
```

```powershell
voidspell import D:\notes\style-guide.md --doc
```

```powershell
voidspell save my-table-rules
```

- `import` takes a folder with `SKILL.md`, or one Markdown file. A plain file becomes a skill, or a doc with `--doc`.
- `save` stores a copy you changed in a project back in your vault, so other projects can use it.
- A built-in item is never changed. `fork` makes your own copy; saving under a built-in name needs `--replace` or `--as`.
- Tags, favorites and a different category can be put on built-in items; they are stored in your vault.

## Search and filters

```powershell
voidspell search table tag:react source:mine
```

| Filter | Values |
| ------ | ------ |
| `category:` | A category id or title |
| `tag:` | A tag; repeat to require several |
| `source:` | `builtin`, `mine`, `fetched` |
| `type:` | `skill`, `doc` |
| `is:` | `favorite`, `installed`, `outdated` |
| `needs:` | `python`, `bash`, `node` |

## Collections (presets)

A preset copies a set of skills and docs in one step, and can list packages to install. The palette calls them **collections**.

### Organize from the palette

Select items with `Space`, or just highlight one, and press `Ctrl+A`:

| Choice | Does |
| ------ | ---- |
| Favorites | Adds or removes them; see them in the Favorites view |
| A collection | Adds them, or removes them if all are already in it |
| New collection | Asks for a name and creates it |
| Change category | Moves them to another category |

Changes are saved at once and the palette stays open. They go to your vault, so built-in files never change. Changing a built-in collection saves your own copy under the same name, which is used from then on, even after updates. Removing the last item of your collection asks to delete it.

```powershell
voidspell preset apply shadcn-icons
```

```powershell
voidspell preset apply shadcn-icons --setup
```

- Without `--setup`, nothing is installed; the commands are only shown.
- With `--setup`, the commands are shown and run after you confirm. They download third-party packages, which can run code.
- A preset can name npm packages and shadcn components only. It cannot contain other commands.
- The project's package manager is chosen from its lock file.

Make your own:

```powershell
voidspell preset create my-stack --items shadcn,react-icons --npm react-icons --shadcn button,card
```

## Commands

### Use skills in a project

| Command | Does |
| ------- | ---- |
| `voidspell` | Open the command palette |
| `voidspell list [--category <c>]` | List skills and docs |
| `voidspell search <words and filters>` | Find items |
| `voidspell show <name>` | Details and related items |
| `voidspell add <name...>` | Copy here (also `--category <c>` or `--all`) |
| `voidspell status` | Copies here: current, outdated or edited |
| `voidspell update [name...]` | Bring copies up to date |
| `voidspell remove <name...>` | Remove copies |
| `voidspell guide` | Rewrite the guide file |

### Your own skills and docs

| Command | Does |
| ------- | ---- |
| `voidspell create <name> [--doc]` | New skill or doc from a template |
| `voidspell import <folder or .md> [--doc]` | Add one you already have |
| `voidspell save <name>` | Save a project copy back to your vault |
| `voidspell fork <name>` | Make your own copy of a built-in item |
| `voidspell edit <name>` | Open in the editor set in `VISUAL` or `EDITOR` |
| `voidspell tag <name> +ui -old` | Add or remove tags |
| `voidspell favorite <name> [--off]` | Show first in lists |
| `voidspell category list\|add\|rename\|remove` | Manage categories |
| `voidspell index [name]` | Edit an entry or rebuild the index |
| `voidspell delete <name>` | Delete from your vault |

### Presets

| Command | Does |
| ------- | ---- |
| `voidspell preset list` | Ready-made sets |
| `voidspell preset show <name>` | What a preset contains |
| `voidspell preset apply <name> [--setup]` | Copy a set; `--setup` also installs packages |
| `voidspell preset create <name> --items a,b` | Make a set (also `--npm`, `--shadcn`, `--title`) |
| `voidspell preset save <name>` | Make a set from this project |
| `voidspell preset add <name> <item...>` | Add items to a set |
| `voidspell preset drop <name> <item...>` | Take items out of a set |
| `voidspell preset delete <name>` | Delete your preset |

### Fetch new skills

| Command | Does |
| ------- | ---- |
| `voidspell fetch <source>` | Add to your vault (`--void`, the default) |
| `voidspell fetch <source> --here` | Add to this project only |
| `voidspell fetch "npx skills add owner/repo@skill"` | Paste an install command |
| `voidspell upstream check` | Look for newer versions of fetched skills |
| `voidspell upstream update [skill...]` | Update fetched skills |

### Check

| Command | Does |
| ------- | ---- |
| `voidspell scan` | Find items missing from the index |
| `voidspell doctor` | Check libraries and required tools |
| `voidspell setup` | Add name aliases on case-sensitive systems |
| `voidspell help` | Show every command and option |

## Fetching

A source can be `owner/repo`, `owner/repo@skill`, a GitHub or skills.sh address, another Git address starting with `https://`, a local folder, or an `npx skills add ...` command.

- A pasted command is only read for its source and skill names. **It is never run**, and no script in a fetched skill is run.
- Before saving, you see the files, scripts, web hosts and license. Agents follow what a skill says, so read it first.
- A GitHub link ending in `SKILL.md` downloads only that file; add `--folder` for the whole folder.
- Without a terminal, add `--yes`.

```powershell
voidspell fetch "npx skills add owner/repo --skill skill-name" --here
```

### Private repositories

Folder and repository downloads use Git, so they need a Git login that works without asking for a password. For a single `SKILL.md`, VoidSpell tries a public download, then `GH_TOKEN` or `GITHUB_TOKEN` if set (sent only to `api.github.com`, never saved), then Git's saved login. GitHub answers "not found" both for a wrong address and for a repository you cannot read. Never put a token in the address.

## Your edits are kept

`add`, `update`, `remove`, `preset apply` and `upstream update` skip copies you changed. `--yes` does not override that; `--force` does.

## Maintaining VoidSpell

The repository holds the tool. The skill library is a separate folder, `library/`, ignored by this repository and shipped in the npm package:

```text
library/
├── skills/          # built-in skills
├── docs/            # built-in docs
├── presets/         # built-in presets
├── catalog.json     # categories, tags, "Use when"
└── ARCHITECTURE.md  # index; the marked part is generated
```

- Clone the library repository into `library/`, then run `npm link` to use your copy.
- Add `--builtin` to `fetch`, `create`, `import`, `delete`, `index`, `category` or `preset` to change the built-in library instead of your vault.
- Run `npm test`. Tests use small sample libraries and work without `library/`.
- Before publishing, run `npm pack --dry-run` and read the file list. Everything in the package can be read by anyone.

## License

The VoidSpell tool and the original work here are released under the [MIT license](LICENSE). Many skills in the library come from other authors and remain under their own terms: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
