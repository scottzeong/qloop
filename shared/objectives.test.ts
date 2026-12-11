import { describe, expect, it } from "vitest";
import { isContentlessCheckpoint, normalizeSourceKeys, objectiveCountRange, parseReview, parseTutorNotes, validateObjectives } from "./objectives";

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
    L1: [cp(`${title}이(가) 값이 오르면 덜 사게 된다는 관계라는 점을 자기 말로 설명한다`)],
    L2: [cp(`${title}가 성립하는 이유를 근거로 든다`), cp("값이 올라도 수요가 거의 줄지 않는 필수재는 이 관계가 약하다는 점을 비교한다", false)],
    L3: [cp(`새로운 상황에 ${title}를 적용해 결과를 예측한다`)],
  },
});

describe("objectiveCountRange", () => {
  it("scales the number of objectives with the unit's share of the source", () => {
    expect(objectiveCountRange(500)).toEqual({ min: 1, max: 2 });
    expect(objectiveCountRange(1500)).toEqual({ min: 2, max: 3 });
    expect(objectiveCountRange(3000)).toEqual({ min: 2, max: 4 });
    expect(objectiveCountRange(5000)).toEqual({ min: 3, max: 6 });
  });
});

describe("objective count gate", () => {
  it("allows a single objective and caps at the recommended maximum + 1", () => {
    const one = { objectives: [good("수요의 법칙", "core", ["S1", "S2"])] };
    expect(validateObjectives(one, { sourceKeys: keys, sourceChars: 5000, range: { min: 1, max: 2 } }).ok).toBe(true);
    const four = { objectives: [good("가", "core", ["S1"]), good("나나", "supporting", ["S2"]), good("다다", "supporting", ["S1"]), good("라라", "supporting", ["S1"])] };
    const r = validateObjectives(four, { sourceKeys: keys, sourceChars: 5000, range: { min: 1, max: 2 } });
    expect(r.ok).toBe(false);
    expect(r.issues.join(" ")).toContain("1~3개");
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

  it("rejects wrong counts, missing core and missing sources", () => {
    const bad = good("수요", "supporting", []);
    const r = validateObjectives({ objectives: [bad] }, { sourceKeys: keys, sourceChars: 5000 });
    expect(r.ok).toBe(false);
    const text = r.issues.join("\n");
    expect(text).not.toContain("개여야"); // 목표 1개는 허용
    expect(validateObjectives({ objectives: [] }, { sourceKeys: keys, sourceChars: 5000 }).issues.join(" ")).toContain("1~6개");
    expect(text).toContain("핵심(core)");
    expect(text).toContain("근거 원문");
  });

  it("treats the first checkpoint as critical when the model forgot to mark one", () => {
    const o = good("수요의 법칙", "core", ["S1", "S2"]);
    (o.rubric.L3 as any) = [cp("새 상황에 적용해 결과를 예측한다", false), cp("반례를 들어 이 원리가 늘 성립하지는 않는다는 점을 설명한다", false)];
    const r = validateObjectives({ objectives: [o, good("대체효과", "supporting", ["S1"])] }, { sourceKeys: keys, sourceChars: 800 });
    expect(r.issues.join()).not.toContain("critical");
    expect(r.objectives[0].rubric.L3.map((c) => c.critical)).toEqual([true, false]);
  });

  it("accepts source markers in any common format and auto-assigns a single source", () => {
    const o1 = good("수요의 법칙", "core", ["[[S1]]"] as any);
    const o2 = good("대체효과", "supporting", [2] as any);
    expect(validateObjectives({ objectives: [o1, o2] }, { sourceKeys: keys, sourceChars: 800 }).ok).toBe(true);
    const single = [{ key: "S1", documentId: 9, chunkIdx: 0 }];
    const r = validateObjectives({ objectives: [good("a 개념", "core", []), good("b 개념", "supporting", [])] }, { sourceKeys: single, sourceChars: 800 });
    expect(r.ok).toBe(true);
    expect(r.objectives[0].sources).toEqual([{ documentId: 9, chunkIdx: [0] }]);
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
  it("decides by the ok flag (positive notes mixed into issues do not fail the review)", () => {
    expect(parseReview({ ok: true, issues: [] })).toEqual({ ok: true, issues: [] });
    expect(parseReview({ ok: true, issues: ["목표 4 L2-1: L2 수준에 맞음."] }).ok).toBe(true);
    expect(parseReview({ ok: false, issues: [{ objective: 1, problem: "관찰 불가" }] })).toMatchObject({ ok: false });
  });
  it("treats malformed results as failing", () => {
    expect(parseReview({}).ok).toBe(false);
    expect(parseReview("nope").ok).toBe(false);
  });
});

describe("normalizeSourceKeys", () => {
  it("normalizes common marker formats to S#", () => {
    expect(normalizeSourceKeys(["S1", "[[S2]]", "s 3", 4, "5", "근거 S6, S7"])).toEqual(["S1", "S2", "S3", "S4", "S5", "S6", "S7"]);
  });
  it("ignores unusable values", () => {
    expect(normalizeSourceKeys(undefined)).toEqual([]);
    expect(normalizeSourceKeys(["본문", 0, -1, 1.5])).toEqual([]);
    expect(normalizeSourceKeys("S1")).toEqual(["S1"]);
  });
});

describe("전문가 튜터 관점의 학습목표 (생성기 5)", () => {
  it("flags content-free checkpoints but accepts ones that state the substance", () => {
    expect(isContentlessCheckpoint("한계적 사고의 정의를 정확히 설명한다.")).toBe(true);
    expect(isContentlessCheckpoint("가치의 역설에 대해 간단히 설명한다.")).toBe(true);
    expect(isContentlessCheckpoint("희소성이 절대량이 아니라 욕구 대비 상대적임을 설명한다")).toBe(false);
    expect(isContentlessCheckpoint("물이 싼 이유와 다이아몬드가 비싼 이유를 한계편익 관점에서 설명한다.")).toBe(false);
    const bad = good("가치의 역설", "core", ["S1", "S2"]);
    bad.rubric.L1 = [cp("가치의 역설에 대해 간단히 설명한다.")];
    const r = validateObjectives({ objectives: [bad] }, { sourceKeys: keys, sourceChars: 800 });
    expect(r.ok).toBe(false);
    expect(r.issues.join(" ")).toContain("내용이 없습니다");
  });

  it("keeps the hidden tutor notes (misconceptions, connections)", () => {
    const o = { ...good("희소성", "core", ["S1", "S2"]), misconceptions: ["희소성은 물건의 개수가 적다는 뜻이다", ""], connections: ["희소성 때문에 선택이 필요하다"] };
    const r = validateObjectives({ objectives: [o] }, { sourceKeys: keys, sourceChars: 800 });
    expect(r.objectives[0].notes).toEqual({ misconceptions: ["희소성은 물건의 개수가 적다는 뜻이다"], connections: ["희소성 때문에 선택이 필요하다"] });
    expect(parseTutorNotes(null)).toEqual({ misconceptions: [], connections: [] });
  });
});

describe("내용 없는 체크포인트 (이유·관계·과정만 말하는 기준)", () => {
  it("flags criteria that name a reason/how without stating it, but keeps criteria that state it", async () => {
    const { isContentlessCheckpoint } = await import("./objectives");
    expect(isContentlessCheckpoint("희소성이 존재하기 때문에 사람들이 선택을 해야 하는 이유를 설명한다.")).toBe(true);
    expect(isContentlessCheckpoint("자원이 많은 상황에서도 희소성이 발생할 수 있는 사례를 들어 설명하고, 이를 통해 선택의 문제가 어떻게 발생하는지 논한다.")).toBe(true);
    expect(isContentlessCheckpoint("희소성이 선택에 미치는 영향을 설명한다.")).toBe(true);
    expect(isContentlessCheckpoint("기회비용을 설명한다.")).toBe(true);
    expect(isContentlessCheckpoint("희소성 때문에 모든 욕구를 동시에 충족할 수 없어서 선택이 필요하다는 인과관계를 설명한다.")).toBe(false);
    expect(isContentlessCheckpoint("같은 자원이라도 욕구가 달라지면 희소성의 정도가 달라질 수 있음을 이유를 들어 설명한다.")).toBe(false);
    expect(isContentlessCheckpoint("새로운 사례에서 어떤 자원이 왜 희소한지 판단할 때, 물리적 양이 아니라 원하는 사람·장소·시간을 함께 고려해 이유를 제시한다.")).toBe(false);
    expect(isContentlessCheckpoint("조건이 바뀌어 한 대안의 비용이 변하는 사례에서, 어떤 선택이 더 합리적으로 바뀌는지 예측하고 그 이유를 설명한다.")).toBe(false);
  });
});
