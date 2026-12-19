import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import vocab from "./all_moves_maia3.json";
import { encodePosition, legalMoveProbabilities, mirrorFen, MOVE_VOCAB_SIZE } from "./encode";

// Position after 1.e4 e5 2.Nf3 (Black to move), and the same position with colours and ranks swapped (White to move).
const blackToMove = "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2";
const swapped = "rnbqkb1r/pppp1ppp/5n2/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 1 2";

describe("encoding a position for Maia-3", () => {
  it("shows Black to move the same board as White to move in the colour-swapped position", () => {
    expect(mirrorFen(blackToMove)).toBe(swapped);
    expect(encodePosition(blackToMove).tokens).toEqual(encodePosition(swapped).tokens);
  });

  it("places the start position's 32 pieces, a1 first with White's rook on channel 3", () => {
    const { tokens } = encodePosition(new Chess().fen());
    expect(tokens.reduce((a, b) => a + b, 0)).toBe(32);
    expect(tokens[0 * 12 + 3]).toBe(1);
    expect(tokens[60 * 12 + 11]).toBe(1);
  });

  it("indexes every legal move, naming Black's moves as the game does, not as the mirrored board does", () => {
    const enc = encodePosition(blackToMove);
    expect(enc.legal).toHaveLength(29);
    expect(enc.legal).toContain("g8f6");
    // Black's g8f6 is the move White would call g1f3 on the mirrored board.
    expect(enc.logitIndex[enc.legal.indexOf("g8f6")]).toBe((vocab as Record<string, number>)["g1f3"]);
    expect(new Set(enc.logitIndex).size).toBe(29);
    expect(Math.max(...enc.logitIndex)).toBeLessThan(MOVE_VOCAB_SIZE);
  });

  it("gives equal logits equal shares that sum to one", () => {
    const enc = encodePosition(new Chess().fen());
    const p = legalMoveProbabilities(enc, new Float32Array(MOVE_VOCAB_SIZE), 0);
    expect(Object.keys(p)).toHaveLength(20);
    expect(p["e2e4"]).toBeCloseTo(1 / 20, 10);
  });

  it("favours the move with the larger logit by the softmax ratio", () => {
    const enc = encodePosition(new Chess().fen());
    const logits = new Float32Array(MOVE_VOCAB_SIZE);
    logits[enc.logitIndex[enc.legal.indexOf("e2e4")]] = Math.log(3);
    const p = legalMoveProbabilities(enc, logits, 0);
    expect(p["e2e4"]).toBeCloseTo(3 / 22, 6);
  });
});
