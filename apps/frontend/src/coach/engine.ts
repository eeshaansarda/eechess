import engineJs from "stockfish/bin/stockfish-19-lite-single.js?url";
import engineWasm from "stockfish/bin/stockfish-19-lite-single.wasm?url";
import { MATE_CP } from "./judge";
import type { Engine, EngineEval } from "./analyse";

/** Parse a UCI `info ... score ... pv ...` line. */
export function parseInfo(line: string): { cp: number; pv: string[] } | null {
  const score = line.match(/ score (cp|mate) (-?\d+)/);
  if (!score) return null;
  const n = Number(score[2]);
  const cp = score[1] === "cp" ? n : Math.sign(n) * MATE_CP;
  const pv = line.match(/ pv (.+)$/);
  return { cp, pv: pv ? pv[1].trim().split(/\s+/) : [] };
}

/**
 * Single-threaded Stockfish 19 lite in a Web Worker: needs no cross-origin
 * isolation. The engine script finds its .wasm through the URL hash.
 */
export class WorkerEngine implements Engine {
  private worker: Worker;
  private ready: Promise<void>;
  private listener: ((line: string) => void) | null = null;

  constructor() {
    this.worker = new Worker(`${engineJs}#${encodeURIComponent(engineWasm)}`);
    this.worker.onmessage = (e) => this.listener?.(String(e.data));
    this.ready = this.send("uci", (l) => l === "uciok")
      .then(() => this.send("isready", (l) => l === "readyok"))
      .then(() => undefined);
  }

  private send(cmd: string, until: (line: string) => boolean): Promise<string[]> {
    return new Promise((resolve) => {
      const lines: string[] = [];
      this.listener = (line) => {
        lines.push(line);
        if (until(line)) {
          this.listener = null;
          resolve(lines);
        }
      };
      this.worker.postMessage(cmd);
    });
  }

  async evaluate(fen: string, depth: number): Promise<EngineEval> {
    await this.ready;
    this.worker.postMessage(`position fen ${fen}`);
    const lines = await this.send(`go depth ${depth}`, (l) => l.startsWith("bestmove"));
    let last: { cp: number; pv: string[] } | null = null;
    for (const l of lines) last = parseInfo(l) ?? last;
    const best = lines[lines.length - 1].split(" ")[1];
    return { cp: last?.cp ?? 0, bestUci: best && best !== "(none)" ? best : null, pvUci: last?.pv ?? [] };
  }

  terminate() {
    this.worker.terminate();
  }
}
