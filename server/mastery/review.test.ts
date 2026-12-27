import { describe, expect, it, vi } from "vitest";
import type { Checkpoint, RubricLevel } from "../../shared/objectives";
import { DAY_MS } from "../../shared/koreaTime";
import { beginReview, buildReviewCells, finishReview, isReviewDue, reviewScheduleOf, scheduleFirstReview } from "./review";
import { DEFAULT_MASTERY_POLICY, initialObjectiveState, type LevelState, type ObjectiveState } from "./rules";
import type { UnitMastery, UnitObjective } from "./store";
import { answerMasteryTurn, startMasteryTurn, type EvaluationRecord, type MasteryQuestionRecord, type MasteryTurnDeps } from "./turn";

const cp = (id: string): Checkpoint => ({ id, text: `${id} 기준`, critical: true });
const objective = (id: string, importance: "core" | "supporting" = "core"): UnitObjective => ({
  id, key: id, title: `목표${id}`, statement: "", importance, sources: [],
  rubric: { L1: [cp("L1-1")], L2: [cp("L2-1")], L3: [cp("L3-1")] },
});
const st = (over: Partial<Record<RubricLevel, Partial<LevelState>>>): ObjectiveState => {
  const s = initialObjectiveState();
  for (const [lv, patch] of Object.entries(over)) Object.assign(s.levels[lv as RubricLevel], patch);
  return s;
};
const passed = (lv: string): Partial<LevelState> => ({ status: "passed", attempts: 1, best: { [`${lv}-1`]: "met" } });
const helped = (lv: string): Partial<LevelState> => ({ ...passed(lv), assisted: [`${lv}-1`], reviewed: true });
const gap: Partial<LevelState> = { status: "gap", attempts: 3, reviewed: true };
const T0 = Date.parse("2026-12-27T03:00:00Z"); // 한국 27일 낮 12시

const unit = (state: ObjectiveState, over: Partial<UnitMastery> = {}): UnitMastery => ({
  version: 1, objectiveIds: ["1"], states: { "1": state }, synthesis: { status: "untested" },
  topicStatus: "completed_with_gaps", resetCount: 0, masteredAt: null, review: { stage: 0, dueAt: new Date(T0).toISOString() }, ...over,
});

const GOOD = "근거를 들어 설명합니다";
function setup(start: UnitMastery, now = T0) {
  let saved = start;
  const questions: MasteryQuestionRecord[] = [];
  const evaluations: EvaluationRecord[] = [];
  const deps: MasteryTurnDeps = {
    sessionId: 50,
    loadPastQuestions: async () => ["지난 세션의 질문"],
    loadObjectives: async () => ({ version: 1, objectives: start.objectiveIds.map((id) => objective(id)) }),
    loadMastery: async () => saved,
    saveMastery: async (m) => { saved = JSON.parse(JSON.stringify(m)); },
    loadSourceText: async () => "원문",
    listSessionQuestions: async () => questions.map((q) => ({ ...q })),
    saveQuestion: async (q) => questions.push({ ...q, id: questions.length + 1, outcome: null }),
    saveEvaluation: async (e) => { evaluations.push(e); questions[e.questionId - 1].outcome = e.outcome; },
    typeGuide: async () => null,
    evaluateInvoke: async (_s, user) => {
      const ids = Array.from(user.matchAll(/^- (\S+) \[TARGET\]/gm)).map((m) => m[1]);
      const ok = user.includes(GOOD);
      return { results: ids.map((id) => ({ id, status: ok ? "met" : "missed", evidence: ok ? GOOD : "" })), confidence: 0.9, shortFeedback: "피드백이에요." };
    },
    generateInvoke: vi.fn(async (system: string) => ({ question: "이 경우에는 왜 그럴까요?", ...(system.includes('"hint"') ? { hint: "두 경우를 견주어 보세요." } : {}) })),
    now: () => now,
    policy: DEFAULT_MASTERY_POLICY,
  };
  return { deps, questions, evaluations, saved: () => saved };
}
const ctx = { unitTitle: "희소성", languageName: "Korean", startedAt: T0 };

describe("복습 대상과 일정", () => {
  it("부족한 칸과 힌트로 통과한 칸을 고르고, 없으면 떠올려 볼 칸을 고른다", () => {
    const o = [objective("1"), objective("2", "supporting")];
    expect(buildReviewCells(o, { "1": st({ L1: passed("L1"), L2: helped("L2"), L3: gap }), "2": st({ L1: passed("L1"), L2: passed("L2") }) })).toEqual({
      kind: "weak", cells: [{ objectiveId: "1", level: "L2" }, { objectiveId: "1", level: "L3" }],
    });
    const all = st({ L1: passed("L1"), L2: passed("L2"), L3: passed("L3") });
    expect(buildReviewCells(o, { "1": all, "2": st({ L1: passed("L1"), L2: passed("L2") }) })).toEqual({
      kind: "recall", cells: [{ objectiveId: "1", level: "L3" }, { objectiveId: "2", level: "L2" }],
    });
  });
  it("지난 복습에서 다루지 않은 칸을 먼저 고른다", () => {
    const ids = ["1", "2", "3", "4"];
    const states = Object.fromEntries(ids.map((id) => [id, st({ L1: passed("L1") })]));
    const { cells } = buildReviewCells(ids.map((id) => objective(id)), states, ["1:L1", "2:L1", "3:L1"]);
    expect(cells.map((c) => c.objectiveId)).toEqual(["4", "1", "2"]);
  });
  it("다음 날(한국 날짜)이 되면 알리고, 지나도 복습할 때까지 유지한다", () => {
    const r = scheduleFirstReview(Date.parse("2026-12-27T12:00:00Z")); // 한국 27일 21시
    expect(isReviewDue(r, Date.parse("2026-12-27T14:00:00Z"))).toBe(false); // 27일 23시
    expect(isReviewDue(r, Date.parse("2026-12-27T22:00:00Z"))).toBe(true); // 28일 07시
    expect(isReviewDue(r, T0 + 40 * DAY_MS)).toBe(true);
  });
  it("일정 없이 저장된 예전 단원은 마지막 학습 다음 날을 기한으로 본다", () => {
    expect(reviewScheduleOf({ topicStatus: "completed_with_gaps", review: null }, new Date(T0))?.dueAt).toBe(new Date(T0 + DAY_MS).toISOString());
    expect(reviewScheduleOf({ topicStatus: "in_progress", review: null }, new Date(T0))).toBeNull();
  });
  it("1 → 3 → 7일로 늘리고 세 번 성공하면 끝낸다. 일찍 한 복습은 간격을 늘리지 않는다", () => {
    const o = [objective("1", "supporting")];
    const states = { "1": st({ L1: passed("L1"), L2: passed("L2") }) };
    const run = (stage: number, dueAt: number) =>
      finishReview({ stage, dueAt: new Date(dueAt).toISOString(), active: { cells: [] } }, o, states, [], T0).review;
    expect(run(0, T0)).toMatchObject({ stage: 1, dueAt: new Date(T0 + 3 * DAY_MS).toISOString(), active: null });
    expect(run(1, T0).dueAt).toBe(new Date(T0 + 7 * DAY_MS).toISOString());
    expect(run(2, T0)).toMatchObject({ stage: 3, dueAt: null });
    expect(run(1, T0 + 2 * DAY_MS)).toMatchObject({ stage: 1 });
  });
  it("다룰 것이 전혀 없으면 복습을 시작하지 않는다", () => {
    expect(beginReview({ states: { "1": st({ L1: { status: "skipped" } }) } }, [objective("1")], T0)).toBeNull();
  });
});

describe("복습 세션", () => {
  it("끝난 단원을 다시 열어도 통과 기록을 지우지 않고 부족한 칸을 힌트 없이 먼저 묻는다", async () => {
    const { deps, saved } = setup(unit(st({ L1: passed("L1"), L2: helped("L2"), L3: gap })));
    const r = await startMasteryTurn(deps, ctx);
    expect(r.feedback).toContain("복습을 시작할게요");
    expect(r.next).toMatchObject({ kind: "question", hint: null, plan: { objectiveId: "1", level: "L2", mode: "review", hintLevel: 0 } });
    expect(r.progress).toMatchObject({ passed: 2, total: 3 });
    expect(saved()).toMatchObject({ resetCount: 0, review: { active: { sessionId: 50 } } });
    expect((deps.generateInvoke as ReturnType<typeof vi.fn>).mock.calls[0][1]).toContain("지난 세션의 질문");
  });

  it("모두 스스로 통과하면 숙달로 바뀌고 다음 복습은 3일 뒤", async () => {
    const { deps, saved } = setup(unit(st({ L1: passed("L1"), L2: helped("L2"), L3: gap })));
    await startMasteryTurn(deps, ctx);
    const r1 = await answerMasteryTurn(deps, ctx, GOOD);
    expect(r1.next).toMatchObject({ kind: "question", plan: { level: "L3", mode: "review", hintLevel: 0 } });
    const r2 = await answerMasteryTurn(deps, ctx, GOOD);
    expect(r2).toMatchObject({ next: { kind: "complete", topicStatus: "mastered" }, progress: { passed: 3, assisted: 0 } });
    expect(r2.next.kind === "complete" && r2.next.message).toContain("3일 뒤에");
    expect(saved().review).toMatchObject({ stage: 1, active: null });
  });

  it("못 하면 힌트와 함께 한 번 더 묻고, 그래도 못 하면 간격을 늘리지 않고 마친다", async () => {
    const { deps, saved } = setup(unit(st({ L1: passed("L1"), L2: passed("L2"), L3: gap })));
    await startMasteryTurn(deps, ctx);
    const r1 = await answerMasteryTurn(deps, ctx, "모르겠어요");
    expect(r1.next).toMatchObject({ kind: "question", hint: "두 경우를 견주어 보세요.", plan: { level: "L3", hintLevel: 1 } });
    const r2 = await answerMasteryTurn(deps, ctx, "모르겠어요");
    expect(r2).toMatchObject({ next: { kind: "complete", topicStatus: "completed_with_gaps" }, progress: { passed: 2 } });
    expect(r2.next.kind === "complete" && r2.next.message).toMatch(/목표1: 응용[\s\S]*내일/);
    expect(saved().review).toMatchObject({ stage: 0, dueAt: new Date(T0 + DAY_MS).toISOString() });
  });

  it("기초가 풀리면 막혀 있던 다음 단계로 이어서 심화한다", async () => {
    const { deps } = setup(unit(st({ L1: gap })));
    await startMasteryTurn(deps, ctx);
    const r = await answerMasteryTurn(deps, ctx, GOOD);
    expect(r.next).toMatchObject({ kind: "question", plan: { level: "L2", mode: "sweep" } });
  });

  it("숙달한 단원은 떠올려 보게 하고, 실패해도 통과 기록은 남긴 채 간격만 좁힌다", async () => {
    const all = st({ L1: passed("L1"), L2: passed("L2"), L3: passed("L3") });
    const { deps, saved, evaluations } = setup(unit(all, { topicStatus: "mastered", review: { stage: 2, dueAt: new Date(T0).toISOString() } }));
    await startMasteryTurn(deps, ctx);
    expect((deps.generateInvoke as ReturnType<typeof vi.fn>).mock.calls[0][0]).toContain("spaced review");
    await answerMasteryTurn(deps, ctx, "기억이 안 나요");
    const r = await answerMasteryTurn(deps, ctx, "기억이 안 나요");
    expect(evaluations.map((e) => e.outcome)).toEqual(["failed", "failed"]);
    expect(r).toMatchObject({ next: { kind: "complete", topicStatus: "mastered" }, progress: { passed: 3 } });
    expect(r.next.kind === "complete" && r.next.message).toContain("떠올리기 어려웠던 부분");
    expect(saved().review).toMatchObject({ stage: 2 });
  });

  it("평가 오류가 이어져도 같은 칸을 끝없이 묻지 않는다", async () => {
    const all = st({ L1: passed("L1"), L2: passed("L2"), L3: passed("L3") });
    const { deps } = setup(unit(all, { topicStatus: "mastered" }));
    deps.evaluateInvoke = async () => Promise.reject(new Error("timeout"));
    await startMasteryTurn(deps, ctx);
    let kind = "";
    let turns = 0;
    while (kind !== "complete" && turns < 6) { kind = (await answerMasteryTurn(deps, ctx, GOOD)).next.kind; turns++; }
    expect(turns).toBe(3);
  });

  it("중단한 복습은 기한이 그대로여서 알림이 남는다", async () => {
    const { deps, saved } = setup(unit(st({ L1: passed("L1"), L2: passed("L2"), L3: gap })));
    await startMasteryTurn(deps, ctx);
    expect(isReviewDue(reviewScheduleOf(saved(), new Date(T0)), T0)).toBe(true);
  });
});
