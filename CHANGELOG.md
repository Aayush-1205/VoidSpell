# Changelog

All notable changes to VoidSpell. Each release on GitHub uses the matching section of this file as its notes.

Before running `npm version`, add what changed under **Unreleased**. The release workflow uses the section for the new version, or Unreleased when there is none yet.

## [Unreleased]

### Added
- **Link cleanup.** Links are tidied before they are read: no `https://`, `<link>`, quotes, Markdown `[name](link)`, `git clone ...`, `git@github.com:owner/repo.git`, `?tab=` and `#anchor` parts, and repository pages such as `/releases`. A changed link is shown as `Reading as ...`.
- **Check the link.** In a terminal, a link that was rewritten, names a file, may hide a branch name with `/`, or points at an owner you have not fetched from before first shows the repository, branch and commit, folder, what will be taken, the owner, history and public facts (stars, license, last update, size).
- **Trust checks.** Warnings for an owner name close to a well-known one, a fork, an archived or renamed repository, a very new one, and one not updated for two years. Set `VOIDSPELL_OFFLINE=1` to skip the lookup.
- **Branch names with `/`.** `tree/feature/x/skills` is read as branch `feature/x`; VoidSpell asks the remote which names exist. `--ref` and `--path` give the answer on the command line.
- **Links to a file inside a skill** are read as the skill that holds them. `--folder` takes the whole skill; `--file` (or `4` on the check screen) saves only that Markdown file as a doc.
- **Examples.** `voidspell examples` and a "See examples of every command" row at the top of the `/` list in the palette.
- Screenshots in the README, a security policy and this changelog.

### Changed
- The "Web hosts" line of a fetch review shows at most 12 hosts.
- `voidspell help`, the `/` list and the `?` screen end with "Created by Aayush".
- The README was rewritten for the current features.

## [0.4.0] - 2026-12-18

### Added
- **Read without adding.** `voidspell read <name> [file]` prints a skill or doc without copying it. `text:` search looks inside every skill's files, and the palette preview switches files with `Tab` or `1`-`9` and wraps long lines.
- **Fetch safety.** Fetched skills are scanned for risky text (instructions to ignore earlier ones, downloads piped into a shell, reads of private keys, hidden characters, hooks). The review lists scripts, web hosts and the tools a skill asks for. High findings need confirmation; `--yes` skips them unless `--force` is added. Updates list the changed lines.
- **Progress display** while a fetch downloads and checks, with `Ctrl+C` to cancel.
- **Already saved?** A skill already in your library is recognized and marked `[saved]` or `[update]`.
- **Save to both.** `5` on the fetch screen, or `--both`, saves to your library and adds to the project.
- Secret scanner script in the `git-workflow` skill.

### Changed
- The guide written into a project is now `.agent/SKILL-GUIDE.md` (it was `ARCHITECTURE.md`). A VoidSpell-made old copy is removed on the next write.
- The built-in library was reworked: 34 skills, and the bundled scripts were audited and fixed.
