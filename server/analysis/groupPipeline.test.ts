import { describe, expect, it, vi } from "vitest";
import { ANALYSIS_LEASE_MS, type AnalysisJob, type AnalysisJobStore, type StepResult } from "./documentPipeline";
import { groupJobKey, runGroupAnalysisStep, startGroupAnalysis, type GroupDeps, type GroupDoc, type GroupMergePart } from "./groupPipeline";

function memoryStore(): AnalysisJobStore & { jobs: Map<number, AnalysisJob> } {
  const jobs = new Map<number, AnalysisJob>();
  return {
    jobs,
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
      if (!j || (j.leaseUntil !== null && j.leaseUntil >= now)) return false;
      jobs.set(id, { ...j, leaseUntil: now + leaseMs, attempts: j.attempts + 1 });
      return true;
    },
    async replaceChunks() {},
    async getChunks() {
      return [];
    },
  };
}

const TREE = { title: "통합", chapters: [{ id: "g1", title: "수요", topics: [] }] };
const CONCEPTS = { conceptMap: [], keyConceptCards: [] };
const PATH = { learningPath: [] };

/**
 * 가짜 문서: runDocStep을 호출할 때마다 남은 단계 수가 줄고 0이 되면 done.
 * stepsLeft = 2 → extract, structure 두 번 호출해야 끝나는 실제 문서와 같다.
 */
function makeGroup(initial: Array<Partial<GroupDoc> & { id: number; stepsLeft?: number }>, overrides: Partial<GroupDeps> = {}) {
  const store = memoryStore();
  let clock = 5_000_000;
  const docs = new Map<number, GroupDoc & { stepsLeft: number }>();
  for (const d of initial) {
    docs.set(d.id, {
      title: `문서${d.id}`,
      analysisStatus: "pending",
      analysisError: null,
      structure: null,
      stepsLeft: 2,
      ...d,
    } as GroupDoc & { stepsLeft: number });
  }
  const mergeCalls: GroupMergePart[] = [];
  const deps: GroupDeps = {
    store,
    loadGroupDocs: async () => Array.from(docs.values()).map(({ stepsLeft: _s, ...d }) => ({ ...d })),
    startDocAnalysis: vi.fn(async (id: number) => {
      const d = docs.get(id)!;
      d.analysisStatus = "analyzing";
      d.structure = null;
      d.stepsLeft = 2;
    }),
    runDocStep: vi.fn(async (id: number): Promise<StepResult> => {
      const d = docs.get(id)!;
      if (d.analysisStatus !== "analyzing") return { status: "none" };
      d.stepsLeft -= 1;
      if (d.stepsLeft <= 0) {
        d.analysisStatus = "done";
        d.structure = { chapters: [{ title: "c", topics: [] }] };
        return { status: "done", phase: "done" };
      }
      return { status: "analyzing", phase: "structure" };
    }),
    runMergePart: async (kind) => {
      mergeCalls.push(kind);
      return kind === "tree" ? TREE : kind === "concepts" ? CONCEPTS : PATH;
    },
    buildGroupStructure: (parts, ds) => ({ ...parts.tree, docCount: ds.length }),
    markGroup: vi.fn(async () => {}),
    now: () => clock,
    ...overrides,
  };
  return { deps, store, docs, mergeCalls, advance: (ms: number) => (clock += ms) };
}

async function runUntilDone(deps: GroupDeps, groupId: number, max = 30) {
  const seen: string[] = [];
  for (let i = 0; i < max; i++) {
    const r = await runGroupAnalysisStep(deps, groupId);
    seen.push(`${r.status}:${r.phase}`);
    if (r.status === "done" || r.status === "error") return { last: r, seen };
  }
  throw new Error("did not finish: " + seen.join(","));
}

describe("group analysis pipeline", () => {
  it("returns none when no group job exists (legacy / never started)", async () => {
    const { deps } = makeGroup([{ id: 1 }]);
    expect(await runGroupAnalysisStep(deps, 7)).toEqual({ status: "none" });
  });

  it("start restarts pending and failed documents and marks the group analyzing", async () => {
    const { deps, docs, store } = makeGroup([
      { id: 1 },
      { id: 2, analysisStatus: "error", analysisError: "x" },
      { id: 3, analysisStatus: "done", structure: { chapters: [] } },
    ]);
    await startGroupAnalysis(deps, 7);
    expect(deps.startDocAnalysis).toHaveBeenCalledTimes(2);
    expect(docs.get(3)!.analysisStatus).toBe("done"); // 이미 분석된 문서는 재사용
    expect(store.jobs.get(groupJobKey(7))!.phase).toBe("documents");
    expect(deps.markGroup).toHaveBeenCalledWith(7, "analyzing");
  });

  it("analyzes documents (two at a time), then merges tree+concepts, then path", async () => {
    const { deps, mergeCalls } = makeGroup([{ id: 1 }, { id: 2 }, { id: 3 }]);
    await startGroupAnalysis(deps, 7);

    const first = await runGroupAnalysisStep(deps, 7);
    expect(first).toMatchObject({ status: "analyzing", phase: "documents", docsDone: 0, docsTotal: 3 });
    expect(deps.runDocStep).toHaveBeenCalledTimes(2); // 동시 2개

    const { last, seen } = await runUntilDone(deps, 7);
    expect(last).toMatchObject({ status: "done", phase: "done", docsDone: 3, docsTotal: 3 });
    expect(seen).toContain("analyzing:merge");
    expect(mergeCalls.slice(0, 2).sort()).toEqual(["concepts", "tree"]);
    expect(mergeCalls[2]).toBe("path"); // 학습 경로는 통합 목차 이후 별도 요청
    expect(deps.markGroup).toHaveBeenLastCalledWith(7, "done", expect.objectContaining({ docCount: 3 }));
  });

  it("goes straight to merging when every document is already analyzed", async () => {
    const ready = { analysisStatus: "done", structure: { chapters: [{ title: "c", topics: [] }] } };
    const { deps } = makeGroup([{ id: 1, ...ready }, { id: 2, ...ready }]);
    await startGroupAnalysis(deps, 7);
    const r1 = await runGroupAnalysisStep(deps, 7);
    expect(r1).toMatchObject({ status: "analyzing", phase: "merge" });
    expect(deps.runDocStep).not.toHaveBeenCalled();
    expect((await runGroupAnalysisStep(deps, 7)).status).toBe("done");
  });

  it("waiting on busy documents never exhausts the attempt budget", async () => {
    const { deps } = makeGroup([{ id: 1 }], {
      runDocStep: vi.fn(async () => ({ status: "busy" }) as StepResult),
    });
    await startGroupAnalysis(deps, 7);
    for (let i = 0; i < 10; i++) {
      const r = await runGroupAnalysisStep(deps, 7);
      expect(r.status).toBe("busy");
    }
  });

  it("fails the group with the document title when a document analysis fails", async () => {
    const { deps, docs } = makeGroup([{ id: 1 }, { id: 2 }], {
      runDocStep: vi.fn(async (id: number) => {
        if (id === 2) {
          docs.get(2)!.analysisStatus = "error";
          docs.get(2)!.analysisError = "PDF에서 텍스트를 추출할 수 없습니다.";
          return { status: "error", phase: "error" } as StepResult;
        }
        return { status: "analyzing", phase: "structure" } as StepResult;
      }),
    });
    await startGroupAnalysis(deps, 7);
    const r = await runGroupAnalysisStep(deps, 7);
    expect(r.status).toBe("error");
    expect(r.error).toContain("'문서2' 문서 분석에 실패했습니다");
    expect(r.error).toContain("PDF에서 텍스트를 추출할 수 없습니다.");
    expect(deps.markGroup).toHaveBeenLastCalledWith(7, "error");
  });

  it("restarts a document that was stuck in the old (non-staged) analysis", async () => {
    const { deps, docs } = makeGroup([{ id: 1, analysisStatus: "analyzing" }]);
    await startGroupAnalysis(deps, 7); // analyzing 문서는 재시작하지 않음
    expect(deps.startDocAnalysis).not.toHaveBeenCalled();
    // runDocStep이 none을 돌려주도록: 상태를 일시적으로 바꿔 예전 방식 분석을 흉내
    docs.get(1)!.analysisStatus = "pending-legacy" as any;
    const realStep = deps.runDocStep;
    deps.runDocStep = vi.fn(async () => ({ status: "none" }) as StepResult);
    docs.get(1)!.analysisStatus = "analyzing";
    await runGroupAnalysisStep(deps, 7);
    expect(deps.startDocAnalysis).toHaveBeenCalledWith(1);
    deps.runDocStep = realStep;
  });

  it("keeps the merged tree when concepts fail, and retries only what is missing", async () => {
    let conceptsFail = true;
    const calls: string[] = [];
    const ready = { analysisStatus: "done", structure: { chapters: [{ title: "c", topics: [] }] } };
    const { deps, store } = makeGroup([{ id: 1, ...ready }], {
      runMergePart: async (kind) => {
        calls.push(kind);
        if (kind === "concepts" && conceptsFail) throw new Error("provider 500");
        return kind === "tree" ? TREE : kind === "concepts" ? CONCEPTS : PATH;
      },
    });
    await startGroupAnalysis(deps, 7);
    const r1 = await runGroupAnalysisStep(deps, 7);
    expect(r1).toMatchObject({ status: "analyzing", phase: "merge", error: "provider 500" });
    expect(store.jobs.get(groupJobKey(7))!.parts?.tree).toBeTruthy();
    conceptsFail = false;
    calls.length = 0;
    await runGroupAnalysisStep(deps, 7); // concepts만 다시
    expect(calls).toEqual(["concepts"]);
    expect((await runGroupAnalysisStep(deps, 7)).status).toBe("done");
  });

  it("gives up after repeated merge failures", async () => {
    const ready = { analysisStatus: "done", structure: { chapters: [{ title: "c", topics: [] }] } };
    const { deps } = makeGroup([{ id: 1, ...ready }], {
      runMergePart: async () => {
        throw new Error("provider 500");
      },
    });
    await startGroupAnalysis(deps, 7);
    expect((await runGroupAnalysisStep(deps, 7)).status).toBe("analyzing");
    expect((await runGroupAnalysisStep(deps, 7)).status).toBe("analyzing");
    const r = await runGroupAnalysisStep(deps, 7);
    expect(r.status).toBe("error");
    expect(r.error).toContain("provider 500");
  });

  it("returns busy while another request holds the group lease", async () => {
    const { deps, store, advance } = makeGroup([{ id: 1 }]);
    await startGroupAnalysis(deps, 7);
    await store.tryAcquireLease(groupJobKey(7), deps.now(), ANALYSIS_LEASE_MS);
    expect((await runGroupAnalysisStep(deps, 7)).status).toBe("busy");
    advance(ANALYSIS_LEASE_MS + 1);
    expect((await runGroupAnalysisStep(deps, 7)).status).toBe("analyzing");
  });

  it("falls back to the documents phase if a document changes during merging", async () => {
    const ready = { analysisStatus: "done", structure: { chapters: [{ title: "c", topics: [] }] } };
    const { deps, docs, store } = makeGroup([{ id: 1, ...ready }]);
    await startGroupAnalysis(deps, 7);
    await store.updateJob(groupJobKey(7), { phase: "merge" });
    docs.get(1)!.analysisStatus = "analyzing"; // 누군가 문서를 재분석함
    expect(await runGroupAnalysisStep(deps, 7)).toMatchObject({ status: "analyzing", phase: "documents" });
  });
});
