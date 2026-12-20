import { Chess, type Move, type Square } from "chess.js";
import type { Comparison } from "./drillAnalysis";

const pieces: Record<string, string> = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };

function capturedSquare(move: Move): string {
  return move.isEnPassant() ? `${move.to[0]}${Number(move.to[1]) + (move.color === "w" ? -1 : 1)}` : move.to;
}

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
  const capture = reply.captured ? `, capturing the ${pieces[reply.captured]} on ${capturedSquare(reply)}` : "";
  const passed = passedPawn(after.fen(), reply) ? `${capture ? " and" : ","} leaving a passed pawn on ${reply.to}` : "";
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

export function teachMove(fen: string, line: Move[], saved: Move[] | null = null): Lesson {
  const [move, reply] = line;
  if (move.piece === "k" && saved?.[0]?.lan === move.lan) {
    for (let i = 2; i + 1 < saved.length; i++) {
      const push = saved[i - 1];
      const capture = saved[i];
      const king = saved[i + 1];
      if (push.piece !== "p" || push.color !== move.color || push.captured || push.promotion || push.from[0] !== push.to[0] || capture.piece !== "p" || capture.captured !== "p" || capturedSquare(capture) !== push.to || king.piece !== "k" || king.color !== move.color || capture.promotion) continue;
      const pawn = new Chess(king.after).get(capture.to);
      if (!pawn || pawn.type !== "p" || pawn.color !== capture.color || Math.max(Math.abs(king.to.charCodeAt(0) - capture.to.charCodeAt(0)), Math.abs(Number(king.to[1]) - Number(capture.to[1]))) !== 1) continue;
      return {
        point: `${move.san} moves the king to ${move.to}. In the checked line ${saved.slice(1, i + 2).map((item) => item.san).join(" ")}, the king ends next to the pawn on ${capture.to}.`,
        cue: "When a pawn push might be captured, check whether your king can get close to the resulting pawn before pushing.",
        question: `After ${capture.san}, which move puts your king next to the pawn on ${capture.to}?`,
        answer: king.san,
      };
    }
  }
  const chess = new Chess(fen);
  chess.move(move.san);
  const capture = move.captured ? ` captures the ${pieces[move.captured]} on ${capturedSquare(move)}` : move.san.endsWith("#") ? " gives checkmate" : move.san.endsWith("+") ? " gives check" : ` moves the ${pieces[move.piece]} to ${move.to}`;
  if (!reply) {
    const ending = chess.isCheckmate() ? "checkmate" : chess.isStalemate() ? "stalemate" : "the end of this checked line";
    return { point: `${move.san}${capture}. The position reaches ${ending}.`, cue: `When considering ${move.san}, check whether the resulting position ends the game before moving.`, question: `What is the position after ${move.san}?`, answer: ending };
  }
  const cue = reply.captured && capturedSquare(reply) === move.to
    ? `When moving your ${pieces[move.piece]}, check whether the opponent can capture it before moving.`
    : reply.san.endsWith("+") || reply.san.endsWith("#")
      ? `When moving your ${pieces[move.piece]}, check whether the opponent can give check before moving.`
      : `When ${move.san.endsWith("+") ? "giving check" : `moving your ${pieces[move.piece]}`}, check the opponent's reply before moving.`;
  return {
    point: `${move.san}${capture}; one checked continuation is ${replyFact(fen, move, reply)}.`,
    cue,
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
