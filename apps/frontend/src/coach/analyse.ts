import { Chess } from "chess.js";
import { classifyDrop, gamePhase, MATE_CP, uciToSan, winChance } from "./judge";
import type { CoachGame, Mistake } from "./types";

export interface EngineEval {
  /** Centipawns from the side to move's point of view; mates are ±MATE_CP. */
  cp: number;
  bestUci: string | null;
  pvUci: string[];
}

export interface Engine {
  evaluate(fen: string, depth: number): Promise<EngineEval>;
}

/** Optional: an engine that can also list its best few moves with scores. */
export interface MultiPvEngine extends Engine {
  evaluateMulti(fen: string, depth: number, lines: number): Promise<{ uci: string; cp: number }[]>;
}

export const ANALYSIS_DEPTH = 12;

/** Evaluate every position once; each player move is judged from the evals either side of it. */
export async function analyseGame(game: CoachGame, engine: Engine, depth = ANALYSIS_DEPTH, now = Date.now()): Promise<Mistake[]> {
  const chess = new Chess();
  const fens = [chess.fen()];
  const evals: EngineEval[] = [];
  for (const san of game.moves) {
    chess.move(san);
    fens.push(chess.fen());
  }
  const playerPlies: number[] = [];
  const needed = new Set<number>();
  for (let ply = 0; ply < game.moves.length; ply++) {
    const mover = ply % 2 === 0 ? "w" : "b";
    if (mover === game.playerColor) {
      playerPlies.push(ply);
      needed.add(ply);
      needed.add(ply + 1);
    }
  }
  for (let i = 0; i <= game.moves.length; i++) {
    if (!needed.has(i)) continue;
    const c = new Chess(fens[i]);
    if (c.isCheckmate()) evals[i] = { cp: -MATE_CP, bestUci: null, pvUci: [] };
    else if (c.isGameOver()) evals[i] = { cp: 0, bestUci: null, pvUci: [] };
    else evals[i] = await engine.evaluate(fens[i], depth);
  }

  const out: Mistake[] = [];
  for (const ply of playerPlies) {
    const before = evals[ply];
    const after = evals[ply + 1];
    if (!before?.bestUci) continue;
    const drop = winChance(before.cp) - winChance(-after.cp);
    const severity = classifyDrop(drop);
    if (!severity) continue;
    const fen = fens[ply];
    const line = uciToSan(fen, before.pvUci.length ? before.pvUci : [before.bestUci]);
    const bestSan = line[0];
    if (!bestSan || bestSan === game.moves[ply]) continue;
    out.push({
      id: `${game.key}#${ply}`,
      gameKey: game.key,
      ply,
      fen,
      playerColor: game.playerColor,
      playedSan: game.moves[ply],
      bestSan,
      line,
      punishSan: after.bestUci ? uciToSan(fens[ply + 1], [after.bestUci])[0] ?? null : null,
      winChanceDrop: drop,
      severity,
      opening: game.opening,
      phase: gamePhase(fen, ply),
      createdAt: now,
    });
  }
  return out;
}
