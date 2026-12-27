import { describe, expect, it } from "vitest";
import type { LearnerMasteryState } from "../../drizzle/schema";
import { acknowledgedQuotes, buildUnitProgress, nextCell, summarizeOwners, summarizeUnitReport, toObjectiveViews } from "./overview";
import { initialObjectiveState, type ObjectiveState } from "./rules";
import type { UnitObjective } from "./store";

const objective = (id: string, importance: "core" | "supporting"): UnitObjective => ({
  id,
  key: id,
  title: `목표 ${id}`,
  statement: "",
  importance,
  sources: [],
  rubric: { L1: [{ id: "c1", text: "비밀 기준", critical: true }], L2: [], L3: [] },
});

const withStatus = (over: Partial<Record<"L1" | "L2" | "L3", Partial<ObjectiveState["levels"]["L1"]>>>): ObjectiveState => {
  const st = initialObjectiveState();
  for (const [lv, patch] of Object.entries(over)) Object.assign(st.levels[lv as "L1"], patch);
  return st;
};

describe("toObjectiveViews", () => {
  it("보조 목표는 2단계만 보여 주고, 채점 기준 문구는 담지 않는다", () => {
    const views = toObjectiveViews([objective("1", "core"), objective("2", "supporting")], {});
    expect(views[0].levels.map((l) => l.level)).toEqual(["L1", "L2", "L3"]);
    expect(views[1].levels.map((l) => l.level)).toEqual(["L1", "L2"]);
    expect(JSON.stringify(views)).not.toContain("비밀 기준");
  });

  it("힌트 도움 통과를 구분하고, 필요한 단계를 모두 통과해야 목표 통과로 본다", () => {
    const st = withStatus({ L1: { status: "passed" }, L2: { status: "passed", assisted: ["c1"] } });
    const [core, supporting] = toObjectiveViews([objective("1", "core"), objective("2", "supporting")], { "1": st, "2": st });
    expect(core.passed).toBe(false);
    expect(supporting.passed).toBe(true);
    expect(core.levels.map((l) => l.assisted)).toEqual([false, true, false]);
  });
});

describe("nextCell", () => {
  it("통과하지 않은 첫 칸을 고르고 소진된 칸(gap)은 건너뛴다", () => {
    const st = withStatus({ L1: { status: "passed" }, L2: { status: "gap" } });
    expect(nextCell(toObjectiveViews([objective("1", "core")], { "1": st }))).toEqual({ objectiveId: "1", level: "L3" });
  });
  it("남은 칸이 없으면 null", () => {
    const st = withStatus({ L1: { status: "passed" }, L2: { status: "passed" } });
    expect(nextCell(toObjectiveViews([objective("1", "supporting")], { "1": st }))).toBeNull();
  });
});

describe("acknowledgedQuotes", () => {
  it("충족한 말을 먼저, 중복 없이 돌려준다", () => {
    const st = withStatus({
      L1: { best: { a: "partial", b: "met" }, evidence: { a: ["처음 말", "나중 말"], b: ["확실한 말"] } },
      L2: { best: { c: "met", d: "missed" }, evidence: { c: ["확실한 말"], d: ["틀린 말"] } },
    });
    expect(acknowledgedQuotes(st)).toEqual([
      { text: "확실한 말", status: "met" },
      { text: "나중 말", status: "partial" },
    ]);
  });
  it("근거가 없는 예전 상태도 처리한다", () => {
    expect(acknowledgedQuotes(initialObjectiveState())).toEqual([]);
    expect(acknowledgedQuotes(undefined)).toEqual([]);
  });
});

describe("summarizeOwners", () => {
  const structure = { chapters: [{ id: "ch1", title: "1장", topics: [{ id: "t1", title: "가" }, { id: "t2", title: "나" }] }] };
  const states = [
    { ownerType: "document", ownerId: 1, unitId: "t1", topicStatus: "mastered" },
    { ownerType: "document", ownerId: 1, unitId: "사라진단원", topicStatus: "mastered" },
    { ownerType: "group", ownerId: 1, unitId: "t2", topicStatus: "mastered" },
  ];
  it("현재 구조에 있는 단원만 센다", () => {
    const [p] = summarizeOwners("document", [{ id: 1, structure, selectedStructure: "tree", structureLocked: 1 }], states);
    expect(p).toMatchObject({ totalUnits: 2, startedUnits: 1, masteredUnits: 1 });
  });
  it("구조를 확정하지 않았으면 0", () => {
    const [p] = summarizeOwners("document", [{ id: 1, structure, selectedStructure: null, structureLocked: 0 }], states);
    expect(p.totalUnits).toBe(0);
  });
});

describe("buildUnitProgress", () => {
  const passed = withStatus({ L1: { status: "passed" }, L2: { status: "passed", assisted: ["c1"] } });
  const row = (over: Record<string, unknown> = {}) =>
    ({
      id: 1, userId: 1, ownerType: "document", ownerId: 7, unitId: "u1", version: 3,
      objectiveIdsJson: ["1", "2"], statesJson: { "1": passed, "2": passed }, synthesisJson: null,
      topicStatus: "in_progress", resetCount: 0, masteredAt: null,
      createdAt: new Date(0), updatedAt: new Date(1000), ...over,
    }) as LearnerMasteryState;
  const objectives = [objective("1", "core"), objective("2", "supporting")];
  const loaded = new Map([["document:7:u1", { version: 3, objectives, unitTitle: "단원 제목" }]]);
  const session = (id: number, over: Record<string, unknown> = {}) =>
    ({ id, documentId: 7, groupId: null, masteryMode: 1, masteryUnitId: "u1", startTopicTitle: `세션 ${id}`, ...over }) as const;

  it("답변 수가 아니라 통과한 칸으로 세고, 가장 최근 세션을 찾는다", () => {
    const [u] = buildUnitProgress([row()], loaded, [session(5), session(9), session(6), session(20, { masteryMode: 0 }), session(21, { groupId: 7 })]);
    // 핵심 3칸 + 보조 2칸 + 통합 1칸
    expect(u).toMatchObject({ passed: 4, total: 6, assisted: 2, latestSessionId: 9, title: "세션 9" });
  });

  it("세션이 지워졌으면 단원 제목을 쓰고, 목표가 다시 만들어졌으면 0부터 센다", () => {
    const [u] = buildUnitProgress([row({ version: 2 })], loaded, []);
    expect(u).toMatchObject({ passed: 0, total: 6, latestSessionId: null, title: "단원 제목", topicStatus: "in_progress" });
  });

  it("학습목표가 없는 단원은 뺀다", () => {
    expect(buildUnitProgress([row({ unitId: "없음" })], loaded, [])).toEqual([]);
  });
});

describe("summarizeUnitReport", () => {
  it("스스로 통과한 단계와 다시 볼 단계를 나누고, 채점 기준 문구는 담지 않는다", () => {
    const st = withStatus({ L1: { status: "passed" }, L2: { status: "passed", assisted: ["c1"] }, L3: { status: "gap" } });
    const r = summarizeUnitReport([objective("1", "core")], {
      version: 1, objectiveIds: ["1"], states: { "1": st }, synthesis: { status: "untested" }, topicStatus: "completed_with_gaps", resetCount: 0, masteredAt: null,
    });
    expect(r.strong).toEqual(["목표 1 — 기초 이해"]);
    expect(r.weak).toEqual(["목표 1 — 응용", "목표 1 — 심화 추론 (힌트 도움)"]);
    expect(JSON.stringify(r)).not.toContain("비밀 기준");
  });
});
