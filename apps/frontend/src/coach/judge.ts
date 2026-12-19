import { Chess } from "chess.js";
import type { Phase, Severity } from "./types";

export const MISTAKE_DROP = 0.2;
export const BLUNDER_DROP = 0.3;

/** Win chance in [-1, 1] for a centipawn score from the mover's point of view (lichess's curve). */
export function winChance(cp: number): number {
  return 2 / (1 + Math.exp(-0.00368208 * cp)) - 1;
}

export function classifyDrop(drop: number): Severity | null {
  if (drop >= BLUNDER_DROP) return "blunder";
  if (drop >= MISTAKE_DROP) return "mistake";
  return null;
}

/** A mate score has no centipawn value; this is large enough that winChance saturates at ±1. */
export const MATE_CP = 100000;

const PIECE_VALUE: Record<string, number> = { n: 3, b: 3, r: 5, q: 9 };

export function gamePhase(fen: string, ply: number): Phase {
  if (ply < 20) return "opening";
  let material = 0;
  for (const ch of fen.split(" ")[0].toLowerCase()) material += PIECE_VALUE[ch] ?? 0;
  // Both sides combined start at 62 (queens, rooks, bishops, knights); <= 26 is roughly queens off with a rook or two each.
  return material <= 26 ? "endgame" : "middlegame";
}

export function fenAtPly(moves: string[], ply: number): string {
  const chess = new Chess();
  for (let i = 0; i < ply; i++) chess.move(moves[i]);
  return chess.fen();
}

export function uciToSan(fen: string, uci: string[]): string[] {
  const chess = new Chess(fen);
  const out: string[] = [];
  for (const m of uci) {
    try {
      const mv = chess.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
      out.push(mv.san);
    } catch {
      break;
    }
  }
  return out;
}
