import { describe, expect, it } from "vitest";
import { appendSpeech, splitForSpeech, stripMarkdownForSpeech, toSpeechLang } from "./speech";

describe("toSpeechLang", () => {
  it("maps supported learning languages to BCP-47", () => {
    expect(toSpeechLang("ko")).toBe("ko-KR");
    expect(toSpeechLang("en")).toBe("en-US");
    expect(toSpeechLang("ja")).toBe("ja-JP");
  });
  it("defaults to Korean when missing", () => {
    expect(toSpeechLang(undefined)).toBe("ko-KR");
    expect(toSpeechLang(null)).toBe("ko-KR");
    expect(toSpeechLang("")).toBe("ko-KR");
  });
  it("keeps already-formatted BCP-47 codes", () => {
    expect(toSpeechLang("en-GB")).toBe("en-GB");
  });
});

describe("stripMarkdownForSpeech", () => {
  it("removes emphasis, headings and list markers", () => {
    const md = "## 질문\n\n**핵심 개념**은 무엇인가요?\n- 첫째\n- 둘째\n1. 하나";
    expect(stripMarkdownForSpeech(md)).toBe("질문\n핵심 개념은 무엇인가요?\n첫째\n둘째\n하나");
  });
  it("drops code blocks and bare URLs but keeps link text", () => {
    const md = "참고: [위키](https://example.com) 와 https://foo.bar\n```js\nconst a = 1;\n```\n끝";
    const out = stripMarkdownForSpeech(md);
    expect(out).toContain("위키");
    expect(out).not.toContain("http");
    expect(out).not.toContain("const a");
    expect(out).toContain("끝");
  });
  it("keeps inline code text", () => {
    expect(stripMarkdownForSpeech("`useState`는 무엇인가요?")).toBe("useState는 무엇인가요?");
  });
});

describe("splitForSpeech", () => {
  it("keeps short text as a single chunk", () => {
    expect(splitForSpeech("안녕하세요. 반갑습니다.")).toEqual(["안녕하세요. 반갑습니다."]);
  });
  it("splits long text into chunks no longer than maxLen", () => {
    const sentence = "이것은 꽤 긴 문장입니다. ";
    const text = sentence.repeat(30);
    const chunks = splitForSpeech(text, 60);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(60);
    // 내용 손실 없음 (공백 정규화 후 비교)
    expect(chunks.join(" ").replace(/\s+/g, " ")).toBe(text.trim().replace(/\s+/g, " "));
  });
  it("force-splits a single over-long sentence", () => {
    const text = "단어 ".repeat(100).trim();
    const chunks = splitForSpeech(text, 50);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(50);
  });
  it("returns no empty chunks", () => {
    expect(splitForSpeech("   ")).toEqual([]);
  });
});

describe("appendSpeech", () => {
  it("returns base when nothing to add", () => {
    expect(appendSpeech("hello", "")).toBe("hello");
  });
  it("returns trimmed addition when base is empty", () => {
    expect(appendSpeech("", " 안녕")).toBe("안녕");
  });
  it("inserts a single space between base and addition", () => {
    expect(appendSpeech("이것은", "답변입니다")).toBe("이것은 답변입니다");
  });
  it("does not double spaces", () => {
    expect(appendSpeech("이것은 ", "답변입니다")).toBe("이것은 답변입니다");
    expect(appendSpeech("이것은", " 답변입니다")).toBe("이것은 답변입니다");
  });
});
