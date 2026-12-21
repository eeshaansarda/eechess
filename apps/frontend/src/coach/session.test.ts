import { expect, it } from "vitest";
import drills from "./maia/__fixtures__/lab-drills.json";
import { advanceSession, startSession } from "./session";

it("keeps the approved session queue stable and counts solved and skipped separately", () => {
  const positions = drills.slice(0, 3);
  const session = startSession(positions);
  positions.shift();
  expect(session.positions.map((position) => position.game)).toEqual(["ldgV2k0x", "zTtVXFGe", drills[2].game]);
  const solved = advanceSession(session, "solved");
  const skipped = advanceSession(solved, "skipped");
  const complete = advanceSession(skipped, "solved");
  expect(complete.cursor).toBe(3);
  expect(complete.solved).toBe(2);
  expect(complete.skipped.map((position) => position.game)).toEqual(["zTtVXFGe"]);
  expect(advanceSession(complete, "skipped")).toEqual(complete);
  const retry = startSession(complete.skipped);
  expect(retry.positions.map((position) => position.game)).toEqual(["zTtVXFGe"]);
  expect(retry.solved).toBe(0);
  expect(retry.skipped).toEqual([]);
});
