import { describe, expect, it } from "vitest";
import { hintAdjustedScore } from "./runtime";

describe("hintAdjustedScore (힌트 받은 답의 점수 차등)", () => {
  it("scales the profile score by the hint level", () => {
    expect(hintAdjustedScore(80, 0)).toBe(80);
    expect(hintAdjustedScore(80, 1)).toBe(64);
    expect(hintAdjustedScore(80, 2)).toBe(48);
    expect(hintAdjustedScore(null, 2)).toBeNull();
  });
});
