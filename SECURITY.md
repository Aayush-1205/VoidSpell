# Security policy

VoidSpell downloads text that tells AI agents what to do, and copies files into your projects. Reports about anything that could make that unsafe are welcome.

## Supported versions

Only the latest published version of `voidspell` gets fixes. Update with `npm install -g voidspell`.

## Report a problem privately

Please do not open a public issue for a vulnerability.

1. Open the repository's **Security** tab.
2. Choose **Report a vulnerability** (GitHub private vulnerability reporting).
3. Say what you did, what you expected and what happened, with the VoidSpell version (`voidspell --version`) and your operating system. A small example link, folder or skill that shows it is the most useful thing you can add.

If the button is not there, open a normal issue that says only that you have a security report, with no details, and a private channel will be arranged.

You will get an answer as soon as it can be given. A fix is released first and described afterwards, and you are credited if you want to be.

## What counts

These rules are kept on purpose. A way to break one is a vulnerability:

- A fetched skill, a pasted `npx skills add` command or a collection runs code. Only collection setup runs commands, after you confirm, and only npm packages and shadcn components can be named.
- A write lands outside the target folder, including through links, junctions or `..` in a path, a name or a link.
- Your local edits are overwritten without `--force`.
- A token (`GH_TOKEN`, `GITHUB_TOKEN`) is sent anywhere but `api.github.com`, saved, or printed.
- Control characters in a skill, a link or a repository description change what is shown on screen.
- A link is read as something other than what the check screen shows.
- The terminal is left broken after the palette closes.

## What does not count

- The text of a skill from someone else. Agents follow what a skill says, so **read skills before you trust them**. The risk scan is a set of pattern checks: it can flag harmless advice and miss a disguised attack, and it is a help, not a guarantee.
- A skill that is dangerous because its author meant it to be. Report that to the place it is published.
- Behavior of a package a collection asks you to install.

## What VoidSpell does to stay safe

- Fetched content, lock files and collections are treated as untrusted input.
- Fetched skills are scanned for risky text; high findings need an explicit yes, and `--yes` skips them unless `--force` is added.
- No script from a fetched skill is run, and a pasted command is read only for its source and skill names.
- Links are tidied and shown before a download. Credentials in a link are refused.
- Writes are checked to stay inside the project, library or vault.
- Public repositories need no token, and nothing is sent to a VoidSpell server: there is none.

See also the **Safety** section of the [README](README.md#safety).
