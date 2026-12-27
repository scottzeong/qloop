/**
 * 학습 품질 점검 (관리자): 학습목표·채점 기준 열람, 사람의 판정과 AI 채점 비교.
 * 본인이 올린 자료와 본인의 답변만 다룬다.
 */
import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, inArray, isNotNull, lt } from "drizzle-orm";
import { z } from "zod";
import { gradingReviews, learningObjectiveJobs, learningObjectives, questionEvaluations, questions } from "../../drizzle/schema";
import { JUDGMENTS, finalAiJudgments, pairsOf, reviewStats, type Judgment, type ReviewSnapshot } from "../../shared/gradingReview";
import { RUBRIC_LEVELS, type RubricLevel } from "../../shared/objectives";
import { adminProcedure, router } from "../_core/trpc";
import type { UnitState } from "../analysis/objectivePipeline";
import { getDb, getDocumentGroupsByUserId, getDocumentsByUserId } from "../db";
import { getSourceTextOf } from "../mastery/runtime";
import { DEFAULT_MASTERY_POLICY } from "../mastery/rules";
import { toUnitObjectives } from "../mastery/store";

async function requireDb() {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB 연결 실패" });
  return db;
}

function json<T>(value: unknown): T | null {
  if (typeof value !== "string") return (value ?? null) as T | null;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

/** 점검할 수 있는 답변: 학습목표 하나를 묻고 AI가 기준별로 판정한 것 (첫 진단 질문과 통합 질문 제외) */
async function loadSample(userId: number, evaluationId: number) {
  const db = await requireDb();
  const [row] = await db
    .select({ e: questionEvaluations, q: questions, o: learningObjectives })
    .from(questionEvaluations)
    .innerJoin(questions, eq(questions.id, questionEvaluations.questionId))
    .innerJoin(learningObjectives, eq(learningObjectives.id, questionEvaluations.objectiveId))
    .where(and(eq(questionEvaluations.id, evaluationId), eq(questionEvaluations.learnerId, userId)))
    .limit(1);
  if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "답변을 찾을 수 없습니다. 자료나 학습 기록이 삭제되었을 수 있습니다." });
  const [objective] = toUnitObjectives([row.o]);
  const level = row.e.cognitiveLevel as RubricLevel;
  const targets = json<string[]>(row.q.targetCheckpointIdsJson) ?? [];
  const ai = finalAiJudgments(json(row.e.checkpointResultsJson), targets);
  const snapshot: ReviewSnapshot = {
    question: row.q.questionText,
    hint: row.q.hintText ?? null,
    answer: row.e.responseText,
    level,
    unitTitle: row.o.unitTitle,
    objectiveTitle: objective.title,
    checkpoints: (objective.rubric[level] ?? []).filter((c) => ai[c.id]),
    ai,
  };
  return { row, objective, snapshot };
}

export const qualityRouter = router({
  // 내 자료의 학습목표와 채점 기준
  objectives: adminProcedure.query(async ({ ctx }) => {
    const db = await requireDb();
    const [docs, groups] = await Promise.all([getDocumentsByUserId(ctx.user.id), getDocumentGroupsByUserId(ctx.user.id)]);
    const owners = [
      ...docs.map((d) => ({ type: "document" as const, id: d.id, title: d.title })),
      ...groups.map((g) => ({ type: "group" as const, id: g.id, title: g.name })),
    ];
    const theta = DEFAULT_MASTERY_POLICY.theta;
    if (owners.length === 0) return { theta, owners: [] };
    const ids = Array.from(new Set(owners.map((o) => o.id)));
    const [jobs, rows] = await Promise.all([
      db.select().from(learningObjectiveJobs).where(inArray(learningObjectiveJobs.ownerId, ids)),
      db
        .select()
        .from(learningObjectives)
        .where(and(inArray(learningObjectives.ownerId, ids), eq(learningObjectives.status, "approved")))
        .orderBy(asc(learningObjectives.id)),
    ]);
    return {
      theta,
      owners: owners.flatMap((owner) => {
        const job = jobs.find((j) => j.ownerType === owner.type && j.ownerId === owner.id);
        if (!job) return [];
        const mine = rows.filter((r) => r.ownerType === owner.type && r.ownerId === owner.id && r.version === job.version);
        const states = json<Record<string, UnitState>>(job.unitsJson) ?? {};
        const unitIds = Array.from(new Set([...Object.keys(states), ...mine.map((r) => r.unitId)]));
        const units = unitIds
          .map((unitId) => {
            const unitRows = mine.filter((r) => r.unitId === unitId);
            const state = states[unitId];
            return {
              unitId,
              title: state?.title ?? unitRows[0]?.unitTitle ?? unitId,
              failed: state?.status === "fallback" ? (state.fallbackReason ?? "quality") : null,
              objectives: toUnitObjectives(unitRows).map((o) => ({
                id: o.id,
                title: o.title,
                statement: o.statement,
                importance: o.importance,
                rubric: o.rubric,
                misconceptions: o.notes?.misconceptions ?? [],
                connections: o.notes?.connections ?? [],
              })),
            };
          })
          // 아직 학습을 시작하지 않아 만들지 않은 단원은 보여 주지 않는다
          .filter((u) => u.objectives.length > 0 || u.failed);
        return units.length > 0 ? [{ ...owner, units }] : [];
      }),
    };
  }),

  // 채점 점검 현황: 남은 답변과 지금까지의 일치율
  reviewStatus: adminProcedure.query(async ({ ctx }) => {
    const db = await requireDb();
    const [samples, reviews] = await Promise.all([
      db
        .select({ id: questionEvaluations.id, results: questionEvaluations.checkpointResultsJson, targets: questions.targetCheckpointIdsJson })
        .from(questionEvaluations)
        .innerJoin(questions, eq(questions.id, questionEvaluations.questionId))
        .innerJoin(learningObjectives, eq(learningObjectives.id, questionEvaluations.objectiveId))
        .where(and(eq(questionEvaluations.learnerId, ctx.user.id), isNotNull(questionEvaluations.checkpointResultsJson)))
        .orderBy(desc(questionEvaluations.id))
        .limit(300),
      db.select().from(gradingReviews).where(eq(gradingReviews.reviewerId, ctx.user.id)).orderBy(desc(gradingReviews.id)),
    ]);
    const done = new Set(reviews.map((r) => r.evaluationId));
    const parsed = reviews.map((r) => ({
      id: r.id,
      note: r.note,
      snapshot: json<ReviewSnapshot>(r.snapshotJson)!,
      judgments: json<Record<string, Judgment>>(r.judgmentsJson)!,
    }));
    const pairs = parsed.flatMap(pairsOf);
    return {
      pending: samples
        .filter((s) => !done.has(s.id) && Object.keys(finalAiJudgments(json(s.results), json<string[]>(s.targets) ?? [])).length > 0)
        .map((s) => s.id),
      reviewed: parsed.length,
      stats: reviewStats(pairs),
      byLevel: RUBRIC_LEVELS.map((level) => ({ level, ...reviewStats(pairs.filter((p) => p.level === level)) })),
      reviews: parsed,
    };
  }),

  // 판정할 답변 한 개. AI의 판정은 보내지 않는다 (먼저 보면 사람의 판정이 끌려간다)
  sample: adminProcedure.input(z.object({ evaluationId: z.number() })).query(async ({ ctx, input }) => {
    const db = await requireDb();
    const { row, objective, snapshot } = await loadSample(ctx.user.id, input.evaluationId);
    const [earlier, sourceText] = await Promise.all([
      // AI는 같은 목표·단계에서 앞서 보여 준 이해를 함께 인정하므로 사람도 같은 정보를 본다
      db
        .select({ question: questions.questionText, answer: questionEvaluations.responseText })
        .from(questionEvaluations)
        .innerJoin(questions, eq(questions.id, questionEvaluations.questionId))
        .where(
          and(
            eq(questionEvaluations.sessionId, row.e.sessionId),
            eq(questionEvaluations.learnerId, ctx.user.id),
            eq(questionEvaluations.objectiveId, String(row.o.id)),
            eq(questionEvaluations.cognitiveLevel, snapshot.level),
            lt(questionEvaluations.id, row.e.id)
          )
        )
        .orderBy(asc(questionEvaluations.id)),
      getSourceTextOf(objective.sources),
    ]);
    const { ai: _hidden, ...visible } = snapshot;
    return { evaluationId: input.evaluationId, ...visible, statement: objective.statement, earlier, sourceText };
  }),

  saveReview: adminProcedure
    .input(z.object({ evaluationId: z.number(), judgments: z.record(z.string(), z.enum(JUDGMENTS)), note: z.string().trim().max(1000).optional() }))
    .mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const { snapshot } = await loadSample(ctx.user.id, input.evaluationId);
      if (snapshot.checkpoints.some((c) => !input.judgments[c.id])) throw new TRPCError({ code: "BAD_REQUEST", message: "모든 기준을 판정해 주세요." });
      const judgments = Object.fromEntries(snapshot.checkpoints.map((c) => [c.id, input.judgments[c.id]]));
      const values = { judgmentsJson: judgments, note: input.note || null, snapshotJson: snapshot };
      await db
        .insert(gradingReviews)
        .values({ reviewerId: ctx.user.id, evaluationId: input.evaluationId, ...values })
        .onDuplicateKeyUpdate({ set: values });
      return { snapshot, judgments };
    }),

  // 판정을 지우고 다시 할 수 있게 한다
  removeReview: adminProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    await db.delete(gradingReviews).where(and(eq(gradingReviews.id, input.id), eq(gradingReviews.reviewerId, ctx.user.id)));
    return { success: true };
  }),
});
