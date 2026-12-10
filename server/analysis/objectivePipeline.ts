/**
 * 학습목표(LO)·루브릭 생성의 단계 실행 (설계서 3.1 / 3.1.1 / 1c)
 *
 * 학습 구조를 확정하면 그 구조의 학습 단위마다 학습목표를 만든다.
 * 단위 상태: pending → (생성 + 코드 게이트) → drafted → (AI 점검) → approved
 *            게이트/점검 실패 시 사유를 붙여 재생성, 3회 실패하면 fallback (그 단위는 기존 학습 흐름 사용)
 *
 * 요청 하나는 단위 최대 OBJECTIVE_UNITS_PER_STEP개에 대해 AI 호출을 1번씩만 한다(생성 또는 점검)
 * → 30초 제한 안에서 끝난다. 진행 상태는 단위별로 바로 저장하고, 리스로 중복 실행을 막는다.
 */
import { ANALYSIS_LEASE_MS, ANALYSIS_MAX_ATTEMPTS } from "./documentPipeline";
import {
  buildSourceBundle,
  listLearningUnits,
  resolveSourcesByTitle,
  type LearningUnit,
  type SelectedStructure,
  type UnitOwner,
} from "../../shared/learningUnits";
import { objectiveCountRange, parseReview, validateObjectives, type ObjectiveDraft } from "../../shared/objectives";

export type ObjectiveOwner = { type: "document" | "group"; id: number };
export type UnitStatus = "pending" | "drafted" | "approved" | "fallback";

export type UnitState = {
  title: string;
  status: UnitStatus;
  /** 생성 시도 횟수 */
  tries: number;
  draft?: ObjectiveDraft[];
  /** 직전 게이트/점검 실패 사유 — 다음 생성 프롬프트에 전달 */
  feedback?: string[];
  /** 첫 생성에 바로 승인되었는가 (품질 지표) */
  firstPass?: boolean;
  /** AI 호출 예외 횟수 */
  errors?: number;
};

export type ObjectiveJobPhase = "generating" | "done" | "cancelled" | "error";

export type ObjectiveJob = {
  owner: ObjectiveOwner;
  version: number;
  phase: ObjectiveJobPhase;
  units: Record<string, UnitState>;
  attempts: number;
  leaseUntil: number | null;
  lastError: string | null;
};

export interface ObjectiveJobStore {
  getJob(owner: ObjectiveOwner): Promise<ObjectiveJob | null>;
  createJob(owner: ObjectiveOwner, version: number, units: Record<string, UnitState>): Promise<void>;
  updateJob(
    owner: ObjectiveOwner,
    patch: Partial<Pick<ObjectiveJob, "phase" | "units" | "attempts" | "leaseUntil" | "lastError">>
  ): Promise<void>;
  /** 리스가 비어 있거나 만료됐을 때만 획득하고 attempts를 1 늘린다 (원자적) */
  tryAcquireLease(owner: ObjectiveOwner, now: number, leaseMs: number): Promise<boolean>;
  saveObjectives(
    owner: ObjectiveOwner,
    version: number,
    unit: { unitId: string; title: string },
    objectives: ObjectiveDraft[]
  ): Promise<void>;
}

export type OwnerSnapshot = {
  title: string;
  structure: unknown;
  selectedStructure: SelectedStructure | null;
  structureLocked: boolean;
  /** 학습 언어 코드 (예: ko) */
  language: string;
  documentIds: number[];
};

export type GenerateContext = {
  ownerTitle: string;
  language: string;
  range: { min: number; max: number };
  feedback?: string[];
};

export interface ObjectiveDeps {
  store: ObjectiveJobStore;
  loadOwner(owner: ObjectiveOwner): Promise<OwnerSnapshot | null>;
  loadChunks(documentIds: number[]): Promise<Map<number, Array<{ idx: number; text: string }>>>;
  generate(unit: LearningUnit, sourceText: string, ctx: GenerateContext): Promise<unknown>;
  review(unit: LearningUnit, sourceText: string, objectives: ObjectiveDraft[], ctx: GenerateContext): Promise<unknown>;
  now(): number;
}

/** 한 요청에서 처리하는 단위 수 (단위마다 AI 호출 1회, 병렬) */
export const OBJECTIVE_UNITS_PER_STEP = 4;
/** 단위당 생성 시도 상한 (첫 생성 + 재생성 2회) */
export const OBJECTIVE_MAX_TRIES = 3;

export type ObjectiveSummary = { total: number; approved: number; fallback: number; pending: number; firstPass: number };
export type ObjectiveStepResult = {
  status: "analyzing" | "done" | "busy" | "none" | "cancelled" | "error";
  error?: string;
} & Partial<ObjectiveSummary>;

export function summarizeUnits(units: Record<string, UnitState>): ObjectiveSummary {
  const list = Object.values(units);
  return {
    total: list.length,
    approved: list.filter((u) => u.status === "approved").length,
    fallback: list.filter((u) => u.status === "fallback").length,
    pending: list.filter((u) => u.status === "pending" || u.status === "drafted").length,
    firstPass: list.filter((u) => u.status === "approved" && u.firstPass).length,
  };
}

function unitOwnerOf(owner: ObjectiveOwner): UnitOwner {
  return owner.type === "document" ? { type: "document", documentId: owner.id } : { type: "group" };
}

export function unitsForOwner(owner: ObjectiveOwner, snap: OwnerSnapshot): LearningUnit[] {
  if (!snap.selectedStructure) return [];
  return listLearningUnits(snap.structure, snap.selectedStructure, unitOwnerOf(owner));
}

/** 확정된 구조의 모든 학습 단위에 대해 생성 작업을 (새 버전으로) 시작한다 */
export async function startObjectiveGeneration(
  deps: ObjectiveDeps,
  owner: ObjectiveOwner
): Promise<{ started: boolean; total: number }> {
  const snap = await deps.loadOwner(owner);
  if (!snap || !snap.structureLocked || !snap.selectedStructure) return { started: false, total: 0 };
  const units = unitsForOwner(owner, snap);
  const prev = await deps.store.getJob(owner);
  const version = (prev?.version ?? 0) + 1;
  const states: Record<string, UnitState> = {};
  for (const u of units) states[u.unitId] = { title: u.title, status: "pending", tries: 0 };
  await deps.store.createJob(owner, version, states);
  return { started: true, total: units.length };
}

export async function runObjectiveStep(deps: ObjectiveDeps, owner: ObjectiveOwner): Promise<ObjectiveStepResult> {
  const { store } = deps;
  const job = await store.getJob(owner);
  if (!job) return { status: "none" };
  if (job.phase === "done") return { status: "done", ...summarizeUnits(job.units) };
  if (job.phase === "cancelled") return { status: "cancelled" };
  if (job.phase === "error") return { status: "error", error: job.lastError ?? undefined };

  if (!(await store.tryAcquireLease(owner, deps.now(), ANALYSIS_LEASE_MS))) {
    return { status: "busy", ...summarizeUnits(job.units) };
  }
  const current = await store.getJob(owner);
  if (!current) return { status: "none" };

  const fail = async (message: string): Promise<ObjectiveStepResult> => {
    await store.updateJob(owner, { phase: "error", lastError: message, leaseUntil: null });
    return { status: "error", error: message };
  };
  if (current.attempts > ANALYSIS_MAX_ATTEMPTS) {
    return fail(
      `학습목표 생성이 ${ANALYSIS_MAX_ATTEMPTS}번 시도 후에도 진행되지 않았습니다.` +
        (current.lastError ? ` (마지막 오류: ${current.lastError})` : "")
    );
  }

  try {
    const snap = await deps.loadOwner(owner);
    const units = snap ? unitsForOwner(owner, snap) : [];
    // 구조 잠금이 풀렸거나 다른 구조로 바뀌었으면 이 작업은 더 이상 유효하지 않다
    const sameStructure =
      !!snap?.structureLocked &&
      units.length === Object.keys(current.units).length &&
      units.every((u) => current.units[u.unitId]);
    if (!snap || !sameStructure) {
      await store.updateJob(owner, { phase: "cancelled", leaseUntil: null });
      return { status: "cancelled" };
    }

    const work = units
      .filter((u) => current.units[u.unitId].status === "pending" || current.units[u.unitId].status === "drafted")
      .slice(0, OBJECTIVE_UNITS_PER_STEP);
    if (work.length === 0) {
      await store.updateJob(owner, { phase: "done", attempts: 0, leaseUntil: null, lastError: null });
      return { status: "done", ...summarizeUnits(current.units) };
    }

    const chunks = await deps.loadChunks(snap.documentIds);
    const states: Record<string, UnitState> = { ...current.units };
    let saveChain: Promise<void> = Promise.resolve();
    const persist = () => {
      const snapshot = { ...states };
      saveChain = saveChain.then(() => store.updateJob(owner, { units: snapshot }));
    };

    await Promise.all(
      work.map(async (unit) => {
        const st: UnitState = { ...states[unit.unitId] };
        try {
          const sources = unit.sources.length ? unit.sources : resolveSourcesByTitle(unit.title, chunks);
          const bundle = buildSourceBundle(sources, chunks);
          const sourceChars = bundle.text.length;
          const ctx: GenerateContext = {
            ownerTitle: snap.title,
            language: snap.language,
            range: objectiveCountRange(sourceChars),
            feedback: st.feedback,
          };

          if (bundle.keys.length === 0) {
            // 근거 원문이 없으면 기준을 만들 수 없다 (원문에 없는 내용을 요구하는 목표를 막기 위해)
            st.status = "fallback";
            st.feedback = ["이 학습 단위의 근거 원문을 찾지 못했습니다."];
          } else if (st.status === "pending") {
            const raw = await deps.generate(unit, bundle.text, ctx);
            st.tries += 1;
            const gate = validateObjectives(raw, { sourceKeys: bundle.keys, sourceChars });
            if (gate.ok) {
              st.status = "drafted";
              st.draft = gate.objectives;
              st.feedback = undefined;
            } else {
              st.feedback = gate.issues;
              if (st.tries >= OBJECTIVE_MAX_TRIES) st.status = "fallback";
            }
          } else {
            const review = parseReview(await deps.review(unit, bundle.text, st.draft ?? [], ctx));
            if (review.ok) {
              await store.saveObjectives(owner, current.version, { unitId: unit.unitId, title: unit.title }, st.draft ?? []);
              st.status = "approved";
              st.firstPass = st.tries === 1;
              st.draft = undefined;
              st.feedback = undefined;
            } else {
              st.feedback = review.issues;
              st.draft = undefined;
              st.status = st.tries >= OBJECTIVE_MAX_TRIES ? "fallback" : "pending";
            }
          }
        } catch (e) {
          st.errors = (st.errors ?? 0) + 1;
          if (st.errors >= OBJECTIVE_MAX_TRIES) {
            st.status = "fallback";
            st.feedback = [`AI 호출 오류: ${e instanceof Error ? e.message : String(e)}`];
          }
        }
        states[unit.unitId] = st;
        persist();
      })
    );
    await saveChain;

    const finished = Object.values(states).every((s) => s.status === "approved" || s.status === "fallback");
    await store.updateJob(owner, {
      attempts: 0,
      leaseUntil: null,
      lastError: null,
      ...(finished ? { phase: "done" as const } : {}),
    });
    return { status: finished ? "done" : "analyzing", ...summarizeUnits(states) };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (current.attempts >= ANALYSIS_MAX_ATTEMPTS) return fail(message);
    await store.updateJob(owner, { lastError: message, leaseUntil: null });
    return { status: "analyzing", error: message, ...summarizeUnits(current.units) };
  }
}
