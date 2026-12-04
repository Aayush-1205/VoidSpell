/** The changes the palette's "Add to" menu asks for. Each returns the line to show. */
import { addCategory, findCategory, library, requireItem } from './catalog.js';
import { updateItem } from './library.js';
import { addToPreset, createPreset, deletePreset, dropFromPreset } from './presets.js';
import { fail } from './util.js';

// Built-in items are changed through the vault, so no flags are passed on.
function change(names, changes) {
  for (const name of names) updateItem(requireItem(library().items, name), changes, {});
}

const ACTIONS = {
  favorite({ on }, names, what) {
    change(names, { favorite: on });
    return on ? `Added ${what} to Favorites.` : `Removed ${what} from Favorites.`;
  },
  category({ category }, names, what) {
    const found = findCategory(library().categories, category);
    change(names, { category: found.id });
    return `Moved ${what} to ${found.title}.`;
  },
  newCategory({ title }, names, what) {
    const id = addCategory('vault', title);
    change(names, { category: id });
    return `Created category ${title} and moved ${what} into it.`;
  },
  collect({ collection }, names, what) {
    const { copied } = addToPreset(collection, names);
    return `Added ${what} to ${collection}.${copied ? ' Saved as your copy.' : ''}`;
  },
  drop({ collection }, names, what) {
    const { empties, copied } = dropFromPreset(collection, names);
    if (empties) fail(`That would empty ${collection}.`);
    return `Removed ${what} from ${collection}.${copied ? ' Saved as your copy.' : ''}`;
  },
  create({ collection }, names, what) {
    createPreset(collection, names);
    return `Created ${collection} with ${what}.`;
  },
  delete({ collection }) {
    const { restored } = deletePreset(collection);
    return `Deleted ${collection}.${restored ? ' The built-in one is back.' : ''}`;
  },
};

export function organize(effect) {
  const names = effect.names || [];
  const what = names.length === 1 ? names[0] : `${names.length} items`;
  return ACTIONS[effect.type](effect, names, what);
}
