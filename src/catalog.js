/** The merged catalog of built-in items and the user's vault. */
import fs from 'node:fs';
import path from 'node:path';
import {
  builtinRoot, clean, fail, frontmatter, isSafeName, listFiles, packageRoot, readJson, readText, vaultRoot, writeFileAtomic, writeJson,
} from './util.js';

export const START = '<!-- voidspell:index:start -->';
export const END = '<!-- voidspell:index:end -->';
export const UNCATEGORIZED = { id: 'uncategorized', title: 'Uncategorized' };
export const KINDS = { skill: { folder: 'skills', list: 'skills' }, doc: { folder: 'docs', list: 'docs' } };

/** `builtin` ships with the package; `vault` belongs to the user. */
export const rootOf = (home) => (home === 'builtin' ? builtinRoot() : vaultRoot());
export const kindDir = (home, kind) => path.join(rootOf(home), KINDS[kind].folder);

/** Only a copy of the repository (it has tests) may change the built-in library. */
export function requireMaintainer() {
  if (!process.env.VOIDSPELL_LIBRARY && !fs.existsSync(path.join(packageRoot(), 'test'))) {
    fail('--builtin works only in a copy of the VoidSpell repository.');
  }
}

export function loadCatalog(home) {
  const data = readJson(path.join(rootOf(home), 'catalog.json'), {});
  return { categories: [], skills: [], docs: [], overlays: {}, renames: {}, ...data };
}

export function saveCatalog(home, catalog) {
  const stored = { ...catalog };
  if (!stored.docs.length) delete stored.docs;
  if (!Object.keys(stored.overlays).length) delete stored.overlays;
  if (!Object.keys(stored.renames || {}).length) delete stored.renames;
  writeJson(path.join(rootOf(home), 'catalog.json'), stored);
}

export const loadSources = (home) => readJson(path.join(rootOf(home), 'sources.json'), {});
export const saveSources = (home, sources) => writeJson(path.join(rootOf(home), 'sources.json'), sources);

/** The file that describes an item: SKILL.md, or a doc's main Markdown file. */
export function entryFile(dir, kind = 'skill') {
  if (kind === 'skill') return path.join(dir, 'SKILL.md');
  const markdown = fs.existsSync(dir) ? listFiles(dir).filter((f) => f.toLowerCase().endsWith('.md')) : [];
  const preferred = [`${path.basename(dir)}.md`, 'README.md'].find((name) => markdown.includes(name));
  const file = preferred || markdown[0] || listFiles(dir)[0];
  return file ? path.join(dir, file) : path.join(dir, 'README.md');
}

export function readMeta(dir, kind = 'skill') {
  const file = entryFile(dir, kind);
  if (!fs.existsSync(file)) return {};
  const text = readText(file);
  const meta = frontmatter(text);
  if (kind === 'doc') {
    meta.description ||= /^#\s+(.+)$/m.exec(text)?.[1] || path.basename(file);
  }
  return meta;
}

export function summarize(text, limit = 160) {
  const flat = clean(text || '').replace(/\s+/g, ' ').trim();
  return flat.length > limit ? `${flat.slice(0, limit - 1).trimEnd()}…` : flat;
}

function folders(home, kind) {
  const dir = kindDir(home, kind);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.includes('.voidspell-'))
    .filter((entry) => kind === 'doc' || fs.existsSync(path.join(dir, entry.name, 'SKILL.md')))
    .map((entry) => entry.name)
    .sort();
}

/** Items of one place: catalog entries that exist on disk, then folders with no entry yet. */
export function itemsIn(home) {
  const catalog = loadCatalog(home);
  const sources = loadSources(home);
  return Object.entries(KINDS).flatMap(([kind, { list }]) => {
    const present = new Set(folders(home, kind));
    const listed = catalog[list].filter((entry) => present.has(entry.folder));
    const known = new Set(listed.map((entry) => entry.folder));
    const extra = [...present].filter((folder) => !known.has(folder)).map((folder) => {
      const meta = readMeta(path.join(kindDir(home, kind), folder), kind);
      return {
        name: (kind === 'skill' && meta.name) || folder, folder, category: UNCATEGORIZED.id,
        useWhen: summarize(meta.when_to_use || meta.description), unlisted: true,
      };
    });
    return [...listed, ...extra].map((entry) => {
      const dir = path.join(kindDir(home, kind), entry.folder);
      return {
        notFor: '', related: [], tags: [], favorite: false, ...entry, kind, home, dir,
        source: home === 'builtin' ? 'builtin' : sources[entry.name] ? 'fetched' : 'mine',
        description: summarize(readMeta(dir, kind).description, 400),
      };
    });
  });
}

/** Follows `renames` (old id to new id) to the current category id, ignoring loops. */
export function currentCategory(id, renames) {
  const seen = new Set();
  let current = id;
  while (renames[current] && !seen.has(current)) {
    seen.add(current);
    current = renames[current];
  }
  return current;
}

/**
 * Everything the user can use. A vault item with a built-in name replaces it, and
 * the vault's overlays add tags, favorites or another category to built-in items.
 */
export function library() {
  const builtin = loadCatalog('builtin');
  const vault = loadCatalog('vault');
  const mine = itemsIn('vault');
  const taken = new Set(mine.map((item) => item.name));
  const shipped = itemsIn('builtin')
    .filter((item) => !taken.has(item.name))
    .map((item) => ({ ...item, ...(vault.overlays[item.name] || {}) }));
  const items = [...shipped, ...mine];
  const renames = { ...builtin.renames, ...vault.renames };
  for (const item of items) item.category = currentCategory(item.category, renames);
  const categories = [...builtin.categories];
  for (const category of vault.categories) {
    if (!categories.some((c) => c.id === category.id)) categories.push(category);
  }
  // Categories may carry an `order`; those without keep their place after the ordered ones.
  categories.sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || 0);
  const known = new Set(categories.map((c) => c.id));
  for (const item of items) if (!known.has(item.category)) item.category = UNCATEGORIZED.id;
  if (items.some((item) => item.category === UNCATEGORIZED.id) && !known.has(UNCATEGORIZED.id)) categories.push(UNCATEGORIZED);
  return { categories, items };
}

export function findItem(items, query) {
  const wanted = query.toLowerCase();
  return items.find((i) => i.name.toLowerCase() === wanted) || items.find((i) => i.folder.toLowerCase() === wanted);
}

export function requireItem(items, query) {
  const found = findItem(items, query);
  if (found) return found;
  const part = query.toLowerCase().split('-')[0];
  const close = items.filter((i) => i.name.includes(part)).slice(0, 3).map((i) => i.name);
  return fail(`Nothing named "${query}".${close.length ? ` Did you mean: ${close.join(', ')}?` : ''}`);
}

/** Adds a category to a library and returns its id. The title is free text; the id is made from it. */
export function addCategory(home, title) {
  const clean_ = clean(String(title).trim());
  const id = clean_.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
  if (!isSafeName(id)) fail('Use letters or digits in the category name.');
  if (library().categories.some((c) => c.id === id || c.title.toLowerCase() === clean_.toLowerCase())) fail(`"${clean_}" already exists.`);
  const catalog = loadCatalog(home);
  catalog.categories.push({ id, title: clean_ });
  saveCatalog(home, catalog);
  return id;
}

export function findCategory(categories, query) {
  const wanted = query.toLowerCase();
  const found = categories.find((c) => c.id === wanted || c.title.toLowerCase() === wanted)
    || categories.find((c) => c.id.includes(wanted) || c.title.toLowerCase().includes(wanted));
  return found || fail(`No category "${query}". Categories: ${categories.map((c) => c.id).join(', ')}`);
}

export function fileStats(dir) {
  const files = listFiles(dir);
  const bytes = files.reduce((sum, file) => sum + fs.statSync(path.join(dir, file)).size, 0);
  return { files, bytes };
}

export function requirements(files) {
  const needs = new Set();
  for (const file of files) {
    if (file.endsWith('.py')) needs.add('python');
    else if (/\.(mjs|cjs)$/.test(file) || /(^|\/)scripts\/[^.]+\.js$/.test(file)) needs.add('node');
    else if (file.endsWith('.sh') || /(^|\/)scripts\/[^./]+$/.test(file)) needs.add('bash');
  }
  return [...needs].sort();
}

const cell = (text) => clean(text || '').replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|') || '-';

/** Where a copied item is, relative to the folder that holds the guide. */
export function relativeEntry(item, dir = item.dir) {
  const inside = path.relative(dir, entryFile(dir, item.kind)).split(path.sep).join('/');
  return `${KINDS[item.kind].folder}/${item.folder}/${inside}`;
}

export function indexTables(categories, skills, heading = '###') {
  return categories
    .map((category) => {
      const rows = skills.filter((s) => (categories.some((c) => c.id === s.category) ? s.category : UNCATEGORIZED.id) === category.id);
      if (!rows.length) return '';
      return [
        `${heading} ${category.title}`, '',
        '| Skill | Use when | Not for | Path |',
        '| ----- | -------- | ------- | ---- |',
        ...rows.map((s) => `| \`${s.name}\` | ${cell(s.useWhen)} | ${cell(s.notFor)} | \`skills/${s.folder}/SKILL.md\` |`),
      ].join('\n');
    })
    .filter(Boolean)
    .join('\n\n');
}

export function docTable(docs) {
  return [
    '| Doc | Use when | Path |',
    '| --- | -------- | ---- |',
    ...docs.map((d) => `| \`${d.name}\` | ${cell(d.useWhen)} | \`${d.path || relativeEntry(d)}\` |`),
  ].join('\n');
}

export function renderIndexSection(home) {
  const catalog = loadCatalog(home);
  const items = itemsIn(home).filter((item) => !item.unlisted);
  const skills = items.filter((item) => item.kind === 'skill');
  const docs = items.filter((item) => item.kind === 'doc');
  // A vault item may use a built-in category, so both lists give the titles.
  const categories = [...catalog.categories];
  if (home === 'vault') {
    for (const c of loadCatalog('builtin').categories) if (!categories.some((x) => x.id === c.id)) categories.push(c);
  }
  if (!categories.some((c) => c.id === UNCATEGORIZED.id)) categories.push(UNCATEGORIZED);
  return [
    START,
    '## Skill index', '',
    `${skills.length} skills. This section is generated from \`catalog.json\`: change it with \`voidspell index\`, not by hand.`, '',
    indexTables(categories, skills),
    ...(docs.length ? ['', '## Reference docs', '', docTable(docs)] : []),
    END,
  ].join('\n');
}

const architectureFile = (home) => path.join(rootOf(home), 'ARCHITECTURE.md');

export function architectureIsCurrent(home) {
  const file = architectureFile(home);
  return fs.existsSync(file) && readText(file).includes(renderIndexSection(home));
}

/** Rewrites only the marked index section of a library's ARCHITECTURE.md. */
export function writeArchitecture(home) {
  const file = architectureFile(home);
  const text = fs.existsSync(file)
    ? readText(file)
    : `# ${home === 'vault' ? 'My skills' : 'VoidSpell skills'}\n\n${START}\n${END}\n`;
  const start = text.indexOf(START);
  const end = text.indexOf(END);
  if (start < 0 || end < start) fail(`${file} is missing the ${START} and ${END} markers.`);
  writeFileAtomic(file, text.slice(0, start) + renderIndexSection(home) + text.slice(end + END.length));
}
