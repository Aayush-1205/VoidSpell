/** The user's own skills and docs: create, import, save, fork, edit, tag and categories. */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  entryFile, findCategory, itemsIn, kindDir, library, loadCatalog, requireItem, rootOf, saveCatalog, summarize,
  UNCATEGORIZED, writeArchitecture,
} from './catalog.js';
import { suggestCategory } from './suggest.js';
import { adoptSaved, dirFor, loadLock, resolveTarget } from './install.js';
import {
  categoriesFor, claimName, describeEntry, homeFor, replaceFolder, saveEntry, tagList, updateItem,
} from './library.js';
import {
  ask, assertContained, clean, confirm, fail, frontmatter, interactive, isInside, isSafeName, listFiles, readText,
} from './util.js';

const say = (text = '') => process.stdout.write(`${text}\n`);
const MAX_BYTES = 30 * 1024 * 1024;

const checkName = (name) => (isSafeName(name) ? name : fail(`"${name}" is not a usable name (lowercase letters, digits and hyphens).`));

async function withTemporary(work) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'voidspell-item-'));
  try {
    return await work(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

/** Files of a folder that may enter a library: no links, within the size limit. */
function safeFiles(dir) {
  const links = [];
  const files = listFiles(dir, { links });
  if (links.length) fail(`Links are not allowed: ${links.slice(0, 5).join(', ')}`);
  const bytes = files.reduce((sum, file) => sum + fs.statSync(path.join(dir, file)).size, 0);
  if (!files.length) fail(`Nothing to import in ${dir}`);
  if (files.length > 2000 || bytes > MAX_BYTES) fail(`Too large: ${files.length} files, ${Math.round(bytes / 1024)} KB.`);
  return files;
}

/**
 * Saves a prepared folder under `name`. `build(name, folder)` writes the files into
 * `folder`; `defaults` are catalog values for a new item.
 */
async function store({ name, kind, build, defaults, flags, ask: question }) {
  const home = homeFor(flags);
  const claim = await claimName(home, checkName(name), flags);
  if (!claim) return 1;
  if (claim.rename) return store({ name: claim.rename, kind, build, defaults, flags, ask: question });
  const { existing } = claim;
  if (existing && existing.kind !== kind) fail(`"${name}" is a ${existing.kind}. Choose another name.`);
  return withTemporary(async (temporary) => {
    const folder = existing?.folder || name;
    const prepared = path.join(temporary, folder);
    fs.mkdirSync(prepared);
    build(name, prepared);
    const files = safeFiles(prepared);
    if (question) {
      say(`${name} (${kind}): ${clean(files.slice(0, 20).join(', '))}${files.length > 20 ? ', …' : ''}`);
      if (!(await confirm(question(name), flags))) return 1;
    }
    const entry = await describeEntry(
      {
        category: UNCATEGORIZED.id, notFor: '', related: [], tags: [], ...defaults, ...(existing && !existing.unlisted ? existing : {}),
        name, folder,
      },
      categoriesFor(home), flags,
    );
    const destination = path.join(kindDir(home, kind), folder);
    if (!existing && fs.existsSync(destination)) fail(`${destination} already exists. Move it first.`);
    replaceFolder(home, prepared, destination, files, kind === 'skill' ? name : null);
    saveEntry(home, kind, entry);
    say(`Saved ${kind} "${name}" to ${destination}`);
    say(`Copy it into a project with: voidspell add ${name}`);
    return 0;
  });
}

export async function createCommand(args, flags) {
  let [name] = args;
  if (!name && interactive()) name = await ask('Name (lowercase-with-hyphens): ');
  if (!name) fail('Give a name: voidspell create <name>');
  const kind = flags.doc ? 'doc' : 'skill';
  const description = flags.description || (interactive() && !flags.yes ? await ask('One-line description: ') : '')
    || `Describe when to use ${name}.`;
  const build = (finalName, folder) => {
    const title = finalName.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
    if (kind === 'doc') {
      fs.writeFileSync(path.join(folder, `${finalName}.md`), `# ${title}\n\n${description}\n`);
    } else {
      fs.writeFileSync(path.join(folder, 'SKILL.md'),
        `---\nname: ${finalName}\ndescription: ${JSON.stringify(description)}\n---\n\n# ${title}\n\n## When to use\n\n${description}\n\n## Rules\n\n- \n`);
    }
  };
  return store({ name, kind, build, defaults: { useWhen: summarize(description) }, flags });
}

export async function importCommand(args, flags) {
  if (!args.length) fail('Give a folder or a Markdown file: voidspell import <path>');
  const source = path.resolve(args.join(' '));
  if (!fs.existsSync(source)) fail(`Not found: ${source}`);
  if ([rootOf('vault'), rootOf('builtin')].some((root) => isInside(root, source))) fail('That is already inside a VoidSpell library.');
  const stats = fs.lstatSync(source);
  if (stats.isSymbolicLink()) fail('Links are not allowed.');
  const kind = flags.doc ? 'doc' : 'skill';
  const base = path.basename(source, stats.isFile() ? path.extname(source) : '');
  let meta = {};
  let text = '';
  if (stats.isFile()) {
    if (path.extname(source).toLowerCase() !== '.md') fail('Only a Markdown (.md) file or a folder can be imported.');
    if (stats.size > MAX_BYTES) fail('The file is too large.');
    text = readText(source);
    meta = frontmatter(text);
  } else {
    safeFiles(source);
    if (kind === 'skill') {
      const header = path.join(source, 'SKILL.md');
      if (!fs.existsSync(header)) fail('The folder has no SKILL.md. Add --doc to import it as a doc.');
      meta = frontmatter(readText(header));
      if (!meta.name || !meta.description) fail('SKILL.md needs "name" and "description" in its header.');
    } else {
      meta = frontmatter(readText(entryFile(source, 'doc')));
    }
  }
  const slug = (meta.name || base).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const description = flags.description || meta.description || /^#\s+(.+)$/m.exec(text)?.[1] || base;
  const build = (name, folder) => {
    if (stats.isDirectory()) {
      for (const file of safeFiles(source)) {
        fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
        fs.copyFileSync(path.join(source, file), path.join(folder, file));
      }
    } else if (kind === 'doc') {
      fs.writeFileSync(path.join(folder, `${name}.md`), text);
    } else {
      // A plain Markdown file gets the header a skill needs.
      const body = text.replace(/^---\n[\s\S]*?\n---\n+/, '');
      fs.writeFileSync(path.join(folder, 'SKILL.md'), `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n---\n\n${body}`);
    }
  };
  return store({
    name: flags.as || slug, kind, build, flags,
    defaults: { useWhen: summarize(meta.when_to_use || description) },
    ask: (name) => `Import "${name}" from ${source}?`,
  });
}

/** Saves a project copy, with the changes made there, back to the vault. */
export async function saveCommand(args, flags) {
  const [query] = args;
  if (!query) fail('Name the project copy to save: voidspell save <name>');
  const target = resolveTarget(flags);
  const lock = loadLock(target);
  const installed = Object.keys(lock.skills).find((n) => n.toLowerCase() === query.toLowerCase());
  const entry = installed && lock.skills[installed];
  let kind = entry?.kind || (flags.doc ? 'doc' : 'skill');
  if (!entry && !fs.existsSync(dirFor(target, kind, checkName(query)))) {
    kind = kind === 'skill' ? 'doc' : 'skill';
    if (!fs.existsSync(dirFor(target, kind, query))) fail(`This project has no "${query}".`);
  }
  const source = dirFor(target, kind, entry?.folder || query);
  assertContained(target.root, source);
  if (!fs.existsSync(source)) fail(`Not found: ${source}`);
  if (kind === 'skill' && !fs.existsSync(path.join(source, 'SKILL.md'))) fail('The project copy has no SKILL.md.');
  const original = library().items.find((i) => i.name === (installed || query) && i.kind === kind);
  const name = flags.as || installed || query;
  const meta = kind === 'skill' ? frontmatter(readText(path.join(source, 'SKILL.md'))) : {};
  const build = (_name, folder) => {
    for (const file of safeFiles(source)) {
      fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
      fs.copyFileSync(path.join(source, file), path.join(folder, file));
    }
  };
  const { category, useWhen, notFor, related, tags, favorite } = original || {};
  const defaults = original
    ? { category, useWhen, notFor, related, tags, favorite }
    : { useWhen: summarize(meta.description || name) };
  const code = await store({ name, kind, build, defaults, flags, ask: (n) => `Save the project copy as "${n}"?` });
  // The project copy and the vault now match only if it kept its name.
  if (code === 0 && !flags.builtin && installed && name === installed) adoptSaved(target, installed);
  return code;
}

export async function forkCommand(args, flags) {
  if (!args.length) fail('Name a built-in item: voidspell fork <name>');
  const item = requireItem(library().items, args[0]);
  if (item.home !== 'builtin') fail(`"${item.name}" is already yours.`);
  const files = safeFiles(item.dir);
  const destination = path.join(kindDir('vault', item.kind), item.folder);
  if (fs.existsSync(destination)) fail(`${destination} already exists.`);
  if (flags['dry-run']) { say(`Would copy to ${destination}`); return 0; }
  replaceFolder('vault', item.dir, destination, files, null);
  saveEntry('vault', item.kind, item);
  const vault = loadCatalog('vault');
  delete vault.overlays[item.name];
  saveCatalog('vault', vault);
  say(`"${item.name}" is now your own copy: ${destination}`);
  return 0;
}

export async function editCommand(args, flags) {
  if (!args.length) fail('Name an item: voidspell edit <name>');
  const item = requireItem(library().items, args[0]);
  if (item.home === 'builtin') {
    if (!flags.builtin) fail(`"${item.name}" is built in. Run "voidspell fork ${item.name}" first.`);
    homeFor(flags);
  }
  const file = entryFile(item.dir, item.kind);
  const editor = process.env.VISUAL || process.env.EDITOR;
  if (!editor) { say(`Open this file in your editor:\n  ${file}`); return 0; }
  // The editor command is the user's own setting; the path is quoted for the shell.
  const result = spawnSync(`${editor} "${file}"`, { shell: true, stdio: 'inherit' });
  if (result.status !== 0) { say(`The editor did not finish cleanly. File: ${file}`); return 1; }
  return 0;
}

export function tagCommand(args, flags) {
  const [query, ...changes] = args;
  if (!query) fail('Use: voidspell label <name> +ui -old');
  const item = requireItem(library().items, query);
  const tags = new Set(item.tags);
  for (const change of changes.flatMap((c) => c.split(',')).filter(Boolean)) {
    const [tag] = tagList(change.replace(/^[+-]/, ''));
    if (!tag) continue;
    if (change.startsWith('-')) tags.delete(tag);
    else tags.add(tag);
  }
  if (changes.length) updateItem(item, { tags: [...tags] }, flags);
  say(`${item.name}: ${[...tags].join(', ') || 'no tags'}`);
  return 0;
}

export function favoriteCommand(args, flags) {
  if (!args.length) fail('Use: voidspell label <name> --favorite (or --off)');
  for (const query of args) {
    const item = requireItem(library().items, query);
    updateItem(item, { favorite: !flags.off }, flags);
    say(`${item.name} is ${flags.off ? 'no longer a favorite' : 'a favorite'}.`);
  }
  return 0;
}

const slugify = (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

export function categoryCommand(args, flags) {
  const [action = 'list', id, ...words] = args;
  const verb = action.toLowerCase();
  const home = homeFor(flags);
  const { categories, items } = library();
  if (verb === 'list') {
    for (const c of categories) {
      say(`  ${c.id.padEnd(20)}${c.title}  (${items.filter((i) => i.category === c.id).length})`);
    }
    return 0;
  }
  const catalog = loadCatalog(home);
  if (verb === 'add') {
    const title = [id, ...words].filter(Boolean).join(' ').trim();
    const newId = slugify(title);
    if (!isSafeName(newId)) fail('Use: voidspell category add <title>');
    if (categories.some((c) => c.id === newId)) fail(`Category "${newId}" already exists.`);
    catalog.categories.push({ id: newId, title: clean(title) });
    saveCatalog(home, catalog);
    say(`Added category "${title}" (${newId}).`);
    return 0;
  }
  if (!['rename', 'remove'].includes(verb)) fail('Use: voidspell category list | add <title> | rename <id> <title> | remove <id>');
  if (!id) fail('Name the category.');
  const wanted = findCategory(categories, id);
  const own = catalog.categories.find((c) => c.id === wanted.id);
  if (!own) fail(`"${wanted.id}" ${home === 'vault' ? 'is built in and cannot be changed' : 'is not in this library'}.`);
  if (verb === 'rename') {
    const title = clean(words.join(' ').trim());
    if (!title) fail('Give the new title.');
    own.title = title;
  } else {
    catalog.categories = catalog.categories.filter((c) => c.id !== own.id);
    for (const item of [...catalog.skills, ...catalog.docs]) if (item.category === own.id) item.category = UNCATEGORIZED.id;
    for (const overlay of Object.values(catalog.overlays)) if (overlay.category === own.id) delete overlay.category;
  }
  saveCatalog(home, catalog);
  if (itemsIn(home).length || fs.existsSync(path.join(rootOf(home), 'ARCHITECTURE.md'))) writeArchitecture(home);
  say(verb === 'rename' ? `Renamed ${own.id}.` : `Removed ${own.id}; its items are in Uncategorized.`);
  return 0;
}

/**
 * Suggests a category for items that have none. Without --yes it only shows the
 * suggestions; with --yes it applies the confident ones. Names limit the items.
 */
export function categorizeCommand(args, flags) {
  const { categories, items } = library();
  const pool = args.length ? args.map((query) => requireItem(items, query)) : items.filter((i) => i.category === UNCATEGORIZED.id);
  if (!pool.length) {
    say('Nothing is uncategorized.');
    return 0;
  }
  let changed = 0;
  for (const item of pool) {
    const found = suggestCategory(item, categories);
    const label = found ? `${found.category.id}${found.confident ? '' : ' (weak)'}` : 'no match';
    say(`  ${item.name.padEnd(28)}${item.category.padEnd(16)}-> ${label}`);
    if (!flags.yes || !found?.confident || found.category.id === item.category) continue;
    if (item.home === 'builtin' && !flags.builtin) {
      say('    built in: use --builtin in a copy of the repository, or set it in your vault with voidspell index.');
      continue;
    }
    updateItem(item, { category: found.category.id }, flags);
    changed += 1;
  }
  say(flags.yes ? `Moved ${changed} item${changed === 1 ? '' : 's'}.` : 'Run again with --yes to apply the confident suggestions.');
  return 0;
}
