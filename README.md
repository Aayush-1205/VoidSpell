# VoidSpell

**Cast the right skill into any project. A terminal grimoire for AI coding agents.**

VoidSpell is an **agent skills manager** for the command line: browse a built-in skill library, read skills before you add them, fetch `SKILL.md` skills from GitHub with a safety check, and install them into any project from a terminal UI.

AI coding agents work better when they have **skills**: folders with a `SKILL.md` that tells the agent how to do a job such as planning, reviewing code, designing an API or animating with GSAP. Those skills tend to end up scattered across projects, copied by hand and slowly going stale.

VoidSpell keeps them in one place. It ships with a ready-made skill library, stores your own beside it, and copies exactly what a project needs into its `.agent/` folder, with a guide file that tells the agent which skill to use when.

```powershell
npm install -g voidspell
```

```powershell
voidspell
```

New here? Run `voidspell examples` for a list of commands you can copy.

## Contents

- [Features](#features)
- [Install](#install)
- [Quick start](#quick-start)
- [Use it with your AI coding agent](#use-it-with-your-ai-coding-agent)
- [The command palette](#the-command-palette)
- [What is in the library](#what-is-in-the-library)
- [Collections](#collections)
- [Your own skills and docs](#your-own-skills-and-docs)
- [Search and filters](#search-and-filters)
- [Fetching skills](#fetching-skills)
- [Commands](#commands)
- [Where things live](#where-things-live)
- [Safety](#safety)
- [Common questions](#common-questions)
- [Colors and terminals](#colors-and-terminals)
- [Contributing and maintaining](#contributing-and-maintaining)
- [License](#license)

## Features

| Feature | What it does |
| ------- | ------------ |
| **Built-in library** | 34 skills, a reference doc and 4 collections, ready after install |
| **Command palette** | Browse, search, preview and copy from the terminal; press `/` for every command and examples |
| **Read before you add** | `voidspell read` prints a skill's text without copying anything, for you or for an agent |
| **Agent guide** | Writes an index in your project saying when to use each copied skill |
| **Related skills** | Suggests what goes with your choice; adds it only if you say so |
| **Your own vault** | Create, import and save skills and docs that survive package updates |
| **Organizing** | Categories, tags, favorites and your own collections |
| **Safe updates** | Shows which copies are outdated and never overwrites your edits without `--force` |
| **Fetching** | Paste a GitHub link, `owner/repo`, a Git address, a folder or an `npx skills add` command; see what it is before anything is saved |
| **Link check** | Shows the repository, branch, commit, owner history and public facts, and warns about look-alike owners, forks and archived repositories |
| **Risk scan** | Fetched skills are checked for risky text, and high findings need your confirmation |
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
voidspell add review-code git-workflow
```

Or apply a ready-made collection:

```powershell
voidspell collection apply node-api
```

Your project now has:

```text
.agent/
├── SKILL-GUIDE.md       # the guide: which skill to use when
├── skills/<name>/       # the copied skills
├── docs/<name>/         # copied reference docs
└── skills.lock.json     # what was copied, used to detect changes
```

Point your agent at `.agent/SKILL-GUIDE.md`, for example from its rules file. If your project already has its own `.agent/SKILL-GUIDE.md`, the guide is written to `.agent/SKILLS.md` instead. Earlier versions named the guide `ARCHITECTURE.md`; it is replaced the next time skills change, so update any rules file that points to it.

Later, see whether your copies are current, and update them:

```powershell
voidspell update --check
```

```powershell
voidspell update
```

## Use it with your AI coding agent

Skills are plain folders, so any agent that can read files in your project can use them. There is no plugin to install.

| Your agent | What to do |
| ---------- | ---------- |
| Claude Code | Copy into its skills folder: `voidspell add review-code --dir .claude/skills`. The palette takes `--dir` too |
| An agent with a rules file, such as `AGENTS.md` | Copy to the default `.agent/` folder and add the line below to that file |

```text
Before a task, read .agent/SKILL-GUIDE.md and use the skill it points to.
```

An agent can also use a skill it has not added. This works in a project with no skills yet; add this line to the rules file:

```text
Run "voidspell search <words>" to find a skill, then "voidspell read <name>" to read it. Add it only if you need it for ongoing work.
```

`search` and `read` take `--json` for machine-readable output, and `search text:<word>` looks inside the files of every skill.

## The command palette

```text
 VoidSpell                                                                 Project: my-project
 [Library]  Favorites  My items  Collections  Installed
 › ▏Search, or paste a link
 All  ·  35 items in 19 categories
──────────────────────────────────────────────────────────────────────────────────────────────
 Planning  3                              │ requirements-discovery
›   requirements-discovery                │ Planning
    task-planning                         │
    plan-execution                        │ Use it for
 Agents and context  3                    │ The request is vague, a decision hinges on
    source-grounding                      │ unstated intent, or a multi-file change
    subagent-delegation                   │ needs a written spec
    context-management                    │
 Code review  1                           │ Not for
    review-code                           │ Requests that are already clear
   ↓ 28 more                              │
──────────────────────────────────────────────────────────────────────────────────────────────
 enter copy   space select   ctrl+a organize   tab category   ? help   esc quit
```

In a wide window the list is on the left and everything about the highlighted skill is on the right. In a narrow one, the details sit under the list. Press `?` for all keys.

Press `/` for the list of every command. Choosing one does it right there: it asks which item, which collection or what name, asks you to confirm anything that deletes, runs it, and shows what happened. The first row, **See examples of every command**, opens a readable list of ready-to-copy commands.

| Key | Does |
| --- | ---- |
| type | Search. Separate words with commas; filters such as `tag:react` work too. Paste a link and press `Enter` to fetch it |
| `↑` `↓` | Move |
| `Space` | Select. Right after a filter, it starts the next search word; press again to select |
| `Tab` | Next category; after the last one, all categories |
| `←` | Back to all categories |
| `Shift+Tab` | Next view: Library, Favorites, My items, Collections, Installed |
| `→` | Preview; `Tab` or `1`–`9` opens the other files |
| `Enter` | Review, then add to this project (or apply a collection) |
| `Ctrl+A` | Actions menu: put in a category, add to a collection, favorite |
| `Ctrl+G` | Put the highlighted or selected items in a category, or make a new one |
| `Ctrl+L` | Add them to a collection, or make a new one |
| `Ctrl+F` | Add to or remove from favorites |
| `/` | List every command and the examples; `Enter` uses it or shows how to run it |
| `1` to `5` | Choices on the review, result and fetch screens; each screen shows what they do |
| `Esc` | One step back: clear the search, leave the category, then quit |
| `?` | Show all keys |
| `Ctrl+C` | Quit |

In the list, `●` marks selected items, `✓` items already in this project and `★` favorites. `mine`, `fetched` or `doc` label anything that is not a built-in skill.

### Copying

1. **Review.** Each item shows whether it is new, will be updated, or has edits that will be kept. Tick any related skills you also want.
2. **Result.** The palette stays open and shows what was copied. Related skills you have not added are offered again.
3. **Quit.** The terminal lists what was copied.

```text
 VoidSpell  ›  ✔ Copied 2 items
────────────────────────────────────────────────────────────────────────────
 In     my-project\.agent
 Guide  SKILL-GUIDE.md lists what is installed

  ✔ api-design                      added
  ✔ server-development              added

 Add related skills too?
› ○ database-design                 Schemas, indexes, ORM choice, query des…
  ○ review-code                     Reviewing a diff, a pull request or a …
────────────────────────────────────────────────────────────────────────────
 enter done   esc back to list   ctrl+c quit
 space tick related   1 all   ↑↓ move
```

### Organizing

Select items, or just highlight one, then use a shortcut. `Ctrl+A` opens an actions menu with numbered choices; the others jump straight to one:

| Shortcut | Does |
| -------- | ---- |
| `Ctrl+G` | Put in a category: pick one (the best match is marked suggested), or choose New category |
| `Ctrl+L` | Add to a collection, or remove if all are already in it; New collection asks for a name |
| `Ctrl+F` | Add to or remove from favorites |

Items with no category are listed first and show a note on the right, so they are easy to sort. In any menu, `1` to `9` pick that numbered choice.

Changes are saved at once to your vault, so built-in files never change.

## What is in the library

| Category group | Covers, for example |
| -------------- | ------------------- |
| Planning and agents | Requirements, task plans, carrying them out, docs grounding, subagents, context |
| Code review | Detailed review of a diff, pull request or codebase, and answering feedback |
| Architecture and backend | Architecture and docs, APIs, servers, databases, deployment |
| Git and terminal | Commits, branches, worktrees, releases, Bash and PowerShell |
| Web UI and design | Art direction, frontend design, UI engineering, shadcn/ui, React Icons |
| Animation (GSAP) | Tweens, timelines, ScrollTrigger, plugins, React and other frameworks |
| Platforms and products | New apps, mobile, games, translation, search visibility |
| Skills about skills | Writing skills and finding published ones |

See all of them, or one in detail:

```powershell
voidspell search
```

```powershell
voidspell show git-workflow
```

The skill library ships inside the npm package, not in the GitHub repository.

## Collections

A collection copies a set of skills and docs in one step, and can list packages to install.

| Collection | Contains |
| ---------- | -------- |
| `node-api` | API design, server development, database design, code review |
| `web-design` | Art direction, frontend design, UI engineering |
| `shadcn-icons` | shadcn/ui, UI engineering, the React Icons doc; optional setup |
| `gsap-animation` | GSAP core, timelines, ScrollTrigger, React, performance; optional setup |

```powershell
voidspell collection apply shadcn-icons
```

```powershell
voidspell collection apply shadcn-icons --setup
```

- Without `--setup`, nothing is installed; the commands are only shown.
- With `--setup`, the commands are shown and run after you confirm. They download third-party packages, which can run code. The project's package manager is chosen from its lock file.
- In the palette, press `2` on the review screen to switch setup on. The palette then closes so you can answer.
- A collection is applied completely or not at all.

Make your own, then add to it:

```powershell
voidspell collection new my-stack --items shadcn,react-icons --npm react-icons --shadcn button,card
```

```powershell
voidspell collection add my-stack review-code
```

Changing a built-in collection saves your own copy under the same name. That copy is used from then on, even after updates.

## Your own skills and docs

A **skill** is a folder with `SKILL.md`. A **doc** is a reference file such as a style guide.

Start a new skill:

```powershell
voidspell create my-table-rules --category frontend --tags react,ui
```

Import something you already have:

```powershell
voidspell create style-guide --from D:\notes\style-guide.md --doc
```

Save a copy you improved inside a project, so other projects can use it:

```powershell
voidspell create my-table-rules --from-project
```

- `--from` takes a folder with `SKILL.md`, or one Markdown file. A plain file becomes a skill, or a doc with `--doc`.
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
| `group:` | A category group, such as `design` or `tools` |
| `collection:` | A collection name |
| `needs:` | `python`, `bash`, `node` |
| `text:` | A word inside any of the skill's files, for example `text:keyset`; the command line also says which files |

The same text works in the palette's search box. To read what you found without adding it:

```powershell
voidspell read git-workflow
```

```powershell
voidspell read git-workflow commits.md
```

## Fetching skills

Paste a link, a repository or a command:

```powershell
voidspell fetch owner/repo@skill-name
```

```powershell
voidspell fetch https://github.com/owner/repo/blob/main/skills/skill-name/SKILL.md
```

You see what it is before anything is saved:

```text
 VoidSpell  ›  Fetch
────────────────────────────────────────────────────────────────────────────
 skill-name                       owner/repo
 What the skill says it is for.

 Includes    SKILL.md, 1 license file, 2 reference files
 License     LICENSE
 Library     Not in your library yet
 Allows      Read, Grep
 Risks       none found
 Read it before using: agents follow what a skill says.
────────────────────────────────────────────────────────────────────────────
 enter save to my library   1 this project instead   2 read files
 3 SKILL.md only   4 more skills   5 save to both   esc cancel
```

| Key | Does |
| --- | ---- |
| `Enter` | Go on to name, category and collection, then save to your library (with `--here`, save to this project at once) |
| `1` | Save to this project only (with `--here` the two are swapped) |
| `2` | Read the files; `Tab` moves to the next one |
| `3` | Switch between `SKILL.md` only and the whole folder |
| `4` | Pick from all the skills in the same source; skills it mentions are marked |
| `5` | Save to your library and add to this project |
| `Esc` | Back, or cancel without saving |

- Before a skill is saved to your library, one screen asks for its name (`1`), category (`2`) and collection (`3`). Each lets you pick an existing one or make a new one. The best category match is suggested. Without a category the skill is listed under Uncategorized, and the screen says so. `Enter` saves.
- After saving, `1` adds the skill to this project and `2` changes its category.
- The screen shows its steps while it downloads and checks, and `Ctrl+C` cancels.
- A skill you already saved is marked `[saved]`, or `[update]` when the source changed. Fetching the same skill again saves nothing new.
- If `SKILL.md` names other files, its whole folder is taken, so the skill is complete.
- A skill with scripts, or with high risk findings, needs `1` to confirm. A name you already use offers `1` replace or `2` another name.
- In the palette, paste the link into the search box and press `Enter`.

### Sources

A source can be `owner/repo`, `owner/repo@skill`, `owner/repo#branch`, a GitHub or skills.sh address, another Git address starting with `https://`, a local folder, or an `npx skills add ...` command:

```powershell
voidspell fetch "npx skills add owner/repo --skill skill-name" --here
```

- A pasted command is only read for its source and skill names. **It is never run**, and no script in a fetched skill is run.
- For scripts and other automation, `--yes` saves without screens. A `SKILL.md` link then takes that one file; add `--folder` for its folder.
- `voidspell fetch --check` looks for newer versions of what you fetched, and `--update` brings them up to date, listing the lines that changed.

### Pasting links as you found them

Links are tidied before they are read: `github.com/owner/repo` without `https://`, `<link>`, quotes, a Markdown `[name](link)`, `git clone ...`, `git@github.com:owner/repo.git`, or a link ending in `?tab=...`, `#readme` or `/releases`. When a link was changed, VoidSpell says `Reading as ...`. Nothing is run and nothing is signed in. Credentials in a link are refused.

### The link check

In a terminal, a link that was rewritten, names a file, may hide a branch name containing `/`, or points at an owner you have not fetched from before first shows what it was understood as:

```text
 VoidSpell  ›  Check the link
────────────────────────────────────────────────────────────────────────────
 Is this what you meant?

 Repository  github.com/owner/repo
 Branch      main (ff8913ca90)
 Folder      skills/skill-name
 Takes       the skills found in this folder
 Owner       owner (organization)
 History     First time fetching from this owner
 Facts       1.2k stars · MIT · updated 4 days ago · 1.5 MB
────────────────────────────────────────────────────────────────────────────
 enter looks right   2 change branch   3 change folder
 4 cancel
```

- `Enter` accepts, `2` changes the branch or tag (it can contain `/`, and VoidSpell asks the remote which names exist), `3` changes the folder, and the last number cancels.
- It warns about an owner name very close to a well-known one, a fork, an archived or renamed repository, a very new one, and one not updated for two years.
- The facts come from `api.github.com`. Set `VOIDSPELL_OFFLINE=1` to skip the lookup. A `GH_TOKEN`, if set, is sent only to `api.github.com`.
- On the command line, `--ref <branch>` and `--path <folder>` give the answer yourself, and `--yes` skips the screen.

### A link to a file inside a skill

A link such as `.../skills/security-audit/AI-AND-LLM.md` is read as the skill that holds the file: VoidSpell finds the nearest `SKILL.md` above it and offers the whole skill. To keep only the file, press `4` on the check screen or add `--file`: it is saved as a doc in your library (named from the file, or with `--as`), the skill around it is not taken, and a file the scanner flags needs `--force`. On the command line, add `--folder` to take the whole skill; without it the command stops instead of taking more than the link named.

### Private repositories

Folder and repository downloads use Git, so they need a Git login that works without asking for a password. For a single `SKILL.md`, VoidSpell tries a public download, then `GH_TOKEN` or `GITHUB_TOKEN` if set (sent only to `api.github.com`, never saved), then Git's saved login. GitHub answers "not found" both for a wrong address and for a repository you cannot read. Never put a token in the address.

## Commands

Run `voidspell help` to see every command and option, and `voidspell examples` for commands you can copy.

### Learn

| Command | Does |
| ------- | ---- |
| `voidspell examples` | See examples of every command |

### Find and use skills

| Command | Does |
| ------- | ---- |
| `voidspell` | Open the command palette |
| `voidspell search [words] [filters]` | Find skills and docs |
| `voidspell show <name>` | Read about one item |
| `voidspell read <name> [file]` | Read its text without adding |
| `voidspell add <name...> [--category <c>] [--all]` | Copy into this project |
| `voidspell update [name...] [--check]` | Bring project copies up to date |
| `voidspell remove <name...>` | Remove copies from this project |

### Your own skills and docs

| Command | Does |
| ------- | ---- |
| `voidspell create <name> [--doc] [--from <path>] [--from-project]` | Make or import one |
| `voidspell fork <name>` | Copy a built-in item to edit |
| `voidspell edit <name>` | Open in your editor |
| `voidspell label <name> [+tag -tag] [--category <c>] [--favorite\|--off] [--suggest]` | Set category, tags, favorite |
| `voidspell category list\|add\|rename\|remove` | Manage categories |
| `voidspell delete <name>` | Delete from your vault |

### Collections

| Command | Does |
| ------- | ---- |
| `voidspell collection list\|show <name>` | See your sets of skills |
| `voidspell collection new <name> --items a,b [--from-project]` | Make a collection |
| `voidspell collection add\|drop <name> <item...>` | Change what is in a collection |
| `voidspell collection apply <name> [--setup]` | Add a whole collection to this project |
| `voidspell collection delete <name>` | Delete your collection |

### Get new skills

| Command | Does |
| ------- | ---- |
| `voidspell fetch <source> [--here]` | Download, review and save a skill |
| `voidspell fetch --check \| --update [skill...]` | Check fetched skills for updates |

### Health and setup

| Command | Does |
| ------- | ---- |
| `voidspell doctor [--fix]` | Check the libraries and tools |
| `voidspell setup` | Make VoidSpell work in any letter case |
| `voidspell help` | Show this list |

### Common options

| Option | Does |
| ------ | ---- |
| `--dir <path>` | Use another skills folder instead of `.agent/skills` |
| `--dry-run` | Show what would change |
| `--yes` | Confirm without asking; it does not overwrite your edits |
| `--force` | Overwrite or remove files you edited |
| `--json` | Machine-readable output for `search`, `show`, `read`, `update --check` and collections |

### Fetch options

| Option | Does |
| ------ | ---- |
| `--void` \| `--here` | Save to your library (default), or to this project only |
| `--both` | Save to your library and add to this project |
| `--yes` | No screens: save without asking (skips skills with high risk findings) |
| `--force` | With `--yes`, save them anyway |
| `--folder` | For a link to a file: take its whole skill |
| `--file` | For a link to a Markdown file: save only that file, as a doc |
| `--ref <branch>` `--path <folder>` | Say which branch or tag and which folder the link means |
| `--skill <name>` \| `--all` | Pick from a source that has several skills |
| `--as <name>` | Save under another name |
| `--replace` | Overwrite an item with the same name |
| `--category <c>` | Category (also `--tags`, `--use-when`, `--not-for`, `--related`) |
| `--no-index` | Do not add to the index |

Other questions in the terminal are answered with `1` for yes, or `Enter` for no.

## Where things live

| Place | Holds | Changed by |
| ----- | ----- | ---------- |
| Built-in library (inside the package) | Skills, docs and collections shipped with VoidSpell | Updates to the package |
| Your vault, `~/.voidspell/` | Your own and fetched skills, docs, collections, tags | You. Package updates leave it alone |
| A project's `.agent/` | Copies used by that project | VoidSpell and you |

`VOIDSPELL_HOME` moves the vault, and `VOIDSPELL_LIBRARY` points at another built-in library.

## Safety

- **Your edits are kept.** `add`, `update`, `remove`, `collection apply` and `fetch --update` skip copies you changed. `--yes` does not override that; `--force` does.
- **Nothing runs on its own.** Copying and fetching never run a skill's scripts or a pasted command. Only collection setup runs commands, after you confirm.
- **Collections cannot hide commands.** They can name npm packages and shadcn components only.
- **Writes stay inside your project**, including through links.
- **Fetched skills are checked for risky text**, such as instructions to ignore earlier ones, downloads piped into a shell, reads of private keys, hidden characters and hooks. The screen also lists the scripts, the web hosts they mention and the tools the skill asks for. High findings need `1` on screen, and `--yes` skips the skill unless `--force` is added. An update lists the lines that changed. These are pattern checks: they can flag harmless advice and miss a disguised attack.
- **Links are checked before a download.** Look-alike owners, forks, archived and brand new repositories are flagged, and a link that names more than you asked for is never taken silently.
- **Tokens go only to `api.github.com`**, are never saved or printed, and are never needed for public repositories.
- **Read skills before trusting them.** An agent follows what a skill says.

## Common questions

### What is an agent skill?

A folder with a `SKILL.md` file: a name, a description of when to use it, and instructions an AI coding agent follows. It can include reference files and scripts.

### How do I install a skill from GitHub?

Run `voidspell fetch` with the link, or with `owner/repo@skill`. You see what is inside, and what is known about the owner, before it is saved. See [Fetching skills](#fetching-skills).

### Can I look at a skill without adding it?

Yes. `voidspell read <name>` prints it, and `voidspell search text:<word>` looks inside every skill's files.

### Can I manage my own skills?

Yes. Create or import them once, then copy them into any project. See [Your own skills and docs](#your-own-skills-and-docs).

### Does it send my files anywhere?

VoidSpell has no account and collects nothing. It goes online only to fetch what you ask for, to read public facts about a repository you are about to fetch from (skip with `VOIDSPELL_OFFLINE=1`), and when you run a collection's setup commands.

## Colors and terminals

VoidSpell's theme is purple. It uses exact shades where the terminal supports them, and checks that text stays readable on dark backgrounds. Set `VOIDSPELL_THEME` to `light` for a light terminal.

`VOIDSPELL_COLOR` overrides the automatic choice:

| Value | Colors |
| ----- | ------ |
| `truecolor` | Exact purple shades |
| `256` | The closest of 256 colors |
| `basic` | The terminal's own 16 colors; purple depends on its theme |
| `off` | None; `NO_COLOR` does the same |

### Purple shows as another color

Editors based on VS Code can run their terminal in an older mode (winpty) that passes on only 16 colors, so the editor's theme decides what "magenta" looks like. VoidSpell says so when it starts. To fix it, add this to the editor's settings and open a new terminal:

```json
"terminal.integrated.windowsEnableConpty": true
```

That mode also hides the extra cursor in the palette. `voidspell doctor` reports the problem.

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
- Maintainers clone the library into `library/` and add `--builtin` to `fetch`, `create`, `delete` or `category` to change it instead of their vault.
- Run `npm test`. Tests use small sample libraries and work without `library/`.
- Before publishing, run `npm pack --dry-run` and read the file list. Everything in the package can be read by anyone.

## License

The VoidSpell tool and the original work here are released under the [MIT license](LICENSE). Many skills in the library come from other authors and remain under their own terms: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Created by Aayush
