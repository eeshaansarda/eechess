import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fetchChesscomGames, fetchWithBackoff, parseChesscomArchive, parseLichessNdjson } from "./importers";

const lichess = readFileSync(new URL("./__fixtures__/lichess.ndjson", import.meta.url), "utf8");
const archive = JSON.parse(readFileSync(new URL("./__fixtures__/chesscom-archive.json", import.meta.url), "utf8"));

describe("Lichess ndjson (saved real response)", () => {
  const games = parseLichessNdjson(lichess, "DrNykterstein");

  it("reads all four games with the player's colour and result", () => {
    expect(games.map((g) => [g.id, g.playerColor, g.result])).toEqual([
      ["L07dBpjM", "b", "win"],
      ["6p6wZYne", "w", "win"],
      ["ISM7VlxD", "b", "win"],
      ["6wMmLyUQ", "b", "win"],
    ]);
  });

  it("keeps opening, move list and key for dedup", () => {
    const g = games[0];
    expect(g.key).toBe("lichess:L07dBpjM");
    expect(g.opening).toBe("Polish Opening: King's Indian Variation");
    expect(g.moves).toHaveLength(80);
    expect(g.moves.slice(0, 3)).toEqual(["b4", "g6", "Bb2"]);
  });

  it("skips games the named player was not in and malformed lines", () => {
    expect(parseLichessNdjson(lichess, "someone_else")).toEqual([]);
    expect(parseLichessNdjson("not json\n", "DrNykterstein")).toEqual([]);
  });
});

describe("chess.com archive (saved real response)", () => {
  const games = parseChesscomArchive(archive, "hikaru");

  it("reads colour, result, rating and time from each game", () => {
    expect(games.map((g) => [g.id, g.playerColor, g.result])).toEqual([
      ["188463846084", "w", "win"],
      ["188464705628", "b", "win"],
      ["188465592422", "w", "win"],
    ]);
    expect(games[0].whiteRating).toBe(3440);
    expect(games[0].playedAt).toBe(1796141297000);
  });

  it("takes the opening name from the ECO url and SAN moves from the PGN", () => {
    expect(games[0].opening).toBe("Modern Defense Averbakh Variation");
    expect(games[0].moves.slice(0, 2)).toEqual(["c4", "g6"]);
  });

  it("fetches the archive list, then one month at a time, newest first", async () => {
    const calls: string[] = [];
    const fake = (async (url: string) => {
      calls.push(url);
      const body = url.endsWith("/archives") ? { archives: ["https://api.chess.com/pub/player/hikaru/games/2026/11", "https://api.chess.com/pub/player/hikaru/games/2026/12"] } : archive;
      return new Response(JSON.stringify(body), { status: 200 });
    }) as typeof fetch;
    const got = await fetchChesscomGames("Hikaru", 2, undefined, fake);
    expect(got).toHaveLength(2);
    expect(calls).toEqual(["https://api.chess.com/pub/player/hikaru/games/archives", "https://api.chess.com/pub/player/hikaru/games/2026/12"]);
  });
});

describe("backoff", () => {
  it("waits and retries on 429, honouring Retry-After, then returns the success", async () => {
    const responses = [new Response("", { status: 429, headers: { "Retry-After": "7" } }), new Response("", { status: 429 }), new Response("ok", { status: 200 })];
    const waits: number[] = [];
    const res = await fetchWithBackoff("u", {}, (async () => responses.shift()!) as typeof fetch, 5, async (ms) => void waits.push(ms));
    expect(res.status).toBe(200);
    expect(waits).toEqual([7000, 4000]);
  });

  it("gives up after the last try and returns the 429", async () => {
    const res = await fetchWithBackoff("u", {}, (async () => new Response("", { status: 429 })) as typeof fetch, 2, async () => {});
    expect(res.status).toBe(429);
  });
});
