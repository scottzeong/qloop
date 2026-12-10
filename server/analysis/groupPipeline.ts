/**
 * 그룹 통합 분석의 단계 실행 (설계서 3.8.4 / 1b)
 *
 * 예전 방식: 요청 하나에서 그룹의 모든 파일을 내려받아 원문을 합치고(문서당 30,000자, 합계 60,000자)
 *            한 번에 분석 → 문서가 많으면 30초 제한에 걸리고 합계 상한 때문에 뒷 문서가 잘렸다.
 * 새 방식  : 1) documents — 각 문서를 문서 단계 분석(documentPipeline)으로 분석 (이미 분석된 문서는 재사용)
 *            2) merge     — 문서별 구조의 개요(원문 아님)를 모아 통합: 목차·개념을 먼저, 학습 경로는 다음 요청에서
 *            3) done
 *
 * 각 요청은 문서 단계 최대 GROUP_DOC_CONCURRENCY개 또는 병합 호출만 하므로 30초 안에서 끝난다.
 * 진행 상태는 documentAnalysisJobs에 키 = -groupId 로 저장한다 (문서 ID와 겹치지 않도록).
 */
import {
  ANALYSIS_LEASE_MS,
  ANALYSIS_MAX_ATTEMPTS,
  isUsablePart,
  type AnalysisJobStore,
  type StepResult,
} from "./documentPipeline";

export type GroupMergePart = "tree" | "concepts" | "path";

export type GroupDoc = {
  id: number;
  title: string;
  analysisStatus: string; // pending | analyzing | done | error
  analysisError: string | null;
  structure: unknown;
};

export type GroupStepResult = {
  status: "analyzing" | "done" | "error" | "busy" | "none";
  phase?: "documents" | "merge" | "done" | "error";
  docsDone?: number;
  docsTotal?: number;
  error?: string;
};

export type MergeInput = { docs: GroupDoc[]; tree?: Record<string, unknown> };

export interface GroupDeps {
  store: AnalysisJobStore;
  loadGroupDocs(groupId: number): Promise<GroupDoc[]>;
  /** 문서 단계 분석 작업을 (다시) 만든다 — 진행은 그룹 단계가 맡는다 */
  startDocAnalysis(documentId: number): Promise<void>;
  runDocStep(documentId: number): Promise<StepResult>;
  runMergePart(kind: GroupMergePart, input: MergeInput): Promise<Record<string, unknown>>;
  buildGroupStructure(parts: Record<GroupMergePart, Record<string, unknown>>, docs: GroupDoc[]): unknown;
  markGroup(groupId: number, status: "analyzing" | "done" | "error", structure?: unknown): Promise<void>;
  now(): number;
}

/** 한 요청에서 동시에 진행하는 문서 수 */
export const GROUP_DOC_CONCURRENCY = 2;

export const groupJobKey = (groupId: number) => -Math.abs(groupId);

const isDocReady = (d: GroupDoc) => d.analysisStatus === "done" && !!d.structure;
const needsStart = (d: GroupDoc) =>
  d.analysisStatus === "pending" || d.analysisStatus === "error" || (d.analysisStatus === "done" && !d.structure);

function progressOf(docs: GroupDoc[]) {
  return { docsDone: docs.filter(isDocReady).length, docsTotal: docs.length };
}

/** 그룹 통합 분석을 시작한다. 분석되지 않았거나 실패했던 문서는 다시 분석하도록 작업을 만든다 */
export async function startGroupAnalysis(deps: GroupDeps, groupId: number): Promise<void> {
  const key = groupJobKey(groupId);
  await deps.store.resetJob(key);
  await deps.store.updateJob(key, { phase: "documents" });
  const docs = await deps.loadGroupDocs(groupId);
  for (const d of docs) {
    if (needsStart(d)) await deps.startDocAnalysis(d.id);
  }
  await deps.markGroup(groupId, "analyzing");
}

export async function runGroupAnalysisStep(deps: GroupDeps, groupId: number): Promise<GroupStepResult> {
  const { store } = deps;
  const key = groupJobKey(groupId);
  const job = await store.getJob(key);
  if (!job) return { status: "none" };
  if (job.phase === "done") return { status: "done", phase: "done" };
  if (job.phase === "error") return { status: "error", phase: "error", error: job.lastError ?? undefined };

  if (!(await store.tryAcquireLease(key, deps.now(), ANALYSIS_LEASE_MS))) {
    return { status: "busy", phase: job.phase === "merge" ? "merge" : "documents" };
  }
  const current = await store.getJob(key);
  if (!current) return { status: "none" };

  const fail = async (message: string): Promise<GroupStepResult> => {
    await deps.markGroup(groupId, "error");
    await store.updateJob(key, { phase: "error", lastError: message, leaseUntil: null });
    return { status: "error", phase: "error", error: message };
  };

  if (current.attempts > ANALYSIS_MAX_ATTEMPTS) {
    return fail(
      `통합 분석이 ${ANALYSIS_MAX_ATTEMPTS}번 시도 후에도 끝나지 않았습니다. 잠시 후 다시 시도해 주세요.` +
        (current.lastError ? ` (마지막 오류: ${current.lastError})` : "")
    );
  }

  try {
    const docs = await deps.loadGroupDocs(groupId);
    if (docs.length === 0) return fail("그룹에 문서가 없습니다.");

    // ── 1) 문서별 분석 ─────────────────────────────────────────────────────────
    if (current.phase !== "merge") {
      const failed = docs.find((d) => d.analysisStatus === "error");
      if (failed) {
        return fail(
          `'${failed.title}' 문서 분석에 실패했습니다${failed.analysisError ? ` (${failed.analysisError})` : ""}. ` +
            "해당 문서를 다시 분석하거나 그룹에서 뺀 뒤 통합 분석을 다시 시도해 주세요."
        );
      }
      for (const d of docs) {
        if (d.analysisStatus === "pending" || (d.analysisStatus === "done" && !d.structure)) {
          await deps.startDocAnalysis(d.id);
          d.analysisStatus = "analyzing";
        }
      }

      const working = docs.filter((d) => d.analysisStatus === "analyzing").slice(0, GROUP_DOC_CONCURRENCY);
      if (working.length > 0) {
        const results = await Promise.all(working.map((d) => deps.runDocStep(d.id)));
        for (let i = 0; i < working.length; i++) {
          const r = results[i];
          const d = working[i];
          if (r.status === "none") {
            // 예전 방식으로 분석 중이던(또는 끊긴) 문서 → 단계 분석으로 다시 시작
            await deps.startDocAnalysis(d.id);
          } else if (r.status === "done") {
            d.analysisStatus = "done";
            d.structure = d.structure ?? {}; // 다음 단계에서 다시 읽는다
          } else if (r.status === "error") {
            d.analysisStatus = "error";
          }
        }
        // 문서를 기다리는 것은 실패가 아니므로 시도 횟수를 늘리지 않는다
        await store.updateJob(key, { attempts: 0, leaseUntil: null, lastError: null });
        const errored = working.find((d) => d.analysisStatus === "error");
        if (errored) {
          const fresh = (await deps.loadGroupDocs(groupId)).find((d) => d.id === errored.id);
          return fail(
            `'${errored.title}' 문서 분석에 실패했습니다${fresh?.analysisError ? ` (${fresh.analysisError})` : ""}. ` +
              "해당 문서를 다시 분석하거나 그룹에서 뺀 뒤 통합 분석을 다시 시도해 주세요."
          );
        }
        const allBusy = results.every((r) => r.status === "busy");
        return { status: allBusy ? "busy" : "analyzing", phase: "documents", ...progressOf(docs) };
      }

      // 모든 문서 준비 완료 → 병합 단계로 (같은 요청에서 바로 시작: 여기까지는 가벼운 작업만 했다)
      // 이 요청의 병합 시도도 1회로 센다
      await store.updateJob(key, { phase: "merge", parts: null, attempts: 1 });
      current.phase = "merge";
      current.parts = null;
      current.attempts = 1;
    }

    // ── 2) 병합 ────────────────────────────────────────────────────────────────
    const readyDocs = await deps.loadGroupDocs(groupId);
    if (!readyDocs.every(isDocReady)) {
      // 병합 도중 문서가 재분석되는 등 상태가 바뀜 → 문서 단계로 되돌아감
      await store.updateJob(key, { phase: "documents", parts: null, attempts: 0, leaseUntil: null });
      return { status: "analyzing", phase: "documents", ...progressOf(readyDocs) };
    }

    const parts: Partial<Record<GroupMergePart, Record<string, unknown>>> = { ...(current.parts ?? {}) };
    const firstWave = (["tree", "concepts"] as const).filter((k) => !parts[k]);

    if (firstWave.length > 0) {
      let saveChain: Promise<void> = Promise.resolve();
      const results = await Promise.allSettled(
        firstWave.map(async (kind) => {
          const r = await deps.runMergePart(kind, { docs: readyDocs });
          if (!isUsablePart(kind, r)) throw new Error(kind === "tree" ? "통합 목차를 만들지 못했습니다." : "통합 개념을 만들지 못했습니다.");
          parts[kind] = r;
          const snapshot = { ...parts };
          saveChain = saveChain.then(() => store.updateJob(key, { parts: snapshot }));
        })
      );
      await saveChain;
      const rejected = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
      if (rejected) throw rejected.reason;
      // 학습 경로는 통합 목차가 필요하므로 다음 요청에서 (요청당 시간 제한 안에 머물기 위해)
      await store.updateJob(key, { leaseUntil: null, attempts: 0, lastError: null });
      return { status: "analyzing", phase: "merge", ...progressOf(readyDocs) };
    }

    if (!parts.path) {
      parts.path = await deps.runMergePart("path", { docs: readyDocs, tree: parts.tree });
      await store.updateJob(key, { parts: { ...parts } });
    }

    const structure = deps.buildGroupStructure(parts as Record<GroupMergePart, Record<string, unknown>>, readyDocs);
    await deps.markGroup(groupId, "done", structure);
    await store.updateJob(key, { phase: "done", parts: null, lastError: null, leaseUntil: null });
    return { status: "done", phase: "done", ...progressOf(readyDocs) };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (current.attempts >= ANALYSIS_MAX_ATTEMPTS) {
      return fail(`통합 분석에 ${ANALYSIS_MAX_ATTEMPTS}번 실패했습니다. 잠시 후 다시 시도해 주세요. (마지막 오류: ${message})`);
    }
    await store.updateJob(key, { lastError: message, leaseUntil: null });
    return { status: "analyzing", phase: current.phase === "merge" ? "merge" : "documents", error: message };
  }
}
