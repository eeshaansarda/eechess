import { createEmptyCard, fsrs, Rating, State, type Card } from "ts-fsrs";
import { groupOf, isScoredFor, shareAtOwnRating } from "./maia/findability";
import type { DrillState, Mistake, SerializedCard } from "./types";

const scheduler = fsrs();

export const DAILY_LIMIT = 10;
/** Stretch drills are added on top of the daily limit, a few at a time. */
export const DAILY_STRETCH = 2;

export function serializeCard(c: Card): SerializedCard {
  return {
    due: c.due.getTime(),
    stability: c.stability,
    difficulty: c.difficulty,
    scheduled_days: c.scheduled_days,
    learning_steps: c.learning_steps,
    reps: c.reps,
    lapses: c.lapses,
    state: c.state,
    last_review: c.last_review ? c.last_review.getTime() : null,
  };
}

export function deserializeCard(s: SerializedCard): Card {
  return { ...s, due: new Date(s.due), last_review: s.last_review === null ? undefined : new Date(s.last_review), state: s.state as State };
}

export function localDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function newDrillState(mistakeId: string, now: Date): DrillState {
  return {
    mistakeId,
    card: serializeCard(createEmptyCard(now)),
    pendingSolvedDay: null,
    learned: false,
    attemptDays: [],
  };
}

/**
 * Record one drill attempt. `solvedFirstTry` means the first move the player
 * tried was the engine's better move. A position becomes `learned` only when
 * that happens on a local calendar day later than an earlier first-try solve;
 * solving it twice in one sitting proves recall of the screen, not of the idea.
 */
export function recordAttempt(state: DrillState, solvedFirstTry: boolean, now: Date): DrillState {
  const day = localDay(now);
  const next = scheduler.next(deserializeCard(state.card), now, solvedFirstTry ? Rating.Good : Rating.Again);
  const attemptDays = state.attemptDays.includes(day) ? state.attemptDays : [...state.attemptDays, day];
  const card = serializeCard(next.card);

  if (!solvedFirstTry) {
    return { ...state, card, attemptDays, pendingSolvedDay: null, learned: false };
  }
  if (state.pendingSolvedDay === null) {
    return { ...state, card, attemptDays, pendingSolvedDay: day };
  }
  if (day > state.pendingSolvedDay) {
    return { ...state, card, attemptDays, learned: true };
  }
  return { ...state, card, attemptDays };
}

/**
 * Today's queue. Within-reach positions that are due and not yet attempted
 * today come first: blunders before mistakes, then the ones most players at
 * your rating find, then the longest overdue; attempts already made today count
 * against the limit. Up to DAILY_STRETCH stretch positions follow. Out-of-reach
 * positions are never queued (see `outOfReach`). Without a rating or Maia-3
 * scores every position counts as within reach and the order is blunders first,
 * then longest overdue.
 */
export function buildQueue(mistakes: Mistake[], drills: Map<string, DrillState>, now: Date, limit = DAILY_LIMIT, playerRating: number | null = null): Mistake[] {
  const day = localDay(now);
  const byId = new Map(mistakes.map((m) => [m.id, m]));
  let reachDone = 0;
  let stretchDone = 0;
  for (const d of drills.values()) {
    if (!d.attemptDays.includes(day)) continue;
    const m = byId.get(d.mistakeId);
    if (m && groupOf(m, playerRating) === "stretch") stretchDone++;
    else reachDone++;
  }

  const dueAt = (m: Mistake) => drills.get(m.id)?.card.due ?? m.createdAt;
  const share = (m: Mistake) => (m.findability && isScoredFor(m, playerRating) ? shareAtOwnRating(m.findability) : 0);
  const candidates = mistakes.filter((m) => {
    const d = drills.get(m.id);
    return !d || (!d.attemptDays.includes(day) && d.card.due <= now.getTime());
  });
  const ordered = (group: "reach" | "stretch") =>
    candidates
      .filter((m) => groupOf(m, playerRating) === group)
      .sort((a, b) => {
        if (a.severity !== b.severity) return a.severity === "blunder" ? -1 : 1;
        if (share(a) !== share(b)) return share(b) - share(a);
        return dueAt(a) - dueAt(b);
      });
  return [...ordered("reach").slice(0, Math.max(0, limit - reachDone)), ...ordered("stretch").slice(0, Math.max(0, DAILY_STRETCH - stretchDone))];
}

/** Positions Maia-3 says most players at your rating would not find: shown as ideas, never drilled, most severe first. */
export function outOfReach(mistakes: Mistake[], playerRating: number | null): Mistake[] {
  return mistakes.filter((m) => groupOf(m, playerRating) === "out").sort((a, b) => b.winChanceDrop - a.winChanceDrop);
}
