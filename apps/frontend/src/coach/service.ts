import { analyseGame, type Engine, type MultiPvEngine } from "./analyse";
import { clampRating, isScoredFor, makeFindability, ratingWindow, rightMoves, sharesFromProbabilities } from "./maia/findability";
import type { MaiaScorer } from "./maia/client";
import { fetchChesscomGames, fetchLichessGames, parseChesscomArchive } from "./importers";
import type { CoachStore } from "./store";
import type { Mistake, Phase, Site } from "./types";

export interface ImportResult {
  added: number;
  /** One entry per site that failed; the other site's games are still kept. */
  errors: string[];
}

export async function importGames(store: CoachStore, fetchImpl: typeof fetch = fetch, onProgress: (msg: string) => void = () => {}, source?: Site): Promise<ImportResult> {
  const settings = await store.getSettings();
  const jobs: [Site, string, typeof fetchLichessGames][] = [
    ["lichess", settings.lichessUsername.trim(), fetchLichessGames],
    ["chesscom", settings.chesscomUsername.trim(), fetchChesscomGames],
  ];
  const result: ImportResult = { added: 0, errors: [] };
  for (const [site, name, fetchGames] of jobs) {
    if (!name || (source && source !== site)) continue;
    const label = site === "lichess" ? "Lichess" : "chess.com";
    onProgress(`Importing ${label} games for ${name}…`);
    try {
      const games = await fetchGames(name, settings.maxGamesPerImport, await store.getCursor(site), fetchImpl);
      result.added += await store.addGames(games);
      if (games.length) await store.setCursor(site, Math.max(...games.map((g) => g.playedAt)));
    } catch (e) {
      // A browser reports a blocked cross-origin request only as "Failed to fetch".
      const why = e instanceof TypeError ? "the request was blocked (chess.com sometimes refuses browser requests; import a downloaded archive file instead)" : e instanceof Error ? e.message : String(e);
      result.errors.push(`${label}: ${why}`);
    }
  }
  return result;
}

/** Fallback for when the site refuses browser requests: a monthly archive saved from the chess.com API. */
export async function importChesscomArchiveText(store: CoachStore, text: string, username: string): Promise<number> {
  const games = parseChesscomArchive(JSON.parse(text), username);
  const added = await store.addGames(games);
  if (games.length) await store.setCursor("chesscom", Math.max(...games.map((g) => g.playedAt), (await store.getCursor("chesscom")) ?? 0));
  return added;
}

export async function analysePending(store: CoachStore, engine: Engine, onProgress: (done: number, total: number) => void = () => {}): Promise<number> {
  const pending = (await store.getGames()).filter((g) => g.analysedAt === null);
  let found = 0;
  for (let i = 0; i < pending.length; i++) {
    onProgress(i, pending.length);
    const mistakes = await analyseGame(pending[i], engine);
    await store.addMistakes(mistakes);
    await store.markAnalysed(pending[i].key, Date.now());
    found += mistakes.length;
  }
  onProgress(pending.length, pending.length);
  return found;
}

export const RIGHT_MOVE_LINES = 8;

/**
 * Ask Maia-3 how findable each unscored (or differently-scored) mistake is for
 * this player. The right answers come from Stockfish once and are kept, so a
 * rating change only reruns Maia-3.
 */
export async function scoreMistakes(
  store: CoachStore,
  playerRating: number,
  maia: MaiaScorer,
  engine: () => MultiPvEngine,
  depth: number,
  onProgress: (done: number, total: number) => void = () => {},
): Promise<number> {
  const todo = (await store.getMistakes()).filter((m) => !isScoredFor(m, playerRating));
  const window = ratingWindow(clampRating(playerRating));
  let stockfish: MultiPvEngine | null = null;
  for (let i = 0; i < todo.length; i++) {
    onProgress(i, todo.length);
    const m = todo[i];
    let right = m.findability?.right;
    if (!right) {
      stockfish ??= engine();
      right = rightMoves(await stockfish.evaluateMulti(m.fen, depth, RIGHT_MOVE_LINES));
    }
    const shares = sharesFromProbabilities(await maia.probabilities(m.fen, window), right);
    await store.addMistakes([{ ...m, findability: makeFindability(playerRating, right, shares) }]);
  }
  onProgress(todo.length, todo.length);
  return todo.length;
}

export interface Cluster {
  label: string;
  mistakes: number;
  blunders: number;
}

export function clusterBy(mistakes: Mistake[], key: (m: Mistake) => string): Cluster[] {
  const map = new Map<string, Cluster>();
  for (const m of mistakes) {
    const label = key(m);
    const c = map.get(label) ?? { label, mistakes: 0, blunders: 0 };
    c.mistakes++;
    if (m.severity === "blunder") c.blunders++;
    map.set(label, c);
  }
  return [...map.values()].sort((a, b) => b.mistakes - a.mistakes);
}

export const PHASES: Phase[] = ["opening", "middlegame", "endgame"];
