/**
 * 숙달 엔진을 실제 DB·AI에 연결한다 (설계서 2c). 라우터는 여기서 만든 deps로 turn.ts를 호출한다.
 */
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { documentChunks, evaluationDimensions, questionEvaluations, questionTypeDimensionWeights, questionTypes, questions } from "../../drizzle/schema";
import { getDb } from "../db";
import { aiInvoke } from "../ai/aiRouter";
import { buildSourceBundle, mergeUnitSources, type UnitSource } from "../../shared/learningUnits";
import type { RubricLevel } from "../../shared/objectives";
import type { JsonInvoke } from "./evaluate";
import { reviewCellDone, type PlanMode } from "./planner";
import { DEFAULT_MASTERY_POLICY, computeProgress, type AnswerOutcome, type Progress, type TopicStatus } from "./rules";
import { NO_REFERENCE, loadWebNotes, selectWebReference } from "../webNotes";
import { getUnitMastery, loadUnitObjectives, reconcileMastery, saveUnitMastery, type MasteryOwner } from "./store";
import type { MasteryQuestionRecord, MasteryTurnDeps } from "./turn";
import { acknowledgedQuotes, nextCell, toObjectiveViews, type ObjectiveView } from "./overview";

/** 숙달 모드 사용 여부. 운영에서 끄려면 환경 변수 MASTERY_MODE=off (끄면 새 세션은 기존 흐름) */
export function masteryEnabled(): boolean {
  return (process.env.MASTERY_MODE ?? "").toLowerCase() !== "off";
}

async function requireDb() {
  const db = await getDb();
  if (!db) throw new Error("DB 연결 실패");
  return db;
}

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

/** 모델 응답에서 JSON 객체를 꺼낸다 (코드블록·앞뒤 설명 허용) */
export function extractJsonObject(raw: unknown): unknown {
  if (raw && typeof raw === "object") return raw;
  if (typeof raw !== "string") return {};
  let s = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  const start = s.indexOf("{");
  const end = s.lastIndexOf("}");
  if (start < 0 || end <= start) return {};
  s = s.slice(start, end + 1);
  try {
    return JSON.parse(s);
  } catch {
    return {};
  }
}

export function makeJsonInvoke(userId: number): JsonInvoke {
  return async (system, user) => {
    const response = await aiInvoke(userId, {
      messages: [
        { role: "system" as const, content: system },
        { role: "user" as const, content: user },
      ],
    });
    return extractJsonObject(response.choices[0]?.message?.content);
  };
}

async function loadChunksFor(sources: UnitSource[]) {
  const db = await requireDb();
  const docIds = Array.from(new Set(sources.map((s) => s.documentId)));
  const map = new Map<number, Array<{ idx: number; text: string }>>();
  if (docIds.length === 0) return map;
  const rows = await db
    .select({ documentId: documentChunks.documentId, idx: documentChunks.idx, text: documentChunks.text })
    .from(documentChunks)
    .where(inArray(documentChunks.documentId, docIds));
  for (const r of rows.sort((a, b) => a.documentId - b.documentId || a.idx - b.idx)) {
    const list = map.get(r.documentId) ?? [];
    list.push({ idx: r.idx, text: r.text });
    map.set(r.documentId, list);
  }
  return map;
}

/** 이 세션의 숙달 질문과 평가 결과 (오래된 것 → 최근) */
export async function listSessionMasteryQuestions(sessionId: number): Promise<MasteryQuestionRecord[]> {
  const db = await requireDb();
  const qs = await db.select().from(questions).where(eq(questions.sessionId, sessionId)).orderBy(asc(questions.id));
  const mastery = qs.filter((q) => q.planMode);
  if (mastery.length === 0) return [];
  const evals = await db
    .select({ questionId: questionEvaluations.questionId, outcome: questionEvaluations.outcome })
    .from(questionEvaluations)
    .where(and(eq(questionEvaluations.sessionId, sessionId), inArray(questionEvaluations.questionId, mastery.map((q) => q.id))));
  const outcomeOf = new Map(evals.map((e) => [e.questionId, e.outcome as AnswerOutcome | null]));
  const typeIds = Array.from(new Set(mastery.map((q) => q.questionTypeId)));
  const types = typeIds.length ? await db.select({ id: questionTypes.id, name: questionTypes.name }).from(questionTypes).where(inArray(questionTypes.id, typeIds)) : [];
  const typeName = new Map(types.map((t) => [t.id, t.name]));
  return mastery.map((q) => ({
    id: q.id,
    objectiveId: q.objectiveId ?? null,
    level: (q.cognitiveLevel as RubricLevel) ?? "L1",
    questionType: (q.intent && q.intent.startsWith("type:") ? q.intent.slice(5) : typeName.get(q.questionTypeId)) ?? "definition",
    mode: q.planMode as PlanMode,
    targetCheckpointIds: parseJson<string[]>(q.targetCheckpointIdsJson) ?? [],
    questionText: q.questionText,
    hintLevel: q.hintLevel ?? 0,
    hintText: q.hintText ?? null,
    outcome: outcomeOf.get(q.id) ?? null,
  }));
}

/** 힌트 단계별 반영 비율을 곱한 점수 (정책 hintScoreFactor) */
export function hintAdjustedScore(score: number | null, hintLevel: number, policy = DEFAULT_MASTERY_POLICY): number | null {
  if (score === null) return null;
  const f = policy.hintScoreFactor[Math.min(2, Math.max(0, Math.round(hintLevel)))] ?? 1;
  return Math.round(score * f);
}

/**
 * 학습 성취에 쓰는 0~100 점수: 평가 요소 점수(0~5)를 질문 유형별 가중치로 평균해 환산한다. 통과 판정에는 쓰지 않는다.
 * 가중치가 없으면 단순 평균, 평가 요소 점수가 없으면 커버리지 × 100
 */
export function legacyScore(
  e: { dimensionScores: Record<string, number | undefined>; coverage: number | null },
  weights: Record<string, number> = {}
): number | null {
  const weighted = Object.entries(e.dimensionScores).flatMap(([k, v]) => (typeof v === "number" && (weights[k] ?? 0) > 0 ? [{ v, w: weights[k] }] : []));
  const sum = weighted.reduce((a, x) => a + x.w, 0);
  if (sum > 0) return Math.round((weighted.reduce((a, x) => a + x.v * x.w, 0) / sum) * 20);
  const dims = Object.values(e.dimensionScores).filter((v): v is number => typeof v === "number");
  if (dims.length > 0) return Math.round((dims.reduce((a, b) => a + b, 0) / dims.length) * 20);
  return e.coverage === null ? null : Math.round(e.coverage * 100);
}

export function legacyLevel(score: number | null): string | null {
  if (score === null) return null;
  return score >= 80 ? "Advanced" : score >= 65 ? "Proficient" : score >= 50 ? "Developing" : score >= 35 ? "Emerging" : "Fragmented";
}

export type MasteryScope = {
  userId: number;
  sessionId: number;
  owner: MasteryOwner;
  unitId: string;
  /** 이 세션에서 인터넷 자료를 함께 쓰는지 (Open) */
  useWeb?: boolean;
};

export function makeMasteryDeps(scope: MasteryScope): MasteryTurnDeps {
  const invoke = makeJsonInvoke(scope.userId);
  const typeCache = new Map<string, { id: number; name: string; displayName: string; purpose: string | null; promptInstruction: string | null } | null>();
  const typeRow = async (name: string) => {
    if (!typeCache.has(name)) {
      const db = await requireDb();
      const [row] = await db
        .select({ id: questionTypes.id, name: questionTypes.name, displayName: questionTypes.displayName, purpose: questionTypes.purpose, promptInstruction: questionTypes.promptInstruction })
        .from(questionTypes)
        .where(eq(questionTypes.name, name))
        .limit(1);
      typeCache.set(name, row ?? null);
    }
    return typeCache.get(name) ?? null;
  };
  return {
    sessionId: scope.sessionId,
    loadPastQuestions: async (objectiveId) => {
      const db = await requireDb();
      const rows = await db
        .select({ text: questions.questionText })
        .from(questions)
        .where(and(eq(questions.learnerId, scope.userId), eq(questions.objectiveId, objectiveId)))
        .orderBy(desc(questions.id))
        .limit(6);
      return rows.map((r) => r.text).reverse();
    },
    loadObjectives: () => loadUnitObjectives(scope.owner, scope.unitId),
    loadMastery: () => getUnitMastery(scope.userId, scope.owner, scope.unitId),
    saveMastery: (m) => saveUnitMastery(scope.userId, scope.owner, scope.unitId, m),
    loadSourceText: async (sources, maxChars) => buildSourceBundle(sources, await loadChunksFor(sources), maxChars).text,
    loadReference: async (query) => {
      if (!scope.useWeb) return NO_REFERENCE;
      try {
        return selectWebReference((await loadWebNotes(scope.owner, scope.unitId))?.notes ?? [], query);
      } catch (e) {
        console.warn("[MASTERY] 인터넷 자료를 읽지 못해 올린 자료만 사용합니다:", e);
        return NO_REFERENCE;
      }
    },
    listSessionQuestions: () => listSessionMasteryQuestions(scope.sessionId),
    saveQuestion: async (q) => {
      const db = await requireDb();
      const type = (await typeRow(q.questionType)) ?? (await typeRow("definition"));
      const [res] = await db.insert(questions).values({
        sessionId: scope.sessionId,
        learnerId: scope.userId,
        questionTypeId: type?.id ?? 0,
        questionText: q.questionText,
        // 유형 행이 없어도 계획한 유형을 잃지 않도록 기록
        intent: `type:${q.questionType}`,
        expectedKeyPointsJson: [],
        difficultyLevel: q.level,
        objectiveId: q.objectiveId,
        cognitiveLevel: q.level,
        planMode: q.mode,
        targetCheckpointIdsJson: q.targetCheckpointIds,
        hintLevel: q.hintLevel ?? 0,
        hintText: q.hintText ?? null,
      });
      return (res as { insertId: number }).insertId;
    },
    saveEvaluation: async (e) => {
      const db = await requireDb();
      const [q] = await db.select({ questionTypeId: questions.questionTypeId }).from(questions).where(eq(questions.id, e.questionId)).limit(1);
      const weightRows = q
        ? await db
            .select({ name: evaluationDimensions.name, weight: questionTypeDimensionWeights.weight })
            .from(questionTypeDimensionWeights)
            .innerJoin(evaluationDimensions, eq(evaluationDimensions.id, questionTypeDimensionWeights.evaluationDimensionId))
            .where(eq(questionTypeDimensionWeights.questionTypeId, q.questionTypeId))
        : [];
      const score = hintAdjustedScore(legacyScore(e, Object.fromEntries(weightRows.map((w) => [w.name, w.weight]))), e.hintLevel);
      await db.insert(questionEvaluations).values({
        learnerId: scope.userId,
        sessionId: scope.sessionId,
        questionId: e.questionId,
        questionTypeId: q?.questionTypeId ?? 0,
        responseText: e.responseText,
        dimensionScoresJson: e.dimensionScores,
        // 기존 학습 프로필(socratic.completeModule)이 읽는 형식: 0~100 종합 점수, 수준, 오개념 문자열 목록
        // 힌트를 받은 답은 힌트 단계만큼 점수를 낮춰 반영 (힌트 없이 한 답과 차등)
        weightedScore: score,
        level: legacyLevel(score),
        misconceptionsJson: e.misconceptions.map((m) => m.text).filter((t): t is string => !!t),
        evaluationComment: e.shortFeedback,
        // QLoop 프로파일의 강점·연습할 점 집계용 (예전 숙달 모드 평가에는 비어 있었음)
        strengthsJson: e.strengths,
        weaknessesJson: e.weaknesses,
        confidence: e.confidence,
        objectiveId: e.objectiveId,
        cognitiveLevel: e.level,
        outcome: e.outcome,
        coverage: e.coverage,
        passed: e.passed ? 1 : 0,
        checkpointResultsJson: { results: e.checkpointResults, demoted: e.demoted, issues: e.issues, hintLevel: e.hintLevel, stuck: e.stuck },
      });
    },
    typeGuide: async (name) => {
      const row = await typeRow(name);
      return row ? { name: row.name, displayName: row.displayName, purpose: row.purpose, promptInstruction: row.promptInstruction } : null;
    },
    evaluateInvoke: invoke,
    generateInvoke: invoke,
    now: () => Date.now(),
  };
}

export type MasteryInfo = {
  unitId: string;
  progress: Progress;
  topicStatus: TopicStatus;
  /** 학습목표가 아직 준비되지 않음 (첫 질문 전) */
  preparing: boolean;
  /** 학습목표별 단계 상태 (채점 기준 문구는 담지 않음) */
  objectives: ObjectiveView[];
  /** 지금 다루는 칸: 최근 질문의 칸, 없으면 다음 칸 */
  current: { objectiveId: string; level: RubricLevel } | null;
  /** 지금 다루는 목표에서 튜터가 근거로 인정한 학습자의 말 */
  quotes: Array<{ text: string; status: "met" | "partial" }>;
  /** 이 세션이 복습 중이면 다룬 칸 / 다룰 칸 */
  review: { done: number; total: number } | null;
};

/** 화면 표시용 숙달 진행 정보 */
export async function getMasteryInfo(scope: MasteryScope, hasQuestion: boolean): Promise<MasteryInfo | null> {
  const { version, objectives } = await loadUnitObjectives(scope.owner, scope.unitId);
  if (objectives.length === 0) {
    return hasQuestion
      ? null
      : { unitId: scope.unitId, preparing: true, topicStatus: "in_progress", progress: computeProgress([], {}, { status: "untested" }), objectives: [], current: null, quotes: [], review: null };
  }
  const m = reconcileMastery(await getUnitMastery(scope.userId, scope.owner, scope.unitId), version, objectives.map((o) => o.id));
  const views = toObjectiveViews(objectives, m.states);
  const records = hasQuestion ? await listSessionMasteryQuestions(scope.sessionId) : [];
  const last = records.at(-1);
  const reviewCells = m.review?.active?.sessionId === scope.sessionId ? m.review.active.cells : null;
  // 아직 답하지 않은 최근 질문이 있으면 그 칸이 "지금 다루는 칸"이다 (통합·진단 질문은 특정 목표가 없음)
  const asked = last && last.outcome === null && views.some((v) => v.id === last.objectiveId) ? { objectiveId: last.objectiveId!, level: last.level } : null;
  const current = asked ?? nextCell(views);
  return {
    unitId: scope.unitId,
    preparing: !hasQuestion,
    objectives: views,
    current,
    quotes: current ? acknowledgedQuotes(m.states[current.objectiveId]) : [],
    review: reviewCells?.length ? { done: reviewCells.filter((c) => reviewCellDone(c, records)).length, total: reviewCells.length } : null,
    topicStatus: m.topicStatus,
    progress: computeProgress(objectives, m.states, m.synthesis),
  };
}

/** 이 학습 단위의 근거 원문 (학습자가 펼쳐 볼 때만 불러온다) */
export async function getUnitSourceText(owner: MasteryOwner, unitId: string, maxChars = 6000): Promise<string> {
  const { objectives } = await loadUnitObjectives(owner, unitId);
  return getSourceTextOf(mergeUnitSources(objectives.flatMap((o) => o.sources)), maxChars);
}

/** 근거 위치가 가리키는 원문 */
export async function getSourceTextOf(sources: UnitSource[], maxChars = 6000): Promise<string> {
  const { text } = buildSourceBundle(sources, await loadChunksFor(sources), maxChars);
  return text.replace(/^\[\[S\d+\]\]\n/gm, "").trim();
}
