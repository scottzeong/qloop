import { describe, expect, it, vi } from "vitest";
import type { Checkpoint } from "../../shared/objectives";
import { answerMasteryTurn, startMasteryTurn, type EvaluationRecord, type MasteryQuestionRecord, type MasteryTurnDeps } from "./turn";
import type { UnitMastery, UnitObjective } from "./store";
import { DEFAULT_MASTERY_POLICY, type MasteryPolicy } from "./rules";

const cp = (id: string, critical = false): Checkpoint => ({ id, text: `${id} 기준`, critical });
const objective = (id: string, importance: "core" | "supporting"): UnitObjective => ({
  id,
  key: `lo${id}`,
  title: `목표${id}`,
  statement: `학습자는 목표${id}를 설명할 수 있다.`,
  importance,
  sources: [{ documentId: 1, chunkIdx: [0] }],
  rubric: { L1: [cp("L1-1", true)], L2: [cp("L2-1", true)], L3: [cp("L3-1", true)] },
});

const GOOD = "정답 근거를 들어 설명합니다";

/** 기존 테스트는 진단용 도입 질문 없이 (진단 질문은 아래 별도 테스트) */
const NO_DIAG: MasteryPolicy = { ...DEFAULT_MASTERY_POLICY, diagnostic: false };

function makeDeps(opts: { objectives?: UnitObjective[]; evaluate?: MasteryTurnDeps["evaluateInvoke"]; policy?: MasteryPolicy } = {}) {
  const objectives = opts.objectives ?? [objective("11", "core"), objective("12", "supporting")];
  let saved: UnitMastery | null = null;
  const questions: MasteryQuestionRecord[] = [];
  const evaluations: EvaluationRecord[] = [];
  let n = 0;
  const deps: MasteryTurnDeps = {
    loadObjectives: async () => ({ version: 1, objectives }),
    loadMastery: async () => saved,
    saveMastery: async (m) => {
      saved = JSON.parse(JSON.stringify(m));
    },
    loadSourceText: async () => "[[S1]] 원문",
    listSessionQuestions: async () => questions.map((q) => ({ ...q })),
    saveQuestion: async (q) => {
      const id = ++n;
      questions.push({ ...q, id, outcome: null });
      return id;
    },
    saveEvaluation: async (e) => {
      evaluations.push(e);
      const q = questions.find((x) => x.id === e.questionId);
      if (q) q.outcome = e.outcome;
    },
    typeGuide: async () => null,
    evaluateInvoke:
      opts.evaluate ??
      (async (_s, user) => {
        const ids = Array.from(user.matchAll(/^- (\S+) \[TARGET\]/gm)).map((m) => m[1]);
        return { results: ids.map((id) => ({ id, status: "met", evidence: GOOD })), confidence: 0.9, shortFeedback: "방향이 맞아요." };
      }),
    generateInvoke: vi.fn(async () => ({ question: `질문 ${n + 1}번은 무엇일까요?` })),
    now: () => 0,
    policy: opts.policy ?? NO_DIAG,
  };
  return { deps, questions, evaluations, saved: () => saved };
}

const ctx = { unitTitle: "희소성", languageName: "Korean", startedAt: 0 };

describe("startMasteryTurn", () => {
  it("asks the first planned question (L1 of the first objective) and saves it", async () => {
    const { deps, questions, saved } = makeDeps();
    const r = await startMasteryTurn(deps, ctx);
    expect(r.next).toMatchObject({ kind: "question", plan: { objectiveId: "11", level: "L1", mode: "sweep" } });
    expect(questions).toHaveLength(1);
    expect(questions[0]).toMatchObject({ objectiveId: "11", level: "L1", targetCheckpointIds: ["L1-1"] });
    expect(r.progress).toMatchObject({ total: 6, passed: 0 }); // core 3 + supporting 2 + 통합 1
    expect(saved()?.objectiveIds).toEqual(["11", "12"]);
  });
});

describe("answerMasteryTurn", () => {
  it("evaluates the pending question, passes the cell and deepens the same objective", async () => {
    const { deps, evaluations, saved } = makeDeps();
    await startMasteryTurn(deps, ctx);
    const r = await answerMasteryTurn(deps, ctx, GOOD);
    expect(r).toMatchObject({ outcome: "passed", feedback: "방향이 맞아요." });
    expect(r.next).toMatchObject({ kind: "question", plan: { objectiveId: "11", level: "L2" } }); // 같은 목표를 한 단계 더 깊게
    expect(evaluations[0]).toMatchObject({ questionId: 1, outcome: "passed", passed: true, coverage: 1 });
    expect(saved()?.states["11"].levels.L1.status).toBe("passed");
    expect(r.progress.passed).toBe(1);
  });

  it("passes the learner's last answer and the hidden diagnosis to the next question", async () => {
    const { deps } = makeDeps({
      evaluate: async () => ({
        results: [{ id: "L1-1", status: "partial", evidence: "적으면 희소" }],
        misconceptions: [{ checkpointId: "L1-1", text: "희소성을 절대량으로 봄" }],
        confidence: 0.9,
        shortFeedback: "핵심에 다가가고 있어요.",
      }),
    });
    await startMasteryTurn(deps, ctx);
    await answerMasteryTurn(deps, ctx, "물건이 적으면 희소해요");
    const calls = (deps.generateInvoke as ReturnType<typeof vi.fn>).mock.calls;
    const user = calls[calls.length - 1][1] as string;
    expect(user).toContain("Learner answered: <<<물건이 적으면 희소해요>>>");
    expect(user).toContain("not yet shown or incomplete: L1-1 기준");
    expect(user).toContain("희소성을 절대량으로 봄");
  });

  it("keeps the state and asks a confirm question when evaluation fails", async () => {
    const { deps, evaluations, saved } = makeDeps({ evaluate: async () => Promise.reject(new Error("timeout")) });
    await startMasteryTurn(deps, ctx);
    const r = await answerMasteryTurn(deps, ctx, GOOD);
    expect(r.outcome).toBe("inconclusive");
    expect(r.next).toMatchObject({ kind: "question", plan: { objectiveId: "11", level: "L1", mode: "confirm" } });
    expect(evaluations[0]).toMatchObject({ outcome: "inconclusive", passed: false });
    expect(saved()?.states["11"].levels.L1.status).toBe("untested");
  });

  it("does not pass an answer whose evidence the evaluator made up", async () => {
    const { deps } = makeDeps();
    await startMasteryTurn(deps, ctx);
    const r = await answerMasteryTurn(deps, ctx, "잘 모르겠어요");
    expect(r.outcome).toBe("failed");
    expect(r.next).toMatchObject({ kind: "question", plan: { objectiveId: "11", level: "L1", mode: "remediate" } });
  });

  it("runs to mastery, and reopening the finished unit in a new session starts a review without erasing progress", async () => {
    const { deps, questions, saved } = makeDeps();
    let r = await startMasteryTurn(deps, ctx);
    for (let i = 0; i < 20 && r.next.kind === "question"; i++) r = await answerMasteryTurn(deps, ctx, GOOD);
    expect(r.next).toMatchObject({ kind: "complete", topicStatus: "mastered" });
    expect(questions).toHaveLength(6);
    expect(saved()).toMatchObject({ topicStatus: "mastered" });
    expect(saved()?.masteredAt).not.toBeNull();

    questions.length = 0; // 새 세션
    const again = await startMasteryTurn(deps, ctx);
    expect(again.next).toMatchObject({ kind: "question", plan: { mode: "review" } });
    expect(again.progress.passed).toBe(6);
    expect(saved()).toMatchObject({ topicStatus: "mastered", resetCount: 0 });
  });

  it("evaluates a synthesis question against the qualified checkpoints", async () => {
    const { deps, questions } = makeDeps();
    let r = await startMasteryTurn(deps, ctx);
    for (let i = 0; i < 5; i++) r = await answerMasteryTurn(deps, ctx, GOOD); // L1×2, L2×2, L3×1 다음이 통합
    expect(r.next).toMatchObject({ kind: "question", plan: { objectiveId: null, mode: "synthesis" } });
    expect(questions.at(-1)?.targetCheckpointIds).toEqual(["11:L3-1", "12:L2-1"]);
    r = await answerMasteryTurn(deps, ctx, GOOD);
    expect(r.next).toMatchObject({ kind: "complete", topicStatus: "mastered" });
  });

  it("reports gaps by objective and level when the unit ends with gaps", async () => {
    const { deps } = makeDeps({ objectives: [objective("11", "core")] });
    let r = await startMasteryTurn(deps, ctx);
    for (let i = 0; i < 10 && r.next.kind === "question"; i++) r = await answerMasteryTurn(deps, ctx, "모르겠어요");
    expect(r.next).toMatchObject({ kind: "complete", topicStatus: "completed_with_gaps" });
    if (r.next.kind === "complete") expect(r.next.message).toContain("- 목표11: 기초 이해, 심화 추론, 응용");
  });
});

describe("진단용 도입 질문 턴", () => {
  it("opens with a broad question, credits what the answer shows and skips those basic questions", async () => {
    const { deps, questions, evaluations, saved } = makeDeps({ policy: DEFAULT_MASTERY_POLICY });
    const first = await startMasteryTurn(deps, ctx);
    expect(first.next.kind).toBe("question");
    expect(questions[0]).toMatchObject({ objectiveId: null, level: "L1", mode: "diagnostic", questionType: "prior_knowledge", targetCheckpointIds: ["11:L1-1", "12:L1-1"] });

    const r = await answerMasteryTurn(deps, ctx, GOOD);
    expect(r.outcome).toBe("passed");
    expect(evaluations[0]).toMatchObject({ objectiveId: null, outcome: "passed" });
    expect(saved()!.states["11"].levels.L1).toMatchObject({ status: "passed", attempts: 0 });
    // 두 목표의 L1을 이미 보였으므로 다음은 첫 목표의 L2
    expect(questions[1]).toMatchObject({ objectiveId: "11", level: "L2", mode: "sweep" });
  });

  it("an \"I don't know\" costs nothing: the sweep starts at L1 with no attempt used", async () => {
    const { deps, questions, saved } = makeDeps({
      policy: DEFAULT_MASTERY_POLICY,
      evaluate: async (_s, user) => ({
        results: Array.from(user.matchAll(/^- (\S+) \[TARGET\]/gm)).map((m) => ({ id: m[1], status: "missed" })),
        misconceptions: [],
        confidence: 0.9,
        shortFeedback: "괜찮아요, 함께 알아봐요.",
      }),
    });
    await startMasteryTurn(deps, ctx);
    const r = await answerMasteryTurn(deps, ctx, "잘 모르겠어요");
    expect(r.outcome).toBe("skipped");
    expect(r.feedback).toBe("괜찮아요, 함께 알아봐요.");
    expect(questions[1]).toMatchObject({ objectiveId: "11", level: "L1", mode: "sweep" });
    expect(saved()!.states["11"]?.levels.L1.attempts ?? 0).toBe(0);
  });
});

describe("튜터 힌트 흐름", () => {
  it("when the tutor judges the learner stuck, the next question carries a hint; a pass with it is recorded as assisted", async () => {
    let call = 0;
    const { deps, questions, evaluations, saved } = makeDeps({
      objectives: [objective("11", "supporting")],
      evaluate: async (_s, user) => {
        call++;
        const ids = Array.from(user.matchAll(/^- (\S+) \[TARGET\]/gm)).map((m) => m[1]);
        if (call === 1) return { results: ids.map((id) => ({ id, status: "missed" })), confidence: 0.9, shortFeedback: "아직이에요.", stuck: true };
        expect(user).toContain("HINT GIVEN WITH THE QUESTION (by the tutor):\n양과 원하는 정도를 비교해 보세요.");
        return { results: ids.map((id) => ({ id, status: "met", evidence: GOOD })), confidence: 0.9, shortFeedback: "스스로 비교했어요." };
      },
    });
    deps.generateInvoke = vi.fn(async (system: string) =>
      system.includes('"hint"') ? { hint: "양과 원하는 정도를 비교해 보세요.", question: "사막에서는 왜 물이 귀할까요?" } : { question: "희소하다는 건 어떤 뜻일까요?" }
    );
    await startMasteryTurn(deps, ctx);
    const r1 = await answerMasteryTurn(deps, ctx, "모르겠어요");
    expect(r1.next).toMatchObject({ kind: "question", hint: "양과 원하는 정도를 비교해 보세요.", plan: { mode: "remediate", hintLevel: 1 } });
    expect(r1.next.kind === "question" && r1.next.question).toBe("> 💡 **힌트** — 양과 원하는 정도를 비교해 보세요.\n\n사막에서는 왜 물이 귀할까요?");
    expect(questions[1]).toMatchObject({ hintLevel: 1, hintText: "양과 원하는 정도를 비교해 보세요.", questionText: "사막에서는 왜 물이 귀할까요?" });
    expect(evaluations[0]).toMatchObject({ hintLevel: 0, stuck: true });
    const r2 = await answerMasteryTurn(deps, ctx, GOOD);
    expect(r2.outcome).toBe("passed");
    expect(evaluations[1]).toMatchObject({ hintLevel: 1, passed: true });
    expect(saved()?.states["11"].levels.L1.assisted).toEqual(["L1-1"]);
    expect(r2.progress).toMatchObject({ passed: 1, assisted: 1 });
  });
});

describe("완료 메시지 표시", () => {
  it("separates the gap list and the hint-assisted list with blank lines (markdown)", async () => {
    const { completionMessage } = await import("./turn");
    const { initialObjectiveState } = await import("./rules");
    const st = initialObjectiveState();
    st.levels.L1 = { ...st.levels.L1, status: "passed", best: { "L1-1": "met" }, assisted: ["L1-1"] };
    st.levels.L2 = { ...st.levels.L2, status: "passed", best: { "L2-1": "met" } };
    st.levels.L3 = { ...st.levels.L3, status: "gap", best: { "L3-1": "partial" } };
    const obj = { id: "1", key: "lo1", title: "희소성과 선택", statement: "s", importance: "core", sources: [], rubric: { L1: [{ id: "L1-1", text: "a", critical: true }], L2: [{ id: "L2-1", text: "b", critical: true }], L3: [{ id: "L3-1", text: "c", critical: true }] } } as never;
    const msg = completionMessage("completed_with_gaps", [obj], { version: 1, objectiveIds: ["1"], states: { "1": st }, synthesis: { status: "untested" }, topicStatus: "completed_with_gaps", resetCount: 0, masteredAt: null } as never);
    expect(msg).toContain("**아직 기준에 못 미친 부분**\n- 희소성과 선택: 응용\n\n**힌트의 도움을 받아 통과한 부분**");
    expect(msg).toContain("- 희소성과 선택: 기초 이해\n\n이 부분들은 복습할 때 다시 다뤄요.");
  });
});

describe("인터넷 자료 참고 (Open QLoop)", () => {
  it("관련 부분을 질문 생성에만 넘기고 채점에는 넘기지 않는다", async () => {
    const { deps } = makeDeps();
    deps.loadReference = vi.fn(async () => ({ text: "[W1]\n인터넷 자료 문단", sources: { W1: [{ title: "통계청", url: "https://example.org/a" }] } }));
    const evaluate = vi.fn(deps.evaluateInvoke);
    deps.evaluateInvoke = evaluate;
    const ctx = { unitTitle: "단원", languageName: "Korean", startedAt: 0 };
    await startMasteryTurn(deps, ctx);
    const generate = vi.mocked(deps.generateInvoke);
    expect(generate.mock.calls[0][1]).toContain("인터넷 자료 문단");
    expect(generate.mock.calls[0][0]).toContain("the SOURCE TEXT wins");
    await answerMasteryTurn(deps, ctx, GOOD);
    expect(evaluate.mock.calls.flat().join("")).not.toContain("인터넷 자료 문단");
  });

  it("관련 부분이 없으면 지침도 넣지 않고, 도입 질문에서는 찾지 않는다", async () => {
    const ctx = { unitTitle: "단원", languageName: "Korean", startedAt: 0 };
    const none = makeDeps().deps;
    none.loadReference = async () => ({ text: "", sources: {} });
    await startMasteryTurn(none, ctx);
    expect(vi.mocked(none.generateInvoke).mock.calls[0].join("")).not.toContain("SUPPLEMENTARY MATERIAL");
    const diag = makeDeps({ policy: DEFAULT_MASTERY_POLICY }).deps;
    diag.loadReference = vi.fn(async () => ({ text: "x", sources: {} }));
    await startMasteryTurn(diag, ctx);
    expect(diag.loadReference).not.toHaveBeenCalled();
  });
});
