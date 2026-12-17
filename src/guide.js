import fs from 'node:fs';
import path from 'node:path';
import {
  docTable, indexTables, library, readMeta, relativeEntry, requirements, summarize, UNCATEGORIZED,
} from './catalog.js';
import { helpMarkdown } from './help.js';
import { loadPresets } from './presets.js';
import { assertContained, builtinRoot, listFiles, readText, writeFileAtomic } from './util.js';

export const MARKER = '<!-- voidspell:generated -->';

// Guides written under the tool's earlier name are still its own files.
const OLD_MARKER = '<!-- devcraft:generated -->';

// A folder or unreadable file at a guide's path is not ours; it is left alone, without an error.
function isOurs(file) {
  if (!fs.existsSync(file)) return true;
  try {
    const text = readText(file);
    return [MARKER, OLD_MARKER].some((marker) => text.startsWith(marker));
  } catch {
    return false;
  }
}

/** Close-call rows from the library's ARCHITECTURE.md where every named skill is installed. */
function closeCalls(installed, all) {
  const file = path.join(builtinRoot(), 'ARCHITECTURE.md');
  if (!fs.existsSync(file)) return [];
  const section = readText(file).split('\n## Close calls\n')[1]?.split('\n## ')[0] || '';
  return section.split('\n').filter((line) => {
    const named = [...line.matchAll(/`([\w-]+)`/g)].map((m) => m[1]).filter((n) => all.has(n));
    return line.startsWith('|') && named.length >= 2 && named.every((n) => installed.has(n));
  });
}

/** Category tables under one heading per group, in the library's order. */
function groupedTables(categories, skills) {
  const groups = [...new Set(categories.map((c) => c.group || 'Other'))];
  return groups.map((group) => {
    const tables = indexTables(categories.filter((c) => (c.group || 'Other') === group), skills, '####');
    return tables && `### ${group}\n\n${tables}`;
  }).filter(Boolean).join('\n\n');
}

function stackTable(skills) {
  const tags = new Map();
  for (const skill of skills) for (const tag of skill.tags || []) tags.set(tag, [...(tags.get(tag) || []), skill.name]);
  const rows = [...tags].sort(([a], [b]) => a.localeCompare(b));
  if (!rows.length) return '';
  return ['| Tag | Skills |', '| --- | ------ |', ...rows.map(([tag, names]) => `| \`${tag}\` | ${names.map((n) => `\`${n}\``).join(', ')} |`)].join('\n');
}

function collectionTable(bundles, lock) {
  const rows = bundles.map((p) => {
    const have = p.skills.filter((s) => lock.skills[s]).length;
    return `| \`${p.name}\` | ${p.title} | ${have} of ${p.skills.length} skills | \`voidspell collection add ${p.name}\` |`;
  });
  return ['| Collection | Title | Installed | Command |', '| ---------- | ----- | --------- | ------- |', ...rows].join('\n');
}

/** The same index as data, so scripts and agents need not parse Markdown. */
export function indexJson(lock) {
  const { categories, items } = library();
  const byId = new Map(categories.map((c) => [c.id, c]));
  return JSON.stringify({
    skills: Object.entries(lock.skills).map(([name, entry]) => {
      const kind = entry.kind || 'skill';
      const item = items.find((i) => i.name === name && i.kind === kind);
      return {
        name, kind, path: `${kind === 'doc' ? 'docs' : 'skills'}/${entry.folder}`,
        category: item?.category || UNCATEGORIZED.id, group: byId.get(item?.category)?.group || null,
        useWhen: item?.useWhen || '', notFor: item?.notFor || '', tags: item?.tags || [],
      };
    }),
  }, null, 2);
}

const folderOf = (target, item) => path.join(item.kind === 'doc' ? target.docs : target.skills, item.folder);

export function renderGuide(target, lock) {
  const { categories, items } = library();
  const copied = Object.entries(lock.skills).map(([name, entry]) => {
    const kind = entry.kind || 'skill';
    const known = items.find((i) => i.name === name && i.kind === kind);
    if (known) return { ...known, folder: entry.folder };
    const meta = readMeta(folderOf(target, { kind, folder: entry.folder }), kind);
    return {
      name, kind, folder: entry.folder, category: UNCATEGORIZED.id,
      useWhen: summarize(meta.when_to_use || meta.description), notFor: '', related: [],
    };
  });
  const installed = copied.filter((item) => item.kind === 'skill');
  const docs = copied.filter((item) => item.kind === 'doc')
    .map((item) => ({ ...item, path: relativeEntry(item, folderOf(target, item)) }));
  const names = new Set(installed.map((s) => s.name));
  const groups = categories.some((c) => c.id === UNCATEGORIZED.id) ? categories : [...categories, UNCATEGORIZED];
  const calls = closeCalls(names, new Set(items.map((i) => i.name)));
  const suggested = new Map();
  for (const skill of installed) {
    for (const related of skill.related || []) {
      if (!lock.skills[related] && items.some((i) => i.name === related)) {
        suggested.set(related, [...(suggested.get(related) || []), skill.name]);
      }
    }
  }
  const needs = installed
    .map((s) => ({ name: s.name, needs: fs.existsSync(folderOf(target, s)) ? requirements(listFiles(folderOf(target, s))) : [] }))
    .filter((s) => s.needs.length);
  const prefix = path.basename(target.base);
  const parts = [
    MARKER,
    '# Skills in this project',
    `Written by VoidSpell. It is rewritten when skills change, so do not edit it. Paths are relative to this folder (\`${prefix}/\`).`,
    '## How to choose a skill',
    ['1. Pick the row whose **Use when** matches the task and whose **Not for** does not.',
      '2. Read that skill\'s `SKILL.md`. If it lists topic files, read only the ones the task needs.',
      '3. If no row matches, work without a skill.',
      '4. When several apply, discovery, planning and debugging skills come first.', '',
      'User instructions and project rule files take precedence over skills. Some skills mention others that are not installed.'].join('\n'),
    '## Read before adding',
    'Other skills can be read without copying them into the project. Find one with `voidspell search <words>`, or `voidspell search text:<word>` to look inside the files, then run `voidspell read <name>`, and `voidspell read <name> <file>` for a topic file. Run `voidspell add <name>` only when the skill is needed for ongoing work.',
    `## Installed skills (${installed.length})`,
    groupedTables(groups, installed) || 'No skills are installed.',
  ];
  const stacks = stackTable(installed);
  if (stacks) parts.push('## By stack', 'Skills whose tags name a stack or language.', stacks);
  const bundles = loadPresets().presets.filter((p) => p.skills.some((s) => names.has(s)));
  if (bundles.length) parts.push('## Collections', collectionTable(bundles, lock));
  if (docs.length) parts.push('## Reference docs', 'Read the doc that matches the task.', docTable(docs));
  if (calls.length) parts.push('## Close calls', ['| If the task is | Use | Instead of |', '| -------------- | --- | ---------- |', ...calls].join('\n'));
  if (suggested.size) {
    parts.push('## Related skills you can add', ['| Skill | Related to | Command |', '| ----- | ---------- | ------- |',
      ...[...suggested].sort().map(([name, by]) => `| \`${name}\` | ${by.join(', ')} | \`voidspell add ${name}\` |`)].join('\n'));
  }
  if (needs.length) parts.push('## Tools the scripts need', needs.map((s) => `- \`${s.name}\`: ${s.needs.join(', ')}`).join('\n'));
  parts.push('## VoidSpell commands', 'Run these from the project folder.', helpMarkdown());
  return `${parts.join('\n\n')}\n`;
}

// Names the guide had before; a copy VoidSpell wrote is removed when the new one is written.
const OLD_NAMES = ['ARCHITECTURE.md', 'SKILL-LIST.md', 'SKILLS.md'];

/** Writes SKILL-GUIDE.md, or SKILLS.md when the project already has its own SKILL-GUIDE.md. */
export function writeGuide(target, lock) {
  const file = ['SKILL-GUIDE.md', 'SKILLS.md'].map((name) => path.join(target.base, name)).find(isOurs);
  if (!file) return { file: null, note: 'SKILL-GUIDE.md and SKILLS.md both exist and were not made by VoidSpell, so no guide was written.' };
  assertContained(target.root, file);
  writeFileAtomic(file, renderGuide(target, lock));
  writeFileAtomic(path.join(target.base, 'skills.index.json'), `${indexJson(lock)}
`);
  for (const old of OLD_NAMES.map((name) => path.join(target.base, name))) {
    if (old === file || !fs.existsSync(old) || !isOurs(old)) continue;
    try {
      assertContained(target.root, old);
      fs.rmSync(old);
    } catch {
      // Open in another program or read-only: the new guide is written, the old one stays.
    }
  }
  const note = file.endsWith('SKILLS.md') ? 'Your SKILL-GUIDE.md was left alone; the guide is in SKILLS.md.' : null;
  return { file, note };
}
