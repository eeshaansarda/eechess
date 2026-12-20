import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { createInterface } from "node:readline";
import { expect, it } from "vitest";
import { assessMove } from "./drillAnalysis";
import { explainAttempt } from "./drillExplanation";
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
}, 30000);

it("accepts the approved sound alternative for Black", async () => {
  const fen = "r2qk2r/pp1n1ppp/2pbpn2/3pN3/3P1B2/3QPN2/PPP2PPP/R3K2R b KQkq - 5 9";
  const result = await assessMove(fen, "d8a5", realEngine);
  expect(result?.grade).toBe("sound");
  expect(result?.attempted[0].san).toBe("Qa5+");
}, 30000);

it("leaves an illegal exact move ungraded without starting the engine", async () => {
  const fen = "8/5k2/p3p2p/1p1pK2P/1P1P2P1/P7/8/8 w - - 1 41";
  let starts = 0;
  expect(await assessMove(fen, "g4g8", () => { starts++; return realEngine(); })).toBeNull();
  expect(starts).toBe(0);
});
