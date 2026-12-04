/** Checks on one library (built-in or vault): problems stop a publish, warnings do not. */
import fs from 'node:fs';
import path from 'node:path';
import { itemsIn, loadCatalog, UNCATEGORIZED } from './catalog.js';
import { listFiles, readText } from './util.js';

export const USE_WHEN_LIMIT = 220;
export const SKILL_BYTES_LIMIT = 12 * 1024;

const LINK = /\]\(([^)\s]+)\)/g;

/** Relative Markdown links in a file that point at nothing. */
export function brokenLinks(dir, file) {
  const text = readText(path.join(dir, file)).replace(/```[\s\S]*?```/g, '');
  const broken = [];
  for (const [, raw] of text.matchAll(LINK)) {
    if (/^([a-z][a-z0-9+.-]*:|#|\/\/)/i.test(raw)) continue;
    const target = decodeURIComponent(raw.split('#')[0]);
    if (target && !fs.existsSync(path.join(dir, path.dirname(file), target))) broken.push(raw);
  }
  return broken;
}

export function auditLibrary(home) {
  const problems = [];
  const warnings = [];
  const catalog = loadCatalog(home);
  // A vault item may use a built-in category, and a built-in rename still applies to it.
  const shipped = home === 'vault' ? loadCatalog('builtin') : { categories: [], renames: {} };
  const ids = new Set([...catalog.categories, ...shipped.categories].map((c) => c.id));
  const renamed = new Set([...Object.keys(catalog.renames || {}), ...Object.keys(shipped.renames || {})]);
  const vocabulary = new Set(catalog.tagVocabulary || []);
  const items = itemsIn(home).filter((item) => !item.unlisted);
  for (const [from, to] of Object.entries(catalog.renames || {})) {
    if (!ids.has(to) && !catalog.renames[to]) problems.push(`rename ${from} -> ${to} leads to no category`);
  }
  for (const item of items) {
    if (item.category === UNCATEGORIZED.id) warnings.push(`${item.name} has no category: run voidspell categorize`);
    else if (!ids.has(item.category) && !renamed.has(item.category)) problems.push(`${item.name} uses an unknown category "${item.category}"`);
    if (!item.useWhen) problems.push(`${item.name} has no "use when" text`);
    else if (item.useWhen.length > USE_WHEN_LIMIT) warnings.push(`${item.name}: "use when" is ${item.useWhen.length} characters; keep it under ${USE_WHEN_LIMIT}`);
    if (vocabulary.size) {
      const unknown = (item.tags || []).filter((tag) => !vocabulary.has(tag));
      if (unknown.length) warnings.push(`${item.name} uses tags outside the list: ${unknown.join(', ')}`);
    }
    if (item.kind !== 'skill' || !fs.existsSync(item.dir)) continue;
    const entry = path.join(item.dir, 'SKILL.md');
    if (fs.existsSync(entry) && fs.statSync(entry).size > SKILL_BYTES_LIMIT) {
      warnings.push(`${item.folder}/SKILL.md is ${Math.round(fs.statSync(entry).size / 1024)} KB; move detail into topic files`);
    }
    for (const file of listFiles(item.dir).filter((f) => f.toLowerCase().endsWith('.md'))) {
      const broken = brokenLinks(item.dir, file);
      if (broken.length) warnings.push(`${item.folder}/${file} links to missing files: ${broken.join(', ')}`);
    }
  }
  const used = new Set(items.map((item) => item.category));
  for (const category of catalog.categories) {
    if (!used.has(category.id)) warnings.push(`category "${category.id}" has no items in ${home}`);
  }
  return { problems, warnings };
}
