# VoidSpell

**Cast the right skill into any project. A terminal grimoire for AI coding agents.**

AI coding agents work better when they have **skills**: folders with a `SKILL.md` that tells the agent how to do a job such as debugging, designing an API or animating with GSAP. Those skills tend to end up scattered across projects, copied by hand and slowly going stale.

VoidSpell keeps them in one place. It ships with a ready-made skill library, stores your own beside it, and copies exactly what a project needs into its `.agent/` folder, with a guide file that tells the agent which skill to use when.

```powershell
npm install -g voidspell
```

```powershell
voidspell
```

## Contents

- [Features](#features)
- [Install](#install)
- [Quick start](#quick-start)
- [The command palette](#the-command-palette)
- [What is in the library](#what-is-in-the-library)
- [Collections](#collections)
- [Your own skills and docs](#your-own-skills-and-docs)
- [Search and filters](#search-and-filters)
- [Fetching skills](#fetching-skills)
- [Commands](#commands)
- [Where things live](#where-things-live)
- [Safety](#safety)
- [Colors and terminals](#colors-and-terminals)
- [Contributing and maintaining](#contributing-and-maintaining)
- [License](#license)

## Features

| Feature | What it does |
| ------- | ------------ |
| **Built-in library** | 41 skills, a reference doc and 4 collections, ready after install |
| **Command palette** | Browse, search, preview and copy from the terminal |
| **Agent guide** | Writes an index in your project saying when to use each copied skill |
| **Related skills** | Suggests what goes with your choice; adds it only if you say so |
| **Your own vault** | Create, import and save skills and docs that survive package updates |
| **Organizing** | Categories, tags, favorites and your own collections |
| **Safe updates** | Shows which copies are outdated and never overwrites your edits without `--force` |
| **Fetching** | Adds skills from GitHub, a Git address, a folder or an `npx skills add` command, after showing you what is inside |
| **No extras** | No dependencies, database, account or required token |

## Install

You need [Node.js](https://nodejs.org) 20 or later. Fetching from a repository also needs Git.

```powershell
npm install -g voidspell
```

Check that it works:

```powershell
voidspell doctor
```

To update later, run the install command again. Your own skills are stored outside the package and are kept.

VoidSpell is developed and tested on Windows, where `voidspell`, `VoidSpell` and `VOIDSPELL` all work. macOS and Linux are not tested yet; `voidspell setup` adds the other spellings there.

## Quick start

Open a terminal in your project, then pick skills from the palette:

```powershell
voidspell
```

Or copy them by name:

```powershell
voidspell add debugging api-design
```

Or apply a ready-made collection:

```powershell
voidspell preset apply node-api
```

Your project now has:

```text
.agent/
├── ARCHITECTURE.md      # the guide: which skill to use when
├── skills/<name>/       # the copied skills
├── docs/<name>/         # copied reference docs
└── skills.lock.json     # what was copied, used to detect changes
```

Point your agent at `.agent/ARCHITECTURE.md`, for example from its rules file. If your project already has its own `.agent/ARCHITECTURE.md`, the guide is written to `.agent/SKILLS.md` instead.

Later, see whether your copies are current, and update them:

```powershell
voidspell status
```

```powershell
voidspell update
```

## The command palette

```text
◆ VoidSpell  [Library]  Favorites  My items  Collections  Installed
› ▏
All categories · 7 categories · 42 items
──────────────────────────────────────────────────────────────────────────
 DISCOVERY, PLANNING AND EXECUTION (5)
 ○ requirements-discovery      The request is vague, an idea needs shaping…
 ○ task-planning               Requirements are clear and the work needs a…
 ○ plan-execution              Carrying out a written plan, building a mul…
   ↓ 39 more
──────────────────────────────────────────────────────────────────────────
type to search (word,word)  tab category  shift+tab view
space select  ctrl+a add to  → preview  enter copy  esc quit
```

| Key | Does |
| --- | ---- |
| type | Search. Separate words with commas; filters such as `tag:react` work too |
| `↑` `↓` | Move |
| `Space` | Select. Right after a filter, it starts the next search word; press again to select |
| `Tab` | Next category; after the last one, all categories |
| `←` | Back to all categories |
| `Shift+Tab` | Next view: Library, Favorites, My items, Collections, Installed |
| `→` | Preview |
| `Enter` | Review, then copy or apply |
| `Ctrl+A` | Add to Favorites, a collection or another category |
| `a` | On the review and result screens: tick or clear all related skills |
| `Esc` | One step back: clear the search, leave the category, then quit |
| `Ctrl+C` | Quit |

In the list, `✓` marks items already in this project and `★` marks favorites. `[mine]`, `[fetched]` or `[doc]` label anything that is not a built-in skill.

### Copying

1. **Review.** Each item shows whether it is new, will be updated, or has edits that will be kept. Tick any related skills you also want.
2. **Result.** The palette stays open and shows what was copied. Related skills you have not added are offered again.
3. **Quit.** The terminal lists what was copied.

```text
◆ VoidSpell › ✔ Copied 2 items
──────────────────────────────────────────────────────────────────────────
In     my-project\.agent
Guide  ARCHITECTURE.md lists what is installed

 ✔ api-design                  added
 ✔ server-development          added

Add related skills too?
 ○ database-design             Schemas, indexes, ORM choice, query design…
 ○ security-assessment         Handling untrusted input, auth, secrets or…
──────────────────────────────────────────────────────────────────────────
↑↓ move  space tick related  a all
enter done  ← back to list  ctrl+c quit
```

### Organizing

Select items, or just highlight one, and press `Ctrl+A`:

| Choice | Does |
| ------ | ---- |
| Favorites | Adds or removes them; see them in the Favorites view |
| A collection | Adds them, or removes them if all are already in it |
| New collection | Asks for a name and creates it |
| Change category | Moves them to another category |

Changes are saved at once to your vault, so built-in files never change.

## What is in the library

| Category | Covers, for example |
| -------- | ------------------- |
| Discovery, planning and execution | Requirements, task plans, carrying them out, working with several agents |
| Code quality | Standards, review, debugging, testing, verification, performance, security |
| Architecture, backend and operations | Architecture and docs, APIs, servers, databases, deployment, Git, terminals |
| Web UI and design | Art direction, frontend design, UI engineering, shadcn/ui, React Icons |
| Animation (GSAP) | Tweens, timelines, ScrollTrigger, plugins, React and other frameworks |
| Platforms and products | New apps, mobile, games, translation, search visibility |
| Skills about skills | Writing skills and finding published ones |

See all of them, or one in detail:

```powershell
voidspell list
```

```powershell
voidspell show debugging
```

The skill library ships inside the npm package, not in the GitHub repository.

## Collections

A collection copies a set of skills and docs in one step, and can list packages to install. The palette calls them **collections**; the command is `preset`.

| Collection | Contains |
| ---------- | -------- |
| `node-api` | API design, server development, database design, security, testing |
| `web-design` | Art direction, frontend design, UI engineering |
| `shadcn-icons` | shadcn/ui, UI engineering, the React Icons doc; optional setup |
| `gsap-animation` | GSAP core, timelines, ScrollTrigger, React, performance; optional setup |

```powershell
voidspell preset apply shadcn-icons
```

```powershell
voidspell preset apply shadcn-icons --setup
```

- Without `--setup`, nothing is installed; the commands are only shown.
- With `--setup`, the commands are shown and run after you confirm. They download third-party packages, which can run code. The project's package manager is chosen from its lock file.
- In the palette, press `s` on the review screen to switch setup on. The palette then closes so you can answer.
- A collection is applied completely or not at all.

Make your own, then add to it:

```powershell
voidspell preset create my-stack --items shadcn,react-icons --npm react-icons --shadcn button,card
```

```powershell
voidspell preset add my-stack debugging
```

Changing a built-in collection saves your own copy under the same name. That copy is used from then on, even after updates.

## Your own skills and docs

A **skill** is a folder with `SKILL.md`. A **doc** is a reference file such as a style guide.

Start a new skill:

```powershell
voidspell create my-table-rules --category web-ui --tags react,ui
```

Import something you already have:

```powershell
voidspell import D:\notes\style-guide.md --doc
```

Save a copy you improved inside a project, so other projects can use it:

```powershell
voidspell save my-table-rules
```

- `import` takes a folder with `SKILL.md`, or one Markdown file. A plain file becomes a skill, or a doc with `--doc`.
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

The same text works in the palette's search box.

## Fetching skills

A source can be `owner/repo`, `owner/repo@skill`, a GitHub or skills.sh address, another Git address starting with `https://`, a local folder, or an `npx skills add ...` command.

Add a skill to your vault:

```powershell
voidspell fetch owner/repo@skill-name
```

Add it to this project only:

```powershell
voidspell fetch "npx skills add owner/repo --skill skill-name" --here
```

- Before saving, you see the files, scripts, web hosts and license. Agents follow what a skill says, so read it first.
- A pasted command is only read for its source and skill names. **It is never run**, and no script in a fetched skill is run.
- A GitHub link ending in `SKILL.md` downloads only that file; add `--folder` for the whole folder.
- Without a terminal, add `--yes`.
- `voidspell upstream check` looks for newer versions of what you fetched.

### Private repositories

Folder and repository downloads use Git, so they need a Git login that works without asking for a password. For a single `SKILL.md`, VoidSpell tries a public download, then `GH_TOKEN` or `GITHUB_TOKEN` if set (sent only to `api.github.com`, never saved), then Git's saved login. GitHub answers "not found" both for a wrong address and for a repository you cannot read. Never put a token in the address.

## Commands

Run `voidspell help` to see every command and option.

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

### Collections

| Command | Does |
| ------- | ---- |
| `voidspell preset list` | Ready-made sets |
| `voidspell preset show <name>` | What a set contains |
| `voidspell preset apply <name> [--setup]` | Copy a set; `--setup` also installs packages |
| `voidspell preset create <name> --items a,b` | Make a set (also `--npm`, `--shadcn`, `--title`) |
| `voidspell preset save <name>` | Make a set from this project |
| `voidspell preset add <name> <item...>` | Add items to a set |
| `voidspell preset drop <name> <item...>` | Take items out of a set |
| `voidspell preset delete <name>` | Delete your set |

### Fetching and checks

| Command | Does |
| ------- | ---- |
| `voidspell fetch <source>` | Add to your vault (`--void`, the default) |
| `voidspell fetch <source> --here` | Add to this project only |
| `voidspell upstream check` | Look for newer versions of fetched skills |
| `voidspell upstream update [skill...]` | Update fetched skills |
| `voidspell scan` | Find items missing from the index |
| `voidspell doctor` | Check libraries and required tools |
| `voidspell setup` | Add name aliases on case-sensitive systems |

### Common options

| Option | Does |
| ------ | ---- |
| `--dir <path>` | Use another skills folder instead of `.agent/skills` |
| `--dry-run` | Show what would change |
| `--yes` | Confirm without asking; it does not overwrite your edits |
| `--force` | Overwrite or remove files you edited |
| `--json` | Machine-readable output for `list`, `search`, `show`, `status` and presets |

## Where things live

| Place | Holds | Changed by |
| ----- | ----- | ---------- |
| Built-in library (inside the package) | Skills, docs and collections shipped with VoidSpell | Updates to the package |
| Your vault, `~/.voidspell/` | Your own and fetched skills, docs, collections, tags | You. Package updates leave it alone |
| A project's `.agent/` | Copies used by that project | VoidSpell and you |

## Safety

- **Your edits are kept.** `add`, `update`, `remove`, `preset apply` and `upstream update` skip copies you changed. `--yes` does not override that; `--force` does.
- **Nothing runs on its own.** Copying and fetching never run a skill's scripts. Only collection setup runs commands, after you confirm.
- **Collections cannot hide commands.** They can name npm packages and shadcn components only.
- **Writes stay inside your project**, including through links.
- **Read skills before trusting them.** An agent follows what a skill says.

## Colors and terminals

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

In editors based on VS Code, turning `terminal.integrated.windowsEnableConpty` off can leave a second cursor visible in the palette. Turning it on hides it.

## Contributing and maintaining

Report problems in [GitHub issues](https://github.com/Aayush-1205/VoidSpell/issues).

The repository holds the tool. A copy cloned from GitHub runs, but starts with no built-in skills, because the library is a separate folder, `library/`, ignored by this repository and shipped in the npm package:

```text
library/
├── skills/          # built-in skills
├── docs/            # built-in docs
├── presets/         # built-in collections
├── catalog.json     # categories, tags, "Use when"
└── ARCHITECTURE.md  # index; the marked part is generated
```

- Run `npm link` in your copy to use it as the `voidspell` command.
- Maintainers clone the library into `library/` and add `--builtin` to `fetch`, `create`, `import`, `delete`, `index`, `category` or `preset` to change it instead of their vault.
- Run `npm test`. Tests use small sample libraries and work without `library/`.
- Before publishing, run `npm pack --dry-run` and read the file list. Everything in the package can be read by anyone.

## License

The VoidSpell tool and the original work here are released under the [MIT license](LICENSE). Many skills in the library come from other authors and remain under their own terms: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
