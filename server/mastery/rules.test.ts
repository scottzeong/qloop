import { describe, expect, it } from "vitest";
import type { Checkpoint } from "../../shared/objectives";
import {
  applyAnswer,
  applyDiagnosticAnswer,
  applySynthesisAnswer,
  computeProgress,
  demoteUnsupported,
  emptyLevelState,
  evidenceInAnswer,
  initialObjectiveState,
  isAssisted,
  isObjectiveMastered,
  judge,
  listGaps,
  requiredLevels,
  sessionQuestionCap,
  type Evaluation,
  type MasteryObjective,
} from "./rules";

const cp = (id: string, critical = false): Checkpoint => ({ id, text: `${id} 기준`, critical });
const L1 = [cp("L1-1", true), cp("L1-2")];
const ANSWER = "희소성은 욕구에 비해 자원이 부족한 상태입니다. 그래서 선택이 필요합니다.";
const met = (id: string, evidence = "욕구에 비해 자원이 부족한 상태") => ({ id, status: "met" as const, evidence });
const ev = (results: Evaluation["results"], extra: Partial<Evaluation> = {}): Evaluation => ({
  results,
  misconceptions: [],
  confidence: 0.9,
  ...extra,
});

describe("judge (커버리지·통과)", () => {
  const five = ["a", "b", "c", "d", "e"].map((id) => cp(id));
  it("passes exactly at θ and fails just below", () => {
    const at = judge(five, (id) => (id === "e" ? "missed" : "met"), 0.8);
    expect(at).toMatchObject({ coverage: 0.8, passed: true });
    const below = judge(five.slice(0, 4), (id) => (id === "d" ? "missed" : "met"), 0.8);
    expect(below).toMatchObject({ coverage: 0.75, passed: false });
  });
  it("fails when a critical checkpoint is missed even if coverage is high", () => {
    const cps = [cp("k", true), ...Array.from({ length: 9 }, (_, i) => cp(`n${i}`))];
    const j = judge(cps, (id) => (id === "k" ? "missed" : "met"), 0.8);
    expect(j.coverage).toBeGreaterThanOrEqual(0.8);
    expect(j).toMatchObject({ passed: false, criticalMissed: ["k"] });
  });
  it("weights critical checkpoints double and counts partial as half", () => {
    expect(judge(L1, (id) => (id === "L1-1" ? "met" : "partial"), 0.8).coverage).toBe(0.833);
  });
  it("fails while misconceptions are open and ignores invalid checkpoints", () => {
    expect(judge(L1, () => "met", 0.8, { openMisconceptions: 1 }).passed).toBe(false);
    expect(judge(L1, (id) => (id === "L1-1" ? "met" : "missed"), 0.8, { invalid: ["L1-2"] })).toMatchObject({ coverage: 1, scored: 1, passed: true });
  });
});

describe("근거 인용 검사", () => {
  it("accepts quotes regardless of spacing/punctuation and small ending changes", () => {
    expect(evidenceInAnswer("욕구에 비해 자원이 부족한 상태", ANSWER)).toBe(true);
    expect(evidenceInAnswer("욕구에비해, 자원이 부족한 상태!", ANSWER)).toBe(true);
    expect(evidenceInAnswer("그래서 선택이 필요하다", ANSWER)).toBe(true);
  });
  it("rejects missing or invented quotes", () => {
    expect(evidenceInAnswer(undefined, ANSWER)).toBe(false);
    expect(evidenceInAnswer("기회비용은 포기한 것 중 가장 큰 가치", ANSWER)).toBe(false);
  });
  it("demotes met without a real quote to partial", () => {
    const r = demoteUnsupported([met("L1-1"), met("L1-2", "가격이 오르면 수요가 줄어든다")], ANSWER);
    expect(r.results.map((x) => x.status)).toEqual(["met", "partial"]);
    expect(r.demoted).toEqual(["L1-2"]);
  });
});

describe("applyAnswer (칸 상태 전이)", () => {
  const base = { level: "L1" as const, checkpoints: L1, answer: ANSWER, mode: "sweep" as const };

  it("passes when all checkpoints are met with evidence", () => {
    const r = applyAnswer({ ...base, state: emptyLevelState(), evaluation: ev([met("L1-1"), met("L1-2", "선택이 필요합니다")]) });
    expect(r).toMatchObject({ outcome: "passed", coverage: 1 });
    expect(r.state).toMatchObject({ status: "passed", attempts: 1 });
  });

  it("accumulates the best status per checkpoint across attempts", () => {
    const first = applyAnswer({ ...base, state: emptyLevelState(), evaluation: ev([met("L1-1"), { id: "L1-2", status: "missed" }]) });
    expect(first).toMatchObject({ outcome: "failed", coverage: 0.667 });
    const second = applyAnswer({ ...base, state: first.state, mode: "remediate", evaluation: ev([met("L1-2", "선택이 필요합니다")]) });
    expect(second).toMatchObject({ outcome: "passed", coverage: 1 });
    expect(second.state.attempts).toBe(2);
  });

  it("holds judgement on low confidence without counting an attempt, then judges the confirm answer", () => {
    const low = ev([{ id: "L1-1", status: "missed" }, { id: "L1-2", status: "missed" }], { confidence: 0.4 });
    const r1 = applyAnswer({ ...base, state: emptyLevelState(), evaluation: low });
    expect(r1.outcome).toBe("inconclusive");
    expect(r1.state).toMatchObject({ status: "in_progress", attempts: 0 });
    const r2 = applyAnswer({ ...base, state: r1.state, mode: "confirm", evaluation: low });
    expect(r2.outcome).toBe("failed");
    expect(r2.state.attempts).toBe(1);
  });

  it("becomes gap after the max attempts, and a failed review is final", () => {
    let st = emptyLevelState();
    const miss = ev([{ id: "L1-1", status: "missed" }]);
    const outcomes: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = applyAnswer({ ...base, state: st, evaluation: miss });
      st = r.state;
      outcomes.push(r.outcome);
    }
    expect(outcomes).toEqual(["failed", "failed", "gap"]);
    const review = applyAnswer({ ...base, state: st, mode: "review", evaluation: miss });
    expect(review.state).toMatchObject({ status: "gap", reviewed: true, attempts: 4 });
    // 복습의 확인 질문도 한 번뿐
    const viaConfirm = applyAnswer({ ...base, state: st, mode: "confirm", evaluation: miss });
    expect(viaConfirm.state).toMatchObject({ status: "gap", reviewed: true });
  });

  it("a review can still pass the cell", () => {
    const gap = { ...emptyLevelState(), status: "gap" as const, attempts: 3 };
    const r = applyAnswer({ ...base, state: gap, mode: "review", evaluation: ev([met("L1-1"), met("L1-2", "선택이 필요합니다")]) });
    expect(r.state.status).toBe("passed");
  });

  it("blocks the pass while a misconception is open and clears it once the checkpoint is met cleanly", () => {
    const wrong = ev([met("L1-1"), met("L1-2", "선택이 필요합니다")], { misconceptions: [{ checkpointId: "L1-1", text: "자원이 많으면 희소하다" }] });
    const r1 = applyAnswer({ ...base, state: emptyLevelState(), evaluation: wrong });
    expect(r1.outcome).toBe("failed");
    expect(r1.state.misconceptions).toEqual(["L1-1"]);
    const r2 = applyAnswer({ ...base, state: r1.state, mode: "remediate", evaluation: ev([met("L1-1")]) });
    expect(r2.outcome).toBe("passed");
    expect(r2.state.misconceptions).toEqual([]);
  });

  it("tracks misconceptions that are not tied to a checkpoint", () => {
    const r1 = applyAnswer({ ...base, state: emptyLevelState(), evaluation: ev([met("L1-1"), met("L1-2", "선택이 필요합니다")], { misconceptions: [{ text: "?" }] }) });
    expect(r1.state.misconceptions).toEqual(["*"]);
    const r2 = applyAnswer({ ...base, state: r1.state, mode: "remediate", evaluation: ev([]) });
    expect(r2.outcome).toBe("passed");
  });

  it("does not pass on demoted (unquoted) met results", () => {
    const r = applyAnswer({ ...base, state: emptyLevelState(), evaluation: ev([met("L1-1", "지어낸 인용"), met("L1-2", "또 지어낸 인용")]) });
    expect(r.outcome).toBe("failed");
    expect(r.demoted).toEqual(["L1-1", "L1-2"]);
  });

  it("excludes invalid checkpoints and skips a level whose checkpoints are all invalid", () => {
    const r1 = applyAnswer({ ...base, state: emptyLevelState(), evaluation: ev([met("L1-1"), { id: "L1-2", status: "invalid" }]) });
    expect(r1.outcome).toBe("passed");
    expect(r1.state.invalid).toEqual(["L1-2"]);
    const r2 = applyAnswer({ ...base, state: emptyLevelState(), evaluation: ev([{ id: "L1-1", status: "invalid" }, { id: "L1-2", status: "invalid" }]) });
    expect(r2.outcome).toBe("skipped");
  });

  it("ignores results for checkpoints outside this level", () => {
    const r = applyAnswer({ ...base, state: emptyLevelState(), evaluation: ev([met("L2-1"), met("L1-2", "선택이 필요합니다")]) });
    expect(r.outcome).toBe("failed");
    expect(Object.keys(r.state.best)).toEqual(["L1-2"]);
  });
});

describe("학습목표·진행 칸", () => {
  const objs: MasteryObjective[] = [
    ...["a", "b", "c"].map((id) => ({ id, importance: "core" as const, rubric: { L1, L2: [cp("L2-1", true)], L3: [cp("L3-1", true)] } })),
    ...["d", "e"].map((id) => ({ id, importance: "supporting" as const, rubric: { L1, L2: [cp("L2-1", true)], L3: [cp("L3-1", true)] } })),
  ];

  it("requires L3 for core and L2 for supporting objectives", () => {
    expect(requiredLevels("core")).toEqual(["L1", "L2", "L3"]);
    expect(requiredLevels("supporting")).toEqual(["L1", "L2"]);
  });

  it("computes N = 3×core + 2×supporting + 1 and the question range", () => {
    const p = computeProgress(objs, {}, { status: "untested" });
    expect(p).toMatchObject({ total: 14, passed: 0, minQuestions: 14, expectedQuestions: 19, maxQuestions: 35 });
    expect(sessionQuestionCap(40)).toBe(60);
    expect(sessionQuestionCap(3)).toBe(15); // 학습목표 1개 단원도 재질문·심화할 여유
  });

  it("counts passed cells, gaps and the answered synthesis", () => {
    const a = initialObjectiveState();
    a.levels.L1.status = "passed";
    a.levels.L2.status = "gap";
    const p = computeProgress(objs, { a }, { status: "answered", passed: false });
    expect(p).toMatchObject({ passed: 2, gaps: 1 });
    expect(listGaps(objs.slice(0, 1), { a })).toEqual([
      { objectiveId: "a", level: "L2", reason: "gap" },
      { objectiveId: "a", level: "L3", reason: "untested" }, // L2 gap이어도 L3는 시도 가능
    ]);
  });

  it("judges a synthesis answer against qualified checkpoints", () => {
    const cps = [cp("a:L2-1", true), cp("b:L2-1", true)];
    const r = applySynthesisAnswer({ checkpoints: cps, answer: ANSWER, evaluation: ev([met("a:L2-1"), met("b:L2-1", "선택이 필요합니다")]) });
    expect(r.state).toEqual({ status: "answered", passed: true, coverage: 1 });
  });
});

describe("applyDiagnosticAnswer (진단용 도입 질문)", () => {
  const objectives = [
    { id: "a", importance: "core" as const, rubric: { L1, L2: [cp("L2-1", true)], L3: [cp("L3-1", true)] } },
    { id: "b", importance: "supporting" as const, rubric: { L1, L2: [cp("L2-1", true)], L3: [] } },
  ];
  const at = (id: string) => ({ ...met(id), id });

  it("passes L1 of objectives the answer already covers, without counting an attempt", () => {
    const r = applyDiagnosticAnswer({
      objectives,
      states: {},
      evaluation: ev([at("a:L1-1"), { ...met("x", "선택이 필요합니다"), id: "a:L1-2" }, { id: "b:L1-1", status: "partial", evidence: "자원이 부족한" }]),
      answer: ANSWER,
    });
    expect(r.credited).toEqual(["a"]);
    expect(r.states.a.levels.L1).toMatchObject({ status: "passed", attempts: 0 });
    // 부분적으로 드러난 목표는 기록만 (상태·시도 그대로) → 본 질문에서 이어서 채운다
    expect(r.states.b.levels.L1).toMatchObject({ status: "untested", attempts: 0, best: { "L1-1": "partial" } });
  });

  it("changes nothing for a low-confidence or empty answer and never records misconceptions", () => {
    const low = applyDiagnosticAnswer({ objectives, states: {}, evaluation: ev([at("a:L1-1"), at("a:L1-2")], { confidence: 0.3 }), answer: ANSWER });
    expect(low.states).toEqual({});
    const none = applyDiagnosticAnswer({
      objectives,
      states: {},
      evaluation: ev([{ id: "a:L1-1", status: "missed" }], { misconceptions: [{ checkpointId: "a:L1-1", text: "오해" }] }),
      answer: "모르겠어요",
    });
    expect(none.states).toEqual({});
  });

  it("does not pass on evidence the evaluator made up", () => {
    const r = applyDiagnosticAnswer({
      objectives,
      states: {},
      evaluation: ev([{ ...at("a:L1-1"), evidence: "기회비용은 포기한 것 중 가장 큰 가치" }, { ...met("x", "선택이 필요합니다"), id: "a:L1-2" }]),
      answer: ANSWER,
    });
    expect(r.credited).toEqual([]);
    expect(r.demoted).toEqual(["a:L1-1"]);
    expect(r.states.a.levels.L1.status).toBe("untested");
  });
});

describe("튜터 힌트 (힌트 도움 통과의 차등 반영)", () => {
  const cps = [cp("L1-1", true)];
  const base = () => ({ ...emptyLevelState(), status: "in_progress" as const, attempts: 2 });

  it("a pass reached only with a hint is recorded as assisted — passed, but not independent mastery", () => {
    const r = applyAnswer({ state: base(), level: "L1", checkpoints: cps, evaluation: ev([met("L1-1")]), answer: ANSWER, mode: "remediate", hintLevel: 1 });
    expect(r.outcome).toBe("passed");
    expect(r.state.assisted).toEqual(["L1-1"]);
    expect(isAssisted(r.state)).toBe(true);
    const o: MasteryObjective = { id: "a", importance: "supporting", rubric: { L1: cps, L2: [], L3: [] } };
    const st = { levels: { ...initialObjectiveState().levels, L1: r.state, L2: { ...emptyLevelState(), status: "passed" as const } } };
    expect(isObjectiveMastered(o, st)).toBe(false);
    expect(computeProgress([o], { a: st }, { status: "untested" })).toMatchObject({ passed: 2, assisted: 1 });
    expect(listGaps([o], { a: st })).toEqual([{ objectiveId: "a", level: "L1", reason: "assisted" }]);
  });

  it("a checkpoint already met without a hint stays independent", () => {
    const prev = { ...base(), best: { "L1-1": "met" as const } };
    const r = applyAnswer({ state: prev, level: "L1", checkpoints: cps, evaluation: ev([met("L1-1")]), answer: ANSWER, mode: "remediate", hintLevel: 1 });
    expect(r.state.assisted).toEqual([]);
  });

  it("reviewing an assisted cell without a hint clears the assist when the learner shows it alone", () => {
    const assisted = { ...emptyLevelState(), status: "passed" as const, attempts: 3, best: { "L1-1": "met" as const }, assisted: ["L1-1"] };
    const ok = applyAnswer({ state: assisted, level: "L1", checkpoints: cps, evaluation: ev([met("L1-1")]), answer: ANSWER, mode: "review", hintLevel: 0 });
    expect(ok).toMatchObject({ outcome: "passed", state: { status: "passed", assisted: [], reviewed: true } });
    const no = applyAnswer({ state: assisted, level: "L1", checkpoints: cps, evaluation: ev([{ id: "L1-1", status: "missed" }]), answer: "모르겠어요", mode: "review", hintLevel: 0 });
    expect(no).toMatchObject({ outcome: "failed", state: { status: "passed", assisted: ["L1-1"], reviewed: true } });
  });
});

describe("진전이 있으면 시도 상한에서 끊지 않음", () => {
  const cps = [cp("L2-1", true), cp("L2-2")];
  it("the 3rd attempt that newly meets a checkpoint stays in progress; a later attempt with no progress becomes a gap", () => {
    const prev = { ...emptyLevelState(), status: "in_progress" as const, attempts: 2, best: { "L2-1": "partial" as const, "L2-2": "missed" as const } };
    const r = applyAnswer({ state: prev, level: "L2", checkpoints: cps, evaluation: ev([met("L2-1"), { id: "L2-2", status: "missed" }]), answer: ANSWER, mode: "remediate" });
    expect(r).toMatchObject({ outcome: "failed", state: { status: "in_progress", attempts: 3 } });
    const r2 = applyAnswer({ state: r.state, level: "L2", checkpoints: cps, evaluation: ev([met("L2-1"), { id: "L2-2", status: "missed" }]), answer: ANSWER, mode: "remediate" });
    expect(r2).toMatchObject({ outcome: "gap", state: { status: "gap", attempts: 4 } });
  });
});

describe("여러 답에 걸친 근거 누적", () => {
  it("keeps the learner's partial/met quotes per checkpoint (last 3, no duplicates)", async () => {
    const { mergeEvidence } = await import("./rules");
    let ev = mergeEvidence(undefined, [{ id: "L3-1", status: "partial", evidence: "양과 시기가 수요와 맞지 않을 때" }, { id: "L3-2", status: "missed", evidence: "x" }]);
    expect(ev).toEqual({ "L3-1": ["양과 시기가 수요와 맞지 않을 때"] });
    ev = mergeEvidence(ev, [{ id: "L3-1", status: "partial", evidence: "양과 시기가 수요와 맞지 않을 때" }]);
    expect(ev["L3-1"]).toHaveLength(1);
    for (const q of ["a1", "a2", "a3"]) ev = mergeEvidence(ev, [{ id: "L3-1", status: "partial", evidence: q }]);
    expect(ev["L3-1"]).toEqual(["a1", "a2", "a3"]);
  });
});
