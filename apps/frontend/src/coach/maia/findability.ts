import { winChance } from "../judge";
import type { CoachGame, CoachSettings, Findability, Group, Mistake } from "../types";

/** Maia-3 was trained on ratings from 600 to 2600; the 9-rating window spans -300 to +500 around the player. */
export const MIN_CENTRE = 900;
export const MAX_CENTRE = 2100;
export const WINDOW_BELOW = 300;
export const WINDOW_STEPS = 9;
export const REACH_MARGIN = 200;
export const STRETCH_MARGIN = 500;
/** A move is a right answer when its win chance is within this of the best move's (both on the -1..1 scale). */
export const RIGHT_MOVE_TOLERANCE = 0.1;
/** chess.com ratings run roughly 200 to 400 below Lichess ratings at club level. */
export const CHESSCOM_TO_LICHESS = 300;

export const clampRating = (r: number) => Math.min(MAX_CENTRE, Math.max(MIN_CENTRE, Math.round(r / 100) * 100));

/** The 9 ratings Maia-3 is asked about for a player: their rating minus 300 up to plus 500. */
export function ratingWindow(playerRating: number): number[] {
  const centre = clampRating(playerRating);
  return Array.from({ length: WINDOW_STEPS }, (_, i) => centre - WINDOW_BELOW + i * 100);
}

/** Moves whose win chance is within the tolerance of the best, from a MultiPV list of centipawn scores. */
export function rightMoves(lines: { uci: string; cp: number }[]): string[] {
  if (!lines.length) return [];
  const best = Math.max(...lines.map((l) => winChance(l.cp)));
  return lines.filter((l) => best - winChance(l.cp) <= RIGHT_MOVE_TOLERANCE).map((l) => l.uci);
}

/** Share of players at each rating who play a right move, given Maia's move probabilities at each rating. */
export function sharesFromProbabilities(perRating: Record<string, number>[], right: string[]): number[] {
  return perRating.map((p) => right.reduce((sum, m) => sum + (p[m] ?? 0), 0));
}

/** First rating, interpolated between grid points, where the share reaches one half; null if it never does in the window. */
export function findRating(ratings: number[], shares: number[]): number | null {
  if (shares[0] >= 0.5) return ratings[0];
  for (let i = 1; i < shares.length; i++) {
    if (shares[i] >= 0.5) {
      const f = (0.5 - shares[i - 1]) / (shares[i] - shares[i - 1]);
      return Math.round(ratings[i - 1] + f * (ratings[i] - ratings[i - 1]));
    }
  }
  return null;
}

export function makeFindability(playerRating: number, right: string[], shares: number[]): Findability {
  const ratings = ratingWindow(playerRating);
  return { centre: clampRating(playerRating), right, shares, findRating: findRating(ratings, shares) };
}

export function classify(f: Findability, playerRating: number): Group {
  if (f.findRating === null) return "out";
  const r = clampRating(playerRating);
  if (f.findRating <= r + REACH_MARGIN) return "reach";
  if (f.findRating <= r + STRETCH_MARGIN) return "stretch";
  return "out";
}

/** A mistake scored for a different rating window than the player's current one cannot be classified until it is rescored. */
export function isScoredFor(m: Mistake, playerRating: number | null): boolean {
  return playerRating !== null && m.findability?.centre === clampRating(playerRating);
}

/** Unscored mistakes stay drillable: without Maia-3 the queue behaves as before. */
export function groupOf(m: Mistake, playerRating: number | null): Group {
  return playerRating !== null && m.findability && isScoredFor(m, playerRating) ? classify(m.findability, playerRating) : "reach";
}

/** Share of players at the player's own rating who play a right move, read from the window's centre point. */
export function shareAtOwnRating(f: Findability): number {
  return f.shares[WINDOW_BELOW / 100];
}

/**
 * The player's rating: the Coach setting if set, else the latest imported
 * game's rating on Lichess, else the latest chess.com rating raised to Lichess's scale.
 */
export function resolvePlayerRating(settings: CoachSettings, games: CoachGame[]): number | null {
  if (settings.playerRating !== null && settings.playerRating > 0) return settings.playerRating;
  const rated = (g: CoachGame) => (g.playerColor === "w" ? g.whiteRating : g.blackRating);
  const latest = (site: CoachGame["site"]) => games.filter((g) => g.site === site && rated(g) !== null).sort((a, b) => b.playedAt - a.playedAt)[0];
  const lichess = latest("lichess");
  if (lichess) return rated(lichess)!;
  const chesscom = latest("chesscom");
  return chesscom ? rated(chesscom)! + CHESSCOM_TO_LICHESS : null;
}
