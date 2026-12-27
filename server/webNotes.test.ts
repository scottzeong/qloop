import { describe, expect, it } from "vitest";
import { buildSearchPrompt, cleanUrl, isRelatedTitle, parseClaudeSearch, parseGeminiSearch, parseOpenAISearch, toWebNotes } from "./ai/webSearch";
import { detectReferences, formatSources, isFresh, selectWebReference, sourcesOf, splitUsedSources } from "./webNotes";
import { parseGeneratedQuestion } from "./mastery/generate";

const A = "한국의 최저임금은 해마다 최저임금위원회의 심의를 거쳐 정해집니다.";
const B = "출처가 없는 문단은 확인할 수 없으므로 학습에 쓰지 않아야 합니다.";

describe("검색 결과 읽기", () => {
  it("OpenAI: 문단마다 출처를 묶고 본문 속 링크와 출처 없는 문단은 뺀다", () => {
    const first = `${A} ([moel.go.kr](https://moel.go.kr/a?utm_source=openai))`;
    const notes = toWebNotes(
      parseOpenAISearch({
        output: [
          { type: "web_search_call" },
          { type: "message", content: [{ type: "output_text", text: `${first}\n\n${B}`, annotations: [{ type: "url_citation", url: "https://moel.go.kr/a?utm_source=openai", title: "고용노동부", start_index: A.length + 1, end_index: first.length }] }] },
        ],
      })
    );
    expect(notes).toEqual([{ text: A, sources: [{ title: "고용노동부", url: "https://moel.go.kr/a" }] }]);
  });
  it("Claude: 인용이 붙은 블록을 이어 읽는다", () => {
    const notes = toWebNotes(
      parseClaudeSearch({ content: [{ type: "text", text: "1. " }, { type: "text", text: A, citations: [{ url: "https://a.org/x", title: "A" }] }, { type: "text", text: `\n\n${B}` }] })
    );
    expect(notes).toEqual([{ text: A, sources: [{ title: "A", url: "https://a.org/x" }] }]);
  });
  it("Gemini: 문장으로 근거를 찾는다", () => {
    const notes = toWebNotes(
      parseGeminiSearch({
        candidates: [{ content: { parts: [{ text: `${A}\n\n${B}` }] }, groundingMetadata: { groundingChunks: [{ web: { uri: "https://g.co/1", title: "a.kr" } }], groundingSupports: [{ segment: { text: A, startIndex: 0, endIndex: 90 }, groundingChunkIndices: [0] }] } }],
      })
    );
    expect(notes).toEqual([{ text: A, sources: [{ title: "a.kr", url: "https://g.co/1" }] }]);
  });
  it("연도로 시작하는 문단의 숫자는 지우지 않고, 위험한 주소는 버린다", () => {
    const text = "2024년 한국의 합계출산율은 0.75명으로 집계되어 전년보다 조금 올랐습니다.";
    expect(toWebNotes({ text, citations: [{ url: "https://a.org", title: "", start: 0, end: 5 }] })[0]).toEqual({ text, sources: [{ title: "a.org", url: "https://a.org/" }] });
    expect(cleanUrl("javascript:alert(1)")).toBeNull();
    expect(toWebNotes({ text, citations: [{ url: "javascript:alert(1)", title: "", start: 0, end: 5 }] })).toEqual([]);
  });
  it("위키백과는 단원과 관련된 표제어만 쓴다", () => {
    const topic = { unitTitle: "희소성과 선택", objectives: ["기회비용"] };
    expect(["희소성", "기회비용", "행렬 정칙화", "대한민국의 고등학교 사회 교과목"].filter((t) => isRelatedTitle(t, topic))).toEqual(["희소성", "기회비용"]);
  });
  it("검색 지시에는 단원과 학습목표 제목만 들어간다", () => {
    expect(buildSearchPrompt({ unitTitle: "수요", objectives: ["수요 법칙"], languageCode: "ko", languageName: "Korean" })).toContain("- 수요 법칙");
  });
});

describe("학습에 쓰기", () => {
  const notes = [
    { text: "최저임금이 오르면 노동 수요가 어떻게 달라지는지 여러 연구가 살펴보았습니다.", sources: [{ title: "연구 [1]", url: "https://a.org/(1)" }] },
    { text: "바다거북은 알을 낳으려고 태어난 해변으로 돌아오는 습성이 있다고 합니다.", sources: [{ title: "B", url: "https://b.org" }] },
  ];
  it("관련 자료를 골라 표지를 붙이고, 튜터가 쓴 표지로만 출처를 찾는다", () => {
    const ref = selectWebReference(notes, { unitTitle: "최저임금과 노동 수요", objectives: [{ title: "노동 수요", statement: "최저임금이 노동 수요에 주는 영향을 설명한다" }] });
    expect(ref.text).toContain("[W1]");
    expect(ref.text).not.toContain("[W2]");
    expect(sourcesOf(ref, ["W1"])).toHaveLength(1);
    expect(sourcesOf(ref, ["W2", "W9"])).toEqual([]);
    expect(formatSources(sourcesOf(ref, ["W1"]))).toBe("\n\n참고: [연구  1](https://a.org/%281%29)");
    expect(formatSources([])).toBe("");
    expect(splitUsedSources("답변입니다.\nSOURCES: W1", ref)).toEqual({ text: "답변입니다.", sources: notes[0].sources });
    expect(splitUsedSources("답변입니다.", ref)).toEqual({ text: "답변입니다.", sources: [] });
  });
  it("표지를 빠뜨려도 숫자로 출처를 찾고, 올린 자료에 있는 숫자는 세지 않는다", () => {
    const ref = { text: "[W1]\n물 소비는 2000년부터 25% 늘었다.\n\n[W2]\n2024년 손실률은 13.3%였다.", sources: { W1: notes[0].sources, W2: notes[1].sources } };
    expect(detectReferences("물 소비가 25% 늘었는데 왜 희소할까요?", ref, "")).toEqual(["W1"]);
    expect(detectReferences("손실률이 3.3%라면 어떨까요?", ref, "")).toEqual([]);
    expect(detectReferences("물 소비가 25% 늘었는데 왜 희소할까요?", ref, "소비가 25% 늘었다")).toEqual([]);
    expect(detectReferences("왜 희소할까요?", ref, "")).toEqual([]);
  });
  it("찾은 자료는 30일, 찾지 못한 결과는 10분만 유지한다", () => {
    const min = 60_000;
    expect(isFresh({ notes, searchedAt: 0 }, 29 * 24 * 60 * min)).toBe(true);
    expect(isFresh({ notes, searchedAt: 0 }, 31 * 24 * 60 * min)).toBe(false);
    expect(isFresh({ notes: [], searchedAt: 0 }, 5 * min)).toBe(true);
    expect(isFresh({ notes: [], searchedAt: 0 }, 11 * min)).toBe(false);
    expect(isFresh(null, 0)).toBe(false);
  });
  it("질문 생성 결과에서 사용한 표지를 읽는다", () => {
    expect(parseGeneratedQuestion({ question: "임금이 오르면 고용은 어떻게 될까요?", usedReferences: ["W1"] }, ["L1-1"]).usedReferences).toEqual(["W1"]);
    expect(parseGeneratedQuestion({ question: "임금이 오르면 고용은 어떻게 될까요?" }, ["L1-1"]).usedReferences).toEqual([]);
  });
});
