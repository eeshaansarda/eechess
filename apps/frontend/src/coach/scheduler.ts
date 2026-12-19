import { createEmptyCard, fsrs, Rating, State, type Card } from "ts-fsrs";
import type { DrillState, Mistake, SerializedCard } from "./types";

const scheduler = fsrs();

export const DAILY_LIMIT = 10;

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
 * Today's queue: positions that are due and have not been attempted today,
 * blunders before mistakes, then the longest overdue first, capped so that
 * attempts already made today count against the limit.
 */
export function buildQueue(mistakes: Mistake[], drills: Map<string, DrillState>, now: Date, limit = DAILY_LIMIT): Mistake[] {
  const day = localDay(now);
  let doneToday = 0;
  for (const d of drills.values()) if (d.attemptDays.includes(day)) doneToday++;
  const room = Math.max(0, limit - doneToday);

  const candidates = mistakes.filter((m) => {
    const d = drills.get(m.id);
    if (!d) return true;
    return !d.attemptDays.includes(day) && d.card.due <= now.getTime();
  });
  const dueAt = (m: Mistake) => drills.get(m.id)?.card.due ?? m.createdAt;
  candidates.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === "blunder" ? -1 : 1;
    return dueAt(a) - dueAt(b);
  });
  return candidates.slice(0, room);
}
