import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseLichessNdjson } from "./importers";
import { IdbCoachStore } from "./idbStore";
import { newDrillState, recordAttempt } from "./scheduler";
import { DEFAULT_SETTINGS, parseSnapshot } from "./store";

const games = parseLichessNdjson(readFileSync(new URL("./__fixtures__/lichess.ndjson", import.meta.url), "utf8"), "DrNykterstein");
const fresh = () => new IdbCoachStore(new IDBFactory());

describe("browser store", () => {
  it("deduplicates games by site and id", async () => {
    const s = fresh();
    expect(await s.addGames(games)).toBe(4);
    expect(await s.addGames(games.slice(0, 2))).toBe(0);
    expect(await s.getGames()).toHaveLength(4);
  });

  it("round-trips everything through the export file into an empty store", async () => {
    const a = fresh();
    await a.saveSettings({ ...DEFAULT_SETTINGS, lichessUsername: "DrNykterstein", maxGamesPerImport: 20 });
    await a.addGames(games);
    const now = new Date("2026-03-01T09:00:00");
    await a.putDrill(recordAttempt(newDrillState("lichess:L07dBpjM#4", now), true, now));
    await a.setCursor("lichess", 123);
    const file = JSON.stringify(await a.exportAll());

    const b = fresh();
    await b.importAll(parseSnapshot(file));
    expect(await b.getGames()).toHaveLength(4);
    expect((await b.getSettings()).lichessUsername).toBe("DrNykterstein");
    expect((await b.getDrills())[0].pendingSolvedDay).toBe("2026-03-01");
    expect(await b.getCursor("lichess")).toBe(123);
  });

  it("rejects a file that is not a coach export", () => {
    expect(() => parseSnapshot('{"hello":1}')).toThrow(/not an eechess coach export/);
  });
});
