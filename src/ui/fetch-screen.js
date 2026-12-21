/** `voidspell fetch` in a terminal: the fetch screens on their own. */
import { cancelDownloads, parseSource, prepareSource } from '../fetch.js';
import { openSource } from '../fetching.js';
import { readAs } from '../link.js';
import { ask, clean, fail } from '../util.js';
import { fetchDriver, fetchStart, linkStart, reduceFetch, renderFetch } from './fetch.js';
import { runScreen } from './screen.js';
import { terminalTheme } from './theme.js';

const say = (text = '') => process.stdout.write(`${text}\n`);

export async function fetchScreen(args, flags) {
  if (flags.here && (flags.void || flags.builtin)) fail('Choose either --here or --void.');
  if (flags.here && flags.both) fail('Choose either --here or --both.');
  const input = args.join(' ') || await ask('Paste a link, owner/repo or "npx skills add" command: ');
  // A source that cannot be read is said plainly, without opening a screen.
  const parsed = parseSource(input);
  // A link that was rewritten, names a file, or may hide a branch name with "/" is checked with the person first.
  let first = fetchStart(input);
  const rewritten = readAs(input);
  const ambiguous = parsed.type === 'git' && parsed.split?.segments.length > 1 && !flags.ref;
  if (!flags.yes && parsed.type === 'git' && (rewritten || parsed.viaFile || ambiguous)) {
    say('Checking the link …');
    const prepared = prepareSource(parsed, flags);
    first = linkStart(input, prepared.source, { commit: prepared.commit, checked: prepared.checked, rewritten: rewritten?.to });
  }
  const driver = fetchDriver((link, chosen) => openSource(link, {
    ...flags, ...(chosen?.ref ? { ref: chosen.ref } : {}), ...(chosen?.path !== undefined ? { path: chosen.path } : {}),
  }));
  const colors = terminalTheme();
  let end;
  try {
    end = await runScreen({
      state: { page: first, effect: first.effect ? true : null },
      reduce(state, key, text) {
        if (key?.ctrl && key.name === 'c') return { ...state, done: true };
        const page = reduceFetch(state.page, key, text);
        return { page, effect: page.effect, done: page.closed };
      },
      async perform(state) {
        const page = await driver.perform(state.page);
        return { page, effect: null };
      },
      render: (state, size) => renderFetch(state.page, size, colors),
      cancel: cancelDownloads,
    });
  } finally {
    driver.close();
  }
  // The screen is gone once it closes, so say what happened.
  const { page } = end;
  if (page.step === 'error') {
    say(clean(page.message).replace(/ {2,}/g, '\n  '));
    return 1;
  }
  const saved = page.saved.filter((s) => s.status !== 'edited' && s.status !== 'conflict').map((s) => s.name);
  if (!saved.length) {
    say('Nothing was saved.');
    return 0;
  }
  const where = page.savedTo === 'project' ? 'this project' : flags.builtin ? 'the built-in library' : 'your library';
  const already = page.saved.every((s) => s.status === 'already');
  say(`${already ? `Already in ${where}` : `Saved to ${where}`}: ${saved.join(', ')}`);
  if (page.added) say('Also added to this project.');
  else if (page.savedTo === 'library' && !flags.builtin) say(`Use in a project: voidspell add ${saved.join(' ')}`);
  return 0;
}
