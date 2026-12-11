import { describe, expect, it } from "vitest";
import { buildTutorialReportPrompt, masteryStatusLines } from "./report";
import { initialObjectiveState } from "./rules";
import type { UnitMastery, UnitObjective } from "./store";

const obj = (id: string, title: string, importance: "core" | "supporting"): UnitObjective => ({
  id,
  key: `lo${id}`,
  title,
  statement: `${title}를 설명할 수 있다`,
  importance,
  sources: [],
  rubric: { L1: [], L2: [], L3: [] },
  notes: { misconceptions: [], connections: ["희소성 때문에 선택이 필요하다"] },
});

describe("튜토리얼 종료 리포트", () => {
  const a = initialObjectiveState();
  a.levels.L1.status = "passed";
  a.levels.L2 = { ...a.levels.L2, status: "passed", assisted: ["L2-1"] };
  a.levels.L3.status = "gap";
  const mastery: UnitMastery = { version: 1, objectiveIds: ["1"], states: { "1": a }, synthesis: { status: "untested" }, topicStatus: "completed_with_gaps", resetCount: 0, masteredAt: null };
  const objectives = [obj("1", "희소성과 선택", "core")];

  it("summarises each objective's levels, distinguishing hint-assisted passes", () => {
    expect(masteryStatusLines(objectives, mastery)).toEqual([
      "- 희소성과 선택 — 기초 이해: 스스로 통과 / 심화 추론: 힌트 도움으로 통과 / 응용: 아직 기준 미달 (핵심 연결: 희소성 때문에 선택이 필요하다)",
    ]);
  });

  it("asks for a grounded tutor's report with fixed sections", () => {
    const { system, user } = buildTutorialReportPrompt({
      unitTitle: "희소성과 선택",
      languageName: "Korean",
      objectives,
      mastery,
      conversation: [{ role: "ai", content: "왜 희소할까요?" }, { role: "user", content: "원하는 사람이 많아서요" }],
    });
    expect(system).toContain("### 이번에 스스로 세운 생각");
    expect(system).toContain("### 생각해 볼 질문");
    expect(system).toContain("never invent what the learner said");
    expect(user).toContain("[학습자]: 원하는 사람이 많아서요");
    expect(user).toContain("심화 추론: 힌트 도움으로 통과");
  });
});
