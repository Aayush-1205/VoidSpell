# VoidSpell: Features Plan

**Goal:** one local home for skills and style docs. Use the built-in library, add your own, organize and filter them, apply ready-made sets to a project, and later find more online.

| Phase | Work | State |
| ----- | ---- | ----- |
| 1 | Architecture and features (this document) | Approved |
| 2 | Research online sources, then design search and display | **On hold** (research checked; nothing designed or built) |
| 3 onward | Build steps A to E in section 9 | Built; see README. Step F is on hold |

## 1. Principles

- Plain files and JSON. No database, account or required token.
- No added dependencies, as today.
- Your data is never inside the installed package, so updates cannot erase it.
- Anything from outside is shown to you before it is saved. Skill scripts are never run during import or copy.
- Every action in the terminal UI also works as a command.

## 2. Three places a skill can live

| Place | Folder | Holds | Writable by |
| ----- | ------ | ----- | ----------- |
| **Built-in** | `library/` in the installed package | Skills shipped with VoidSpell | Maintainer only |
| **Vault** | `~/.voidspell/` | Your own and fetched skills, docs, presets, tags | You |
| **Project** | `.agent/` in a project | Copies used by that project, with the guide | VoidSpell and you |

```text
 built-in ──┐                       ┌──> project/.agent/skills + docs
            ├─ one merged catalog ──┤
 vault ─────┘          ▲            └──> project/.agent/ARCHITECTURE.md
                       │
 folder, file, GitHub, online (Phase 2) ── review ──> vault
 project edits ── "save" ──> vault
```

```text
~/.voidspell/
├── catalog.json        # your entries, categories, tags, favorites
├── skills/<name>/      # folders with SKILL.md
├── docs/<name>/        # style guides and other reference files
├── presets/<name>.json
├── sources.json        # where fetched items came from
└── cache/              # online search results (Phase 2)
```

**Same name in two places:** a vault item can replace a built-in one only on purpose (`voidspell fork <name>`). Otherwise saving under a built-in name asks for another name. Every list shows where an item comes from.

**Maintainer mode:** in a copy of the repository, `--builtin` writes to `library/` instead of the vault. Installed users do not have this.

## 3. What can be stored

| Kind | What it is | Copied to |
| ---- | ---------- | --------- |
| `skill` | A folder with `SKILL.md` | `.agent/skills/<name>/` |
| `doc` | A style guide, design tokens, conventions file | `.agent/docs/<name>/`, or a path you choose |

Each item has:

| Field | Rule |
| ----- | ---- |
| Category | One. You can add, rename and remove your own |
| Tags | Any number, such as `react`, `ui`, `icons` |
| Use when / Not for | Used in the guide agents read |
| Related | Suggested, never copied automatically |
| Favorite | Optional; sorts first |

You can add tags, favorites or another category to a built-in item. That is stored in your vault and leaves the built-in files unchanged.

## 4. Your own skills

| Command | Does |
| ------- | ---- |
| `voidspell create <name>` | Makes a new skill from a template and asks for category and tags |
| `voidspell import <folder or file>` | Adds an existing skill. A plain `.md` file gets the required header, or becomes a doc with `--doc` |
| `voidspell save <name>` | Saves a skill you changed in a project back to the vault |
| `voidspell fork <name>` | Copies a built-in item into the vault so you can change it |
| `voidspell edit <name>` | Opens the item in your editor; built-in items must be forked first |
| `voidspell tag <name> +ui -old` | Adds or removes tags |
| `voidspell category add\|rename\|remove` | Manages your categories; items move to Uncategorized on removal |
| `voidspell export` / `import` of a bundle | **Later**, see section 11 |

`fetch`, `index`, `delete` and `upstream` keep their meaning but act on the vault.

## 5. Search and filters

```text
voidspell search table category:web-ui tag:react source:mine type:skill
```

| Filter | Values |
| ------ | ------ |
| `category:` | Any category |
| `tag:` | Any tag; repeat to require several |
| `source:` | `builtin`, `mine`, `fetched` |
| `type:` | `skill`, `doc` |
| `is:` | `favorite`, `installed`, `outdated` |
| `needs:` | `python`, `bash`, `node` |

The same text works in the palette's search box.

```text
 ◆ VoidSpell   [Library]  My items   Presets   Installed          2 selected
 › table tag:react▏
 ──────────────────────────────────────────────────────────────────────────
  ◉ shadcn              web UI      built-in
  ○ my-table-rules      web UI      mine      ★
 ──────────────────────────────────────────────────────────────────────────
 Use when: projects using shadcn/ui     Tags: react, ui
 type to search  tab category  shift+tab view  space select  enter review
```

An **Online** view is added in Phase 2.

## 6. Presets

A preset is a named set you apply in one step: skills, docs and, optionally, setup for the project.

```json
{
  "name": "shadcn-icons",
  "title": "shadcn/ui with React Icons",
  "skills": ["shadcn", "ui-engineering", "react-best-practices"],
  "docs": ["my-style-guide"],
  "setup": {
    "npm": ["react-icons"],
    "shadcn": ["button", "card", "dialog"]
  }
}
```

| Command | Does |
| ------- | ---- |
| `voidspell preset list` / `show <name>` | Browse presets |
| `voidspell preset apply <name>` | Copy its items; show the setup steps |
| `voidspell preset apply <name> --setup` | Also run the setup, after confirmation |
| `voidspell preset create <name>` | Build one from a selection |
| `voidspell preset save <name>` | Build one from what this project has installed |

**Safety rules for setup**

- Setup installs third-party packages, which can run code. It never happens unless you pass `--setup` or choose it, and the exact commands are shown first. `--yes` alone does not run it.
- Presets can only name npm packages and shadcn components. They cannot contain free shell commands, so a shared preset cannot run anything it likes.
- Package names are checked; the project's package manager is detected from its lock file.
- If an item is missing, the preset says which, and nothing is half-applied.

Starter presets to define: `shadcn-icons`, `web-design`, `gsap-animation`, `node-api`. `react-icons` has no skill yet, so a short doc about it would be written for the first one.

## 7. Code structure

```text
src/
├── store/        # built-in, vault and project locations; merged catalog
├── query.js      # search text and filters
├── items/        # create, import, save, tag, category
├── presets/      # read, validate, apply, setup
├── install.js    # existing copy rules, extended to docs
├── guide.js      # existing, adds docs
├── fetch.js      # existing review and import pipeline
├── providers/    # Phase 2: one file per online source
└── ui/           # palette with views
```

Online sources plug in through one shape, so the UI does not care where results come from:

```js
{ id, search(query), details(result), stage(result) }  // stage() feeds the existing review step
```

## 8. Changes to what exists

| Today | Becomes |
| ----- | ------- |
| `skills/`, `catalog.json` in the project folder | `library/`, kept out of the public repository and shipped in the npm package |
| `fetch --void` writes into the tool's folder | Writes into the vault |
| `VOIDSPELL_HOME` points at the library | Points at the vault; a test-only setting points at the library |
| Lock file source `library` | `builtin`, `mine` or `external`; old entries are read as `builtin` |
| Shift+Tab goes to the previous category | Switches view |
| Tests copy the real skills | Tests use small sample skills |

## 9. Build order

| Step | Work | Done when |
| ---- | ---- | --------- |
| A | Split built-in library and vault | An installed package keeps your items after an update |
| B | Create, import, save, categories, tags, docs | Your own item can be reused in a second project |
| C | Filters and palette views | Command and palette return the same results |
| D | Presets and setup | A preset applies cleanly; setup runs only on request |
| E | npm package preparation | `npm pack` contains the library and no private files |
| F | Online search (designed in Phase 2) | Results can be previewed, reviewed and saved |

## 10. Decisions

| # | Topic | Decided |
| - | ----- | ------- |
| 1 | Vault location | `~/.voidspell/` |
| 2 | Fetched skills | Saved to the vault by default |
| 3 | Docs | A second kind beside skills |
| 4 | Preset setup | May install npm packages and shadcn components, only with `--setup` and confirmation |
| 5 | Moving between machines | Export and import, built later (section 11) |

## 11. Later: export and import

Not part of the current build. The export is a folder:

```text
voidspell-export/
├── voidspell.json     # every skill and doc: name, path, category, tags
├── skills/<name>/
└── docs/<name>/
```

```json
{
  "version": 1,
  "skills": [{ "name": "my-table-rules", "path": "skills/my-table-rules", "category": "web-ui", "tags": ["react"] }],
  "docs": [{ "name": "my-style-guide", "path": "docs/my-style-guide", "category": "web-ui", "tags": [] }]
}
```

Paths are relative to the export folder. Import will treat the file as untrusted: paths must stay inside the folder, each item is reviewed, and existing items are not replaced without confirmation.
