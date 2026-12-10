/**
 * documentPipeline의 AnalysisJobStore를 MySQL(drizzle)로 구현한다.
 */
import { and, asc, eq, isNull, lt, or, sql } from "drizzle-orm";
import { documentAnalysisJobs, documentChunks } from "../../drizzle/schema";
import { getDb } from "../db";
import type { TextChunk } from "../../shared/chunking";
import type { AnalysisJob, AnalysisJobStore, AnalysisMeta, AnalysisPhase, StructureParts } from "./documentPipeline";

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

export function createAnalysisJobStore(): AnalysisJobStore {
  return {
    async getJob(documentId) {
      const db = await requireDb();
      const [row] = await db
        .select()
        .from(documentAnalysisJobs)
        .where(eq(documentAnalysisJobs.documentId, documentId))
        .limit(1);
      if (!row) return null;
      const job: AnalysisJob = {
        documentId: row.documentId,
        phase: row.phase as AnalysisPhase,
        parts: parseJson<StructureParts>(row.partsJson),
        meta: parseJson<AnalysisMeta>(row.metaJson),
        attempts: row.attempts,
        leaseUntil: row.leaseUntil ?? null,
        lastError: row.lastError ?? null,
      };
      return job;
    },

    async resetJob(documentId) {
      const db = await requireDb();
      const initial = {
        phase: "extract",
        partsJson: null,
        metaJson: null,
        attempts: 0,
        leaseUntil: null,
        lastError: null,
      };
      await db
        .insert(documentAnalysisJobs)
        .values({ documentId, ...initial })
        .onDuplicateKeyUpdate({ set: initial });
    },

    async updateJob(documentId, patch) {
      const db = await requireDb();
      const set: Record<string, unknown> = {};
      if (patch.phase !== undefined) set.phase = patch.phase;
      if (patch.parts !== undefined) set.partsJson = patch.parts;
      if (patch.meta !== undefined) set.metaJson = patch.meta;
      if (patch.attempts !== undefined) set.attempts = patch.attempts;
      if (patch.leaseUntil !== undefined) set.leaseUntil = patch.leaseUntil;
      if (patch.lastError !== undefined) set.lastError = patch.lastError;
      if (Object.keys(set).length === 0) return;
      await db.update(documentAnalysisJobs).set(set).where(eq(documentAnalysisJobs.documentId, documentId));
    },

    async tryAcquireLease(documentId, now, leaseMs) {
      const db = await requireDb();
      // 조건부 UPDATE 한 번으로 "비어 있거나 만료된 리스만" 획득 + 시도 횟수 증가 (원자적)
      const [res] = await db
        .update(documentAnalysisJobs)
        .set({
          leaseUntil: now + leaseMs,
          attempts: sql`${documentAnalysisJobs.attempts} + 1`,
        })
        .where(
          and(
            eq(documentAnalysisJobs.documentId, documentId),
            or(isNull(documentAnalysisJobs.leaseUntil), lt(documentAnalysisJobs.leaseUntil, now))
          )
        );
      return ((res as { affectedRows?: number })?.affectedRows ?? 0) > 0;
    },

    async replaceChunks(documentId, chunks: TextChunk[]) {
      const db = await requireDb();
      await db.transaction(async (tx) => {
        await tx.delete(documentChunks).where(eq(documentChunks.documentId, documentId));
        if (chunks.length > 0) {
          await tx.insert(documentChunks).values(
            chunks.map((c) => ({
              documentId,
              idx: c.idx,
              text: c.text,
              charStart: c.charStart,
              charEnd: c.charEnd,
            }))
          );
        }
      });
    },

    async getChunks(documentId) {
      const db = await requireDb();
      const rows = await db
        .select()
        .from(documentChunks)
        .where(eq(documentChunks.documentId, documentId))
        .orderBy(asc(documentChunks.idx));
      return rows.map((r) => ({ idx: r.idx, text: r.text, charStart: r.charStart, charEnd: r.charEnd }));
    },
  };
}
