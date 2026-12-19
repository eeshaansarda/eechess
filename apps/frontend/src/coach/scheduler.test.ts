import { describe, expect, it } from "vitest";
import { buildQueue, newDrillState, outOfReach, recordAttempt } from "./scheduler";
import type { DrillState, Mistake } from "./types";

const at = (iso: string) => new Date(iso);

describe("learned only when solved again on a later day", () => {
  it("is not learned after two first-try solves on the same day", () => {
    let s = newDrillState("g#1", at("2026-03-01T09:00:00"));
    s = recordAttempt(s, true, at("2026-03-01T09:00:00"));
    s = recordAttempt(s, true, at("2026-03-01T21:00:00"));
    expect(s.learned).toBe(false);
  });

  it("is learned when solved first try on a later day", () => {
    let s = newDrillState("g#1", at("2026-03-01T09:00:00"));
    s = recordAttempt(s, true, at("2026-03-01T09:00:00"));
    s = recordAttempt(s, true, at("2026-03-02T09:00:00"));
    expect(s.learned).toBe(true);
  });

  it("resets progress after a miss, so a solve on a later day alone does not count", () => {
    let s = newDrillState("g#1", at("2026-03-01T09:00:00"));
    s = recordAttempt(s, true, at("2026-03-01T09:00:00"));
    s = recordAttempt(s, false, at("2026-03-02T09:00:00"));
    s = recordAttempt(s, true, at("2026-03-03T09:00:00"));
    expect(s.learned).toBe(false);
    s = recordAttempt(s, true, at("2026-03-04T09:00:00"));
    expect(s.learned).toBe(true);
  });

  it("schedules a failed position sooner than a solved one", () => {
    const now = at("2026-03-01T09:00:00");
    const failed = recordAttempt(newDrillState("a", now), false, now);
    const solved = recordAttempt(newDrillState("b", now), true, now);
    expect(failed.card.due).toBeLessThan(solved.card.due);
  });
});

function mistake(id: string, severity: "mistake" | "blunder", createdAt: number): Mistake {
  return { id, gameKey: "g", ply: 0, fen: "", playerColor: "w", playedSan: "", bestSan: "", line: [], punishSan: null, winChanceDrop: 0.3, severity, opening: "", phase: "opening", createdAt };
}

describe("daily queue", () => {
  const now = at("2026-03-05T09:00:00");

  it("holds at most 10 positions, blunders first", () => {
    const ms = [
      ...Array.from({ length: 8 }, (_, i) => mistake(`m${i}`, "mistake", i)),
      ...Array.from({ length: 8 }, (_, i) => mistake(`b${i}`, "blunder", 100 + i)),
    ];
    const q = buildQueue(ms, new Map(), now);
    expect(q).toHaveLength(10);
    expect(q.slice(0, 8).every((m) => m.severity === "blunder")).toBe(true);
  });

  it("counts attempts already made today against the limit and does not repeat them", () => {
    const ms = Array.from({ length: 12 }, (_, i) => mistake(`m${i}`, "blunder", i));
    const drills = new Map<string, DrillState>();
    for (let i = 0; i < 4; i++) drills.set(`m${i}`, recordAttempt(newDrillState(`m${i}`, now), true, now));
    const q = buildQueue(ms, drills, now);
    expect(q).toHaveLength(6);
    expect(q.some((m) => drills.has(m.id))).toBe(false);
  });

  it("leaves out positions not yet due", () => {
    const earlier = at("2026-03-04T09:00:00");
    const drills = new Map([["m0", recordAttempt(newDrillState("m0", earlier), true, earlier)]]);
    drills.get("m0")!.card.due = at("2026-03-20T09:00:00").getTime();
    expect(buildQueue([mistake("m0", "blunder", 0)], drills, now)).toHaveLength(0);
  });
});

describe("daily queue with Maia-3 findability, for a player rated 1400", () => {
  const now = at("2026-03-05T09:00:00");
  const RATING = 1400;
  // shares[3] is the share at the player's own rating; find rating decides the group.
  const scored = (id: string, severity: "mistake" | "blunder", findRating: number | null, shareAtOwn: number): Mistake => ({
    ...mistake(id, severity, 0),
    findability: { centre: 1400, right: [], shares: [0, 0, 0, shareAtOwn, 0, 0, 0, 0, 0], findRating },
  });

  it("queues within-reach positions first, blunders then the most findable, then at most 2 stretch, and never out of reach", () => {
    const ms = [
      scored("out", "blunder", null, 0.01),
      scored("stretch1", "blunder", 1800, 0.2),
      scored("stretch2", "blunder", 1750, 0.2),
      scored("stretch3", "blunder", 1700, 0.2),
      scored("reachMistake", "mistake", 1300, 0.9),
      scored("reachHard", "blunder", 1600, 0.3),
      scored("reachEasy", "blunder", 1350, 0.7),
    ];
    expect(buildQueue(ms, new Map(), now, 10, RATING).map((m) => m.id)).toEqual(["reachEasy", "reachHard", "reachMistake", "stretch1", "stretch2"]);
  });

  it("lists out-of-reach positions as ideas, biggest loss first", () => {
    const a = { ...scored("a", "mistake", null, 0), winChanceDrop: 0.25 };
    const b = { ...scored("b", "blunder", 2300, 0), winChanceDrop: 0.6 };
    expect(outOfReach([scored("c", "blunder", 1500, 0.5), a, b], RATING).map((m) => m.id)).toEqual(["b", "a"]);
  });

  it("counts a stretch attempt made today against the 2 stretch drills, not against the 10", () => {
    const ms = [scored("s1", "blunder", 1800, 0.2), scored("s2", "blunder", 1800, 0.2), scored("s3", "blunder", 1800, 0.2), scored("r1", "blunder", 1300, 0.5)];
    const drills = new Map([["s1", recordAttempt(newDrillState("s1", now), true, now)]]);
    expect(buildQueue(ms, drills, now, 10, RATING).map((m) => m.id)).toEqual(["r1", "s2"]);
  });

  it("treats positions scored for another rating window as within reach until rescored", () => {
    const stale = { ...scored("x", "blunder", 2500, 0.01), findability: { centre: 1000, right: [], shares: [], findRating: 2500 } };
    expect(buildQueue([stale], new Map(), now, 10, RATING)).toHaveLength(1);
  });
});
