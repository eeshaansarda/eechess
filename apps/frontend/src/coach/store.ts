import type { CoachGame, CoachSettings, CoachSnapshot, DrillState, Mistake, Site } from "./types";

/**
 * Everything the Coach persists goes through this interface. The browser
 * implementation is IndexedDB; a server-backed store can implement the same
 * interface later without touching the UI, importers or analysis.
 */
export interface CoachStore {
  getSettings(): Promise<CoachSettings>;
  saveSettings(s: CoachSettings): Promise<void>;
  /** Inserts games not already held (by `key`); returns how many were new. */
  addGames(games: CoachGame[]): Promise<number>;
  getGames(): Promise<CoachGame[]>;
  markAnalysed(gameKey: string, at: number): Promise<void>;
  addMistakes(m: Mistake[]): Promise<void>;
  getMistakes(): Promise<Mistake[]>;
  getDrills(): Promise<DrillState[]>;
  putDrill(d: DrillState): Promise<void>;
  getCursor(site: Site): Promise<number | undefined>;
  setCursor(site: Site, playedAt: number): Promise<void>;
  exportAll(): Promise<CoachSnapshot>;
  /** Replaces nothing: merges by key, keeping the more advanced drill state. */
  importAll(s: CoachSnapshot): Promise<void>;
}

export const DEFAULT_SETTINGS: CoachSettings = { lichessUsername: "", chesscomUsername: "", maxGamesPerImport: 50, playerRating: null, useMaia: true };

export function parseSnapshot(text: string): CoachSnapshot {
  const s = JSON.parse(text);
  if (s?.format !== "eechess-coach" || s.version !== 1) throw new Error("This file is not an eechess coach export.");
  for (const k of ["games", "mistakes", "drills"]) if (!Array.isArray(s[k])) throw new Error(`Export is missing "${k}".`);
  return s as CoachSnapshot;
}

/** Of two states for one position, the one with more recorded review history wins. */
export function mergeDrill(a: DrillState, b: DrillState): DrillState {
  if (a.learned !== b.learned) return a.learned ? a : b;
  return a.card.reps >= b.card.reps ? a : b;
}
