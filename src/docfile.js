/**
 * Saves one linked Markdown file as a doc, instead of the skill that holds it.
 * The file is read from the downloaded repository; nothing in it is run.
 */
import fs from 'node:fs';
import path from 'node:path';
import { itemsIn, kindDir, summarize, UNCATEGORIZED } from './catalog.js';
import { parseSource, prepareSource, stage } from './fetch.js';
import { categoriesFor, homeFor, saveEntry } from './library.js';
import { begin, finish } from './progress.js';
import { describeFinding, isHigh, scanSkill } from './security.js';
import { suggestCategory } from './suggest.js';
import { clean, fail, frontmatter, isInside, isSafeName } from './util.js';

const MAX_DOC = 1024 * 1024;

/** A name for the doc from the file's own name: "AI-AND-LLM.md" becomes "ai-and-llm". */
export const docNameOf = (file) => path.basename(file, path.extname(file)).toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);

/**
 * Downloads the repository, checks the one file, and saves it as a doc in the library.
 * Returns { name, folder, findings }. High findings stop the save unless flags.force.
 */
export async function saveDocFile(source, flags = {}, { as } = {}) {
  if (!source.viaFile) fail('A file link is needed: it must point at one Markdown file.');
  if (!/\.(md|markdown)$/i.test(source.viaFile)) fail('Only a Markdown (.md) file can be saved as a doc.');
  const name = (as || docNameOf(source.viaFile)).toLowerCase();
  if (!isSafeName(name)) fail(`"${clean(name)}" is not a usable name (lowercase letters, digits and hyphens). Pass --as <name>.`);
  const home = homeFor(flags);
  const existing = itemsIn(home).find((item) => item.name === name || item.folder === name);
  if (existing && !flags.replace) fail(`"${name}" already exists. Pass --as <name> to use another name, or --replace to replace it.`);
  if (existing && existing.kind !== 'doc') fail(`"${name}" is a skill. Pass --as <name> to use another name.`);

  begin(`Downloading ${source.location.replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '')}`, 'Downloaded');
  const staged = await stage(source);
  try {
    finish();
    begin('Checking the file', 'Checked the file');
    const file = path.resolve(staged.root, source.subpath || '.', source.viaFile);
    if (!isInside(staged.root, file) || !fs.existsSync(file)) fail(`${clean(source.viaFile)} was not found in the repository.`);
    const stats = fs.lstatSync(file);
    if (stats.isSymbolicLink() || !stats.isFile()) fail(`${clean(source.viaFile)} is not a plain file.`);
    if (stats.size > MAX_DOC) fail('The file is larger than 1 MB.');
    const text = fs.readFileSync(file, 'utf8');
    if (text.includes('\0')) fail('The file is not text.');
    const { findings } = scanSkill(path.dirname(file), [path.basename(file)]);
    const high = findings.filter(isHigh);
    if (high.length && !flags.force) {
      fail(`This file is flagged: ${high.map(describeFinding).join('; ')}. Read it, and use --force to save it anyway.`);
    }
    finish();
    begin('Saving the doc', 'Saved the doc');
    const destination = path.join(kindDir(home, 'doc'), name);
    if (existing) fs.rmSync(destination, { recursive: true, force: true });
    fs.mkdirSync(destination, { recursive: true });
    fs.writeFileSync(path.join(destination, `${name}.md`), text);
    const heading = /^#\s+(.+)$/m.exec(text)?.[1] || name;
    const meta = frontmatter(text);
    const description = summarize(meta.description || heading);
    const base = { name, folder: name, category: UNCATEGORIZED.id, useWhen: description, notFor: '', related: [] };
    const guess = suggestCategory({ ...base, description: `${heading} ${description}` }, categoriesFor(home));
    saveEntry(home, 'doc', guess?.confident ? { ...base, category: guess.category.id } : base);
    finish();
    return { name, folder: name, findings, home };
  } finally {
    staged.cleanup();
  }
}

/** The prepared source for a link, with the branch (and folder) a person chose on the check screen. */
export const docSource = (input, flags, chosen) => {
  const flagged = { ...flags, ...(chosen?.ref ? { ref: chosen.ref } : {}), ...(chosen?.path !== undefined ? { path: chosen.path } : {}) };
  return prepareSource(parseSource(input), flagged).source;
};
