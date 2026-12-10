import { describe, expect, it, vi } from "vitest";
import {
  ANALYSIS_LEASE_MS,
  AnalysisInputError,
  runAnalysisStep,
  startAnalysis,
  type AnalysisDeps,
  type AnalysisJob,
  type AnalysisJobStore,
  type StructurePartKind,
} from "./documentPipeline";
import type { TextChunk } from "../../shared/chunking";

/** 리스·시도 횟수 규칙을 그대로 흉내 내는 메모리 저장소 */
function memoryStore(): AnalysisJobStore & { jobs: Map<number, AnalysisJob>; chunks: Map<number, TextChunk[]> } {
  const jobs = new Map<number, AnalysisJob>();
  const chunks = new Map<number, TextChunk[]>();
  return {
    jobs,
    chunks,
    async getJob(id) {
      const j = jobs.get(id);
      return j ? { ...j } : null;
    },
    async resetJob(id) {
      jobs.set(id, { documentId: id, phase: "extract", parts: null, meta: null, attempts: 0, leaseUntil: null, lastError: null });
    },
    async updateJob(id, patch) {
      const j = jobs.get(id);
      if (j) jobs.set(id, { ...j, ...patch });
    },
    async tryAcquireLease(id, now, leaseMs) {
      const j = jobs.get(id);
      if (!j) return false;
      if (j.leaseUntil !== null && j.leaseUntil >= now) return false;
      jobs.set(id, { ...j, leaseUntil: now + leaseMs, attempts: j.attempts + 1 });
      return true;
    },
    async replaceChunks(id, cs) {
      chunks.set(id, cs);
    },
    async getChunks(id) {
      return chunks.get(id) ?? [];
    },
  };
}

const TREE = { title: "T", chapters: [{ id: "c1", title: "제1장", topics: [] }] };
const CONCEPTS = { conceptMap: [], keyConceptCards: [] };
const PATH = { learningPath: [] };

function makeDeps(overrides: Partial<AnalysisDeps> = {}) {
  const store = memoryStore();
  let clock = 1_000_000;
  const calls: StructurePartKind[] = [];
  const deps: AnalysisDeps = {
    store,
    loadDocument: async (id) => ({ id, title: "경제학 입문", fileType: "text", storageKey: "k", storageUrl: "/r2-storage/k" }),
    extractText: async () => "경제학은 선택의 학문이다.\n\n".repeat(400), // 약 7,200자
    detectLanguage: () => "ko",
    runPart: async (kind) => {
      calls.push(kind);
      return kind === "tree" ? TREE : kind === "concepts" ? CONCEPTS : PATH;
    },
    buildStructure: (parts, ctx) => ({ ...parts.tree, chunkCount: ctx.chunks.length }),
    markAnalyzing: vi.fn(async () => {}),
    markDone: vi.fn(async () => {}),
    markError: vi.fn(async () => {}),
    now: () => clock,
    ...overrides,
  };
  return { deps, store, calls, advance: (ms: number) => (clock += ms) };
}

describe("runAnalysisStep", () => {
  it("returns none when no job exists (e.g. legacy analysis)", async () => {
    const { deps } = makeDeps();
    expect(await runAnalysisStep(deps, 1)).toEqual({ status: "none" });
  });

  it("runs extract then structure and finishes", async () => {
    const { deps, store, calls } = makeDeps();
    await startAnalysis(deps, 1);
    expect(deps.markAnalyzing).toHaveBeenCalledWith(1, "extracting");

    const r1 = await runAnalysisStep(deps, 1);
    expect(r1).toEqual({ status: "analyzing", phase: "structure" });
    expect(store.chunks.get(1)!.length).toBeGreaterThan(0);
    expect(store.jobs.get(1)!.meta).toMatchObject({ detectedLanguage: "ko", truncated: false });
    expect(deps.markAnalyzing).toHaveBeenLastCalledWith(1, "structuring");
    expect(calls).toHaveLength(0); // 추출 단계에서는 AI를 호출하지 않는다

    const r2 = await runAnalysisStep(deps, 1);
    expect(r2).toEqual({ status: "done", phase: "done" });
    expect(calls.sort()).toEqual(["concepts", "path", "tree"]);
    expect(deps.markDone).toHaveBeenCalledTimes(1);
    expect(store.jobs.get(1)).toMatchObject({ phase: "done", parts: null, leaseUntil: null });

    expect(await runAnalysisStep(deps, 1)).toEqual({ status: "done", phase: "done" });
  });

  it("only analyzes the first 25,000 characters and records truncation", async () => {
    const { deps, store } = makeDeps({ extractText: async () => "가".repeat(30_000) });
    await startAnalysis(deps, 1);
    await runAnalysisStep(deps, 1);
    const meta = store.jobs.get(1)!.meta!;
    expect(meta).toMatchObject({ sourceChars: 30_000, analyzedChars: 25_000, truncated: true });
    expect(store.chunks.get(1)!.map((c) => c.text).join("").length).toBe(25_000);
  });

  it("returns busy while another request holds the lease, and proceeds after it expires", async () => {
    const { deps, store, advance } = makeDeps();
    await startAnalysis(deps, 1);
    await store.tryAcquireLease(1, deps.now(), ANALYSIS_LEASE_MS); // 다른 요청이 처리 중
    expect(await runAnalysisStep(deps, 1)).toEqual({ status: "busy", phase: "extract" });
    advance(ANALYSIS_LEASE_MS + 1);
    expect((await runAnalysisStep(deps, 1)).status).toBe("analyzing");
  });

  it("keeps finished parts and only retries the failed one", async () => {
    let pathFails = true;
    const { deps, store, calls } = makeDeps({
      runPart: async (kind) => {
        calls.push(kind);
        if (kind === "path" && pathFails) throw new Error("timeout from provider");
        return kind === "tree" ? TREE : kind === "concepts" ? CONCEPTS : PATH;
      },
    });
    await startAnalysis(deps, 1);
    await runAnalysisStep(deps, 1); // extract
    const r = await runAnalysisStep(deps, 1);
    expect(r).toMatchObject({ status: "analyzing", phase: "structure", error: "timeout from provider" });
    expect(Object.keys(store.jobs.get(1)!.parts ?? {}).sort()).toEqual(["concepts", "tree"]);

    pathFails = false;
    calls.length = 0;
    expect(await runAnalysisStep(deps, 1)).toEqual({ status: "done", phase: "done" });
    expect(calls).toEqual(["path"]); // 이미 끝난 tree·concepts는 다시 호출하지 않는다
  });

  it("treats a tree without chapters as a retryable failure", async () => {
    let empty = true;
    const { deps, store } = makeDeps({
      runPart: async (kind) => (kind === "tree" ? (empty ? {} : TREE) : kind === "concepts" ? CONCEPTS : PATH),
    });
    await startAnalysis(deps, 1);
    await runAnalysisStep(deps, 1);
    const r = await runAnalysisStep(deps, 1);
    expect(r.status).toBe("analyzing");
    expect(store.jobs.get(1)!.parts?.tree).toBeUndefined();
    empty = false;
    expect((await runAnalysisStep(deps, 1)).status).toBe("done");
  });

  it("fails immediately on input errors without retrying", async () => {
    const { deps, store } = makeDeps({
      extractText: async () => {
        throw new AnalysisInputError("PDF에서 텍스트를 추출할 수 없습니다.");
      },
    });
    await startAnalysis(deps, 1);
    const r = await runAnalysisStep(deps, 1);
    expect(r).toEqual({ status: "error", phase: "error", error: "PDF에서 텍스트를 추출할 수 없습니다." });
    expect(deps.markError).toHaveBeenCalledWith(1, "PDF에서 텍스트를 추출할 수 없습니다.");
    expect(store.jobs.get(1)!.phase).toBe("error");
  });

  it("fails when the extracted text is too short", async () => {
    const { deps } = makeDeps({ extractText: async () => "짧음" });
    await startAnalysis(deps, 1);
    expect((await runAnalysisStep(deps, 1)).status).toBe("error");
  });

  it("gives up after the maximum number of failed attempts", async () => {
    const { deps } = makeDeps({
      runPart: async () => {
        throw new Error("provider 500");
      },
    });
    await startAnalysis(deps, 1);
    await runAnalysisStep(deps, 1); // extract
    expect((await runAnalysisStep(deps, 1)).status).toBe("analyzing"); // 1회
    expect((await runAnalysisStep(deps, 1)).status).toBe("analyzing"); // 2회
    const r3 = await runAnalysisStep(deps, 1); // 3회 → 포기
    expect(r3.status).toBe("error");
    expect(r3.error).toContain("provider 500");
    expect(deps.markError).toHaveBeenCalledTimes(1);
  });

  it("counts runs killed by a timeout (lease never released) and eventually gives up", async () => {
    const { deps, store, advance } = makeDeps();
    await startAnalysis(deps, 1);
    await runAnalysisStep(deps, 1); // extract 완료 → structure
    // 함수가 시간 초과로 죽는 상황: 리스만 잡고 끝나지 않음
    for (let i = 0; i < 3; i++) {
      await store.tryAcquireLease(1, deps.now(), ANALYSIS_LEASE_MS);
      advance(ANALYSIS_LEASE_MS + 1);
    }
    const r = await runAnalysisStep(deps, 1);
    expect(r.status).toBe("error");
    expect(r.error).toContain("3번 시도");
  });

  it("restarts from extract if chunks disappeared during the structure phase", async () => {
    const { deps, store } = makeDeps();
    await startAnalysis(deps, 1);
    await runAnalysisStep(deps, 1);
    store.chunks.delete(1);
    expect(await runAnalysisStep(deps, 1)).toEqual({ status: "analyzing", phase: "extract" });
    expect((await runAnalysisStep(deps, 1)).phase).toBe("structure");
  });

  it("restarting an analysis clears previous progress", async () => {
    const { deps, store } = makeDeps();
    await startAnalysis(deps, 1);
    await runAnalysisStep(deps, 1);
    await runAnalysisStep(deps, 1);
    expect(store.jobs.get(1)!.phase).toBe("done");
    await startAnalysis(deps, 1);
    expect(store.jobs.get(1)).toMatchObject({ phase: "extract", attempts: 0, parts: null, meta: null });
  });
});
