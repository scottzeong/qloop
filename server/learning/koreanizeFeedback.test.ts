import { describe, expect, it } from "vitest";
import { applyTranslations, collectForeignTexts, needsKorean, parseTranslations } from "./koreanizeFeedback";

describe("needsKorean", () => {
  it("한글이 없는 문장만 번역 대상", () => {
    expect(needsKorean("Lacks specific examples.")).toBe(true);
    expect(needsKorean("구체적 예시가 부족함")).toBe(false);
    expect(needsKorean("LLM과 검색엔진을 구분함")).toBe(false);
    expect(needsKorean("   ")).toBe(false);
    expect(needsKorean(3)).toBe(false);
  });
});

describe("collectForeignTexts", () => {
  it("강점·개선점에서 영어 문장만 중복 없이 순서대로 모은다", () => {
    const rows = [
      { id: 1, strengths: ["Clear example", "명확함"], weaknesses: ["Lacks depth"] },
      { id: 2, strengths: ["Clear example"], weaknesses: null },
    ];
    expect(collectForeignTexts(rows)).toEqual(["Clear example", "Lacks depth"]);
  });
});

describe("parseTranslations", () => {
  const originals = ["Clear example", "Lacks depth"];

  it("items 배열을 원문 순서대로 짝짓는다", () => {
    const map = parseTranslations('{"items":["예시가 명확함","깊이가 부족함"]}', originals);
    expect(map.get("Clear example")).toBe("예시가 명확함");
    expect(map.get("Lacks depth")).toBe("깊이가 부족함");
  });

  it("코드 블록으로 감싼 응답도 읽는다", () => {
    const map = parseTranslations('```json\n["예시가 명확함","깊이가 부족함"]\n```', originals);
    expect(map.size).toBe(2);
  });

  it("개수가 다르거나 JSON이 아니면 아무것도 바꾸지 않는다", () => {
    expect(parseTranslations('{"items":["하나뿐"]}', originals).size).toBe(0);
    expect(parseTranslations("번역 결과입니다", originals).size).toBe(0);
  });

  it("번역문에 한글이 없으면 그 문장은 건너뛴다", () => {
    const map = parseTranslations('{"items":["Clear example","깊이가 부족함"]}', originals);
    expect(map.has("Clear example")).toBe(false);
    expect(map.get("Lacks depth")).toBe("깊이가 부족함");
  });
});

describe("applyTranslations", () => {
  it("번역이 있는 문장만 바꾸고 나머지는 그대로 둔다", () => {
    const map = new Map([["Lacks depth", "깊이가 부족함"]]);
    expect(applyTranslations(["Lacks depth", "명확함", 5], map)).toEqual(["깊이가 부족함", "명확함"]);
    expect(applyTranslations(null, map)).toEqual([]);
  });
});
