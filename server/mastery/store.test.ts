import { describe, expect, it } from "vitest";
import { reconcileMastery, resetMastery, toUnitObjectives, type UnitMastery } from "./store";
import { initialObjectiveState } from "./rules";

const row = (id: number, position: number, importance = "core") => ({
  id,
  objectiveKey: `lo${position + 1}`,
  title: `목표 ${id}`,
  statement: `학습자는 ${id}를 설명할 수 있다.`,
  importance,
  position,
  sourcesJson: JSON.stringify([{ documentId: 1, chunkIdx: [0] }]),
  rubricJson: {
    L1: [{ id: "L1-1", text: "정의한다", critical: true }, { id: "", text: "id 없음" }],
    L2: [{ id: "L2-1", text: "이유를 든다", critical: true }],
    L3: "broken",
  },
});

describe("toUnitObjectives", () => {
  it("converts rows in position order with row ids as objective ids", () => {
    const list = toUnitObjectives([row(12, 1, "supporting"), row(11, 0)]);
    expect(list.map((o) => [o.id, o.key, o.importance])).toEqual([
      ["11", "lo1", "core"],
      ["12", "lo2", "supporting"],
    ]);
    expect(list[0].rubric.L1).toEqual([{ id: "L1-1", text: "정의한다", critical: true }]);
    expect(list[0].rubric.L3).toEqual([]);
    expect(list[0].sources).toEqual([{ documentId: 1, chunkIdx: [0] }]);
  });
});

describe("reconcileMastery", () => {
  const saved = (): UnitMastery => {
    const a = initialObjectiveState();
    a.levels.L1.status = "passed";
    return {
      version: 2,
      objectiveIds: ["11", "12"],
      states: { "11": a },
      synthesis: { status: "untested" },
      topicStatus: "in_progress",
      resetCount: 1,
      masteredAt: null,
    };
  };

  it("keeps saved progress when the objectives are the same", () => {
    const m = reconcileMastery(saved(), 2, ["11", "12"]);
    expect(m.fresh).toBe(false);
    expect(m.states["11"].levels.L1.status).toBe("passed");
    expect(m.states["12"].levels.L1.status).toBe("untested");
  });

  it("starts fresh (keeping the reset count) when the objectives were regenerated", () => {
    const m = reconcileMastery(saved(), 2, ["21", "22"]);
    expect(m.fresh).toBe(true);
    expect(m.resetCount).toBe(1);
    expect(Object.keys(m.states)).toEqual(["21", "22"]);
    expect(reconcileMastery(saved(), 3, ["11", "12"]).fresh).toBe(true);
    expect(reconcileMastery(null, 1, ["1"]).resetCount).toBe(0);
  });

  it("reset clears progress and increments the reset count", () => {
    const r = resetMastery({ ...saved(), topicStatus: "mastered", masteredAt: new Date() });
    expect(r).toMatchObject({ topicStatus: "in_progress", resetCount: 2, masteredAt: null, synthesis: { status: "untested" } });
    expect(r.states["11"].levels.L1.status).toBe("untested");
  });
});
