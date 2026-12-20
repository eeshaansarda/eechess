import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { createInterface } from "node:readline";
import { Chess } from "chess.js";
import { expect, it } from "vitest";
import { WorkerEngine } from "./engine";

it("serializes concurrent Stockfish searches and tags each answer with its own position", async () => {
  const path = createRequire(import.meta.url)("stockfish").findEngine("lite-single");
  const child = spawn(process.execPath, [path], { stdio: "pipe" });
  const worker = {
    onmessage: null as ((event: MessageEvent) => void) | null,
    postMessage(message: string) { child.stdin.write(`${message}\n`); },
    terminate() { child.kill(); },
  };
  createInterface({ input: child.stdout }).on("line", (line) => worker.onmessage?.({ data: line } as MessageEvent));
  const engine = new WorkerEngine(worker as unknown as Worker);
  const mate = new Chess();
  for (const san of ["e4", "e5", "Qh5", "Nc6", "Bc4", "Nf6"]) mate.move(san);
  const mateFen = mate.fen();
  const openingFen = new Chess().fen();
  try {
    const [first, second] = await Promise.all([
      engine.evaluate(mateFen, 8),
      engine.evaluateMulti(openingFen, 8, 2),
    ]);
    expect(first.fen).toBe(mateFen);
    expect(first.bestUci).toBe("h5f7");
    expect(second).toHaveLength(2);
    expect(second.every((line) => line.fen === openingFen)).toBe(true);
    for (const line of second) {
      expect(new Chess(openingFen).move({ from: line.uci.slice(0, 2), to: line.uci.slice(2, 4), promotion: line.uci[4] })).toBeTruthy();
    }
  } finally {
    engine.terminate();
  }
}, 30000);

it("allows Stockfish startup to be cancelled before any search", async () => {
  const path = createRequire(import.meta.url)("stockfish").findEngine("lite-single");
  const child = spawn(process.execPath, [path], { stdio: "pipe" });
  const worker = {
    onmessage: null as ((event: MessageEvent) => void) | null,
    postMessage(message: string) { child.stdin.write(`${message}\n`); },
    terminate() { child.kill(); },
  };
  createInterface({ input: child.stdout }).on("line", (line) => worker.onmessage?.({ data: line } as MessageEvent));
  const engine = new WorkerEngine(worker as unknown as Worker);
  engine.terminate();
  await new Promise<void>((resolve) => setImmediate(resolve));
  await expect(engine.evaluate(new Chess().fen(), 8)).rejects.toThrow("Stockfish is unavailable");
}, 30000);
