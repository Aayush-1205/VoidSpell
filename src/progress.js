/**
 * What a long job is doing right now, so that a screen can show it.
 * Each step is { doing, done, from, to }. Nothing is recorded unless a screen is listening,
 * and every step stands for real work: there are no timed or made-up stages.
 */
let log = null;

/** Records into `steps` from now on (null stops). */
export function track(steps) {
  log = steps;
  if (log) log.length = 0;
}

/** Ends the current step, if any. `done` replaces the text it ends with. */
export function finish(done) {
  const step = log?.at(-1);
  if (!step || step.to) return;
  step.to = Date.now();
  if (done) step.done = done;
}

export function begin(doing, done = doing) {
  finish();
  log?.push({ doing, done, from: Date.now(), to: 0 });
}

/** New words for the step under way, such as a count that moves. */
export function retitle(doing) {
  const step = log?.at(-1);
  if (step && !step.to) step.doing = doing;
}

/** Lets the screen redraw between two pieces of work that would otherwise hold the process. */
export const breathe = () => new Promise((resolve) => { setTimeout(resolve, 0); });
