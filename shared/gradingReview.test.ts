import { describe, expect, it } from "vitest";
import { compareJudgment, finalAiJudgments, pairsOf, reviewStats } from "./gradingReview";

describe("채점 점검", () => {
  it("AI가 후했는지 박했는지, 기준의 문제인지 가른다", () => {
    expect(compareJudgment("met", "met")).toBe("same");
    expect(compareJudgment("met", "partial")).toBe("lenient");
    expect(compareJudgment("missed", "partial")).toBe("strict");
    expect(compareJudgment("missed", "invalid")).toBe("rubric");
  });
  it("근거가 없어 낮춘 판정을 반영하고 묻지 않은 기준은 뺀다", () => {
    const stored = { results: [{ id: "a", status: "met" }, { id: "b", status: "met" }, { id: "c", status: "missed" }, { id: "d", status: "?" }], demoted: ["b"] };
    expect(finalAiJudgments(stored, ["a", "b", "d"])).toEqual({ a: "met", b: "partial" });
    expect(finalAiJudgments(null, ["a"])).toEqual({});
  });
  it("일치율은 양쪽 판정이 모두 있는 기준으로만 센다", () => {
    const snapshot = {
      question: "q", hint: null, answer: "a", level: "L1" as const, unitTitle: null, objectiveTitle: "o",
      checkpoints: ["a", "b", "c", "d"].map((id) => ({ id, text: id, critical: false })),
      ai: { a: "met", b: "met", c: "missed" } as const,
    };
    const stats = reviewStats(pairsOf({ snapshot, judgments: { a: "met", b: "missed", c: "missed", d: "met" } }));
    expect(stats).toEqual({ total: 3, same: 2, lenient: 1, strict: 0, rubric: 0, agreement: 67 });
    expect(reviewStats([]).agreement).toBeNull();
  });
});
