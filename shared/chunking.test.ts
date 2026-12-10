import { describe, expect, it } from "vitest";
import { labelChunks, splitIntoChunks } from "./chunking";

describe("splitIntoChunks", () => {
  it("returns no chunks for empty text", () => {
    expect(splitIntoChunks("")).toEqual([]);
  });

  it("keeps short text as a single chunk", () => {
    const chunks = splitIntoChunks("짧은 문서입니다.");
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toMatchObject({ idx: 0, charStart: 0, charEnd: 9 });
  });

  it("reconstructs the original text exactly and has contiguous ranges", () => {
    const para = "가나다라마바사 아자차카타파하. ".repeat(40); // ~640자
    const text = Array.from({ length: 40 }, (_, i) => `${i + 1}절\n${para}`).join("\n\n");
    const chunks = splitIntoChunks(text, 6000, 8000);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.map((c) => c.text).join("")).toBe(text);
    chunks.forEach((c, i) => {
      expect(c.idx).toBe(i);
      expect(text.slice(c.charStart, c.charEnd)).toBe(c.text);
      if (i > 0) expect(c.charStart).toBe(chunks[i - 1].charEnd);
    });
  });

  it("never exceeds the max length", () => {
    const text = ("문장입니다. ".repeat(3000)); // 공백 있는 긴 텍스트
    for (const c of splitIntoChunks(text, 600, 800)) expect(c.text.length).toBeLessThanOrEqual(800);
  });

  it("prefers paragraph boundaries", () => {
    const a = "가".repeat(700);
    const b = "나".repeat(700);
    const text = `${a}\n\n${b}`;
    const chunks = splitIntoChunks(text, 800, 1000);
    expect(chunks).toHaveLength(2);
    expect(chunks[0].text).toBe(`${a}\n\n`);
    expect(chunks[1].text).toBe(b);
  });

  it("hard-cuts text with no boundaries at all", () => {
    const text = "가".repeat(2500);
    const chunks = splitIntoChunks(text, 1000, 1200);
    expect(chunks.map((c) => c.text).join("")).toBe(text);
    for (const c of chunks) expect(c.text.length).toBeLessThanOrEqual(1200);
  });

  it("splits a 25,000-char document into a handful of chunks", () => {
    const text = ("경제학은 선택의 학문이다. 희소성 때문에 선택이 필요하다.\n").repeat(800).slice(0, 25000);
    const chunks = splitIntoChunks(text);
    expect(chunks.length).toBeGreaterThanOrEqual(3);
    expect(chunks.length).toBeLessThanOrEqual(6);
  });
});

describe("splitIntoChunks balance", () => {
  it("splits a 24,800-char textbook evenly instead of max-size chunks with a tiny tail", () => {
    const section = (n: number) => `${n}.1 절 제목\n` + "경제학은 희소한 자원의 배분을 연구한다. 선택에는 기회비용이 따른다. ".repeat(12) + "\n\n";
    let text = "";
    for (let i = 1; text.length < 24_800; i++) text += section(i);
    text = text.slice(0, 24_800);
    const sizes = splitIntoChunks(text).map((c) => c.text.length);
    expect(sizes.length).toBe(5);
    expect(Math.min(...sizes)).toBeGreaterThan(3_500);
    expect(Math.max(...sizes)).toBeLessThan(6_500);
  });
});

describe("labelChunks", () => {
  it("prefixes each chunk with a 1-based marker", () => {
    const chunks = splitIntoChunks("A".repeat(10) + "\n\n" + "B".repeat(10), 8, 12);
    const labeled = labelChunks(chunks);
    expect(labeled.startsWith("[[C1]]\n")).toBe(true);
    expect(labeled).toContain("[[C2]]\n");
  });
});
