import { describe, expect, it } from "vitest";
import {
  DOC_ANALYSIS_CHAR_LIMIT,
  GROUP_COMBINED_CHAR_LIMIT,
  buildAnalysisCoverage,
  computeDocumentCoverage,
  computeGroupCoverage,
  readAnalysisCoverage,
  sumCoverages,
  describeAnalysisCoverage,
} from "./analysisCoverage";

describe("computeDocumentCoverage", () => {
  it("covers a short document fully", () => {
    expect(computeDocumentCoverage(10_000)).toEqual({ sourceChars: 10_000, analyzedChars: 10_000 });
  });
  it("treats exactly the limit as fully covered", () => {
    expect(computeDocumentCoverage(DOC_ANALYSIS_CHAR_LIMIT)).toEqual({
      sourceChars: DOC_ANALYSIS_CHAR_LIMIT,
      analyzedChars: DOC_ANALYSIS_CHAR_LIMIT,
    });
  });
  it("caps analyzed chars at the limit for long documents", () => {
    expect(computeDocumentCoverage(82_310)).toEqual({ sourceChars: 82_310, analyzedChars: DOC_ANALYSIS_CHAR_LIMIT });
  });
});

describe("computeGroupCoverage", () => {
  it("caps each document at 30,000 chars", () => {
    expect(computeGroupCoverage([50_000, 10_000])).toEqual({ sourceChars: 60_000, analyzedChars: 40_000 });
  });
  it("caps the combined total at 60,000 chars", () => {
    const c = computeGroupCoverage([30_000, 30_000, 30_000]);
    expect(c.sourceChars).toBe(90_000);
    expect(c.analyzedChars).toBe(GROUP_COMBINED_CHAR_LIMIT);
  });
  it("handles an empty group", () => {
    expect(computeGroupCoverage([])).toEqual({ sourceChars: 0, analyzedChars: 0 });
  });
});

describe("buildAnalysisCoverage", () => {
  it("never reports analyzed > source or negatives", () => {
    expect(buildAnalysisCoverage(100, 500)).toEqual({ sourceChars: 100, analyzedChars: 100 });
    expect(buildAnalysisCoverage(-5, -1)).toEqual({ sourceChars: 0, analyzedChars: 0 });
  });
});

describe("describeAnalysisCoverage", () => {
  it("returns none when there is no structure", () => {
    expect(describeAnalysisCoverage(null).kind).toBe("none");
    expect(describeAnalysisCoverage(undefined).kind).toBe("none");
  });

  it("returns legacy when coverage was never recorded", () => {
    const info = describeAnalysisCoverage({ chapters: [] });
    expect(info.kind).toBe("legacy");
    if (info.kind === "legacy") expect(info.title).toContain("25,000");
  });

  it("returns legacy with group limits for group scope", () => {
    const info = describeAnalysisCoverage({ chapters: [] }, "group");
    expect(info.kind).toBe("legacy");
    if (info.kind === "legacy") {
      expect(info.title).toContain("30,000");
      expect(info.title).toContain("60,000");
    }
  });

  it("returns complete when everything was analyzed", () => {
    const info = describeAnalysisCoverage({ analysisCoverage: { sourceChars: 12_345, analyzedChars: 12_345 } });
    expect(info.kind).toBe("complete");
    if (info.kind === "complete") expect(info.title).toContain("12,345");
  });

  it("returns partial with percent and a workaround when truncated", () => {
    const info = describeAnalysisCoverage({ analysisCoverage: { sourceChars: 82_310, analyzedChars: 25_000 } });
    expect(info.kind).toBe("partial");
    if (info.kind === "partial") {
      expect(info.percent).toBe(30);
      expect(info.title).toContain("82,310");
      expect(info.title).toContain("25,000");
      expect(info.detail).toContain("나눠");
    }
  });

  it("keeps percent within 1..99 for partial coverage", () => {
    const tiny = describeAnalysisCoverage({ analysisCoverage: { sourceChars: 10_000_000, analyzedChars: 25_000 } });
    const almost = describeAnalysisCoverage({ analysisCoverage: { sourceChars: 25_001, analyzedChars: 25_000 } });
    if (tiny.kind === "partial") expect(tiny.percent).toBe(1);
    if (almost.kind === "partial") expect(almost.percent).toBe(99);
    expect(tiny.kind).toBe("partial");
    expect(almost.kind).toBe("partial");
  });

  it("falls back to legacy for malformed coverage values", () => {
    expect(describeAnalysisCoverage({ analysisCoverage: { sourceChars: "x", analyzedChars: 1 } }).kind).toBe("legacy");
    expect(describeAnalysisCoverage({ analysisCoverage: { sourceChars: NaN, analyzedChars: 1 } }).kind).toBe("legacy");
  });

  it("uses group-specific guidance for group scope", () => {
    const info = describeAnalysisCoverage({ analysisCoverage: { sourceChars: 90_000, analyzedChars: 60_000 } }, "group");
    expect(info.kind).toBe("partial");
    if (info.kind === "partial") expect(info.detail).toContain("그룹");
  });
});

describe("sumCoverages", () => {
  it("adds up document coverages", () => {
    expect(sumCoverages([{ sourceChars: 30_000, analyzedChars: 25_000 }, { sourceChars: 10_000, analyzedChars: 10_000 }])).toEqual({
      sourceChars: 40_000,
      analyzedChars: 35_000,
    });
  });
  it("returns null if any document has no coverage (legacy analysis) or the list is empty", () => {
    expect(sumCoverages([{ sourceChars: 1, analyzedChars: 1 }, null])).toBeNull();
    expect(sumCoverages([])).toBeNull();
  });
});

describe("readAnalysisCoverage", () => {
  it("reads a valid coverage and rejects malformed ones", () => {
    expect(readAnalysisCoverage({ analysisCoverage: { sourceChars: 10, analyzedChars: 5 } })).toEqual({ sourceChars: 10, analyzedChars: 5 });
    expect(readAnalysisCoverage({ analysisCoverage: { sourceChars: "x" } })).toBeNull();
    expect(readAnalysisCoverage(null)).toBeNull();
  });
});
