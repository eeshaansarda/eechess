export type Site = "lichess" | "chesscom";
export type Color = "w" | "b";
export type Phase = "opening" | "middlegame" | "endgame";
export type Severity = "mistake" | "blunder";

export interface CoachSettings {
  lichessUsername: string;
  chesscomUsername: string;
  /** Upper bound on games fetched per site per import, so the first analysis stays minutes, not hours. */
  maxGamesPerImport: number;
}

export interface CoachGame {
  /** `${site}:${id}`; the dedup key. */
  key: string;
  site: Site;
  id: string;
  url: string;
  white: string;
  black: string;
  whiteRating: number | null;
  blackRating: number | null;
  playerColor: Color;
  result: "win" | "loss" | "draw";
  /** Epoch ms. */
  playedAt: number;
  opening: string;
  /** Moves in SAN from the standard starting position. */
  moves: string[];
  analysedAt: number | null;
}

export interface Mistake {
  /** `${gameKey}#${ply}`; ply is 0-based index into the game's moves. */
  id: string;
  gameKey: string;
  ply: number;
  fen: string;
  playerColor: Color;
  playedSan: string;
  bestSan: string;
  /** Engine's line from the position, starting with bestSan. */
  line: string[];
  /** Opponent's best reply to the played move, shown on a wrong answer. */
  punishSan: string | null;
  winChanceDrop: number;
  severity: Severity;
  opening: string;
  phase: Phase;
  createdAt: number;
}

export interface DrillState {
  mistakeId: string;
  /** Serialized ts-fsrs Card (dates as epoch ms). */
  card: SerializedCard;
  /** Local calendar day (YYYY-MM-DD) of the first-try solve that has not yet been confirmed on a later day. */
  pendingSolvedDay: string | null;
  learned: boolean;
  /** Local calendar days on which this position was attempted. */
  attemptDays: string[];
}

export interface SerializedCard {
  due: number;
  stability: number;
  difficulty: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: number;
  last_review: number | null;
}

export interface CoachSnapshot {
  format: "eechess-coach";
  version: 1;
  exportedAt: number;
  settings: CoachSettings;
  games: CoachGame[];
  mistakes: Mistake[];
  drills: DrillState[];
  /** Per-site import cursors. */
  cursors: Partial<Record<Site, number>>;
}
