import { describe, expect, it } from "vitest";
import { REFERENCE_CHARS, referenceTerms, selectReference, splitPassages } from "./reference";

const query = {
  unitTitle: "희소성과 선택",
  objectives: [{ title: "기회비용", statement: "학습자는 선택의 기회비용이 포기한 대안의 가치임을 설명할 수 있다." }],
};
const relevant = "대학 진학의 기회비용에는 등록금뿐 아니라 그동안 벌 수 있었던 소득이 들어간다. 선택은 언제나 포기를 뜻한다.";
const unrelated = "광합성은 식물이 빛 에너지를 이용해 이산화탄소와 물로 포도당을 만드는 과정이다. 엽록체에서 일어난다.";

describe("referenceTerms", () => {
  it("조사와 흔한 말을 떼고 핵심 낱말만 남긴다", () => {
    expect(referenceTerms("학습자는 희소성과 기회비용의 관계를 설명할 수 있다 12")).toEqual(["희소성", "기회비용"]);
  });
});

describe("splitPassages", () => {
  it("긴 글을 정해진 길이로 나누고 너무 짧은 조각은 버린다", () => {
    const out = splitPassages(`${"가".repeat(1500)}\n짧음`, 700);
    expect(out.every((p) => p.length <= 700)).toBe(true);
    expect(splitPassages("짧은 글")).toEqual([]);
  });
});

describe("selectReference", () => {
  it("관련 있는 문단만 제목과 함께 고른다", () => {
    const text = selectReference([{ title: "내 노트", text: `${unrelated}\n${"나".repeat(650)}\n${relevant}` }], query);
    expect(text).toContain("[내 노트]");
    expect(text).toContain("등록금");
    expect(text).not.toContain("광합성");
  });
  it("관련 문단이 없으면 아무것도 넘기지 않는다", () => {
    expect(selectReference([{ title: "생물", text: unrelated }], query)).toBe("");
    // 검색어 하나만 우연히 겹친 경우
    expect(selectReference([{ title: "투표", text: "유권자의 선택은 여러 요인에 좌우되며 지역마다 차이가 크게 나타난다고 한다." }], query)).toBe("");
  });
  it("추출에 실패했거나 비어 있는 자료는 건너뛴다", () => {
    expect(selectReference([{ title: "a", text: null }, { title: "b", text: "[Document: 기회비용과 선택과 희소성] (텍스트 추출 실패)" }], query)).toBe("");
  });
  it("자료가 많아도 정해진 분량을 넘지 않는다", () => {
    const items = Array.from({ length: 30 }, (_, i) => ({ title: `노트 ${i}`, text: relevant.repeat(12) }));
    const text = selectReference(items, query);
    expect(text.length).toBeGreaterThan(0);
    expect(text.length).toBeLessThanOrEqual(REFERENCE_CHARS);
  });
});
