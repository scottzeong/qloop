import { describe, expect, it } from "vitest";
import { extractQuestionText, extractRecentQuestionTypes, isWeakAnswer } from "./answerSignals";

describe("isWeakAnswer", () => {
  it("treats very short answers as weak", () => {
    expect(isWeakAnswer("광합성입니다")).toBe(true);
    expect(isWeakAnswer("")).toBe(true);
  });
  it("treats 'I don't know' style expressions as weak even when long", () => {
    expect(isWeakAnswer("이 부분은 정말 잘 모르겠어서 설명하기가 어렵습니다 죄송합니다")).toBe(true);
    expect(isWeakAnswer("솔직히 이해가 안 되어서 길게 쓰기는 하는데 모르겠어요 정말로")).toBe(true);
  });
  it("treats a substantive answer as not weak", () => {
    expect(
      isWeakAnswer("광합성은 빛에너지를 화학에너지로 바꾸는 과정으로 엽록체에서 일어납니다.")
    ).toBe(false);
  });
  it("uses the boundary of 20 characters", () => {
    expect(isWeakAnswer("가".repeat(19))).toBe(true);
    expect(isWeakAnswer("가".repeat(20))).toBe(false);
  });
  it("ignores surrounding whitespace when measuring length", () => {
    expect(isWeakAnswer("   " + "가".repeat(19) + "   ")).toBe(true);
  });
});

describe("extractQuestionText", () => {
  it("returns the question part after the feedback paragraph", () => {
    const content = "방향은 맞지만 근거가 부족합니다.\n\n광합성에서 빛이 필요한 이유는 무엇인가요?";
    expect(extractQuestionText(content)).toBe("광합성에서 빛이 필요한 이유는 무엇인가요?");
  });
  it("returns the whole text when there is a single paragraph (first question)", () => {
    expect(extractQuestionText("광합성이란 무엇인가요?")).toBe("광합성이란 무엇인가요?");
  });
  it("handles blank lines with spaces and trailing whitespace", () => {
    expect(extractQuestionText("피드백\n \n질문입니다?\n\n")).toBe("질문입니다?");
  });
  it("returns an empty string for empty input", () => {
    expect(extractQuestionText("")).toBe("");
    expect(extractQuestionText("   ")).toBe("");
  });
});

describe("extractRecentQuestionTypes", () => {
  const history = [
    { role: "ai", messageType: "question" }, // 첫 질문(유형 정보 없음)
    { role: "user", messageType: "answer" },
    { role: "ai", messageType: "question:definition" },
    { role: "user", messageType: "answer" },
    { role: "ai", messageType: "question:application" },
    { role: "user", messageType: "answer" },
    { role: "ai", messageType: "question:implication" },
    { role: "user", messageType: "answer" },
  ];

  it("returns the most recent types first, up to the limit", () => {
    expect(extractRecentQuestionTypes(history, 2)).toEqual(["implication", "application"]);
    expect(extractRecentQuestionTypes(history, 3)).toEqual(["implication", "application", "definition"]);
  });
  it("defaults to the last 2 types", () => {
    expect(extractRecentQuestionTypes(history)).toHaveLength(2);
  });
  it("ignores AI messages without a type and user messages", () => {
    expect(extractRecentQuestionTypes([{ role: "ai", messageType: "question" }, { role: "user", messageType: "answer" }])).toEqual([]);
  });
  it("does not treat user messages as question types", () => {
    expect(extractRecentQuestionTypes([{ role: "user", messageType: "question:definition" }])).toEqual([]);
  });
  it("returns an empty list for an empty history", () => {
    expect(extractRecentQuestionTypes([])).toEqual([]);
  });
});
