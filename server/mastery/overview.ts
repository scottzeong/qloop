/**
 * 화면 표시용 숙달 요약 (2026-12 디자인 개편). 읽기 전용이며 판정에는 쓰지 않는다.
 * - 학습 현황: 자료별 단원 진도, 전체 학습목표 통과 수, 이어서 학습할 세션
 * - 학습 세션: 학습목표별 단계 상태, 지금 다루는 목표에서 인정된 학습자의 말
 * 채점 기준(체크포인트) 문구는 정답을 드러내므로 어떤 응답에도 담지 않는다.
 */
import { and, desc, eq, inArray } from "drizzle-orm";
import { documentGroups, documents, learnerMasteryStates, learningSessions, questionEvaluations, type LearnerMasteryState } from "../../drizzle/schema";
import { getDb } from "../db";
import { listLearningUnits, type SelectedStructure } from "../../shared/learningUnits";
import type { RubricLevel } from "../../shared/objectives";
import { computeProgress, initialObjectiveState, isAssisted, requiredLevels, type LevelStatus, type MasteryObjective, type ObjectiveState, type TopicStatus } from "./rules";
import { isReviewDue, reviewScheduleOf, weakCells } from "./review";
import { loadObjectivesForUnits, reconcileMastery, rowToMastery, unitKeyOf, type UnitMastery, type UnitObjective } from "./store";

export type LevelView = { level: RubricLevel; status: LevelStatus; assisted: boolean };
export type ObjectiveView = { id: string; title: string; importance: "core" | "supporting"; levels: LevelView[]; passed: boolean };

export function toLevelViews(objective: MasteryObjective, state: ObjectiveState | undefined): LevelView[] {
  const st = state ?? initialObjectiveState();
  return requiredLevels(objective.importance).map((level) => ({
    level,
    status: st.levels[level].status,
    assisted: isAssisted(st.levels[level]),
  }));
}

export function toObjectiveViews(objectives: UnitObjective[], states: Record<string, ObjectiveState>): ObjectiveView[] {
  return objectives.map((o) => {
    const levels = toLevelViews(o, states[o.id]);
    return { id: o.id, title: o.title, importance: o.importance, levels, passed: levels.every((l) => l.status === "passed") };
  });
}

/** 다음에 다룰 목표와 단계: 아직 통과하지 않은 첫 칸 */
export function nextCell(views: ObjectiveView[]): { objectiveId: string; level: RubricLevel } | null {
  for (const v of views) {
    const open = v.levels.find((l) => l.status === "untested" || l.status === "in_progress");
    if (open) return { objectiveId: v.id, level: open.level };
  }
  return null;
}

/** 이 목표에서 튜터가 근거로 인정한 학습자의 말. 통과에 쓰인 말이 먼저 오고 중복은 뺀다 */
export function acknowledgedQuotes(state: ObjectiveState | undefined, max = 5): Array<{ text: string; status: "met" | "partial" }> {
  if (!state) return [];
  const met: string[] = [];
  const partial: string[] = [];
  for (const ls of Object.values(state.levels)) {
    for (const [id, quotes] of Object.entries(ls.evidence ?? {})) {
      const last = quotes[quotes.length - 1]?.trim();
      if (!last) continue;
      if (ls.best[id] === "met") met.push(last);
      else if (ls.best[id] === "partial") partial.push(last);
    }
  }
  const seen = new Set<string>();
  const out: Array<{ text: string; status: "met" | "partial" }> = [];
  for (const [list, status] of [[met, "met"], [partial, "partial"]] as const) {
    for (const text of list) {
      if (seen.has(text)) continue;
      seen.add(text);
      out.push({ text, status });
    }
  }
  return out.slice(0, max);
}

export type OwnerProgress = { ownerType: "document" | "group"; ownerId: number; totalUnits: number; startedUnits: number; masteredUnits: number };

/** 단원 하나의 숙달 진도 (칸 = 학습목표 × 단계 + 통합 질문). 학습 세션 화면과 같은 계산 */
export type UnitProgress = {
  ownerType: "document" | "group";
  ownerId: number;
  unitId: string;
  title: string;
  passed: number;
  total: number;
  assisted: number;
  gaps: number;
  topicStatus: TopicStatus;
  updatedAt: Date;
  /** 이 단원을 가장 최근에 학습한 세션. 진도는 단원 단위라 예전 세션에는 붙이지 않는다 */
  latestSessionId: number | null;
  /** 다음 복습 날짜 (단원을 마치기 전이거나 복습을 모두 마쳤으면 null) */
  reviewDueAt: string | null;
  /** 오늘 복습할 단원인지 (기한이 지나면 복습할 때까지 유지) */
  reviewDue: boolean;
  /** 복습에서 다시 다룰 칸 수 (0이면 떠올려 보기 확인) */
  weakCells: number;
};

type UnitSessionRow = { id: number; documentId: number; groupId: number | null; masteryMode: number; masteryUnitId: string | null; startTopicTitle: string | null };

export function buildUnitProgress(
  rows: LearnerMasteryState[],
  objectivesOf: Map<string, { version: number; objectives: UnitObjective[]; unitTitle: string | null }>,
  sessions: UnitSessionRow[],
  now: number = Date.now()
): UnitProgress[] {
  const latest = new Map<string, UnitSessionRow>();
  for (const s of sessions) {
    if (s.masteryMode !== 1 || !s.masteryUnitId) continue;
    const key = s.groupId ? unitKeyOf("group", s.groupId, s.masteryUnitId) : unitKeyOf("document", s.documentId, s.masteryUnitId);
    const prev = latest.get(key);
    if (!prev || s.id > prev.id) latest.set(key, s);
  }
  return rows
    .flatMap((row): UnitProgress[] => {
      const key = unitKeyOf(row.ownerType, row.ownerId, row.unitId);
      const loaded = objectivesOf.get(key);
      if (!loaded || loaded.objectives.length === 0) return [];
      const m = reconcileMastery(rowToMastery(row), loaded.version, loaded.objectives.map((o) => o.id));
      const { passed, total, assisted, gaps } = computeProgress(loaded.objectives, m.states, m.synthesis);
      const session = latest.get(key);
      const review = reviewScheduleOf(m, row.updatedAt);
      return [
        {
          ownerType: row.ownerType === "group" ? "group" : "document",
          ownerId: row.ownerId,
          unitId: row.unitId,
          title: session?.startTopicTitle || loaded.unitTitle || "학습 단원",
          passed,
          total,
          assisted,
          gaps,
          topicStatus: m.topicStatus,
          updatedAt: row.updatedAt,
          latestSessionId: session?.id ?? null,
          reviewDueAt: review?.dueAt ?? null,
          reviewDue: isReviewDue(review, now),
          weakCells: weakCells(loaded.objectives, m.states).length,
        },
      ];
    })
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
}

/** 학습 리포트용: 목표별로 스스로 통과한 단계와 다시 볼 단계 (채점 기준 문구는 담지 않음) */
export function summarizeUnitReport(objectives: UnitObjective[], m: UnitMastery) {
  const label: Record<RubricLevel, string> = { L1: "기초 이해", L2: "심화 추론", L3: "응용" };
  const views = toObjectiveViews(objectives, m.states);
  const lines = (pick: (l: LevelView) => boolean, suffix = "") =>
    views.flatMap((v) => {
      const levels = v.levels.filter(pick).map((l) => label[l.level]);
      return levels.length ? [`${v.title} — ${levels.join(", ")}${suffix}`] : [];
    });
  return {
    progress: computeProgress(objectives, m.states, m.synthesis),
    strong: lines((l) => l.status === "passed" && !l.assisted),
    weak: [...lines((l) => l.status === "gap" || l.status === "skipped"), ...lines((l) => l.status === "passed" && l.assisted, " (힌트 도움)")],
  };
}

type OwnerRow = { id: number; structure: unknown; selectedStructure: SelectedStructure | null; structureLocked: number };
type StateRow = { ownerType: string; ownerId: number; unitId: string; topicStatus: string };

/** 자료·그룹별 단원 진도. 학습 구조를 확정하지 않은 자료는 단원 수를 알 수 없으므로 0 */
export function summarizeOwners(type: "document" | "group", rows: OwnerRow[], states: StateRow[]): OwnerProgress[] {
  return rows.map((r) => {
    const units =
      r.structureLocked === 1 && r.selectedStructure
        ? listLearningUnits(r.structure, r.selectedStructure, type === "group" ? { type: "group" } : { type: "document", documentId: r.id })
        : [];
    const ids = new Set(units.map((u) => u.unitId));
    const mine = states.filter((s) => s.ownerType === type && s.ownerId === r.id && ids.has(s.unitId));
    return {
      ownerType: type,
      ownerId: r.id,
      totalUnits: ids.size,
      startedUnits: mine.length,
      masteredUnits: mine.filter((s) => s.topicStatus === "mastered").length,
    };
  });
}

function strings(value: unknown): string[] {
  let v = value;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      return [];
    }
  }
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];
}

export async function getLearningOverview(userId: number) {
  const db = await getDb();
  if (!db) throw new Error("DB 연결 실패");
  const [docRows, groupRows, stateRows, sessionRows, evalRows] = await Promise.all([
    db
      .select({ id: documents.id, title: documents.title, structure: documents.structure, selectedStructure: documents.selectedStructure, structureLocked: documents.structureLocked })
      .from(documents)
      .where(eq(documents.userId, userId)),
    db
      .select({ id: documentGroups.id, title: documentGroups.name, structure: documentGroups.structure, selectedStructure: documentGroups.selectedStructure, structureLocked: documentGroups.structureLocked })
      .from(documentGroups)
      .where(eq(documentGroups.userId, userId)),
    db.select().from(learnerMasteryStates).where(eq(learnerMasteryStates.userId, userId)),
    db
      .select()
      .from(learningSessions)
      .where(and(eq(learningSessions.userId, userId), inArray(learningSessions.status, ["active", "paused"])))
      .orderBy(desc(learningSessions.updatedAt))
      .limit(1),
    db
      .select({ strengths: questionEvaluations.strengthsJson, weaknesses: questionEvaluations.weaknessesJson })
      .from(questionEvaluations)
      .where(eq(questionEvaluations.learnerId, userId))
      .orderBy(desc(questionEvaluations.createdAt))
      .limit(12),
  ]);

  // 지워진 자료의 숙달 상태는 세지 않는다
  const docIds = new Set(docRows.map((d) => d.id));
  const groupIds = new Set(groupRows.map((g) => g.id));
  const live = stateRows.filter((s) => (s.ownerType === "group" ? groupIds : docIds).has(s.ownerId));

  const session = sessionRows[0];
  const sessionUnit =
    session && session.masteryMode === 1 && session.masteryUnitId
      ? { ownerType: session.groupId ? "group" : "document", ownerId: session.groupId ?? session.documentId, unitId: session.masteryUnitId }
      : null;
  const objectivesOf = await loadObjectivesForUnits(sessionUnit ? [...live, sessionUnit] : live);
  const viewsOf = (u: { ownerType: string; ownerId: number; unitId: string }): ObjectiveView[] => {
    const loaded = objectivesOf.get(unitKeyOf(u.ownerType, u.ownerId, u.unitId));
    if (!loaded || loaded.objectives.length === 0) return [];
    const row = live.find((s) => s.ownerType === u.ownerType && s.ownerId === u.ownerId && s.unitId === u.unitId);
    const m = reconcileMastery(row ? rowToMastery(row) : null, loaded.version, loaded.objectives.map((o) => o.id));
    return toObjectiveViews(loaded.objectives, m.states);
  };
  const objectives = live.flatMap(viewsOf);
  const passedCells = objectives.flatMap((o) => o.levels).filter((l) => l.status === "passed");

  let current = null;
  if (session) {
    const unit = sessionUnit ? viewsOf(sessionUnit) : [];
    const next = nextCell(unit);
    current = {
      sessionId: session.id,
      status: session.status,
      topicTitle: session.startTopicTitle,
      ownerTitle: (session.groupId ? groupRows.find((g) => g.id === session.groupId) : docRows.find((d) => d.id === session.documentId))?.title ?? null,
      updatedAt: session.updatedAt,
      answeredQuestions: session.answeredQuestions ?? 0,
      nextLevel: next?.level ?? null,
      objective: unit.find((o) => o.id === next?.objectiveId) ?? null,
      objectiveCount: unit.length,
      objectivePassed: unit.filter((o) => o.passed).length,
    };
  }

  return {
    objectives: { total: objectives.length, passed: objectives.filter((o) => o.passed).length },
    cells: { passed: passedCells.length, assisted: passedCells.filter((l) => l.assisted).length },
    owners: [...summarizeOwners("document", docRows, live), ...summarizeOwners("group", groupRows, live)],
    current,
    strength: evalRows.flatMap((e) => strings(e.strengths))[0] ?? null,
    weakness: evalRows.flatMap((e) => strings(e.weaknesses))[0] ?? null,
  };
}

/** 학습한 모든 단원의 진도 (최근 학습 순). 지워진 자료의 단원은 뺀다 */
export async function listUnitProgress(userId: number): Promise<UnitProgress[]> {
  const db = await getDb();
  if (!db) throw new Error("DB 연결 실패");
  const [rows, docs, groups, sessions] = await Promise.all([
    db.select().from(learnerMasteryStates).where(eq(learnerMasteryStates.userId, userId)),
    db.select({ id: documents.id }).from(documents).where(eq(documents.userId, userId)),
    db.select({ id: documentGroups.id }).from(documentGroups).where(eq(documentGroups.userId, userId)),
    db
      .select({
        id: learningSessions.id,
        documentId: learningSessions.documentId,
        groupId: learningSessions.groupId,
        masteryMode: learningSessions.masteryMode,
        masteryUnitId: learningSessions.masteryUnitId,
        startTopicTitle: learningSessions.startTopicTitle,
      })
      .from(learningSessions)
      .where(eq(learningSessions.userId, userId)),
  ]);
  const docIds = new Set(docs.map((d) => d.id));
  const groupIds = new Set(groups.map((g) => g.id));
  const live = rows.filter((r) => (r.ownerType === "group" ? groupIds : docIds).has(r.ownerId));
  return buildUnitProgress(live, await loadObjectivesForUnits(live), sessions);
}
