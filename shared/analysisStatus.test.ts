import { describe, expect, it } from "vitest";
import { hasAnalysisStatusChanged } from "./analysisStatus";

describe("hasAnalysisStatusChanged", () => {
  const analyzing = { analysisStatus: "analyzing", analysisStep: "structuring", contextaStatus: null, contextaStep: null };

  it("detects completion of structure analysis (the stuck-screen bug)", () => {
    const polled = { ...analyzing, analysisStatus: "done", analysisStep: "done" };
    expect(hasAnalysisStatusChanged(polled, analyzing)).toBe(true);
  });

  it("detects an error", () => {
    expect(hasAnalysisStatusChanged({ ...analyzing, analysisStatus: "error", analysisStep: "error" }, analyzing)).toBe(true);
  });

  it("detects a step change so the progress text can update", () => {
    expect(hasAnalysisStatusChanged({ ...analyzing, analysisStep: "done" }, { ...analyzing, analysisStep: "extracting" })).toBe(true);
  });

  it("detects CONTEXTA progress and completion", () => {
    const shown = { analysisStatus: "done", analysisStep: "done", contextaStatus: "analyzing", contextaStep: "content" };
    expect(hasAnalysisStatusChanged({ ...shown, contextaStep: "logic" }, shown)).toBe(true);
    expect(hasAnalysisStatusChanged({ ...shown, contextaStatus: "done", contextaStep: "done" }, shown)).toBe(true);
  });

  it("returns false when nothing changed (no refetch loop)", () => {
    expect(hasAnalysisStatusChanged({ ...analyzing }, { ...analyzing })).toBe(false);
  });

  it("treats null and undefined as equal", () => {
    expect(
      hasAnalysisStatusChanged(
        { analysisStatus: "analyzing", analysisStep: null, contextaStatus: null, contextaStep: null },
        { analysisStatus: "analyzing" }
      )
    ).toBe(false);
  });

  it("returns false until both sides are loaded", () => {
    expect(hasAnalysisStatusChanged(undefined, analyzing)).toBe(false);
    expect(hasAnalysisStatusChanged(analyzing, null)).toBe(false);
  });
});
