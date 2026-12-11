import { describe, expect, it } from "vitest";
import type { Checkpoint, RubricLevel } from "../../shared/objectives";
import {
  LEVEL_QUESTION_TYPES,
  chooseQuestionType,
  planNext,
  synthesisTargets,
  targetCheckpoints,
  type HistoryItem,
  type LastOutcome,
  type Plan,
  type PlannerInput,
} from "./planner";
import {
  DEFAULT_MASTERY_POLICY,
  applyAnswer,
  applyDiagnosticAnswer,
  applySynthesisAnswer,
  initialObjectiveState,
  type Evaluation,
  type MasteryObjective,
  type ObjectiveState,
  type SynthesisState,
} from "./rules";

const cp = (id: string, critical = false): Checkpoint => ({ id, text: `${id} 기준`, critical });
const obj = (id: string, importance: "core" | "supporting" = "core"): MasteryObjective => ({
  id,
  importance,
  rubric: { L1: [cp("L1-1", true), cp("L1-2")], L2: [cp("L2-1", true), cp("L2-2")], L3: [cp("L3-1", true)] },
});
const passedState = (...levels: RubricLevel[]): ObjectiveState => {
  const s = initialObjectiveState();
  for (const lv of levels) s.levels[lv].status = "passed";
  return s;
};
/** 기존 테스트는 진단용 도입 질문 없이 (진단 질문은 아래 별도 테스트) */
const NO_DIAG = { ...DEFAULT_MASTERY_POLICY, diagnostic: false };
const input = (over: Partial<PlannerInput> = {}): PlannerInput => ({
  policy: NO_DIAG,
  objectives: [obj("a"), obj("b"), obj("c", "supporting")],
  states: {},
  synthesis: { status: "untested" },
  history: [],
  lastOutcome: null,
  questionsAsked: 0,
  ...over,
});
const asked = (p: Plan) => {
  if (p.action !== "ask") throw new Error(`expected ask, got ${p.action}`);
  return p;
};

describe("planNext — 심화 순서 (목표 하나를 L1→L2→L3까지 이어서)", () => {
  it("deepens one objective through its levels before moving to the next", () => {
    expect(asked(planNext(input())).objectiveId).toBe("a");
    const p = asked(planNext(input({ states: { a: passedState("L1") } })));
    expect([p.objectiveId, p.level, p.mode]).toEqual(["a", "L2", "sweep"]);
    const q = asked(planNext(input({ states: { a: passedState("L1", "L2") } })));
    expect([q.objectiveId, q.level]).toEqual(["a", "L3"]);
    const r2 = asked(planNext(input({ states: { a: passedState("L1", "L2", "L3") } })));
    expect([r2.objectiveId, r2.level]).toEqual(["b", "L1"]);
  });

  it("supporting objectives stop at L2", () => {
    const states = { a: passedState("L1", "L2", "L3"), b: passedState("L1", "L2", "L3"), c: passedState("L1", "L2") };
    expect(planNext(input({ states, synthesis: { status: "answered" } }))).toEqual({ action: "complete", topicStatus: "mastered" });
    const p = asked(planNext(input({ states: { a: passedState("L1", "L2", "L3"), b: passedState("L1", "L2", "L3"), c: passedState("L1") } })));
    expect([p.objectiveId, p.level]).toEqual(["c", "L2"]);
  });

  it("an L1 gap blocks that objective's higher levels and moves on to the next objective", () => {
    const a = initialObjectiveState();
    a.levels.L1 = { ...a.levels.L1, status: "gap", attempts: 3 };
    const p = asked(planNext(input({ states: { a } })));
    expect([p.objectiveId, p.level]).toEqual(["b", "L1"]);
  });

  it("an L2 gap still lets the learner attempt application (L3) of the same objective", () => {
    const a = passedState("L1");
    a.levels.L2 = { ...a.levels.L2, status: "gap", attempts: 3 };
    const q = asked(planNext(input({ states: { a } })));
    expect([q.objectiveId, q.level, q.mode]).toEqual(["a", "L3", "sweep"]);
  });

  it("is deterministic", () => {
    const i = input({ history: [{ objectiveId: "a", level: "L1", questionType: "definition", mode: "sweep" }] });
    expect(planNext(i)).toEqual(planNext(i));
  });
});

describe("planNext — 재질문·확인·연속 제한", () => {
  const failedA = () => {
    const a = initialObjectiveState();
    a.levels.L1 = { ...a.levels.L1, status: "in_progress", attempts: 1 };
    return a;
  };

  it("re-asks a failed cell with a different question type", () => {
    const history: HistoryItem[] = [{ objectiveId: "a", level: "L1", questionType: "definition", mode: "sweep" }];
    const p = asked(planNext(input({ states: { a: failedA() }, history, lastOutcome: { objectiveId: "a", level: "L1", result: "failed" } })));
    expect([p.objectiveId, p.level, p.mode, p.questionType]).toEqual(["a", "L1", "remediate", "clarification"]);
  });

  it("keeps pressing the same cell until the attempt limit, then moves on", () => {
    const history: HistoryItem[] = [
      { objectiveId: "a", level: "L1", questionType: "definition", mode: "sweep" },
      { objectiveId: "a", level: "L1", questionType: "clarification", mode: "remediate" },
    ];
    const a = failedA();
    a.levels.L1.attempts = 2;
    const p = asked(planNext(input({ states: { a }, history, lastOutcome: { objectiveId: "a", level: "L1", result: "failed" } })));
    expect([p.objectiveId, p.level, p.mode]).toEqual(["a", "L1", "remediate"]);
    const gapA = failedA();
    gapA.levels.L1 = { ...gapA.levels.L1, status: "gap", attempts: 3 };
    const q = asked(planNext(input({ states: { a: gapA }, history, lastOutcome: { objectiveId: "a", level: "L1", result: "failed" } })));
    expect(q.objectiveId).toBe("b");
  });

  it("asks a confirm question on the same cell after an inconclusive answer", () => {
    const a = initialObjectiveState();
    a.levels.L1.status = "in_progress";
    const history: HistoryItem[] = [{ objectiveId: "a", level: "L1", questionType: "definition", mode: "sweep" }];
    const p = asked(planNext(input({ states: { a }, history, lastOutcome: { objectiveId: "a", level: "L1", result: "inconclusive" } })));
    expect([p.objectiveId, p.level, p.mode, p.questionType]).toEqual(["a", "L1", "confirm", "clarification"]);
  });
});

describe("question types", () => {
  it("uses only the types mapped to the level", () => {
    for (const lv of ["L1", "L2", "L3"] as RubricLevel[]) {
      expect(LEVEL_QUESTION_TYPES[lv]).toContain(chooseQuestionType(lv, []));
    }
  });
  it("avoids the two most recent types and prefers less-used ones", () => {
    const h = (t: string): HistoryItem => ({ objectiveId: "x", level: "L2", questionType: t, mode: "sweep" });
    expect(chooseQuestionType("L2", [h("justification"), h("assumption")])).toBe("consistency");
    expect(chooseQuestionType("L2", [h("consistency"), h("justification"), h("assumption")])).toBe("perspective");
  });
  it("respects enabled types and keeps the synthesis type for synthesis questions", () => {
    expect(chooseQuestionType("L3", [], { enabledTypes: ["reflection"] })).toBe("reflection");
    expect(chooseQuestionType("L3", [], { enabledTypes: [] })).toBe("application");
    expect(chooseQuestionType("L3", [], { prefer: "synthesis" })).toBe("synthesis");
    const many = Array.from({ length: 8 }, (_, i): HistoryItem => ({ objectiveId: "x", level: "L3", questionType: LEVEL_QUESTION_TYPES.L3[i % 5], mode: "sweep" }));
    expect(chooseQuestionType("L3", many)).not.toBe("synthesis");
  });
});

describe("targets", () => {
  it("targets unmet checkpoints, critical first", () => {
    const o = obj("a");
    const st = initialObjectiveState();
    expect(targetCheckpoints(o, st, "L1")).toEqual(["L1-1", "L1-2"]);
    st.levels.L1.best = { "L1-1": "met" };
    expect(targetCheckpoints(o, st, "L1")).toEqual(["L1-2"]);
  });
  it("builds synthesis targets from the highest passed level of each objective", () => {
    const t = synthesisTargets([obj("a"), obj("b"), obj("c", "supporting")], { a: passedState("L1", "L2", "L3"), b: passedState("L1"), c: passedState("L1", "L2") });
    expect(t).toEqual(["a:L3-1", "b:L1-1", "c:L2-1"]);
  });
});

describe("synthesis, review, completion, pause", () => {
  const allPassed = () => ({ a: passedState("L1", "L2", "L3"), b: passedState("L1", "L2", "L3"), c: passedState("L1", "L2") });

  it("asks one synthesis question after the sweep when there are 2+ objectives", () => {
    const p = asked(planNext(input({ states: allPassed() })));
    expect(p).toMatchObject({ objectiveId: null, level: "L3", mode: "synthesis", questionType: "synthesis" });
    expect(p.targetCheckpointIds).toHaveLength(3);
  });

  it("reviews gap cells once, then completes with gaps", () => {
    const states = allPassed();
    states.b.levels.L3 = { ...states.b.levels.L3, status: "gap", attempts: 3 };
    const p = asked(planNext(input({ states, synthesis: { status: "answered" } })));
    expect([p.objectiveId, p.level, p.mode]).toEqual(["b", "L3", "review"]);
    states.b.levels.L3.reviewed = true;
    expect(planNext(input({ states, synthesis: { status: "answered" } }))).toEqual({ action: "complete", topicStatus: "completed_with_gaps" });
  });

  it("pauses (not completes) at the session question cap", () => {
    // N = 3 + 3 + 2 + 1 = 9 → cap = min(60, ceil(22.5)) = 23
    expect(planNext(input({ questionsAsked: 23 }))).toEqual({ action: "pause", reason: "session_cap" });
    expect(planNext(input({ questionsAsked: 22 })).action).toBe("ask");
  });
});

// ── 시뮬레이션 하네스 (설계서 8.2의 결정적 버전: AI 대신 고정 페르소나) ──────────────

type Persona = (plan: Extract<Plan, { action: "ask" }>, turn: number) => { answer: string; evaluation: Evaluation };

function simulate(
  objectives: MasteryObjective[],
  persona: Persona,
  start?: { states: Record<string, ObjectiveState>; synthesis: SynthesisState },
  policy = NO_DIAG
) {
  const states: Record<string, ObjectiveState> = JSON.parse(JSON.stringify(start?.states ?? {}));
  let synthesis: SynthesisState = start?.synthesis ?? { status: "untested" };
  const history: HistoryItem[] = [];
  let lastOutcome: LastOutcome = null;
  for (let turn = 0; turn < 500; turn++) {
    const plan = planNext({ objectives, states, synthesis, history, lastOutcome, questionsAsked: history.length, policy });
    if (plan.action !== "ask") return { plan, history, states, synthesis };
    history.push({ objectiveId: plan.objectiveId, level: plan.level, questionType: plan.questionType, mode: plan.mode });
    const { answer, evaluation } = persona(plan, turn);
    if (plan.mode === "diagnostic") {
      Object.assign(states, applyDiagnosticAnswer({ objectives, states, evaluation, answer, policy }).states);
      lastOutcome = { objectiveId: null, level: "L1", result: "skipped" };
      continue;
    }
    if (plan.objectiveId === null) {
      synthesis = applySynthesisAnswer({ checkpoints: plan.targetCheckpointIds.map((id) => cp(id, true)), evaluation, answer }).state;
      lastOutcome = { objectiveId: null, level: "L3", result: synthesis.passed ? "passed" : "failed" };
      continue;
    }
    const o = objectives.find((x) => x.id === plan.objectiveId)!;
    const st = states[o.id] ?? initialObjectiveState();
    const r = applyAnswer({ state: st.levels[plan.level], level: plan.level, checkpoints: o.rubric[plan.level], evaluation, answer, mode: plan.mode });
    states[o.id] = { levels: { ...st.levels, [plan.level]: r.state } };
    lastOutcome = { objectiveId: o.id, level: plan.level, result: r.outcome };
  }
  throw new Error("simulation did not terminate");
}

const quote = (id: string) => `${id}에 대해 근거를 들어 설명합니다`;
const expert: Persona = (plan) => ({
  answer: plan.targetCheckpointIds.map(quote).join(" "),
  evaluation: { results: plan.targetCheckpointIds.map((id) => ({ id, status: "met", evidence: quote(id) })), misconceptions: [], confidence: 0.9 },
});
const avoider: Persona = (plan) => ({
  answer: "모르겠어요",
  evaluation: { results: plan.targetCheckpointIds.map((id) => ({ id, status: "missed" })), misconceptions: [], confidence: 0.9 },
});
const confidentlyWrong: Persona = (plan) => ({
  ...expert(plan),
  evaluation: { ...expert(plan).evaluation, misconceptions: [{ checkpointId: plan.targetCheckpointIds[0], text: "틀린 확신" }] },
});
const hardToRead: Persona = (plan) => ({ ...expert(plan), evaluation: { ...expert(plan).evaluation, confidence: 0.4 } });
const fabricatedQuotes: Persona = (plan) => ({
  answer: "음 잘 모르겠지만 그런 것 같아요",
  evaluation: { results: plan.targetCheckpointIds.map((id) => ({ id, status: "met", evidence: "완벽한 설명" })), misconceptions: [], confidence: 0.95 },
});

describe("simulation personas", () => {
  const objectives = [obj("a"), obj("b"), obj("c", "supporting")];

  it("expert: mastered with the minimum number of questions, L1·L2·L3 all asked, no type repeated 3 times in a row", () => {
    const r = simulate(objectives, expert);
    expect(r.plan).toEqual({ action: "complete", topicStatus: "mastered" });
    expect(r.history).toHaveLength(9); // N = 3 + 3 + 2 + 통합 1
    expect(new Set(r.history.map((h) => h.level))).toEqual(new Set(["L1", "L2", "L3"]));
    for (const h of r.history) expect(LEVEL_QUESTION_TYPES[h.level]).toContain(h.questionType);
    for (let i = 2; i < r.history.length; i++) {
      const [x, y, z] = r.history.slice(i - 2, i + 1).map((h) => h.questionType);
      expect(x === y && y === z).toBe(false);
    }
  });

  it("avoider: never mastered, every cell exhausted within bounds, no infinite loop", () => {
    const r = simulate(objectives, avoider);
    expect(r.plan).toEqual({ action: "complete", topicStatus: "completed_with_gaps" });
    // L1 3회 × 3개 목표 + 복습 1회 × 3 = 12 (L2·L3는 L1 통과 전에는 묻지 않음)
    expect(r.history).toHaveLength(12);
    expect(r.history.every((h) => h.level === "L1")).toBe(true);
  });

  it("confidently wrong: misconceptions keep every objective from passing", () => {
    const r = simulate(objectives, confidentlyWrong);
    expect(r.plan).toMatchObject({ action: "complete", topicStatus: "completed_with_gaps" });
    expect(Object.values(r.states).every((s) => s.levels.L1.status === "gap")).toBe(true);
  });

  it("fabricated evidence from the evaluator never produces mastery", () => {
    const r = simulate(objectives, fabricatedQuotes);
    expect(r.plan).toMatchObject({ topicStatus: "completed_with_gaps" });
  });

  it("hard-to-read answers: one confirm question per cell, then judged", () => {
    const r = simulate(objectives, hardToRead);
    expect(r.plan).toEqual({ action: "complete", topicStatus: "mastered" });
    expect(r.history.filter((h) => h.mode === "confirm")).toHaveLength(8);
  });

});

describe("resume", () => {
  it("continues from saved states without re-asking passed cells", () => {
    const objectives = [obj("a"), obj("b")];
    const states = { a: passedState("L1", "L2"), b: passedState("L1") };
    const r = simulate(objectives, expert, { states, synthesis: { status: "untested" } });
    expect(r.plan).toMatchObject({ topicStatus: "mastered" });
    const cells = r.history.filter((h) => h.objectiveId).map((h) => `${h.objectiveId}:${h.level}`);
    expect(cells).toEqual(["a:L3", "b:L2", "b:L3"]);
  });
});

describe("진단용 도입 질문 (diagnostic)", () => {
  const withDiag = (over: Partial<PlannerInput> = {}) => input({ policy: DEFAULT_MASTERY_POLICY, ...over });

  it("opens a fresh unit with one broad question targeting every objective's L1", () => {
    const p = asked(planNext(withDiag()));
    expect(p).toMatchObject({ objectiveId: null, level: "L1", mode: "diagnostic", questionType: "prior_knowledge" });
    expect(p.targetCheckpointIds).toEqual(["a:L1-1", "a:L1-2", "b:L1-1", "b:L1-2", "c:L1-1", "c:L1-2"]);
  });

  it("is asked only once and never on a unit that already has progress", () => {
    const history: HistoryItem[] = [{ objectiveId: null, level: "L1", questionType: "prior_knowledge", mode: "diagnostic" }];
    expect(asked(planNext(withDiag({ history }))).mode).toBe("sweep");
    expect(asked(planNext(withDiag({ states: { a: passedState("L1") } }))).mode).toBe("sweep");
  });

  it("an expert skips the basic questions they already showed; a novice loses nothing", () => {
    const objectives = [obj("a"), obj("b"), obj("c", "supporting")];
    const knowsAll: Persona = (plan) => ({
      answer: plan.targetCheckpointIds.map(quote).join(" "),
      evaluation: { results: plan.targetCheckpointIds.map((id) => ({ id, status: "met", evidence: quote(id) })), misconceptions: [], confidence: 0.9 },
    });
    const withDiagnostic = simulate(objectives, knowsAll, undefined, DEFAULT_MASTERY_POLICY);
    const without = simulate(objectives, knowsAll);
    expect(withDiagnostic.plan).toEqual({ action: "complete", topicStatus: "mastered" });
    // 진단 1문항이 L1 3문항을 대신한다
    expect(withDiagnostic.history.length).toBe(without.history.length - 3 + 1);
    expect(withDiagnostic.history.filter((h) => h.level === "L1" && h.mode !== "diagnostic")).toEqual([]);

    // 아무것도 모르는 답: 상태 변화·시도 횟수 없음 → 첫 본 질문은 a의 L1 (sweep)
    const states = applyDiagnosticAnswer({
      objectives,
      states: {},
      evaluation: { results: [{ id: "a:L1-1", status: "missed" }], misconceptions: [{ text: "오해" }], confidence: 0.9 },
      answer: "잘 모르겠어요",
    }).states;
    expect(states).toEqual({});
    const history: HistoryItem[] = [{ objectiveId: null, level: "L1", questionType: "prior_knowledge", mode: "diagnostic" }];
    expect(asked(planNext(withDiag({ states, history, lastOutcome: { objectiveId: null, level: "L1", result: "skipped" } })))).toMatchObject({ objectiveId: "a", level: "L1", mode: "sweep" });
  });
});

describe("튜터가 판단하는 힌트", () => {
  const failing = (attempts: number) => {
    const a = initialObjectiveState();
    a.levels.L1 = { ...a.levels.L1, status: "in_progress", attempts };
    return a;
  };
  const failed = (stuck = false): LastOutcome => ({ objectiveId: "a", level: "L1", result: "failed", stuck });

  it("asks without a hint at first and after a single ordinary miss", () => {
    expect(asked(planNext(input())).hintLevel).toBe(0);
    expect(asked(planNext(input({ states: { a: failing(1) }, lastOutcome: failed() }))).hintLevel).toBe(0);
  });

  it("gives a direction hint when the tutor judges the learner stuck, or after repeated misses", () => {
    const stuck = asked(planNext(input({ states: { a: failing(1) }, lastOutcome: failed(true) })));
    expect([stuck.mode, stuck.hintLevel]).toEqual(["remediate", 1]);
    expect(asked(planNext(input({ states: { a: failing(2) }, lastOutcome: failed() }))).hintLevel).toBe(1);
  });

  it("reviews a gap with a step hint, and re-checks a hint-assisted pass without a hint", () => {
    const states = { a: passedState("L1", "L2", "L3"), b: passedState("L1", "L2", "L3"), c: passedState("L1", "L2") };
    states.b.levels.L3 = { ...states.b.levels.L3, status: "gap", attempts: 3 };
    states.a.levels.L2 = { ...states.a.levels.L2, best: { "L2-1": "met" }, assisted: ["L2-1"] };
    const first = asked(planNext(input({ states, synthesis: { status: "answered" } })));
    expect([first.objectiveId, first.level, first.mode, first.hintLevel, first.targetCheckpointIds[0]]).toEqual(["a", "L2", "review", 0, "L2-1"]);
    states.a.levels.L2.reviewed = true;
    const second = asked(planNext(input({ states, synthesis: { status: "answered" } })));
    expect([second.objectiveId, second.level, second.mode, second.hintLevel]).toEqual(["b", "L3", "review", 2]);
  });

  it("a unit with a hint-assisted cell left is completed with gaps, not mastered", () => {
    const states = { a: passedState("L1", "L2", "L3"), b: passedState("L1", "L2", "L3"), c: passedState("L1", "L2") };
    states.c.levels.L1 = { ...states.c.levels.L1, best: { "L1-1": "met" }, assisted: ["L1-1"], reviewed: true };
    expect(planNext(input({ states, synthesis: { status: "answered" } }))).toEqual({ action: "complete", topicStatus: "completed_with_gaps" });
  });
});

describe("진전 중인 칸", () => {
  it("keeps asking a cell that is still in progress past the attempt limit (learner made progress)", () => {
    const a = initialObjectiveState();
    a.levels.L1 = { ...a.levels.L1, status: "in_progress", attempts: 3 };
    const p = asked(planNext(input({ states: { a }, lastOutcome: { objectiveId: "a", level: "L1", result: "failed" } })));
    expect([p.objectiveId, p.level, p.mode, p.hintLevel]).toEqual(["a", "L1", "remediate", 1]);
  });
});

describe("단일 목표 질문 유형", () => {
  it("never picks reflection or synthesis for a single-objective L3 question", async () => {
    const { chooseQuestionType } = await import("./planner");
    const history: Array<{ objectiveId: string | null; level: "L3"; questionType: string }> = [];
    for (let i = 0; i < 8; i++) {
      const t = chooseQuestionType("L3", history as never, { cell: { objectiveId: "1", level: "L3" } });
      expect(["reflection", "synthesis"]).not.toContain(t);
      history.push({ objectiveId: "1", level: "L3", questionType: t });
    }
  });
});
