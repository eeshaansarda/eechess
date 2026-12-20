import { Chess, type Move, type Square } from "chess.js";
import type { Comparison } from "./drillAnalysis";

const pieces: Record<string, string> = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };

function passedPawn(fen: string, reply: Move): boolean {
  if (reply.piece !== "p" || reply.promotion) return false;
  const board = new Chess(fen);
  board.move(reply.san);
  const file = reply.to.charCodeAt(0);
  const rank = Number(reply.to[1]);
  return !board.board().flat().some((piece) => {
    if (!piece || piece.type !== "p" || piece.color === reply.color) return false;
    const theirFile = piece.square.charCodeAt(0);
    const theirRank = Number(piece.square[1]);
    return Math.abs(theirFile - file) <= 1 && (reply.color === "w" ? theirRank > rank : theirRank < rank);
  });
}

function replyFact(fen: string, attempt: Move, reply: Move): string {
  const after = new Chess(fen);
  after.move(attempt.san);
  const capture = reply.captured ? `, capturing the ${pieces[reply.captured]} on ${reply.to}` : "";
  const passed = passedPawn(after.fen(), reply) ? ` and leaving a passed pawn on ${reply.to}` : "";
  return `${reply.san}${capture}${passed}`;
}

export function explainAttempt(fen: string, result: Comparison): string {
  const [move, reply] = result.attempted;
  const label = result.grade === "imprecise" ? "Less precise" : "A clear mistake";
  const comparison = result.attemptMate !== null && result.attemptMate < 0
    ? ` Stockfish sees mate against you in ${Math.abs(result.attemptMate)} ${Math.abs(result.attemptMate) === 1 ? "move" : "moves"}.`
    : result.bestMate !== null && result.bestMate > 0 && result.attemptMate === null
      ? " Stockfish sees a forced mate in another line, but not in this one."
      : result.drop === null ? "" : ` The win-chance scale drops ${result.drop.toFixed(2)} compared with the best line.`;
  if (!reply) return `${label}: ${move.san} ends the checked line.${comparison} Try again.`;
  return `${label}: after ${move.san}, the checked reply is ${replyFact(fen, move, reply)}.${comparison} Try again.`;
}

export interface Lesson { point: string; cue: string; question: string; answer: string }

export function teachMove(fen: string, line: Move[]): Lesson {
  const [move, reply] = line;
  const before = new Chess(fen);
  const chess = new Chess(fen);
  chess.move(move.san);
  const target = chess.board().flat().find((piece) => piece && piece.color !== move.color && piece.type !== "k" && !before.isAttacked(piece.square, move.color) && chess.isAttacked(piece.square, move.color));
  const capture = move.captured ? ` captures the ${pieces[move.captured]} on ${move.to}` : move.san.endsWith("#") ? " gives checkmate" : move.san.endsWith("+") ? " gives check" : target ? ` creates an attack on the ${pieces[target.type]} on ${target.square}` : ` moves the ${pieces[move.piece]} to ${move.to}`;
  if (!reply) {
    const ending = chess.isCheckmate() ? "checkmate" : chess.isStalemate() ? "stalemate" : "the end of this checked line";
    return { point: `${move.san}${capture}. The position reaches ${ending}.`, cue: `When considering ${move.san}, check whether the resulting position ends the game before moving.`, question: `What is the position after ${move.san}?`, answer: ending };
  }
  return {
    point: `${move.san}${capture}; one checked continuation is ${replyFact(fen, move, reply)}.`,
    cue: `When ${move.san.endsWith("+") ? "giving check" : `moving your ${pieces[move.piece]}`}, check the opponent's reply before moving.`,
    question: `What reply does the checked line give after ${move.san}?`,
    answer: reply.san,
  };
}

export function savedLine(fen: string, sans: string[]): Move[] | null {
  const chess = new Chess(fen);
  const moves: Move[] = [];
  try {
    for (const san of sans) moves.push(chess.move(san));
  } catch {
    return null;
  }
  return moves.length ? moves : null;
}

export function legalPromotion(fen: string, from: Square, to: Square): boolean {
  const chess = new Chess(fen);
  return chess.moves({ square: from, verbose: true }).some((move) => move.to === to && !!move.promotion);
}
