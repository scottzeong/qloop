/**
 * 문서 구조 분석의 단계 실행 (설계서 3.8 / 1a)
 *
 * 배경: 기존 분석은 "응답 후 백그라운드"에서 한 번에 실행되어, Vercel 함수 제한(30초)에
 * 걸려 끊기면 상태가 "분석 중"으로 남고 복구할 방법이 없었다.
 *
 * 이 모듈은 분석을 요청 하나로 끝나는 작은 단계로 나눈다. 화면이 단계를 이어서 호출한다.
 *   1) extract   : 원문 추출 → 앞 DOC_ANALYSIS_CHAR_LIMIT자만 청크로 저장 (수 초)
 *   2) structure : 구조 분석 3개 호출(목차/개념/학습경로)을 병렬 실행, 끝난 결과는 즉시 저장
 *                  → 일부가 실패해도 다음 단계에서 빠진 것만 다시 실행
 *   3) done      : 기존 structure JSON과 같은 형태로 저장
 *
 * 안전장치
 *   - 리스(lease): 같은 문서를 두 탭/두 요청이 동시에 처리하지 않는다
 *   - 시도 횟수: 리스를 잡을 때마다 증가 → 시간 초과로 함수가 죽어도 무한 재시도하지 않는다
 *   - 입력 오류(텍스트 없음 등)는 재시도 없이 즉시 오류 처리
 *
 * DB·AI·파일 추출은 deps로 주입받아 단위 테스트에서 가짜 구현으로 검증한다.
 */
import { labelChunks, splitIntoChunks, type TextChunk } from "../../shared/chunking";
import { DOC_ANALYSIS_CHAR_LIMIT } from "../../shared/analysisCoverage";

export type StructurePartKind = "tree" | "concepts" | "path";
export const STRUCTURE_PARTS: StructurePartKind[] = ["tree", "concepts", "path"];

/** documents·merge는 그룹 통합 분석(groupPipeline)에서만 쓴다 */
export type AnalysisPhase = "extract" | "structure" | "done" | "error" | "documents" | "merge";

export type AnalysisMeta = {
  sourceChars: number;
  analyzedChars: number;
  chunkCount: number;
  detectedLanguage: string;
  truncated: boolean;
};

export type StructureParts = Partial<Record<StructurePartKind, Record<string, unknown>>>;

export type AnalysisJob = {
  documentId: number;
  phase: AnalysisPhase;
  parts: StructureParts | null;
  meta: AnalysisMeta | null;
  attempts: number;
  leaseUntil: number | null;
  lastError: string | null;
};

export interface AnalysisJobStore {
  getJob(documentId: number): Promise<AnalysisJob | null>;
  /** 작업을 처음 상태(phase=extract)로 만들거나 초기화한다 */
  resetJob(documentId: number): Promise<void>;
  updateJob(documentId: number, patch: Partial<Omit<AnalysisJob, "documentId">>): Promise<void>;
  /** 리스가 비어 있거나 만료됐을 때만 획득하고, 획득하면 attempts를 1 늘린다 (원자적) */
  tryAcquireLease(documentId: number, now: number, leaseMs: number): Promise<boolean>;
  replaceChunks(documentId: number, chunks: TextChunk[]): Promise<void>;
  getChunks(documentId: number): Promise<TextChunk[]>;
}

export type AnalysisDocument = {
  id: number;
  title: string;
  fileType: string;
  storageKey: string;
  storageUrl: string;
};

export type PartInput = {
  docTitle: string;
  plainText: string;
  /** [[C1]] 표지가 붙은 원문 (목차 트리에서 토픽↔청크 연결용) */
  labeledText: string;
  truncated: boolean;
};

export interface AnalysisDeps {
  store: AnalysisJobStore;
  loadDocument(documentId: number): Promise<AnalysisDocument | null>;
  /** 원문 추출. 쓸 수 없는 파일이면 AnalysisInputError를 던진다 */
  extractText(doc: AnalysisDocument): Promise<string>;
  detectLanguage(text: string): string;
  runPart(kind: StructurePartKind, input: PartInput): Promise<Record<string, unknown>>;
  buildStructure(
    parts: Record<StructurePartKind, Record<string, unknown>>,
    ctx: { docTitle: string; meta: AnalysisMeta; chunks: TextChunk[] }
  ): unknown;
  markAnalyzing(documentId: number, step: "extracting" | "structuring"): Promise<void>;
  markDone(documentId: number, structure: unknown, meta: AnalysisMeta): Promise<void>;
  markError(documentId: number, message: string): Promise<void>;
  now(): number;
}

/** 재시도해도 소용없는 입력 문제 (텍스트 없음, 지원하지 않는 파일 등) */
export class AnalysisInputError extends Error {}

export const ANALYSIS_LEASE_MS = 60_000;
export const ANALYSIS_MAX_ATTEMPTS = 3;
export const MIN_ANALYZABLE_CHARS = 50;

export type StepStatus = "analyzing" | "done" | "error" | "busy" | "none";
export type StepResult = { status: StepStatus; phase?: AnalysisPhase; error?: string };

/** 분석을 처음부터 시작(또는 다시 시작)한다 */
export async function startAnalysis(deps: AnalysisDeps, documentId: number): Promise<void> {
  await deps.store.resetJob(documentId);
  await deps.markAnalyzing(documentId, "extracting");
}

/** 이 결과를 구조로 쓸 수 있는가 — 목차가 비어 있으면 분석 실패로 보고 재시도한다 */
export function isUsablePart(kind: StructurePartKind, result: Record<string, unknown> | null | undefined): boolean {
  if (!result || typeof result !== "object") return false;
  if (kind === "tree") return Array.isArray(result.chapters) && result.chapters.length > 0;
  return true;
}

async function fail(deps: AnalysisDeps, documentId: number, message: string): Promise<StepResult> {
  await deps.markError(documentId, message);
  await deps.store.updateJob(documentId, { phase: "error", lastError: message, leaseUntil: null });
  return { status: "error", phase: "error", error: message };
}

/** 한 단계를 실행한다. 화면은 status가 "analyzing"이면 즉시, "busy"면 잠시 후 다시 호출한다 */
export async function runAnalysisStep(deps: AnalysisDeps, documentId: number): Promise<StepResult> {
  const job = await deps.store.getJob(documentId);
  if (!job) return { status: "none" };
  if (job.phase === "done") return { status: "done", phase: "done" };
  if (job.phase === "error") return { status: "error", phase: "error", error: job.lastError ?? undefined };

  const acquired = await deps.store.tryAcquireLease(documentId, deps.now(), ANALYSIS_LEASE_MS);
  if (!acquired) return { status: "busy", phase: job.phase };

  const current = await deps.store.getJob(documentId);
  if (!current) return { status: "none" };

  // 시간 초과로 함수가 죽은 경우도 시도 횟수에 포함된다 (리스 획득 시 증가)
  if (current.attempts > ANALYSIS_MAX_ATTEMPTS) {
    return fail(
      deps,
      documentId,
      `분석이 ${ANALYSIS_MAX_ATTEMPTS}번 시도 후에도 끝나지 않았습니다. 잠시 후 다시 시도해 주세요.` +
        (current.lastError ? ` (마지막 오류: ${current.lastError})` : "")
    );
  }

  try {
    if (current.phase === "extract") {
      const doc = await deps.loadDocument(documentId);
      if (!doc) throw new AnalysisInputError("문서를 찾을 수 없습니다.");
      const text = await deps.extractText(doc);
      if (!text || text.trim().length < MIN_ANALYZABLE_CHARS) {
        throw new AnalysisInputError("문서에서 분석할 텍스트를 찾지 못했습니다. 텍스트가 포함된 파일인지 확인해 주세요.");
      }
      const analyzed = text.slice(0, DOC_ANALYSIS_CHAR_LIMIT);
      const chunks = splitIntoChunks(analyzed);
      await deps.store.replaceChunks(documentId, chunks);
      const meta: AnalysisMeta = {
        sourceChars: text.length,
        analyzedChars: analyzed.length,
        chunkCount: chunks.length,
        detectedLanguage: deps.detectLanguage(analyzed),
        truncated: text.length > analyzed.length,
      };
      await deps.store.updateJob(documentId, {
        phase: "structure",
        meta,
        parts: null,
        attempts: 0,
        lastError: null,
        leaseUntil: null,
      });
      await deps.markAnalyzing(documentId, "structuring");
      return { status: "analyzing", phase: "structure" };
    }

    // phase === "structure"
    const chunks = await deps.store.getChunks(documentId);
    const meta = current.meta;
    if (chunks.length === 0 || !meta) {
      // 청크가 사라진 비정상 상태 → 추출부터 다시
      await deps.store.updateJob(documentId, { phase: "extract", attempts: 0, leaseUntil: null });
      return { status: "analyzing", phase: "extract" };
    }
    const doc = await deps.loadDocument(documentId);
    if (!doc) throw new AnalysisInputError("문서를 찾을 수 없습니다.");

    const parts: StructureParts = { ...(current.parts ?? {}) };
    const missing = STRUCTURE_PARTS.filter((k) => !parts[k]);
    const input: PartInput = {
      docTitle: doc.title,
      plainText: chunks.map((c) => c.text).join(""),
      labeledText: labelChunks(chunks),
      truncated: meta.truncated,
    };

    // 끝난 결과는 바로 저장 (저장 순서가 뒤바뀌지 않도록 직렬화)
    let saveChain: Promise<void> = Promise.resolve();
    const results = await Promise.allSettled(
      missing.map(async (kind) => {
        const result = await deps.runPart(kind, input);
        if (!isUsablePart(kind, result)) {
          throw new Error(kind === "tree" ? "학습 구조(목차)를 추출하지 못했습니다." : `분석 결과가 비어 있습니다 (${kind}).`);
        }
        parts[kind] = result;
        const snapshot = { ...parts };
        saveChain = saveChain.then(() => deps.store.updateJob(documentId, { parts: snapshot }));
      })
    );
    await saveChain;
    const rejected = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
    if (rejected) throw rejected.reason;

    const structure = deps.buildStructure(parts as Record<StructurePartKind, Record<string, unknown>>, {
      docTitle: doc.title,
      meta,
      chunks,
    });
    await deps.markDone(documentId, structure, meta);
    await deps.store.updateJob(documentId, { phase: "done", parts: null, lastError: null, leaseUntil: null });
    return { status: "done", phase: "done" };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (e instanceof AnalysisInputError) return fail(deps, documentId, message);
    if (current.attempts >= ANALYSIS_MAX_ATTEMPTS) {
      return fail(deps, documentId, `분석에 ${ANALYSIS_MAX_ATTEMPTS}번 실패했습니다. 잠시 후 다시 시도해 주세요. (마지막 오류: ${message})`);
    }
    await deps.store.updateJob(documentId, { lastError: message, leaseUntil: null });
    return { status: "analyzing", phase: current.phase, error: message };
  }
}
