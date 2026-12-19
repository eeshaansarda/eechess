import type { WorkerRequest, WorkerResponse } from "./worker";

export interface MaiaScorer {
  /** Move probabilities for each rating (opponent rated the same). */
  probabilities(fen: string, ratings: number[]): Promise<Record<string, number>[]>;
}

/** Maia-3 in a Web Worker; the model downloads on `load()` and is cached by the browser afterwards. */
export class WorkerMaia implements MaiaScorer {
  private worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  private nextId = 1;
  private pending = new Map<number, { resolve: (p: Record<string, number>[]) => void; reject: (e: Error) => void }>();
  private loading: { resolve: () => void; reject: (e: Error) => void } | null = null;
  private onProgress: (loaded: number, total: number) => void = () => {};

  constructor() {
    this.worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const m = e.data;
      if (m.type === "progress") this.onProgress(m.loaded, m.total);
      else if (m.type === "ready") this.loading?.resolve();
      else if (m.type === "scored") {
        this.pending.get(m.id)?.resolve(m.probabilities);
        this.pending.delete(m.id);
      } else if (m.id !== undefined) {
        this.pending.get(m.id)?.reject(new Error(m.message));
        this.pending.delete(m.id);
      } else this.loading?.reject(new Error(m.message));
    };
  }

  load(onProgress: (loaded: number, total: number) => void = () => {}): Promise<void> {
    this.onProgress = onProgress;
    return new Promise((resolve, reject) => {
      this.loading = { resolve, reject };
      this.worker.postMessage({ type: "load" } satisfies WorkerRequest);
    });
  }

  probabilities(fen: string, ratings: number[]) {
    return new Promise<Record<string, number>[]>((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ type: "score", id, fen, ratings } satisfies WorkerRequest);
    });
  }

  terminate() {
    this.worker.terminate();
  }
}
