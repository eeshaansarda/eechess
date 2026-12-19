import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { IdbCoachStore } from "./idbStore";
import { importChesscomArchiveText, importGames } from "./service";

const lichess = readFileSync(new URL("./__fixtures__/lichess.ndjson", import.meta.url), "utf8");
const archiveText = readFileSync(new URL("./__fixtures__/chesscom-archive.json", import.meta.url), "utf8");

describe("importing", () => {
  it("keeps Lichess games and reports chess.com when the browser blocks its request", async () => {
    const store = new IdbCoachStore(new IDBFactory());
    await store.saveSettings({ lichessUsername: "DrNykterstein", chesscomUsername: "hikaru", maxGamesPerImport: 50 });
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
