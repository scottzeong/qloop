/**
 * 숙달 엔진 저장소 (설계서 2b)
 * - 학습 단위의 승인된 학습목표를 숙달 엔진 형식으로 불러온다
 * - 학습자별 숙달 상태(learnerMasteryStates, 단위당 1행)를 읽고 쓴다
 *   학습목표가 다시 생성되어 행 ID 목록이 바뀌면 이전 상태는 다른 목표에 대한 것이므로 새로 시작한다
 */
import { and, asc, eq, inArray } from "drizzle-orm";
import { learnerMasteryStates, learningObjectiveJobs, learningObjectives, type LearnerMasteryState } from "../../drizzle/schema";
import { getDb } from "../db";
import { RUBRIC_LEVELS, parseTutorNotes, type Checkpoint, type RubricLevel, type TutorNotes } from "../../shared/objectives";
import type { UnitSource } from "../../shared/learningUnits";
import type { MasteryObjective, ObjectiveState, SynthesisState, TopicStatus } from "./rules";
import { initialObjectiveState } from "./rules";
import type { ReviewState } from "./review";

export type MasteryOwner = { type: "document" | "group"; id: number };

/** 숙달 엔진이 쓰는 학습목표 (id = learningObjectives 행 ID) */
export type UnitObjective = MasteryObjective & {
  key: string;
  title: string;
  statement: string;
  sources: UnitSource[];
  /** 튜터 노트 (예상 오개념·핵심 연결). 예전에 만든 목표에는 없음 */
  notes?: TutorNotes;
};

export type UnitMastery = {
  version: number;
  objectiveIds: string[];
  states: Record<string, ObjectiveState>;
  synthesis: SynthesisState;
  topicStatus: TopicStatus;
  resetCount: number;
  masteredAt: Date | null;
  /** 간격 복습 일정 (단원을 마친 뒤부터. 일정이 생기기 전에 마친 단원은 null) */
  review?: ReviewState | null;
};

function parseJson<T>(value: unknown): T | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return null;
    }
  }
  return value as T;
}

type ObjectiveRow = {
  id: number;
  objectiveKey: string;
  title: string;
  statement: string;
  importance: string;
  sourcesJson: unknown;
  rubricJson: unknown;
  tutorNotesJson?: unknown;
  position: number;
};

/** learningObjectives 행 → 숙달 엔진 형식 (순서 = position). 루브릭이 비어 있는 수준은 제외할 수 없으므로 빈 배열 유지 */
export function toUnitObjectives(rows: ObjectiveRow[]): UnitObjective[] {
  return [...rows]
    .sort((a, b) => a.position - b.position)
    .map((r) => {
      const rubricRaw = parseJson<Record<string, unknown>>(r.rubricJson) ?? {};
      const rubric = {} as Record<RubricLevel, Checkpoint[]>;
      for (const lv of RUBRIC_LEVELS) {
        const list = Array.isArray(rubricRaw[lv]) ? (rubricRaw[lv] as unknown[]) : [];
        rubric[lv] = list
          .filter((c): c is Record<string, unknown> => !!c && typeof c === "object")
          .map((c) => ({ id: String(c.id ?? ""), text: String(c.text ?? ""), critical: c.critical === true }))
          .filter((c) => c.id && c.text);
      }
      return {
        id: String(r.id),
        key: r.objectiveKey,
        title: r.title,
        statement: r.statement,
        importance: r.importance === "core" ? ("core" as const) : ("supporting" as const),
        sources: parseJson<UnitSource[]>(r.sourcesJson) ?? [],
        rubric,
        notes: r.tutorNotesJson ? parseTutorNotes(parseJson(r.tutorNotesJson)) : undefined,
      };
    });
}

/** 저장된 상태를 현재 학습목표에 맞춘다. 목표가 바뀌었으면(재생성) 새로 시작하되 초기화 횟수는 유지 */
export function reconcileMastery(saved: UnitMastery | null, version: number, objectiveIds: string[]): UnitMastery & { fresh: boolean } {
  const same =
    !!saved &&
    saved.version === version &&
    saved.objectiveIds.length === objectiveIds.length &&
    saved.objectiveIds.every((id, i) => id === objectiveIds[i]);
  if (same) {
    const states: Record<string, ObjectiveState> = {};
    for (const id of objectiveIds) states[id] = saved!.states[id] ?? initialObjectiveState();
    return { ...saved!, states, fresh: false };
  }
  return {
    version,
    objectiveIds,
    states: Object.fromEntries(objectiveIds.map((id) => [id, initialObjectiveState()])),
    synthesis: { status: "untested" },
    topicStatus: "in_progress",
    resetCount: saved?.resetCount ?? 0,
    masteredAt: null,
    fresh: true,
  };
}

/** "처음부터 다시": 상태를 비우고 초기화 횟수를 올린다 (과거 평가 기록은 다른 테이블에 남음) */
export function resetMastery(m: UnitMastery): UnitMastery {
  return {
    ...m,
    states: Object.fromEntries(m.objectiveIds.map((id) => [id, initialObjectiveState()])),
    synthesis: { status: "untested" },
    topicStatus: "in_progress",
    resetCount: m.resetCount + 1,
    masteredAt: null,
    review: null,
  };
}

// ── DB ────────────────────────────────────────────────────────────────────────

async function requireDb() {
  const db = await getDb();
  if (!db) throw new Error("DB 연결 실패");
  return db;
}

/** 학습 단위의 현재 버전 승인 학습목표 (없으면 빈 목록 → 기존 학습 흐름) */
export async function loadUnitObjectives(owner: MasteryOwner, unitId: string): Promise<{ version: number; objectives: UnitObjective[] }> {
  const db = await requireDb();
  const [job] = await db
    .select({ version: learningObjectiveJobs.version })
    .from(learningObjectiveJobs)
    .where(and(eq(learningObjectiveJobs.ownerType, owner.type), eq(learningObjectiveJobs.ownerId, owner.id)))
    .limit(1);
  if (!job) return { version: 0, objectives: [] };
  const rows = await db
    .select()
    .from(learningObjectives)
    .where(
      and(
        eq(learningObjectives.ownerType, owner.type),
        eq(learningObjectives.ownerId, owner.id),
        eq(learningObjectives.version, job.version),
        eq(learningObjectives.unitId, unitId),
        eq(learningObjectives.status, "approved")
      )
    )
    .orderBy(asc(learningObjectives.position));
  return { version: job.version, objectives: toUnitObjectives(rows) };
}

export const unitKeyOf = (ownerType: string, ownerId: number, unitId: string) => `${ownerType}:${ownerId}:${unitId}`;

/** 여러 학습 단위의 승인된 학습목표를 한 번에 불러온다 (목록 화면용). 키는 unitKeyOf */
export async function loadObjectivesForUnits(
  units: Array<{ ownerType: string; ownerId: number; unitId: string }>
): Promise<Map<string, { version: number; objectives: UnitObjective[]; unitTitle: string | null }>> {
  const out = new Map<string, { version: number; objectives: UnitObjective[]; unitTitle: string | null }>();
  if (units.length === 0) return out;
  const db = await requireDb();
  const ownerIds = Array.from(new Set(units.map((u) => u.ownerId)));
  const unitIds = Array.from(new Set(units.map((u) => u.unitId)));
  const [jobs, rows] = await Promise.all([
    db
      .select({ ownerType: learningObjectiveJobs.ownerType, ownerId: learningObjectiveJobs.ownerId, version: learningObjectiveJobs.version })
      .from(learningObjectiveJobs)
      .where(inArray(learningObjectiveJobs.ownerId, ownerIds)),
    db
      .select()
      .from(learningObjectives)
      .where(and(inArray(learningObjectives.ownerId, ownerIds), inArray(learningObjectives.unitId, unitIds), eq(learningObjectives.status, "approved"))),
  ]);
  const versionOf = new Map(jobs.map((j) => [`${j.ownerType}:${j.ownerId}`, j.version]));
  for (const u of units) {
    const version = versionOf.get(`${u.ownerType}:${u.ownerId}`) ?? 0;
    const mine = rows.filter((r) => r.ownerType === u.ownerType && r.ownerId === u.ownerId && r.unitId === u.unitId && r.version === version);
    out.set(unitKeyOf(u.ownerType, u.ownerId, u.unitId), { version, objectives: toUnitObjectives(mine), unitTitle: mine[0]?.unitTitle ?? null });
  }
  return out;
}

const unitWhere = (userId: number, owner: MasteryOwner, unitId: string) =>
  and(
    eq(learnerMasteryStates.userId, userId),
    eq(learnerMasteryStates.ownerType, owner.type),
    eq(learnerMasteryStates.ownerId, owner.id),
    eq(learnerMasteryStates.unitId, unitId)
  );

/** learnerMasteryStates 행 → 숙달 상태 */
export function rowToMastery(row: LearnerMasteryState): UnitMastery {
  return {
    version: row.version,
    objectiveIds: parseJson<string[]>(row.objectiveIdsJson) ?? [],
    states: parseJson<Record<string, ObjectiveState>>(row.statesJson) ?? {},
    synthesis: parseJson<SynthesisState>(row.synthesisJson) ?? { status: "untested" },
    topicStatus: (row.topicStatus as TopicStatus) ?? "in_progress",
    resetCount: row.resetCount,
    masteredAt: row.masteredAt ?? null,
    review: parseJson<ReviewState>(row.reviewJson),
  };
}

export async function getUnitMastery(userId: number, owner: MasteryOwner, unitId: string): Promise<UnitMastery | null> {
  const db = await requireDb();
  const [row] = await db.select().from(learnerMasteryStates).where(unitWhere(userId, owner, unitId)).limit(1);
  return row ? rowToMastery(row) : null;
}

/** 저장 (학습 단위당 1행 — 있으면 갱신) */
export async function saveUnitMastery(userId: number, owner: MasteryOwner, unitId: string, m: UnitMastery): Promise<void> {
  const db = await requireDb();
  const values = {
    version: m.version,
    objectiveIdsJson: m.objectiveIds,
    statesJson: m.states,
    synthesisJson: m.synthesis,
    topicStatus: m.topicStatus,
    resetCount: m.resetCount,
    masteredAt: m.masteredAt,
    reviewJson: m.review ?? null,
  };
  await db
    .insert(learnerMasteryStates)
    .values({ userId, ownerType: owner.type, ownerId: owner.id, unitId, ...values })
    .onDuplicateKeyUpdate({ set: values });
}
