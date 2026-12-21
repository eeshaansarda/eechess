import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { createInterface } from "node:readline";
import { expect, it } from "vitest";
import { Chess } from "chess.js";
import { assessMove } from "./drillAnalysis";
import { explainAttempt, savedLine, teachMove } from "./drillExplanation";
import { WorkerEngine } from "./engine";

function realEngine(): WorkerEngine {
  const path = createRequire(import.meta.url)("stockfish").findEngine("lite-single");
  const child = spawn(process.execPath, [path], { stdio: "pipe" });
  const worker = {
    onmessage: null as ((event: MessageEvent) => void) | null,
    onerror: null,
    postMessage(message: string) { child.stdin.write(`${message}\n`); },
    terminate() { child.kill(); },
  };
  createInterface({ input: child.stdout }).on("line", (line) => worker.onmessage?.({ data: line } as MessageEvent));
  return new WorkerEngine(worker as unknown as Worker);
}

it("explains a new attempt using its own legal continuation in the approved endgame", async () => {
  const fen = "8/5k2/p3p2p/1p1pK2P/1P1P2P1/P7/8/8 w - - 1 41";
  const result = await assessMove(fen, "g4g5", realEngine);
  expect(result?.grade).toBe("mistake");
  expect(result?.attempted.slice(0, 2).map((move) => move.san)).toEqual(["g5", "hxg5"]);
  expect(explainAttempt(fen, result!)).toContain("hxg5, capturing the pawn on g5 and leaving a passed pawn on g5");
  expect(explainAttempt(fen, result!)).not.toContain("Kf4");
  let starts = 0;
  const cached = await assessMove(fen, "g4g5", () => { starts++; return realEngine(); });
  expect(cached?.grade).toBe("mistake");
  expect(starts).toBe(0);
}, 30000);

it("accepts the approved endgame solution after a missed pawn push", async () => {
  const fen = "8/5k2/p3p2p/1p1pK2P/1P1P2P1/P7/8/8 w - - 1 41";
  const result = await assessMove(fen, "e5f4", realEngine);
  expect(result?.grade).toBe("sound");
  expect(result?.attempted[0].san).toBe("Kf4");
  const saved = savedLine(fen, ["Kf4", "Kf6", "g5+", "hxg5+", "Kg4"]);
  const lesson = teachMove(fen, result!.attempted, saved);
  expect(lesson.point).toContain("the king ends next to the pawn on g5");
  expect(lesson.cue).toBe("When a pawn push might be captured, check whether your king can get close to the resulting pawn before pushing.");
  expect(lesson.question).toBe("After hxg5+, which move puts your king next to the pawn on g5?");
  expect(lesson.answer).toBe("Kg4");
}, 30000);

it("accepts the approved sound alternative for Black", async () => {
  const fen = "r2qk2r/pp1n1ppp/2pbpn2/3pN3/3P1B2/3QPN2/PPP2PPP/R3K2R b KQkq - 5 9";
  const result = await assessMove(fen, "d8a5", realEngine);
  expect(result?.grade).toBe("sound");
  expect(result?.attempted[0].san).toBe("Qa5+");
  const lesson = teachMove(fen, result!.attempted);
  expect(lesson.point).toBe("Qa5+ gives diagonal check; c3 blocks it on c3, and Stockfish rates the move sound.");
  expect(lesson.cue).toBe("When giving a diagonal check, check whether a pawn can block it on c3 before moving.");
  expect(lesson.question).toBe("Which square blocks the check after Qa5+?");
  expect(lesson.answer).toBe("c3");
}, 30000);

it("distinguishes a quieter less-precise move from a clear mistake", async () => {
  const fen = "r2qk2r/pp1n1ppp/2pbpn2/3pN3/3P1B2/3QPN2/PPP2PPP/R3K2R b KQkq - 5 9";
  const result = await assessMove(fen, "d8c8", realEngine);
  expect(result?.grade).toBe("imprecise");
  expect(explainAttempt(fen, result!)).toContain("Less precise: after Qc8, the checked reply is");
  expect(explainAttempt(fen, result!)).not.toContain("material balance is");
}, 30000);

it("does not describe a temporary material gap before the next capture in the approved middlegame", async () => {
  const fen = "r2qk2r/pp1n1ppp/2pbpn2/3pN3/3P1B2/3QPN2/PPP2PPP/R3K2R b KQkq - 5 9";
  const result = await assessMove(fen, "h8g8", realEngine);
  expect(result?.grade).toBe("mistake");
  expect(result?.attempted.slice(0, 6).map((move) => move.san)).toEqual(["Rg8", "Nxc6", "Qc7", "Nce5", "Rc8", "Nxd7"]);
  expect(explainAttempt(fen, result!)).not.toContain("material balance is");
}, 30000);

it("assesses the selected underpromotion, not an automatic queen, in a legal continuation of the endgame", async () => {
  const chess = new Chess("8/5k2/p3p2p/1p1pK2P/1P1P2P1/P7/8/8 w - - 1 41");
  for (const san of ["g5", "hxg5", "Kd6", "g4", "Kc5", "g3", "Kb6", "g2", "Ka5"]) chess.move(san);
  const result = await assessMove(chess.fen(), "g2g1n", realEngine);
  expect(result?.attempted[0].promotion).toBe("n");
  expect(result?.attempted[0].san).toBe("g1=N");
  expect(explainAttempt(chess.fen(), result!)).toContain("g1=N promotes to a knight.");
  expect(explainAttempt(chess.fen(), result!)).toContain("pawn points lower than in the comparison line");
  expect(explainAttempt(chess.fen(), result!)).not.toContain("g1=Q");
}, 30000);

it("accepts a checkmating move and teaches the resulting position", async () => {
  const chess = new Chess();
  for (const san of ["f3", "e5", "g4"]) chess.move(san);
  const result = await assessMove(chess.fen(), "d8h4", realEngine);
  expect(result?.grade).toBe("sound");
  expect(result?.attempted[0].san).toBe("Qh4#");
  expect(teachMove(chess.fen(), result!.attempted).answer).toBe("checkmate");
}, 30000);

it("preserves a losing mate score for the actual attempted move", async () => {
  const fen = "r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3";
  const result = await assessMove(fen, "g8f6", realEngine);
  expect(result?.grade).toBe("mistake");
  expect(result?.attemptMate).toBe(-1);
  expect(explainAttempt(fen, result!)).toContain("Qxf7#");
  expect(explainAttempt(fen, result!)).toContain("Stockfish sees mate against you in 1 move");
}, 30000);

it("names the captured pawn's actual square for an en passant lesson", () => {
  const chess = new Chess();
  for (const san of ["e4", "a6", "e5", "d5"]) chess.move(san);
  const fen = chess.fen();
  const move = chess.move("exd6");
  expect(teachMove(fen, [move]).point).toContain("captures the pawn on d5");
});

it("leaves a legal attempt ungraded if Stockfish cannot start", async () => {
  const fen = "8/5k2/p3p2p/1p1pK2P/1P1P2P1/P7/8/8 w - - 1 41";
  expect(await assessMove(fen, "e5d6", () => { throw new Error("unavailable"); })).toBeNull();
});

it("leaves an illegal exact move ungraded without starting the engine", async () => {
  const fen = "8/5k2/p3p2p/1p1pK2P/1P1P2P1/P7/8/8 w - - 1 41";
  let starts = 0;
  expect(await assessMove(fen, "g4g8", () => { starts++; return realEngine(); })).toBeNull();
  expect(starts).toBe(0);
});
