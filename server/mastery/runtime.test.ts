import { describe, expect, it } from "vitest";
import { hintAdjustedScore, legacyScore } from "./runtime";

describe("hintAdjustedScore (힌트 받은 답의 점수 차등)", () => {
  it("scales the profile score by the hint level", () => {
    expect(hintAdjustedScore(80, 0)).toBe(80);
    expect(hintAdjustedScore(80, 1)).toBe(64);
    expect(hintAdjustedScore(80, 2)).toBe(48);
    expect(hintAdjustedScore(null, 2)).toBeNull();
  });
});

describe("legacyScore (평가 요소 가중치)", () => {
  const e = { dimensionScores: { accuracy: 5, clarity: 1 }, coverage: 0.4 };
  it("질문 유형별 가중치를 반영한다", () => {
    expect(legacyScore(e, { accuracy: 75, clarity: 25, depth: 50 })).toBe(80);
  });
  it("쓸 수 있는 가중치가 없으면 단순 평균, 점수가 없으면 커버리지를 쓴다", () => {
    expect(legacyScore(e)).toBe(60);
    expect(legacyScore(e, { depth: 100 })).toBe(60);
    expect(legacyScore({ dimensionScores: {}, coverage: 0.4 }, { accuracy: 100 })).toBe(40);
  });
});
