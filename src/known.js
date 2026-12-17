/**
 * Is a downloaded skill already in the library? Compares where it came from and what its
 * files contain, so that the same skill is not saved twice by accident. Only reads.
 */
import path from 'node:path';
import { itemsIn, loadSources } from './catalog.js';
import { hashTree } from './install.js';

const repoOf = (location) => location.replace(/^https:\/\/github\.com\//i, '').replace(/\.git$/i, '').toLowerCase();
const folderPath = (relative) => (relative === '.' ? '' : relative || '');

/** One spelling for "this folder of this source", however the link was written. */
function originOf(source, relative) {
  if (source.type === 'github-file') return `${source.owner}/${source.repo}/${folderPath(path.posix.dirname(source.file))}`.toLowerCase();
  if (source.type === 'local') return `${path.resolve(source.location)}/${folderPath(relative)}`;
  return `${repoOf(source.location)}/${folderPath(relative)}`;
}

/** The skills of the library that is saved to, and the built-in ones beside it. */
export function savedSkills(home) {
  const sources = loadSources(home);
  const own = itemsIn(home);
  const shipped = home === 'vault' ? itemsIn('builtin').filter((item) => !own.some((o) => o.name === item.name)) : [];
  return [...own, ...shipped].filter((item) => item.kind === 'skill').map((item) => {
    const record = own.includes(item) ? sources[item.name] : null;
    let hashes;
    return {
      name: item.name,
      builtin: !own.includes(item) || home === 'builtin',
      origin: record ? originOf(record, record.path) : null,
      // What the source held when it was fetched; later edits do not make it a different skill.
      original: () => record?.sourceFiles || (hashes ||= hashTree(item.dir)),
      edited: () => {
        if (!record?.files) return false;
        const now = (hashes ||= hashTree(item.dir));
        return [...new Set([...Object.keys(now), ...Object.keys(record.files)])].some((f) => now[f] !== record.files[f]);
      },
    };
  });
}

/**
 * null when it is new. Otherwise { state, name, ... }:
 *   same    the same files under the same name
 *   copy    the same files under another name
 *   update  an older version from the same place, with the files that changed
 */
export function knownAs(saved, candidate, source) {
  const incoming = hashTree(candidate.dir);
  const origin = originOf(source, candidate.relative);
  // A single downloaded SKILL.md says nothing about the other files of its folder.
  const partial = source.type === 'github-file';
  const changedIn = (entry) => {
    const theirs = entry.original();
    const files = partial ? Object.keys(incoming) : [...new Set([...Object.keys(incoming), ...Object.keys(theirs)])];
    return files.filter((f) => incoming[f] !== theirs[f]).sort();
  };
  const named = saved.find((entry) => entry.name === candidate.name);
  if (named && !changedIn(named).length) return { state: 'same', name: named.name, builtin: named.builtin };
  const fromThere = saved.find((entry) => entry.origin === origin);
  if (fromThere) {
    const changed = changedIn(fromThere);
    if (changed.length) return { state: 'update', name: fromThere.name, builtin: false, changed, edited: fromThere.edited() };
  }
  const twin = saved.find((entry) => entry !== named && !changedIn(entry).length);
  return twin ? { state: 'copy', name: twin.name, builtin: twin.builtin } : null;
}

/** The finding in a sentence. */
export function describeKnown(found) {
  const where = found.builtin ? 'the built-in library' : 'your library';
  if (found.state === 'same') return `Already in ${where}: nothing new to save.`;
  if (found.state === 'copy') return `The same files are in ${where} as "${found.name}".`;
  return `"${found.name}" is an older copy from this source. Changed: ${found.changed.join(', ')}.${found.edited ? ' Replacing it overwrites your edits.' : ''}`;
}
