import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { createInterface } from "node:readline";
import { describe, expect, it } from "vitest";
import { analyseGame, type Engine, type EngineEval } from "./analyse";
import { parseInfo, parseMultiPv } from "./engine";
import type { CoachGame } from "./types";

// Real Stockfish 19 lite (the same build the browser worker loads), run as a Node child process.
function nodeEngine(): Engine & { stop(): void } {
  const enginePath = createRequire(import.meta.url)("stockfish").findEngine("lite-single");
  const child = spawn(process.execPath, [enginePath], { stdio: "pipe" });
  const handlers = new Set<(l: string) => void>();
  createInterface({ input: child.stdout }).on("line", (line) => handlers.forEach((h) => h(line)));
  return {
    evaluate(fen, depth) {
      return new Promise<EngineEval>((resolve) => {
        let last: { cp: number; pv: string[] } | null = null;
        const h = (line: string) => {
          last = parseInfo(line) ?? last;
          if (line.startsWith("bestmove")) {
            handlers.delete(h);
            const best = line.split(" ")[1];
            resolve({ cp: last?.cp ?? 0, bestUci: best === "(none)" ? null : best, pvUci: last?.pv ?? [] });
          }
        };
        handlers.add(h);
        child.stdin.write(`position fen ${fen}\ngo depth ${depth}\n`);
      });
    },
    stop: () => void child.kill(),
  };
}

const game = (moves: string[], playerColor: "w" | "b"): CoachGame => ({ key: "lichess:x", site: "lichess", id: "x", url: "", white: "a", black: "b", whiteRating: null, blackRating: null, playerColor, result: "loss", playedAt: 0, opening: "Italian Game", moves, analysedAt: null });

describe("analysis with the real engine", () => {
  it("flags Black's 3...Nf6?? allowing Qxf7# as a blunder, with Qxf7# as the punishment and a different best move", async () => {
    const engine = nodeEngine();
    try {
      const found = await analyseGame(game(["e4", "e5", "Qh5", "Nc6", "Bc4", "Nf6", "Qxf7#"], "b"), engine, 8);
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({ ply: 5, playedSan: "Nf6", severity: "blunder", punishSan: "Qxf7#" });
      expect(found[0].bestSan).not.toBe("Nf6");
      expect(found[0].fen).toBe("r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3");
    } finally {
      engine.stop();
    }
  }, 30000);

  it("judges only the player's moves: White's own blunder is not reported for Black", async () => {
    const engine = nodeEngine();
    try {
      const found = await analyseGame(game(["f3", "e5", "g4", "Qh4#"], "b"), engine, 6);
      expect(found).toEqual([]);
    } finally {
      engine.stop();
    }
  }, 30000);
});

describe("reading a MultiPV search", () => {
  it("keeps each line's deepest score and first move, best line first", () => {
    const lines = [
      "info depth 11 seldepth 15 multipv 1 score cp 30 nodes 900 nps 1 pv e2e4 e7e5",
      "info depth 11 seldepth 14 multipv 2 score cp 20 nodes 900 nps 1 pv d2d4 d7d5",
      "info depth 12 seldepth 16 multipv 1 score cp 34 nodes 1900 nps 1 pv e2e4 c7c5 g1f3",
      "info depth 12 seldepth 15 multipv 2 score mate -3 nodes 1900 nps 1 pv d2d4 d7d5",
      "bestmove e2e4 ponder c7c5",
    ];
    expect(parseMultiPv(lines)).toEqual([{ uci: "e2e4", cp: 34 }, { uci: "d2d4", cp: -100000 }]);
  });
});
