import { Chess } from "chess.js";
import type { CoachGame, Color } from "./types";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- third-party API payloads

function resultFor(winner: Color | undefined, color: Color): CoachGame["result"] {
  if (!winner) return "draw";
  return winner === color ? "win" : "loss";
}

/** Parse one Lichess ndjson game line; null for variants, other players' games or malformed lines. */
export function parseLichessGame(line: string, username: string): CoachGame | null {
  let g: Json;
  try {
    g = JSON.parse(line);
  } catch {
    return null;
  }
  if (g.variant !== "standard" || typeof g.moves !== "string" || !g.id) return null;
  const white = g.players?.white;
  const black = g.players?.black;
  const me = username.toLowerCase();
  const color: Color | null = white?.user?.id === me ? "w" : black?.user?.id === me ? "b" : null;
  if (!color) return null;
  const moves = g.moves.split(" ").filter(Boolean);
  if (moves.length === 0) return null;
  return {
    key: `lichess:${g.id}`,
    site: "lichess",
    id: g.id,
    url: `https://lichess.org/${g.id}`,
    white: white?.user?.name ?? "Anonymous",
    black: black?.user?.name ?? "Anonymous",
    whiteRating: white?.rating ?? null,
    blackRating: black?.rating ?? null,
    playerColor: color,
    result: resultFor(g.winner === "white" ? "w" : g.winner === "black" ? "b" : undefined, color),
    playedAt: g.createdAt,
    opening: g.opening?.name ?? "Unknown opening",
    moves,
    analysedAt: null,
  };
}

export function parseLichessNdjson(text: string, username: string): CoachGame[] {
  return text
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => parseLichessGame(l, username))
    .filter((g): g is CoachGame => g !== null);
}

function pgnHeader(pgn: string, name: string): string | null {
  const m = pgn.match(new RegExp(`^\\[${name} "([^"]*)"\\]`, "m"));
  return m ? m[1] : null;
}

/** Opening name from chess.com's ECOUrl header: ".../openings/Modern-Defense-Averbakh-Variation-4...Nd7" gives "Modern Defense Averbakh Variation". */
function openingFromUrl(url: string | null): string {
  if (!url) return "Unknown opening";
  const slug = url.split("/openings/")[1];
  if (!slug) return "Unknown opening";
  return slug.split(/-\d/)[0].replace(/-/g, " ");
}

const DRAWN = ["agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"];

export function parseChesscomGame(g: Json, username: string): CoachGame | null {
  if (g.rules !== "chess" || typeof g.pgn !== "string") return null;
  const me = username.toLowerCase();
  const color: Color | null = g.white?.username?.toLowerCase() === me ? "w" : g.black?.username?.toLowerCase() === me ? "b" : null;
  if (!color) return null;
  if (pgnHeader(g.pgn, "SetUp") === "1") return null; // custom start position
  const chess = new Chess();
  try {
    chess.loadPgn(g.pgn);
  } catch {
    return null;
  }
  const moves = chess.history();
  if (moves.length === 0) return null;
  const mine = color === "w" ? g.white : g.black;
  const id = String(g.url).split("/").pop() ?? g.uuid;
  const code: string = mine?.result ?? "";
  const result: CoachGame["result"] = code === "win" ? "win" : DRAWN.includes(code) ? "draw" : "loss";
  return {
    key: `chesscom:${id}`,
    site: "chesscom",
    id,
    url: g.url,
    white: g.white.username,
    black: g.black.username,
    whiteRating: g.white.rating ?? null,
    blackRating: g.black.rating ?? null,
    playerColor: color,
    result,
    playedAt: g.end_time * 1000,
    opening: openingFromUrl(pgnHeader(g.pgn, "ECOUrl")),
    moves,
    analysedAt: null,
  };
}

export function parseChesscomArchive(archive: Json, username: string): CoachGame[] {
  return (archive.games ?? []).map((g: Json) => parseChesscomGame(g, username)).filter((g: CoachGame | null): g is CoachGame => g !== null);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** GET with exponential backoff on 429, honouring Retry-After when present. */
export async function fetchWithBackoff(url: string, init: RequestInit = {}, fetchImpl: typeof fetch = fetch, maxTries = 5, wait: (ms: number) => Promise<unknown> = sleep): Promise<Response> {
  let delay = 2000;
  for (let attempt = 1; ; attempt++) {
    const res = await fetchImpl(url, init);
    if (res.status !== 429 || attempt >= maxTries) return res;
    const retryAfter = Number(res.headers.get("Retry-After"));
    await wait(retryAfter > 0 ? retryAfter * 1000 : delay);
    delay *= 2;
  }
}

/** Browsers refuse to set User-Agent, so the named agent cannot be sent from here; Lichess serves browser requests normally. */
export async function fetchLichessGames(username: string, max: number, sinceMs: number | undefined, fetchImpl: typeof fetch = fetch): Promise<CoachGame[]> {
  const params = new URLSearchParams({ max: String(max), moves: "true", opening: "true" });
  if (sinceMs !== undefined) params.set("since", String(sinceMs + 1));
  const res = await fetchWithBackoff(`https://lichess.org/api/games/user/${encodeURIComponent(username)}?${params}`, { headers: { Accept: "application/x-ndjson" } }, fetchImpl);
  if (!res.ok) throw new Error(`Lichess answered ${res.status} for "${username}"`);
  return parseLichessNdjson(await res.text(), username);
}

/** Months are fetched one at a time, newest first, until `max` games are collected or a month ending at or before `sinceMs` is reached. */
export async function fetchChesscomGames(username: string, max: number, sinceMs: number | undefined, fetchImpl: typeof fetch = fetch): Promise<CoachGame[]> {
  const base = `https://api.chess.com/pub/player/${encodeURIComponent(username.toLowerCase())}/games/archives`;
  const list = await fetchWithBackoff(base, {}, fetchImpl);
  if (!list.ok) throw new Error(`chess.com answered ${list.status} for "${username}"`);
  const archives: string[] = ((await list.json()) as Json).archives ?? [];
  const out: CoachGame[] = [];
  for (const url of [...archives].reverse()) {
    if (sinceMs !== undefined) {
      const [y, m] = url.split("/").slice(-2).map(Number);
      if (Date.UTC(y, m, 1) <= sinceMs) break;
    }
    const res = await fetchWithBackoff(url, {}, fetchImpl);
    if (!res.ok) throw new Error(`chess.com answered ${res.status} for ${url}`);
    const games = parseChesscomArchive(await res.json(), username).filter((g) => sinceMs === undefined || g.playedAt > sinceMs);
    out.push(...games.sort((a, b) => b.playedAt - a.playedAt));
    if (out.length >= max) break;
  }
  return out.slice(0, max);
}
