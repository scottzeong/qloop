import { describe, expect, it } from "vitest";
import { attachGroupTopicSources, buildGroupOutline, sanitizeGroupLearningPath } from "./groupOutline";

const docA = {
  id: 101,
  title: "경제학 입문",
  structure: {
    summary: "시장과 가격의 원리",
    chapters: [
      {
        id: "c1",
        title: "제2장 수요",
        topics: [
          { id: "t1", title: "수요의 법칙", description: "가격과 수요량은 반대로 움직인다", sourceChunkIdx: [1], subtopics: [{ title: "대체효과" }] },
          { id: "t2", title: "수요를 변화시키는 요인", description: "소득, 관련 재화", sourceChunkIdx: [1, 2] },
        ],
      },
    ],
    keyConceptCards: [{ term: "기회비용", definition: "포기한 대안 중 가장 큰 가치" }],
    conceptMap: [{ label: "수요" }, { label: "공급" }],
  },
};
const docB = {
  id: 202,
  title: "미시경제 연습",
  structure: { chapters: [{ id: "c1", title: "탄력성", topics: [{ id: "t1", title: "가격탄력성", sourceChunkIdx: [0] }] }] },
};

describe("buildGroupOutline", () => {
  it("lists every topic with a D#:id key and doc-local chunk links", () => {
    const { text, topics, conceptText } = buildGroupOutline([docA, docB]);
    expect(topics.map((t) => t.key)).toEqual(["D1:t1", "D1:t2", "D2:t1"]);
    expect(topics[1]).toMatchObject({ documentId: 101, topicId: "t2", chunkIdx: [1, 2] });
    expect(text).toContain("[D1] 문서: 경제학 입문");
    expect(text).toContain("[D1:t1] 수요의 법칙: 가격과 수요량은 반대로 움직인다");
    expect(text).toContain("· 대체효과");
    expect(text).toContain("[D2:t1] 가격탄력성");
    expect(conceptText).toContain("기회비용");
    expect(conceptText).toContain("개념 맵: 수요, 공급");
  });

  it("tolerates documents without structure", () => {
    const { text, topics } = buildGroupOutline([{ id: 1, title: "빈 문서", structure: null }]);
    expect(topics).toEqual([]);
    expect(text).toContain("[D1] 문서: 빈 문서");
  });

  it("clips long descriptions", () => {
    const long = { id: 1, title: "x", structure: { chapters: [{ title: "c", topics: [{ id: "t", title: "T", description: "가".repeat(500) }] }] } };
    const { text } = buildGroupOutline([long], { maxDescription: 50 });
    expect(text).toContain("…");
    expect(text).not.toContain("가".repeat(60));
  });
});

describe("attachGroupTopicSources", () => {
  const { topics } = buildGroupOutline([docA, docB]);

  it("maps sourceTopics keys to documents and chunks, merging per document", () => {
    const out = attachGroupTopicSources(
      [{ id: "g1", title: "수요", topics: [{ id: "gt1", title: "수요", sourceTopics: ["D1:t1", "D1:t2", "D2:t1", "D9:x"] }] }],
      topics
    );
    const t = (out[0].topics as any[])[0];
    expect(t.sources).toEqual([
      { documentId: 101, chunkIdx: [1, 2] },
      { documentId: 202, chunkIdx: [0] },
    ]);
    expect(t).not.toHaveProperty("sourceTopics");
  });

  it("falls back to title matching when keys are missing", () => {
    const out = attachGroupTopicSources([{ id: "g", title: "x", topics: [{ id: "gt", title: "가격탄력성" }] }], topics);
    expect((out[0].topics as any[])[0].sources).toEqual([{ documentId: 202, chunkIdx: [0] }]);
  });

  it("returns empty sources when nothing matches", () => {
    const out = attachGroupTopicSources([{ id: "g", title: "x", topics: [{ id: "gt", title: "전혀 다른 주제" }] }], topics);
    expect((out[0].topics as any[])[0].sources).toEqual([]);
  });
});

describe("sanitizeGroupLearningPath", () => {
  const chapters = [{ id: "g1", title: "수요", topics: [{ id: "gt1", title: "수요의 법칙" }, { id: "gt2", title: "탄력성" }] }];

  it("keeps references that match merged topics by id or title and drops unknown ones", () => {
    const out = sanitizeGroupLearningPath(
      [{ step: 1, title: "기초", description: "d", topics: [{ id: "gt1", title: "?" }, { id: "zz", title: "탄력성" }, { id: "nope", title: "없음" }] }],
      chapters
    );
    expect(out).toEqual([{ step: 1, title: "기초", description: "d", topics: [{ id: "gt1", title: "수요의 법칙" }, { id: "gt2", title: "탄력성" }] }]);
  });

  it("numbers steps when missing and de-duplicates topics", () => {
    const out = sanitizeGroupLearningPath([{ title: "a", topics: [{ id: "gt1" }, { id: "gt1" }] }], chapters);
    expect(out[0].step).toBe(1);
    expect(out[0].topics).toHaveLength(1);
  });
});
