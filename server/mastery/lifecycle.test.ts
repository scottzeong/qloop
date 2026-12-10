import { describe, expect, it } from "vitest";
import { canContinueSameSession } from "./lifecycle";

const base = { status: "paused", masteryMode: 1, totalQuestions: 5, hasPendingQuestion: true };

describe("canContinueSameSession", () => {
  it("continues a paused mastery session with an unanswered question", () => {
    expect(canContinueSameSession(base)).toBe(true);
    expect(canContinueSameSession({ ...base, status: "active" })).toBe(true);
  });
  it("continues a mastery session that is still preparing its first question", () => {
    expect(canContinueSameSession({ ...base, totalQuestions: 0, hasPendingQuestion: false })).toBe(true);
  });
  it("moves to a new session after the question cap or a finished unit (no pending question)", () => {
    expect(canContinueSameSession({ ...base, hasPendingQuestion: false })).toBe(false);
  });
  it("never continues a completed session", () => {
    expect(canContinueSameSession({ ...base, status: "completed" })).toBe(false);
  });
  it("continues a legacy session only when it has a first question", () => {
    expect(canContinueSameSession({ status: "paused", masteryMode: 0, totalQuestions: 3, hasPendingQuestion: false })).toBe(true);
    expect(canContinueSameSession({ status: "paused", masteryMode: 0, totalQuestions: 0, hasPendingQuestion: false })).toBe(false);
  });
});
