/** Copying from the palette: what would happen, then doing it, without leaving the screen. */
import { library, requireItem } from './catalog.js';
import { install, loadLock } from './install.js';
import { presetItems } from './presets.js';

const BLOCKED = ['edited', 'conflict'];

/** Items that go with the chosen ones and are neither chosen nor in the project. */
function relatedTo(chosen, items, taken) {
  return [...new Set(chosen.flatMap((item) => item.related || []))]
    .filter((name) => !taken.has(name))
    .map((name) => items.find((item) => item.name === name))
    .filter(Boolean)
    .map(({ name, useWhen }) => ({ name, useWhen }));
}

/**
 * Copies `names`, or a collection and any `names` added to it. With `dry`, only reports
 * what would happen. A collection is never half applied.
 */
export function copy(target, { names = [], preset }, { dry = false, cwd = process.cwd() } = {}) {
  const { items } = library();
  const collection = preset ? presetItems(preset, cwd) : null;
  const chosen = [...new Set([...(collection?.items || []), ...names.map((name) => requireItem(items, name))].map((i) => i.name))]
    .map((name) => items.find((item) => item.name === name));
  const wanted = chosen.map((skill) => ({ skill }));
  let outcome = install(target, wanted, { 'dry-run': true });
  const refused = Boolean(collection) && outcome.results.some((r) => BLOCKED.includes(r.action));
  if (!dry && !refused) outcome = install(target, wanted, {});
  const taken = new Set([...Object.keys(loadLock(target).skills), ...chosen.map((i) => i.name)]);
  return {
    rows: outcome.results.map(({ name, action }) => ({ name, action })),
    related: relatedTo(chosen, items, taken),
    guide: dry ? null : outcome.guide,
    commands: collection?.commands || [],
    refused,
  };
}
