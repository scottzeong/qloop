import { describe, expect, it, vi } from "vitest";
import { buildQuestionPrompt, fallbackQuestion, generateQuestion, parseGeneratedQuestion, type QuestionContext } from "./generate";

const ctx: QuestionContext = {
  unitTitle: "희소성과 선택",
  level: "L2",
  mode: "remediate",
  questionType: "justification",
  objectives: [{ title: "희소성의 이해", statement: "학습자는 희소성이 상대적 개념임을 설명할 수 있다." }],
  checkpoints: [{ id: "L2-1", text: "희소성이 절대량이 아니라 욕구와의 관계로 정해짐을 설명한다" }],
  sourceText: "[[S1]] 희소성은 자원의 절대적인 양이 아니라 욕구와의 관계에서 결정된다.",
  languageName: "Korean",
  learnerLevelInstruction: "\n\nLEARNER LEVEL: Student",
  previousQuestions: ["희소성은 왜 상대적인 개념일까요?"],
};

describe("buildQuestionPrompt", () => {
  it("gives level, mode and type guidance with hidden checkpoints and previous questions", () => {
    const { system, user } = buildQuestionPrompt(ctx);
    expect(system).toContain("L2 deeper reasoning");
    expect(system).toContain("from a DIFFERENT angle");
    expect(system).toContain('Question type "justification": Ask the learner to give a reason or evidence');
    expect(system).toContain("Do NOT reveal the checkpoints");
    expect(system).toContain("LEARNER LEVEL: Student");
    expect(user).toContain("HIDDEN CHECKPOINTS");
    expect(user).toContain("- L2-1: 희소성이 절대량이 아니라");
    expect(user).toContain("- 희소성은 왜 상대적인 개념일까요?");
  });
  it("prefers the DB guide for the question type when present", () => {
    const { system } = buildQuestionPrompt({ ...ctx, typeGuide: { name: "justification", purpose: "근거 요구", promptInstruction: "주장 하나를 골라 근거를 묻는다" } });
    expect(system).toContain('Question type "justification": 근거 요구 주장 하나를 골라 근거를 묻는다');
  });
});

describe("parseGeneratedQuestion", () => {
  it("accepts a single concrete question and keeps only planned targets", () => {
    const r = parseGeneratedQuestion({ question: "“사막에서 물이 희소한 이유를 설명해 볼래요?”", targetCheckpointIds: ["L2-1", "L9-9"] }, ["L2-1"]);
    expect(r).toMatchObject({ ok: true, question: "사막에서 물이 희소한 이유를 설명해 볼래요?", targetCheckpointIds: ["L2-1"] });
  });
  it("falls back to the planned targets when the model omits them", () => {
    expect(parseGeneratedQuestion({ question: "희소성이 왜 상대적일까요?" }, ["L2-1", "L2-2"]).targetCheckpointIds).toEqual(["L2-1", "L2-2"]);
  });
  it("rejects document references, multiple questions and empty output", () => {
    expect(parseGeneratedQuestion({ question: "자료에 따르면 희소성은 무엇인가요?" }, ["L2-1"]).ok).toBe(false);
    expect(parseGeneratedQuestion({ question: "희소성이란? 왜 그럴까요? 예를 들면?" }, ["L2-1"]).ok).toBe(false);
    expect(parseGeneratedQuestion({}, ["L2-1"]).ok).toBe(false);
  });
});

describe("generateQuestion", () => {
  it("retries with feedback, then succeeds", async () => {
    const invoke = vi.fn().mockResolvedValueOnce({ question: "본문에서 희소성은?" }).mockResolvedValueOnce({ question: "물이 많은 곳에서도 희소할 수 있을까요?", targetCheckpointIds: ["L2-1"] });
    const r = await generateQuestion(invoke, ctx);
    expect(r).toMatchObject({ source: "ai", question: "물이 많은 곳에서도 희소할 수 있을까요?", calls: 2 });
    expect(invoke.mock.calls[1][0]).toContain("refers to the document");
  });
  it("uses a level template when generation keeps failing, so learning never stops", async () => {
    const r = await generateQuestion(vi.fn().mockRejectedValue(new Error("x")), ctx);
    expect(r.source).toBe("fallback");
    expect(r.question).toBe('"희소성의 이해"이(가) 왜 그런지, 이유나 근거를 들어 설명해 주세요.');
    expect(r.targetCheckpointIds).toEqual(["L2-1"]);
  });
  it("does not retry past the deadline", async () => {
    const invoke = vi.fn().mockResolvedValue({});
    await generateQuestion(invoke, ctx, { deadline: 1, now: () => 2 });
    expect(invoke).toHaveBeenCalledTimes(1);
  });
});

describe("fallbackQuestion", () => {
  it("covers every level, synthesis and non-Korean output", () => {
    const o = [{ title: "수요", statement: "" }, { title: "공급", statement: "" }];
    expect(fallbackQuestion({ level: "L1", mode: "sweep", objectives: o, languageName: "Korean" })).toBe('"수요"에 대해 자신의 말로 설명해 주세요.');
    expect(fallbackQuestion({ level: "L3", mode: "sweep", objectives: o, languageName: "Korean" })).toContain("새로운 상황에 적용");
    expect(fallbackQuestion({ level: "L1", mode: "diagnostic", objectives: o, languageName: "Korean", unitTitle: "희소성" })).toContain("\"희소성\"에 대해 이미 알고 있거나");
    expect(fallbackQuestion({ level: "L3", mode: "synthesis", objectives: o, languageName: "Korean" })).toBe('"수요", "공급"이(가) 서로 어떻게 연결되는지 하나의 예를 들어 설명해 주세요.');
    expect(fallbackQuestion({ level: "L1", mode: "sweep", objectives: o, languageName: "English" })).toBe('Explain "수요" in your own words.');
  });
});
