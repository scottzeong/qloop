import { describe, expect, it } from "vitest";
import { attachTopicSources, findChunksByTitle } from "./structureSources";

const chunks = [
  { idx: 0, text: "제1장 경제학이란 무엇인가. 희소성과 기회비용을 다룬다." },
  { idx: 1, text: "제2장 수요. 수요의 법칙과 대체재, 보완재를 설명한다." },
  { idx: 2, text: "제4장 시장 균형. 초과공급과 초과수요가 생기는 이유." },
];

describe("findChunksByTitle", () => {
  it("finds chunks containing the exact title", () => {
    expect(findChunksByTitle("수요의 법칙", chunks)).toEqual([1]);
  });
  it("falls back to keywords, ignoring leading numbering", () => {
    expect(findChunksByTitle("4.2 초과공급과 초과수요", chunks)).toEqual([2]);
  });
  it("returns nothing for empty or one-letter titles", () => {
    expect(findChunksByTitle("", chunks)).toEqual([]);
    expect(findChunksByTitle("가", chunks)).toEqual([]);
  });
});

describe("attachTopicSources", () => {
  it("converts valid 1-based model indexes to 0-based sourceChunkIdx and drops sourceChunks", () => {
    const out = attachTopicSources(
      [{ id: "c1", title: "수요", topics: [{ id: "t1", title: "수요의 법칙", sourceChunks: [2, 2, 9, "3", 0] }] }],
      chunks
    );
    const topic = (out[0].topics as any[])[0];
    expect(topic.sourceChunkIdx).toEqual([1, 2]);
    expect(topic).not.toHaveProperty("sourceChunks");
  });

  it("falls back to title matching when the model gave no indexes", () => {
    const out = attachTopicSources([{ id: "c1", title: "x", topics: [{ id: "t1", title: "기회비용" }] }], chunks);
    expect((out[0].topics as any[])[0].sourceChunkIdx).toEqual([0]);
  });

  it("handles subtopics recursively", () => {
    const out = attachTopicSources(
      [{ id: "c", title: "x", topics: [{ id: "t", title: "균형", sourceChunks: [3], subtopics: [{ id: "s", title: "보완재" }] }] }],
      chunks
    );
    const topic = (out[0].topics as any[])[0];
    expect(topic.sourceChunkIdx).toEqual([2]);
    expect(topic.subtopics[0].sourceChunkIdx).toEqual([1]);
  });

  it("tolerates malformed input", () => {
    expect(attachTopicSources(null, chunks)).toEqual([]);
    expect(attachTopicSources([null, { id: "c", title: "x" }], chunks)).toEqual([{ id: "c", title: "x", topics: [] }]);
  });
});
