/**
 * 화면 표시용 숙달 요약 (2026-12 디자인 개편). 읽기 전용이며 판정에는 쓰지 않는다.
 * - 학습 현황: 자료별 단원 진도, 전체 학습목표 통과 수, 이어서 학습할 세션
 * - 학습 세션: 학습목표별 단계 상태, 지금 다루는 목표에서 인정된 학습자의 말
 * 채점 기준(체크포인트) 문구는 정답을 드러내므로 어떤 응답에도 담지 않는다.
 */
import { and, desc, eq, inArray } from "drizzle-orm";
import { documentGroups, documents, learnerMasteryStates, learningSessions, questionEvaluations } from "../../drizzle/schema";
import { getDb } from "../db";
import { listLearningUnits, type SelectedStructure } from "../../shared/learningUnits";
import type { RubricLevel } from "../../shared/objectives";
import { initialObjectiveState, isAssisted, requiredLevels, type LevelStatus, type MasteryObjective, type ObjectiveState } from "./rules";
import { getUnitMastery, loadUnitObjectives, reconcileMastery, type MasteryOwner, type UnitObjective } from "./store";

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

  const views = await Promise.all(
    live.map(async (s) => {
      const owner: MasteryOwner = { type: s.ownerType === "group" ? "group" : "document", id: s.ownerId };
      return loadUnitViews(userId, owner, s.unitId);
    })
  );
  const objectives = views.flat();
  const passedCells = objectives.flatMap((o) => o.levels).filter((l) => l.status === "passed");

  const session = sessionRows[0];
  let current = null;
  if (session) {
    const owner: MasteryOwner = session.groupId ? { type: "group", id: session.groupId } : { type: "document", id: session.documentId };
    const unit = session.masteryMode === 1 && session.masteryUnitId ? await loadUnitViews(userId, owner, session.masteryUnitId) : [];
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

async function loadUnitViews(userId: number, owner: MasteryOwner, unitId: string): Promise<ObjectiveView[]> {
  const { version, objectives } = await loadUnitObjectives(owner, unitId);
  if (objectives.length === 0) return [];
  const m = reconcileMastery(await getUnitMastery(userId, owner, unitId), version, objectives.map((o) => o.id));
  return toObjectiveViews(objectives, m.states);
}
