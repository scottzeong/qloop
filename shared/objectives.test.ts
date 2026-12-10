import { describe, expect, it } from "vitest";
import { objectiveCountRange, parseReview, validateObjectives } from "./objectives";

const keys = [
  { key: "S1", documentId: 9, chunkIdx: 0 },
  { key: "S2", documentId: 9, chunkIdx: 1 },
];
const cp = (text: string, critical = true) => ({ text, critical });
const good = (title: string, importance: "core" | "supporting", sources: string[]) => ({
  title,
  statement: `학습자는 ${title}을(를) 근거와 함께 설명할 수 있다`,
  importance,
  sources,
  rubric: {
    L1: [cp(`${title}의 정의를 자기 말로 설명한다`)],
    L2: [cp(`${title}가 성립하는 이유를 근거로 든다`), cp("관련 개념과의 차이를 비교한다", false)],
    L3: [cp(`새로운 상황에 ${title}를 적용해 결과를 예측한다`)],
  },
});

describe("objectiveCountRange", () => {
  it("allows fewer objectives for short units", () => {
    expect(objectiveCountRange(800)).toEqual({ min: 2, max: 4 });
    expect(objectiveCountRange(5000)).toEqual({ min: 3, max: 6 });
  });
});

describe("validateObjectives", () => {
  it("accepts a well-formed set and normalizes ids and sources", () => {
    const raw = { objectives: [good("수요의 법칙", "core", ["S1"]), good("대체효과", "supporting", ["S2", "S9"]), good("소득효과", "supporting", ["S1"])] };
    const r = validateObjectives(raw, { sourceKeys: keys, sourceChars: 5000 });
    expect(r.issues).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.objectives[0]).toMatchObject({ id: "lo1", position: 1, importance: "core", sources: [{ documentId: 9, chunkIdx: [0] }] });
    expect(r.objectives[0].rubric.L2.map((c) => c.id)).toEqual(["L2-1", "L2-2"]);
    expect(r.objectives[1].sources).toEqual([{ documentId: 9, chunkIdx: [1] }]); // 없는 S9는 버림
  });

  it("rejects wrong counts, missing core, missing critical checkpoints and missing sources", () => {
    const bad = good("수요", "supporting", []);
    (bad.rubric.L3 as any) = [cp("새 상황에 적용해 예측한다", false)];
    const r = validateObjectives({ objectives: [bad] }, { sourceKeys: keys, sourceChars: 5000 });
    expect(r.ok).toBe(false);
    const text = r.issues.join("\n");
    expect(text).toContain("3~6개");
    expect(text).toContain("핵심(core)");
    expect(text).toContain("L3: 핵심(critical)");
    expect(text).toContain("근거 원문");
  });

  it("flags duplicate titles, empty levels and too-short checkpoints", () => {
    const a = good("수요", "core", ["S1", "S2"]);
    const b = good("수요", "supporting", ["S1"]);
    (b.rubric as any).L1 = [];
    (b.rubric as any).L2 = [cp("짧음")];
    const r = validateObjectives({ objectives: [a, b] }, { sourceKeys: keys, sourceChars: 800 });
    const text = r.issues.join("\n");
    expect(text).toContain("중복");
    expect(text).toContain("목표 2 L1: 체크포인트는 1~4개");
    expect(text).toContain("너무 짧은 체크포인트");
  });

  it("requires every source chunk of the unit to be used by some objective", () => {
    const raw = { objectives: [good("a 개념", "core", ["S1"]), good("b 개념", "supporting", ["S1"])] };
    const r = validateObjectives(raw, { sourceKeys: keys, sourceChars: 800 });
    expect(r.ok).toBe(false);
    expect(r.issues.join()).toContain("S2");
  });

  it("handles garbage input", () => {
    expect(validateObjectives(null, { sourceKeys: keys, sourceChars: 100 }).ok).toBe(false);
    expect(validateObjectives({ objectives: "x" }, { sourceKeys: keys, sourceChars: 100 }).objectives).toEqual([]);
  });
});

describe("parseReview", () => {
  it("passes only when ok is true and there are no issues", () => {
    expect(parseReview({ ok: true, issues: [] })).toEqual({ ok: true, issues: [] });
    expect(parseReview({ ok: true, issues: ["L2-1이 원문에 없는 사실을 요구"] }).ok).toBe(false);
    expect(parseReview({ ok: false, issues: [{ objective: 1, problem: "관찰 불가" }] })).toMatchObject({ ok: false });
  });
  it("treats malformed results as failing", () => {
    expect(parseReview({}).ok).toBe(false);
    expect(parseReview("nope").ok).toBe(false);
  });
});
