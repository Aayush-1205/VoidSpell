/** Search text with filters, shared by the command line and the palette. */
import { requirements } from './catalog.js';
import { listFiles } from './util.js';

export const FILTERS = ['category', 'tag', 'source', 'type', 'is', 'needs', 'collection', 'group'];

/** Words and `key:value` filters, separated by spaces or commas. */
export function parseQuery(text) {
  const words = [];
  const filters = Object.fromEntries(FILTERS.map((key) => [key, []]));
  for (const token of text.toLowerCase().split(/[\s,]+/).filter(Boolean)) {
    const [, key, value] = /^([a-z]+):(.*)$/.exec(token) || [];
    if (!FILTERS.includes(key)) words.push(token);
    else if (value) filters[key].push(value);
  }
  return { words, filters };
}

const needsCache = new Map();
const needsOf = (item) => {
  if (item.needs) return item.needs;
  if (!needsCache.has(item.dir)) needsCache.set(item.dir, item.dir ? requirements(listFiles(item.dir)) : []);
  return needsCache.get(item.dir);
};

/** Values of one filter are alternatives, except tags, which must all be present. */
function passes(item, filters, { categories = [], installed = new Set(), outdated = new Set(), collections = new Map() }) {
  const own = categories.find((c) => c.id === item.category);
  const title = own?.title.toLowerCase() || '';
  const group = (own?.group || '').toLowerCase();
  const any = (values, test) => !values.length || values.some(test);
  const is = { favorite: () => item.favorite, installed: () => installed.has(item.name), outdated: () => outdated.has(item.name) };
  return any(filters.category, (v) => item.category.includes(v) || title.includes(v))
    && filters.tag.every((v) => (item.tags || []).includes(v))
    && any(filters.source, (v) => item.source === v)
    && any(filters.type, (v) => item.kind === v)
    && filters.is.every((v) => Boolean(is[v]?.()))
    && any(filters.group, (v) => group === v || group.includes(v))
    && any(filters.collection, (v) => collections.get(v)?.has(item.name))
    && any(filters.needs, (v) => needsOf(item).includes(v));
}

/** Every word must appear somewhere. Name matches rank first, then favorites. */
export function search(items, text, context = {}) {
  const { words, filters } = parseQuery(text);
  return items
    .filter((item) => passes(item, filters, context))
    .map((item, order) => {
      const places = [
        [10, `${item.name} ${item.folder || ''}`],
        [5, (item.tags || []).join(' ')],
        [3, `${item.useWhen || ''} ${item.category || ''}`],
        [1, `${item.description || ''}`],
      ];
      let score = 0;
      for (const word of words) {
        const hit = places.find(([, value]) => value.toLowerCase().includes(word));
        if (!hit) return null;
        score += hit[0];
      }
      return { item, score, order };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score || Number(Boolean(b.item.favorite)) - Number(Boolean(a.item.favorite)) || a.order - b.order)
    .map((result) => result.item);
}
