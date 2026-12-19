import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { ratingWindow, sharesFromProbabilities, findRating } from "./findability";
import { MaiaSession } from "./session";

// Needs the 46 MB model, which is not in the repository: MAIA3_ONNX=/path/to/maia3-23m.fp16.onnx pnpm test
const modelPath = process.env.MAIA3_ONNX;

interface LabDrill { fen: string; good: string[]; rating: number; findRating: number | null; pFind: number[] }
// Values the 23M model produced in the SCR-114 lab for real Lichess mistakes, at 21 ratings from 600 to 2600.
const lab: LabDrill[] = JSON.parse(readFileSync(new URL("./__fixtures__/lab-drills.json", import.meta.url), "utf8"));

// vite resolves the browser build, which fetches its WebAssembly by URL; Node's own resolution finds it on disk.
const runtime = createRequire(import.meta.url)("onnxruntime-web/wasm") as typeof import("onnxruntime-web/wasm");

describe.skipIf(!modelPath)("Maia-3 in onnxruntime-web, against the lab's values", () => {
  it("gives the same share of right moves at each rating, for White and Black to move, and the same find rating", async () => {
    const session = await MaiaSession.create(new Uint8Array(readFileSync(modelPath!)), runtime);
    for (const d of lab) {
      // The lab's 21-rating grid is 600 + 100i; our window is a slice of it for the player's rating.
      const ratings = ratingWindow(d.rating);
      const shares = sharesFromProbabilities(await session.probabilities(d.fen, ratings), d.good);
      ratings.forEach((r, i) => expect(shares[i]).toBeCloseTo(d.pFind[(r - 600) / 100], 1));
      const ours = findRating(ratings, shares);
      // The lab searched 600 to 2600; ours searches only the window, so a crossing outside it reads as the window's edge or none.
      const expected = d.findRating === null || d.findRating > ratings[8] ? null : Math.max(d.findRating, ratings[0]);
      if (expected === null) expect(ours).toBeNull();
      else expect(Math.abs(ours! - expected)).toBeLessThanOrEqual(15);
    }
  }, 120000);
});
