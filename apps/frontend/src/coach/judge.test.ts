import { describe, expect, it } from "vitest";
import { classifyDrop, gamePhase, winChance } from "./judge";

// Spec (SCR-112): win chance = 2/(1+exp(-0.00368208*cp))-1; drop >= 0.2 mistake, >= 0.3 blunder.
describe("judgement", () => {
  it("maps centipawns to win chance on the specified curve", () => {
    expect(winChance(0)).toBe(0);
    expect(winChance(100)).toBeCloseTo(0.1821, 3);
    expect(winChance(-300)).toBeCloseTo(-0.5023, 3);
  });

  it("calls a drop of exactly 0.2 a mistake and 0.3 a blunder, and anything below 0.2 fine", () => {
    expect(classifyDrop(0.199)).toBeNull();
    expect(classifyDrop(0.2)).toBe("mistake");
    expect(classifyDrop(0.299)).toBe("mistake");
    expect(classifyDrop(0.3)).toBe("blunder");
  });

  it("treats 0.00 to -1.50 as a mistake, 0.00 to -2.00 as a blunder and +3.0 to +2.0 as fine", () => {
    expect(classifyDrop(winChance(0) - winChance(-150))).toBe("mistake");
    expect(classifyDrop(winChance(0) - winChance(-200))).toBe("blunder");
    expect(classifyDrop(winChance(300) - winChance(200))).toBeNull();
  });

  it("labels phases: early plies are opening, bare rook endings are endgame, full boards are middlegame", () => {
    expect(gamePhase("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", 0)).toBe("opening");
    expect(gamePhase("r1bq1rk1/pp2bppp/2n1pn2/2pp4/3P1B2/2PBPN2/PP1N1PPP/R2QK2R w KQ - 0 9", 30)).toBe("middlegame");
    expect(gamePhase("8/5pk1/6p1/3r4/8/6P1/5PK1/3R4 w - - 0 40", 80)).toBe("endgame");
  });
});
