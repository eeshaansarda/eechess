import { describe, expect, it } from "vitest";
import { classify, clampRating, findRating, makeFindability, rightMoves, ratingWindow, resolvePlayerRating, sharesFromProbabilities } from "./findability";
import { DEFAULT_SETTINGS } from "../store";
import type { CoachGame } from "../types";

describe("rating window", () => {
  it("runs from the player's rating minus 300 to plus 500 in nine steps", () => {
    expect(ratingWindow(1383)).toEqual([1100, 1200, 1300, 1400, 1500, 1600, 1700, 1800, 1900]);
  });

  it("stays inside Maia-3's 600 to 2600 range for very low and very high ratings", () => {
    expect(ratingWindow(400)[0]).toBe(600);
    expect(ratingWindow(2500)[8]).toBe(2600);
    expect(clampRating(2500)).toBe(2100);
  });
});

describe("right answers", () => {
  it("keeps moves whose win chance is within 0.1 of the best, from engine scores", () => {
    // Win chance at +300 cp is 0.80, at +250 0.72, at +100 0.35.
    expect(rightMoves([{ uci: "a", cp: 300 }, { uci: "b", cp: 250 }, { uci: "c", cp: 100 }])).toEqual(["a", "b"]);
  });

  it("sums the probabilities of the right moves at each rating", () => {
    expect(sharesFromProbabilities([{ a: 0.2, b: 0.1, c: 0.7 }, { a: 0.5, b: 0.3, c: 0.2 }], ["a", "b"])).toEqual([expect.closeTo(0.3), expect.closeTo(0.8)]);
  });
});

describe("find rating", () => {
  const ratings = ratingWindow(1400);
  it("interpolates where the share first reaches one half", () => {
    expect(findRating(ratings, [0.1, 0.2, 0.3, 0.4, 0.45, 0.55, 0.6, 0.7, 0.8])).toBe(1550);
  });
  it("is the window's first rating when already half or more there, and null when never", () => {
    expect(findRating(ratings, [0.5, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6])).toBe(1100);
    expect(findRating(ratings, [0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.4])).toBeNull();
  });
});

describe("groups", () => {
  const at = (rating: number, find: number | null) => classify({ centre: 1400, right: [], shares: [], findRating: find }, rating);
  it("puts a find rating up to the player's plus 200 within reach, up to plus 500 in stretch, above that out of reach", () => {
    expect(at(1400, 1600)).toBe("reach");
    expect(at(1400, 1601)).toBe("stretch");
    expect(at(1400, 1900)).toBe("stretch");
    expect(at(1400, 1901)).toBe("out");
  });
  it("puts a position no rating in the window finds out of reach", () => {
    expect(at(1400, null)).toBe("out");
  });
  it("builds a findability from shares for the clamped centre", () => {
    expect(makeFindability(1383, ["e2e4"], [0.1, 0.2, 0.3, 0.4, 0.45, 0.55, 0.6, 0.7, 0.8])).toMatchObject({ centre: 1400, findRating: 1550 });
  });
});

describe("player rating", () => {
  const game = (site: CoachGame["site"], playedAt: number, white: number | null, black: number | null, playerColor: "w" | "b" = "w"): CoachGame => ({ key: `${site}:${playedAt}`, site, id: "", url: "", white: "", black: "", whiteRating: white, blackRating: black, playerColor, result: "win", playedAt, opening: "", moves: [], analysedAt: null });
  it("prefers the setting, then the latest Lichess game's rating for the player's side", () => {
    const games = [game("lichess", 1, 1500, 1000), game("lichess", 2, 1000, 1612, "b"), game("chesscom", 3, 1200, 1200)];
    expect(resolvePlayerRating({ ...DEFAULT_SETTINGS, playerRating: 1700 }, games)).toBe(1700);
    expect(resolvePlayerRating(DEFAULT_SETTINGS, games)).toBe(1612);
  });
  it("raises a chess.com-only rating by 300 and has none without rated games", () => {
    expect(resolvePlayerRating(DEFAULT_SETTINGS, [game("chesscom", 1, 1100, 1300)])).toBe(1400);
    expect(resolvePlayerRating(DEFAULT_SETTINGS, [])).toBeNull();
  });
});
