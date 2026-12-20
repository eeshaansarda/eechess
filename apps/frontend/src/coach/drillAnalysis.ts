import { Chess, type Move } from "chess.js";
import { WorkerEngine, type SearchScore } from "./engine";
import { MISTAKE_DROP, winChance } from "./judge";
import { RIGHT_MOVE_TOLERANCE } from "./maia/findability";

export type Grade = "sound" | "imprecise" | "mistake";
export interface Comparison {
  grade: Grade;
  attempted: Move[];
  best: Move[];
  drop: number | null;
  mate: boolean;
  attemptMate: number | null;
  bestMate: number | null;
}

const DEPTHS = [12, 16];
const BUDGET_MS = 15000;
const cache = new Map<string, Comparison>();
const CACHE_LIMIT = 100;

function replay(fen: string, pv: string[]): Move[] | null {
  const chess = new Chess(fen);
  const moves: Move[] = [];
  try {
    for (const uci of pv) moves.push(chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }));
  } catch {
    return null;
  }
  return moves.length ? moves : null;
}

function compare(best: SearchScore, attempted: SearchScore): { grade: Grade; drop: number | null; close: boolean; mate: boolean } | null {
  if (best.bound || attempted.bound || best.depth !== attempted.depth || best.fen !== attempted.fen) return null;
  const a = best.score;
  const b = attempted.score;
  if (a.kind === "mate" || b.kind === "mate") {
    if ((a.kind === "mate" && a.value === 0) || (b.kind === "mate" && b.value === 0)) return null;
    if (a.kind === "mate" && a.value > 0) return { grade: b.kind === "mate" && b.value > 0 ? "sound" : "mistake", drop: null, close: false, mate: true };
    if (b.kind === "mate" && b.value < 0 && !(a.kind === "mate" && a.value < 0)) return { grade: "mistake", drop: null, close: false, mate: true };
    if (a.kind === "mate" && a.value < 0 && b.kind === "mate" && b.value < 0) return { grade: "sound", drop: null, close: false, mate: true };
    return null;
  }
  const drop = winChance(a.value) - winChance(b.value);
  if (drop < -0.01) return null;
  const grade = drop <= RIGHT_MOVE_TOLERANCE ? "sound" : drop < MISTAKE_DROP ? "imprecise" : "mistake";
  return { grade, drop: Math.max(0, drop), close: Math.abs(drop - RIGHT_MOVE_TOLERANCE) < 0.02 || Math.abs(drop - MISTAKE_DROP) < 0.02, mate: false };
}

export async function assessMove(fen: string, uci: string, createEngine = () => new WorkerEngine(), signal?: AbortSignal): Promise<Comparison | null> {
  if (signal?.aborted) return null;
  const key = JSON.stringify(["stockfish-19-lite-single", fen, uci, DEPTHS, BUDGET_MS]);
  const cached = cache.get(key);
  if (cached) return cached;
  try {
    const chess = new Chess(fen);
    const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    if (`${move.from}${move.to}${move.promotion ?? ""}` !== uci) return null;
  } catch {
    return null;
  }
  let engine: WorkerEngine | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const abort = () => engine?.terminate();
  try {
    engine = createEngine();
    const active = engine;
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) return null;
    const result = await Promise.race([
      (async () => {
        let prior: Grade | null = null;
        let confirmSameMove = false;
        let mateConflict = false;
        for (const depth of DEPTHS) {
          const best = await active.search(fen, depth);
          const attempt = await active.search(fen, depth, uci);
          if (!best || !attempt) continue;
          const bestLine = replay(fen, best.pv);
          const attemptedLine = replay(fen, attempt.pv);
          if (!bestLine || !attemptedLine || attemptedLine[0].lan !== uci || best.bound || attempt.bound || best.fen !== fen || attempt.fen !== fen || best.depth !== depth || attempt.depth !== depth || attempt.move !== uci || best.move !== null) continue;
          const afterMove = new Chess(fen);
          afterMove.move(attemptedLine[0].san);
          if (attemptedLine.length < 2 && !afterMove.isGameOver()) continue;
          if (best.pv[0] === uci) {
            // Both searches chose the same move; score drift cannot rank it below itself.
            const bothCp = best.score.kind === "cp" && attempt.score.kind === "cp";
            const sameMate = best.score.kind === "mate" && attempt.score.kind === "mate" && Math.sign(best.score.value) === Math.sign(attempt.score.value) && best.score.value !== 0 && attempt.score.value !== 0;
            if (!bothCp && !sameMate) { confirmSameMove = true; mateConflict = true; continue; }
            if (bothCp && mateConflict) continue;
            if (bothCp && Math.abs(winChance(best.score.value) - winChance(attempt.score.value)) > 0.01 && !confirmSameMove) { confirmSameMove = true; continue; }
            return { grade: "sound" as const, attempted: attemptedLine, best: bestLine, drop: bothCp ? 0 : null, mate: sameMate, attemptMate: attempt.score.kind === "mate" ? attempt.score.value : null, bestMate: best.score.kind === "mate" ? best.score.value : null };
          }
          if (confirmSameMove) continue;
          const assessment = compare(best, attempt);
          if (!assessment) continue;
          if (assessment.close || (prior !== null && prior !== assessment.grade)) {
            prior = assessment.grade;
            continue;
          }
          return { grade: assessment.grade, attempted: attemptedLine, best: bestLine, drop: assessment.drop, mate: assessment.mate, attemptMate: attempt.score.kind === "mate" ? attempt.score.value : null, bestMate: best.score.kind === "mate" ? best.score.value : null };
        }
        return null;
      })(),
      new Promise<null>((resolve) => { timer = setTimeout(() => { active.terminate(); resolve(null); }, BUDGET_MS); }),
    ]);
    if (result && !signal?.aborted) {
      if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
      cache.set(key, result);
    }
    return result;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
    engine?.terminate();
  }
}
