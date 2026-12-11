/**
 * objectivePipeline의 ObjectiveJobStore를 MySQL(drizzle)로 구현한다.
 */
import { and, asc, eq, isNull, lt, or, sql } from "drizzle-orm";
import { learningObjectiveJobs, learningObjectives } from "../../drizzle/schema";
import { getDb } from "../db";
import type { ObjectiveDraft } from "../../shared/objectives";
import type { ObjectiveJob, ObjectiveJobPhase, ObjectiveJobStore, ObjectiveOwner, UnitState } from "./objectivePipeline";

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

async function requireDb() {
  const db = await getDb();
  if (!db) throw new Error("DB 연결 실패");
  return db;
}

const ownerWhere = (o: ObjectiveOwner) =>
  and(eq(learningObjectiveJobs.ownerType, o.type), eq(learningObjectiveJobs.ownerId, o.id));

export function createObjectiveJobStore(): ObjectiveJobStore {
  return {
    async getJob(owner) {
      const db = await requireDb();
      const [row] = await db.select().from(learningObjectiveJobs).where(ownerWhere(owner)).limit(1);
      if (!row) return null;
      const job: ObjectiveJob = {
        owner,
        version: row.version,
        phase: row.phase as ObjectiveJobPhase,
        units: parseJson<Record<string, UnitState>>(row.unitsJson) ?? {},
        attempts: row.attempts,
        leaseUntil: row.leaseUntil ?? null,
        lastError: row.lastError ?? null,
      };
      return job;
    },

    async createJob(owner, version, units) {
      const db = await requireDb();
      const values = { version, phase: "generating", unitsJson: units, attempts: 0, leaseUntil: null, lastError: null };
      await db
        .insert(learningObjectiveJobs)
        .values({ ownerType: owner.type, ownerId: owner.id, ...values })
        .onDuplicateKeyUpdate({ set: values });
    },

    async updateJob(owner, patch) {
      const db = await requireDb();
      const set: Record<string, unknown> = {};
      if (patch.phase !== undefined) set.phase = patch.phase;
      if (patch.units !== undefined) set.unitsJson = patch.units;
      if (patch.attempts !== undefined) set.attempts = patch.attempts;
      if (patch.leaseUntil !== undefined) set.leaseUntil = patch.leaseUntil;
      if (patch.lastError !== undefined) set.lastError = patch.lastError;
      if (Object.keys(set).length === 0) return;
      await db.update(learningObjectiveJobs).set(set).where(ownerWhere(owner));
    },

    async tryAcquireLease(owner, now, leaseMs) {
      const db = await requireDb();
      const [res] = await db
        .update(learningObjectiveJobs)
        .set({ leaseUntil: now + leaseMs, attempts: sql`${learningObjectiveJobs.attempts} + 1` })
        .where(and(ownerWhere(owner), or(isNull(learningObjectiveJobs.leaseUntil), lt(learningObjectiveJobs.leaseUntil, now))));
      return ((res as { affectedRows?: number })?.affectedRows ?? 0) > 0;
    },

    async saveObjectives(owner, version, unit, objectives: ObjectiveDraft[]) {
      const db = await requireDb();
      await db.transaction(async (tx) => {
        await tx
          .delete(learningObjectives)
          .where(
            and(
              eq(learningObjectives.ownerType, owner.type),
              eq(learningObjectives.ownerId, owner.id),
              eq(learningObjectives.version, version),
              eq(learningObjectives.unitId, unit.unitId)
            )
          );
        if (objectives.length === 0) return;
        await tx.insert(learningObjectives).values(
          objectives.map((o) => ({
            ownerType: owner.type,
            ownerId: owner.id,
            version,
            unitId: unit.unitId,
            unitTitle: unit.title.slice(0, 512),
            position: o.position,
            objectiveKey: o.id,
            title: o.title.slice(0, 512),
            statement: o.statement,
            importance: o.importance,
            sourcesJson: o.sources,
            rubricJson: o.rubric,
            tutorNotesJson: o.notes ?? null,
            status: "approved",
          }))
        );
      });
    },
  };
}

/** 현재 버전의 승인된 학습목표 목록 (단위·순서대로) */
export async function listApprovedObjectives(owner: ObjectiveOwner, version: number) {
  const db = await requireDb();
  return db
    .select()
    .from(learningObjectives)
    .where(
      and(
        eq(learningObjectives.ownerType, owner.type),
        eq(learningObjectives.ownerId, owner.id),
        eq(learningObjectives.version, version)
      )
    )
    .orderBy(asc(learningObjectives.unitId), asc(learningObjectives.position));
}
