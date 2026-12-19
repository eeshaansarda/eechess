import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { IdbCoachStore } from "./idbStore";
import { DEFAULT_SETTINGS } from "./store";
import { importChesscomArchiveText, importGames, scoreMistakes } from "./service";
import type { Mistake } from "./types";

const lichess = readFileSync(new URL("./__fixtures__/lichess.ndjson", import.meta.url), "utf8");
const archiveText = readFileSync(new URL("./__fixtures__/chesscom-archive.json", import.meta.url), "utf8");

describe("importing", () => {
  it("keeps Lichess games and reports chess.com when the browser blocks its request", async () => {
    const store = new IdbCoachStore(new IDBFactory());
    await store.saveSettings({ ...DEFAULT_SETTINGS, lichessUsername: "DrNykterstein", chesscomUsername: "hikaru" });
    const fake = (async (url: string) => {
      if (url.includes("lichess.org")) return new Response(lichess, { status: 200 });
      throw new TypeError("Failed to fetch");
    }) as typeof fetch;
    const { added, errors } = await importGames(store, fake);
    expect(added).toBe(4);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^chess\.com: .*import a downloaded archive file/);
    expect(await store.getCursor("lichess")).toBe(1795636441790);
  });

  it("imports a saved chess.com archive file as the fallback, and a second import adds nothing", async () => {
    const store = new IdbCoachStore(new IDBFactory());
    expect(await importChesscomArchiveText(store, archiveText, "hikaru")).toBe(3);
    expect(await importChesscomArchiveText(store, archiveText, "hikaru")).toBe(0);
    expect(await store.getCursor("chesscom")).toBe(1796142702000);
  });
});

describe("scoring drills with Maia-3", () => {
  const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const mistake: Mistake = { id: "g#0", gameKey: "g", ply: 0, fen: START, playerColor: "w", playedSan: "a3", bestSan: "e4", line: ["e4"], punishSan: null, winChanceDrop: 0.3, severity: "blunder", opening: "", phase: "opening", createdAt: 0 };
  const maia = { probabilities: async (_fen: string, ratings: number[]) => ratings.map(() => ({ e2e4: 0.6, d2d4: 0.3, a2a3: 0.1 })) };

  it("asks Stockfish for the right moves once, and a new rating reuses them", async () => {
    const store = new IdbCoachStore(new IDBFactory());
    await store.addMistakes([mistake]);
    let engineCalls = 0;
    const engine = () => ({
      evaluate: async () => ({ cp: 0, bestUci: null, pvUci: [] }),
      evaluateMulti: async () => {
        engineCalls++;
        return [{ uci: "e2e4", cp: 40 }, { uci: "d2d4", cp: 35 }, { uci: "a2a3", cp: -60 }];
      },
    });
    expect(await scoreMistakes(store, 1383, maia, engine, 8)).toBe(1);
    const first = (await store.getMistakes())[0].findability!;
    expect(first.centre).toBe(1400);
    expect(first.right).toEqual(["e2e4", "d2d4"]);

    expect(await scoreMistakes(store, 1383, maia, engine, 8)).toBe(0);
    expect(await scoreMistakes(store, 1700, maia, engine, 8)).toBe(1);
    expect((await store.getMistakes())[0].findability).toMatchObject({ centre: 1700, right: ["e2e4", "d2d4"] });
    expect(engineCalls).toBe(1);
  });
});
