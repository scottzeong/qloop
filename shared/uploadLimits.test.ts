import { describe, expect, it } from "vitest";
import { estimatePages, isUploadMime, lengthIssue } from "./uploadLimits";
import { modeValueOf, qloopModelOf, resolveQloopModel } from "./qloopModel";

describe("업로드 분량", () => {
  it("PDF와 DOCX만 받는다", () => {
    expect(isUploadMime("application/pdf")).toBe(true);
    expect(isUploadMime("application/vnd.openxmlformats-officedocument.wordprocessingml.document")).toBe(true);
    for (const m of ["application/msword", "application/vnd.ms-powerpoint", "text/plain"]) expect(isUploadMime(m)).toBe(false);
  });
  it("한글과 영문의 글자 밀도를 달리 센다", () => {
    expect(estimatePages("가".repeat(1400 * 8))).toBe(8);
    expect(estimatePages("a".repeat(2800 * 8))).toBe(8);
    expect(estimatePages("  \n ")).toBe(0);
  });
  it("8장 정도는 받고 그보다 길면 나누어 올리도록 안내한다", () => {
    expect(lengthIssue("가".repeat(1400 * 8))).toBeNull();
    expect(lengthIssue("가".repeat(1400 * 11))).toContain("약 11장");
    expect(lengthIssue("짧은 글", 10)).toBeNull();
    expect(lengthIssue("짧은 글", 11)).toContain("11장");
    expect(lengthIssue("가".repeat(20_001), 8)).toContain("20,001자");
  });
});

describe("학습 방식", () => {
  it("그룹은 언제나 Curated, 자료 한 개는 Core 또는 Open", () => {
    expect(resolveQloopModel("core", 3)).toBe("curated");
    expect(resolveQloopModel("open", 3)).toBe("curated");
    expect(resolveQloopModel("open", null)).toBe("open");
    expect(resolveQloopModel("curated", undefined)).toBe("core");
  });
  it("예전 정의로 저장된 세션도 새 정의로 읽는다", () => {
    expect(qloopModelOf({ groupId: null, openQloopMode: 2 })).toBe("core");
    expect(qloopModelOf({ groupId: 5, openQloopMode: 0 })).toBe("curated");
    expect(modeValueOf(qloopModelOf({ openQloopMode: 1 }))).toBe(1);
  });
});
