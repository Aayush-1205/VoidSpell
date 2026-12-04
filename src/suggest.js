/** Suggests a category for an item by matching its text against each category's keywords. */
import { UNCATEGORIZED } from './catalog.js';

const WORD = /[a-z0-9]+/g;
const STOP = new Set(['and', 'the', 'for', 'with', 'about', 'skills', 'skill', 'use', 'when', 'that', 'this', 'from', 'into']);

const wordsOf = (text) => (String(text || '').toLowerCase().match(WORD) || []).filter((w) => w.length > 2 && !STOP.has(w));

/** What a category is matched by: its own keywords, else the words of its title and description. */
export const keywordsOf = (category) => [...new Set(
  category.keywords?.length ? category.keywords.flatMap((k) => wordsOf(k)) : wordsOf(`${category.id} ${category.title} ${category.description || ''}`),
)];

/**
 * The best category for an item, with a score. Name and tags count double. A match
 * is `confident` only with two or more keyword hits and a clear lead over the next one.
 */
export function suggestCategory(item, categories) {
  const strong = new Set(wordsOf(`${item.name} ${(item.tags || []).join(' ')}`));
  const weak = new Set(wordsOf(`${item.useWhen || ''} ${item.description || ''}`));
  const scored = categories
    .filter((c) => c.id !== UNCATEGORIZED.id)
    .map((category) => {
      let score = 0;
      for (const keyword of keywordsOf(category)) {
        if (strong.has(keyword)) score += 2;
        else if (weak.has(keyword)) score += 1;
      }
      return { category, score };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);
  if (!scored.length) return null;
  const [best, next] = scored;
  return { category: best.category, score: best.score, confident: best.score >= 2 && best.score > (next?.score || 0) };
}
