import { Chess } from "chess.js";
import vocab from "./all_moves_maia3.json";

const MOVE_INDEX = vocab as Record<string, number>;
const PIECES = "PNBRQKpnbrqk";

/** Maia-3's output vector has one logit per entry of its move vocabulary. */
export const MOVE_VOCAB_SIZE = 4352;
export const TOKEN_LENGTH = 64 * 12;

const mirrorSquare = (s: string) => s[0] + (9 - Number(s[1]));
const mirrorMove = (m: string) => mirrorSquare(m.slice(0, 2)) + mirrorSquare(m.slice(2, 4)) + m.slice(4);

function swapCase(row: string): string {
  return [...row].map((c) => (/[A-Z]/.test(c) ? c.toLowerCase() : /[a-z]/.test(c) ? c.toUpperCase() : c)).join("");
}

/** The position as the side to move sees it from White's seat: ranks reversed, colours swapped. */
export function mirrorFen(fen: string): string {
  const [placement, side, castling, ep, halfmove, fullmove] = fen.split(" ");
  const rows = placement.split("/").reverse().map(swapCase).join("/");
  let rights = "";
  if (castling.includes("k")) rights += "K";
  if (castling.includes("q")) rights += "Q";
  if (castling.includes("K")) rights += "k";
  if (castling.includes("Q")) rights += "q";
  return `${rows} ${side === "w" ? "b" : "w"} ${rights || "-"} ${ep === "-" ? "-" : mirrorSquare(ep)} ${halfmove} ${fullmove}`;
}

export interface EncodedPosition {
  /** 64 squares (a1 first) by 12 piece channels, always from the mover's side. */
  tokens: Float32Array;
  /** Legal moves in UCI, as the game board names them. */
  legal: string[];
  /** Index into the model's move logits for each legal move. */
  logitIndex: number[];
}

export function encodePosition(fen: string): EncodedPosition {
  const black = fen.split(" ")[1] === "b";
  const rows = (black ? mirrorFen(fen) : fen).split(" ")[0].split("/");
  const tokens = new Float32Array(TOKEN_LENGTH);
  for (let r = 0; r < 8; r++) {
    let file = 0;
    for (const ch of rows[r]) {
      if (/\d/.test(ch)) file += Number(ch);
      else {
        tokens[((7 - r) * 8 + file) * 12 + PIECES.indexOf(ch)] = 1;
        file++;
      }
    }
  }
  const legal: string[] = [];
  const logitIndex: number[] = [];
  for (const m of new Chess(fen).moves({ verbose: true })) {
    const uci = m.from + m.to + (m.promotion ?? "");
    const index = MOVE_INDEX[black ? mirrorMove(uci) : uci];
    if (index === undefined) continue;
    legal.push(uci);
    logitIndex.push(index);
  }
  return { tokens, legal, logitIndex };
}

/** Softmax over the legal moves only: the share of players at this rating who would play each. */
export function legalMoveProbabilities(enc: EncodedPosition, logits: ArrayLike<number>, offset: number): Record<string, number> {
  const picked = enc.logitIndex.map((i) => logits[offset + i]);
  const max = Math.max(...picked);
  const exp = picked.map((x) => Math.exp(x - max));
  const total = exp.reduce((a, b) => a + b, 0);
  const out: Record<string, number> = {};
  enc.legal.forEach((m, k) => {
    out[m] = exp[k] / total;
  });
  return out;
}
