import * as browserOrt from "onnxruntime-web/wasm";

type Ort = typeof browserOrt;
const ort = browserOrt;
import { encodePosition, legalMoveProbabilities, MOVE_VOCAB_SIZE, TOKEN_LENGTH } from "./encode";

/** Move probabilities for each requested rating, with the opponent assumed to be rated the same. */
export class MaiaSession {
  private session: browserOrt.InferenceSession;
  private runtime: Ort;

  private constructor(session: browserOrt.InferenceSession, runtime: Ort) {
    this.session = session;
    this.runtime = runtime;
  }

  /** `runtime` is the browser build unless a caller (a Node test) supplies one that can find its files on disk. */
  static async create(model: Uint8Array, runtime: Ort = ort): Promise<MaiaSession> {
    // 'basic' keeps the half-precision graph's results close to the reference runtime's.
    return new MaiaSession(await runtime.InferenceSession.create(model, { graphOptimizationLevel: "basic", executionProviders: ["wasm"] }), runtime);
  }

  async probabilities(fen: string, ratings: number[]): Promise<Record<string, number>[]> {
    const enc = encodePosition(fen);
    const n = ratings.length;
    const tokens = new Float32Array(n * TOKEN_LENGTH);
    for (let b = 0; b < n; b++) tokens.set(enc.tokens, b * TOKEN_LENGTH);
    const out = await this.session.run({
      tokens: new this.runtime.Tensor("float32", tokens, [n, 64, 12]),
      elo_self: new this.runtime.Tensor("float32", Float32Array.from(ratings), [n]),
      elo_oppo: new this.runtime.Tensor("float32", Float32Array.from(ratings), [n]),
    });
    const logits = out.logits_move.data as Float32Array;
    return ratings.map((_, b) => legalMoveProbabilities(enc, logits, b * MOVE_VOCAB_SIZE));
  }
}
