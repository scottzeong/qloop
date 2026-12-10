import { describe, expect, it } from "vitest";
import { buildSourceBundle, conceptUnitId, estimateUnitChars, listLearningUnits, resolveSourcesByTitle, resolveUnitId } from "./learningUnits";

const docStructure = {
  chapters: [
    {
      id: "c1",
      title: "제2장 수요",
      topics: [
        { id: "t1", title: "수요의 법칙", description: "d1", sourceChunkIdx: [1], subtopics: [{ id: "s1", title: "대체효과" }] },
        { id: "t2", title: "수요 변화 요인", description: "d2", sourceChunkIdx: [1, 2] },
      ],
    },
    { id: "c2", title: "맺음말", topics: [] },
  ],
  conceptMap: [{ id: "n1", label: "기회 비용", description: "포기한 가치" }],
  keyConceptCards: [{ term: "탄력성", definition: "반응의 크기" }],
  learningPath: [
    { id: "p1", title: "기초", description: "", topicIds: ["t2"] },
    { id: "p2", title: "세부", description: "", topicIds: ["s1"] },
    { id: "p3", title: "정리", description: "마무리", topicIds: [] },
  ],
};
const docOwner = { type: "document" as const, documentId: 9 };

describe("listLearningUnits (document)", () => {
  it("tree: one unit per topic (chapters without topics become units), with chunk sources", () => {
    const units = listLearningUnits(docStructure, "tree", docOwner);
    expect(units.map((u) => u.unitId)).toEqual(["t1", "t2", "c2"]);
    expect(units[0]).toMatchObject({ title: "수요의 법칙", subtopics: ["대체효과"], sources: [{ documentId: 9, chunkIdx: [1] }] });
    expect(units[2].sources).toEqual([]);
  });

  it("learningPath: uses the step's first topic id like the session start, or the step itself", () => {
    const units = listLearningUnits(docStructure, "learningPath", docOwner);
    expect(units.map((u) => u.unitId)).toEqual(["t2", "s1", "p3"]);
    expect(units[1].sources).toEqual([{ documentId: 9, chunkIdx: [1] }]); // 소주제는 부모 토픽의 원문을 쓴다
    expect(units[2]).toMatchObject({ title: "정리", sources: [] });
  });

  it("conceptMap: concept-{slug} ids for nodes and key concept cards", () => {
    const units = listLearningUnits(docStructure, "conceptMap", docOwner);
    expect(units.map((u) => u.unitId)).toEqual([conceptUnitId("기회 비용"), conceptUnitId("탄력성")]);
    expect(units[0].unitId).toBe("concept-기회-비용");
  });

  it("returns nothing for missing structures", () => {
    expect(listLearningUnits(null, "tree", docOwner)).toEqual([]);
  });
});

describe("listLearningUnits (group)", () => {
  const groupStructure = {
    chapters: [
      {
        title: "수요",
        topics: [
          { id: "g1", title: "수요의 법칙", sources: [{ documentId: 1, chunkIdx: [0] }, { documentId: 2, chunkIdx: [3] }] },
          { title: "ID 없는 토픽", sources: [] },
        ],
      },
    ],
    conceptMap: [{ label: "수요" }],
    learningPath: [{ step: 1, title: "시작", topics: [{ id: "g1", title: "수요의 법칙" }] }, { step: 2, title: "단독 단계", topics: [] }],
  };
  const owner = { type: "group" as const };

  it("tree: falls back to ch{i}_t{j} ids like the group screen and keeps multi-document sources", () => {
    const units = listLearningUnits(groupStructure, "tree", owner);
    expect(units.map((u) => u.unitId)).toEqual(["g1", "ch0_t1"]);
    expect(units[0].sources).toEqual([{ documentId: 1, chunkIdx: [0] }, { documentId: 2, chunkIdx: [3] }]);
  });

  it("learningPath and conceptMap follow the group screen ids", () => {
    expect(listLearningUnits(groupStructure, "learningPath", owner).map((u) => u.unitId)).toEqual(["g1", "step_2"]);
    expect(listLearningUnits(groupStructure, "conceptMap", owner).map((u) => u.unitId)).toEqual(["concept_0"]);
  });
});

describe("resolveSourcesByTitle / buildSourceBundle", () => {
  const chunksByDoc = new Map([
    [1, [{ idx: 0, text: "기회비용은 포기한 가치이다." }, { idx: 1, text: "수요의 법칙 설명" }]],
    [2, [{ idx: 0, text: "다른 문서의 기회비용 예시" }]],
  ]);

  it("finds chunks mentioning the title across documents", () => {
    expect(resolveSourcesByTitle("기회비용", chunksByDoc)).toEqual([
      { documentId: 1, chunkIdx: [0] },
      { documentId: 2, chunkIdx: [0] },
    ]);
  });

  it("labels chunks as S1, S2 and maps keys back to document chunks", () => {
    const b = buildSourceBundle([{ documentId: 1, chunkIdx: [0, 1] }, { documentId: 2, chunkIdx: [0] }], chunksByDoc);
    expect(b.keys).toEqual([
      { key: "S1", documentId: 1, chunkIdx: 0 },
      { key: "S2", documentId: 1, chunkIdx: 1 },
      { key: "S3", documentId: 2, chunkIdx: 0 },
    ]);
    expect(b.text.startsWith("[[S1]]\n기회비용은")).toBe(true);
  });

  it("respects the character budget but always includes at least one chunk", () => {
    const big = new Map([[1, [{ idx: 0, text: "가".repeat(9000) }, { idx: 1, text: "나".repeat(9000) }]]]);
    const b = buildSourceBundle([{ documentId: 1, chunkIdx: [0, 1] }], big, 12_000);
    expect(b.keys).toHaveLength(1);
    expect(buildSourceBundle([{ documentId: 1, chunkIdx: [0] }], big, 100).keys).toHaveLength(1);
  });
});

describe("resolveUnitId", () => {
  const units = listLearningUnits(docStructure, "tree", docOwner);
  it("returns the unit id when the session topic is a unit", () => {
    expect(resolveUnitId(units, docStructure, "t2")).toBe("t2");
  });
  it("maps a subtopic session to its parent topic unit", () => {
    expect(resolveUnitId(units, docStructure, "s1")).toBe("t1");
  });
  it("returns null for unknown topics", () => {
    expect(resolveUnitId(units, docStructure, "nope")).toBeNull();
  });
});

describe("estimateUnitChars", () => {
  it("divides each chunk among the units that point to it", () => {
    const chunks = new Map([[1, [{ idx: 0, text: "가".repeat(3000) }, { idx: 1, text: "나".repeat(1000) }]]]);
    const a = { sources: [{ documentId: 1, chunkIdx: [0] }] };
    const b = { sources: [{ documentId: 1, chunkIdx: [0, 1] }] };
    const c = { sources: [{ documentId: 1, chunkIdx: [0] }] };
    const all = [a, b, c];
    expect(estimateUnitChars(a.sources, all, chunks)).toBe(1000);
    expect(estimateUnitChars(b.sources, all, chunks)).toBe(2000);
    // 근거를 제목으로 찾은 단위(목록에 없는 출처)는 조각 전체
    expect(estimateUnitChars([{ documentId: 1, chunkIdx: [1] }], [a, c], chunks)).toBe(1000);
  });
});
