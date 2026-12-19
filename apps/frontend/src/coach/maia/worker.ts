import ortWasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import ortMjs from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import * as ort from "onnxruntime-web/wasm";
import { cacheStorage, loadModelBytes } from "./model";
import { MaiaSession } from "./session";

export type WorkerRequest = { type: "load" } | { type: "score"; id: number; fen: string; ratings: number[] };
export type WorkerResponse =
  | { type: "progress"; loaded: number; total: number }
  | { type: "ready" }
  | { type: "scored"; id: number; probabilities: Record<string, number>[] }
  | { type: "error"; id?: number; message: string };

// Threads need cross-origin isolation, which a plain static host does not send; one thread works everywhere.
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
ort.env.wasm.wasmPaths = { mjs: ortMjs, wasm: ortWasm };

let session: Promise<MaiaSession> | null = null;
const post = (m: WorkerResponse) => self.postMessage(m);

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const req = e.data;
  try {
    if (req.type === "load") {
      session ??= loadModelBytes(cacheStorage(), fetch, (loaded, total) => post({ type: "progress", loaded, total })).then(MaiaSession.create);
      await session;
      post({ type: "ready" });
    } else {
      if (!session) throw new Error("Maia-3 is not loaded.");
      post({ type: "scored", id: req.id, probabilities: await (await session).probabilities(req.fen, req.ratings) });
    }
  } catch (err) {
    if (req.type === "load") session = null;
    post({ type: "error", id: req.type === "score" ? req.id : undefined, message: err instanceof Error ? err.message : String(err) });
  }
};
