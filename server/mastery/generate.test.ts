import { describe, expect, it, vi } from "vitest";
import { buildQuestionPrompt, fallbackQuestion, firstQuestionOnly, generateQuestion, parseGeneratedQuestion, type QuestionContext } from "./generate";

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
    expect(system).toContain('Question type "justification": Ask WHY a specific claim holds');
    expect(system).toContain("Oxford or Cambridge supervision");
    expect(system).toContain("Do NOT reveal the checkpoints");
    expect(system).toContain("LEARNER LEVEL: Student");
    expect(user).toContain("HIDDEN CHECKPOINTS");
    expect(user).toContain("- L2-1: 희소성이 절대량이 아니라");
    expect(user).toContain("PRIMARY (the learner has not yet shown this — aim the question squarely at it): L2-1");
    expect(user).toContain("- 희소성은 왜 상대적인 개념일까요?");
  });
  it("builds on the last exchange, hidden diagnosis, established concepts and a bridge to the new idea", () => {
    const { system, user } = buildQuestionPrompt({
      ...ctx,
      mode: "sweep",
      lastExchange: { question: "희소성은 왜 생길까요?", answer: "물건이 적으면 희소해요", missed: ["욕구와의 관계"], misconceptions: ["희소성을 절대량으로 봄"] },
      established: ["기회비용의 이해 (기초 이해)"],
      previousObjectiveTitle: "기회비용의 이해",
    });
    expect(user).toContain("Learner answered: <<<물건이 적으면 희소해요>>>");
    expect(user).toContain("not yet shown or incomplete: 욕구와의 관계");
    expect(user).toContain("never state it): 희소성을 절대량으로 봄");
    expect(user).toContain("- 기회비용의 이해 (기초 이해)");
    expect(system).toContain('moves on from "기회비용의 이해"');
    expect(buildQuestionPrompt(ctx).user).not.toContain("LAST EXCHANGE");
  });
  it("prefers the DB guide for the question type when present", () => {
    const { system } = buildQuestionPrompt({ ...ctx, typeGuide: { name: "justification", purpose: "근거 요구", promptInstruction: "주장 하나를 골라 근거를 묻는다" } });
    expect(system).toContain('Question type "justification": 근거 요구 주장 하나를 골라 근거를 묻는다');
  });
});

describe("튜터 노트", () => {
  it("passes anticipated misconceptions and key connections as hidden tutor notes", () => {
    const { system, user } = buildQuestionPrompt({ ...ctx, tutorNotes: { misconceptions: ["희소성은 개수가 적다는 뜻이다"], connections: ["희소성 때문에 선택이 필요하다"] } });
    expect(user).toContain("TUTOR NOTES (hidden):\nCommon misconceptions about this idea:\n- 희소성은 개수가 적다는 뜻이다");
    expect(user).toContain("Key connections:\n- 희소성 때문에 선택이 필요하다");
    expect(system).toContain("COMMON MISCONCEPTIONS would lead to a wrong prediction");
    expect(buildQuestionPrompt(ctx).user).not.toContain("TUTOR NOTES");
  });
});

describe("튜터 힌트", () => {
  it("asks for a hint of the decided level only when the tutor decided to give one", () => {
    expect(buildQuestionPrompt(ctx).system).not.toContain('"hint"');
    const { system } = buildQuestionPrompt({ ...ctx, hintLevel: 1 });
    expect(system).toContain("DIRECTION HINT (level 1)");
    expect(system).toContain('{"hint":string,"question":string');
    expect(buildQuestionPrompt({ ...ctx, hintLevel: 2 }).system).toContain("STEP HINT (level 2)");
    expect(buildQuestionPrompt({ ...ctx, mode: "synthesis", hintLevel: 2 }).system).not.toContain("STEP HINT");
  });
  it("requires a statement hint when one was decided, and strips a leading label", () => {
    const ok = parseGeneratedQuestion({ hint: "힌트: 물의 양과 사람들이 원하는 정도를 나란히 놓아 보세요.", question: "사막에서는 왜 물이 희소할까요?" }, ["L2-1"], { hintLevel: 1 });
    expect(ok).toMatchObject({ ok: true, hint: "물의 양과 사람들이 원하는 정도를 나란히 놓아 보세요." });
    expect(parseGeneratedQuestion({ question: "사막에서는 왜 물이 희소할까요?" }, ["L2-1"], { hintLevel: 1 }).ok).toBe(false);
    expect(parseGeneratedQuestion({ hint: "양과 욕구를 비교하면 어떨까요?", question: "사막에서는 왜 물이 희소할까요?" }, ["L2-1"], { hintLevel: 1 }).ok).toBe(false);
    expect(parseGeneratedQuestion({ hint: "무시됨", question: "사막에서는 왜 물이 희소할까요?" }, ["L2-1"]).hint).toBeNull();
  });
  it("falls back to a plain question with no hint when generation keeps failing", async () => {
    const r = await generateQuestion(async () => ({ question: "" }), { ...ctx, hintLevel: 1 });
    expect(r).toMatchObject({ source: "fallback", hint: null });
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
  it("keeps only the first question of a bundle when it is long enough", () => {
    expect(firstQuestionOnly("빵을 한 개 더 구우면 추가로 얻는 이익은 무엇일까요? 그리고 어려운 이유는요?")).toBe("빵을 한 개 더 구우면 추가로 얻는 이익은 무엇일까요?");
    expect(firstQuestionOnly("상상해 볼까요? 빵집 주인이 고민해요. 무엇일까요?")).toBeNull();
  });
  it("rejects rote definition questions above L1 but allows a precise one at L1", () => {
    expect(parseGeneratedQuestion({ question: "희소성이란 무엇인가요?" }, ["L2-1"], { level: "L2" }).ok).toBe(false);
    expect(parseGeneratedQuestion({ question: "희소성이란 무엇인가요?" }, ["L1-1"], { level: "L1" }).ok).toBe(true);
    expect(parseGeneratedQuestion({ question: "사막의 물과 바닷가의 물 중 어느 쪽이 더 희소할까요, 그 이유는요?" }, ["L2-1"], { level: "L2" }).ok).toBe(true);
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
