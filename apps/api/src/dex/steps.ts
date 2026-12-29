import type { DexStep } from '@orbit/shared';

/** The list of steps the owner sees. Ticks follow what really happened: the owner's yes is ticked only by the owner. */
type Steps = DexStep[];
const own = (s: DexStep) => s.k !== 'ok';
const ASKS = /\b(ask|confirm|approv\w*|permission|your (ok|okay|yes|go-ahead))\b|पूछ|पुष्टि|अनुमति|मंज़ूरी|ಕೇಳ|ಅನುಮತಿ|ಒಪ್ಪಿಗೆ|ದೃಢೀಕರ/i;

/** Dex's own list. A yes that was already given or asked for stays where it was. */
export function newSteps(list: { t: string; s: 'todo' | 'doing' | 'done' }[], old: Steps | null): Steps {
  const next: Steps = list.filter((x) => !ASKS.test(x.t)).map((x) => ({ t: x.t, s: x.s === 'done' ? 2 : x.s === 'doing' ? 1 : 0 }));
  (old ?? []).forEach((s, i) => { if (!own(s) && s.s) next.splice(Math.min(i, next.length), 0, s); });
  return next;
}
/** Dex is on step `n` of its own list now. */
export function onStep(steps: Steps, n: number): Steps {
  let i = 0;
  return steps.map((s) => { if (!own(s)) return s; i++; return { ...s, s: i < n ? 2 : i === n ? 1 : 0 }; });
}
/** Everything is ready and waits for the owner: what came before is done, and the last press is not. */
export function asked(steps: Steps): Steps {
  if (!steps.length) return steps;
  const kept = steps.filter((s) => own(s) || s.s === 2);
  const doing = kept.findIndex((s) => own(s) && s.s === 1);
  const last = kept.map(own).lastIndexOf(true);
  // The send itself is the last step, so the yes goes before it.
  const at = doing < 0 ? kept.map((s) => s.s === 2).lastIndexOf(true) + 1 : doing === last ? doing : doing + 1;
  return [...kept.slice(0, at).map((s) => ({ ...s, s: 2 as const })), { t: '', s: 1, k: 'ok' }, ...kept.slice(at).map((s) => ({ ...s, s: 0 as const }))];
}
/** The owner answered: a yes is ticked and the next step starts; anything else goes back to the step before. */
export function answered(steps: Steps, yes: boolean): Steps {
  const at = steps.findIndex((s) => !own(s) && s.s === 1);
  if (at < 0) return steps;
  if (yes) return steps.map((s, i) => (i === at ? { ...s, s: 2 } : i === at + 1 ? { ...s, s: 1 } : s));
  return steps.filter((_, i) => i !== at).map((s, i) => (i === at - 1 ? { ...s, s: 1 } : s));
}
export const finishedSteps = (steps: Steps, worked: boolean): Steps => steps.filter((s) => own(s) || s.s === 2).map((s) => (worked ? { ...s, s: 2 } : s));
