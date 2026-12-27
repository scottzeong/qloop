/**
 * 간격 복습 (설계서 3.12) — 순수 함수.
 * - 일정: 단원을 마치면 1일 뒤, 복습에 성공할 때마다 3일·7일 뒤로 간격을 늘리고 세 번 성공하면 끝낸다.
 *   부족한 부분이 남으면 간격을 늘리지 않는다. 날짜가 지나도 복습할 때까지 기한은 그대로다.
 * - 대상: 기준에 못 미친 칸(gap)과 힌트 도움으로 통과한 칸. 없으면 통과한 내용을 떠올려 보는 확인(목표당 1칸).
 * - 떠올리기에 실패해도 통과 기록은 지우지 않는다 (간격만 다시 좁힌다).
 */
import { RUBRIC_LEVELS } from "../../shared/objectives";
import { DAY_MS, koreaDaysBetween } from "../../shared/koreaTime";
import { nextDeepeningCell, type HistoryItem, type ReviewCell } from "./planner";
import { DEFAULT_MASTERY_POLICY, initialObjectiveState, isAssisted, levelOpen, requiredLevels, type MasteryObjective, type MasteryPolicy, type ObjectiveState, type TopicStatus } from "./rules";

export type ReviewState = {
  /** 성공한 복습 횟수 (0~3) */
  stage: number;
  /** 다음 복습 날짜 (ISO). null = 복습을 모두 마침 */
  dueAt: string | null;
  /** 지난 복습에서 다룬 칸 — 다음에는 다루지 않은 칸을 먼저 */
  lastCells?: string[];
  /** 진행 중인 복습 세션과 다룰 칸 */
  active?: { sessionId?: number; cells: ReviewCell[] } | null;
};

export const REVIEW_INTERVAL_DAYS = [1, 3, 7];
/** 한 번의 복습에서 다루는 칸 수 (칸마다 최대 2문항) */
const MAX_WEAK_CELLS = 6;
const MAX_RECALL_CELLS = 3;

type States = Record<string, ObjectiveState>;
const cellKey = (c: ReviewCell) => `${c.objectiveId}:${c.level}`;
const stateOf = (states: States, id: string) => states[id] ?? initialObjectiveState();
const inDays = (now: number, days: number) => new Date(now + days * DAY_MS).toISOString();

/** 다시 다뤄야 할 칸 (목표 순서, 낮은 단계부터) */
export function weakCells(objectives: MasteryObjective[], states: States, policy: MasteryPolicy = DEFAULT_MASTERY_POLICY): ReviewCell[] {
  return objectives.flatMap((o) => {
    const st = stateOf(states, o.id);
    return requiredLevels(o.importance, policy)
      .filter((lv) => isAssisted(st.levels[lv]) || (st.levels[lv].status === "gap" && levelOpen(st, lv)))
      .map((level) => ({ objectiveId: o.id, level }));
  });
}

/** 떠올려 볼 칸: 목표마다 통과한 가장 높은 단계 (핵심 목표 먼저) */
function recallCells(objectives: MasteryObjective[], states: States): ReviewCell[] {
  const ordered = [...objectives.filter((o) => o.importance === "core"), ...objectives.filter((o) => o.importance !== "core")];
  return ordered.flatMap((o) => {
    const top = RUBRIC_LEVELS.filter((lv) => stateOf(states, o.id).levels[lv].status === "passed").at(-1);
    return top ? [{ objectiveId: o.id, level: top }] : [];
  });
}

/** 이번 복습에서 다룰 칸. 지난 복습에서 다루지 않은 칸을 먼저 */
export function buildReviewCells(objectives: MasteryObjective[], states: States, lastCells: string[] = [], policy?: MasteryPolicy): { kind: "weak" | "recall"; cells: ReviewCell[] } {
  const last = new Set(lastCells);
  const pick = (cells: ReviewCell[], max: number) => [...cells.filter((c) => !last.has(cellKey(c))), ...cells.filter((c) => last.has(cellKey(c)))].slice(0, max);
  const weak = weakCells(objectives, states, policy);
  return weak.length > 0 ? { kind: "weak", cells: pick(weak, MAX_WEAK_CELLS) } : { kind: "recall", cells: pick(recallCells(objectives, states), MAX_RECALL_CELLS) };
}

/** 단원 학습을 마쳤을 때의 첫 일정 */
export function scheduleFirstReview(now: number): ReviewState {
  return { stage: 0, dueAt: inDays(now, REVIEW_INTERVAL_DAYS[0]) };
}

/** 단원의 복습 일정. 일정이 저장되기 전에 마친 단원은 마지막 학습 다음 날을 기한으로 본다 */
export function reviewScheduleOf(m: { topicStatus: TopicStatus; review?: ReviewState | null }, updatedAt: Date): ReviewState | null {
  if (m.topicStatus === "in_progress") return null;
  return m.review ?? scheduleFirstReview(updatedAt.getTime());
}

/** 한국 날짜로 오늘이거나 지났으면 복습할 때 */
export function isReviewDue(review: ReviewState | null, now: number): boolean {
  return !!review?.dueAt && koreaDaysBetween(review.dueAt, now) >= 0;
}

/** 끝난 단원을 다시 열 때 복습을 시작한다. 다룰 것이 전혀 없으면 null */
export function beginReview(
  m: { states: States; review?: ReviewState | null },
  objectives: MasteryObjective[],
  now: number,
  sessionId?: number,
  policy: MasteryPolicy = DEFAULT_MASTERY_POLICY
): { review: ReviewState; kind: "weak" | "recall" } | null {
  const { kind, cells } = buildReviewCells(objectives, m.states, m.review?.lastCells, policy);
  if (cells.length === 0 && !nextDeepeningCell(objectives, (id) => stateOf(m.states, id), policy)) return null;
  const base = m.review ?? { stage: 0, dueAt: new Date(now).toISOString() };
  return { kind, review: { ...base, active: { sessionId, cells } } };
}

/** 이번에 떠올리지 못한 칸 (통과 기록은 그대로인 칸) */
export function failedRecalls(cells: ReviewCell[], states: States, history: HistoryItem[]): ReviewCell[] {
  return cells.filter((c) => {
    const ls = stateOf(states, c.objectiveId).levels[c.level];
    if (ls.status !== "passed" || isAssisted(ls)) return false;
    return !history.some((h) => h.objectiveId === c.objectiveId && h.level === c.level && h.outcome === "passed");
  });
}

/** 복습을 마쳤을 때의 다음 일정 */
export function finishReview(
  review: ReviewState,
  objectives: MasteryObjective[],
  states: States,
  history: HistoryItem[],
  now: number,
  policy: MasteryPolicy = DEFAULT_MASTERY_POLICY
): { review: ReviewState; ok: boolean; nextInDays: number | null } {
  const cells = review.active?.cells ?? [];
  const ok =
    weakCells(objectives, states, policy).length === 0 &&
    failedRecalls(cells, states, history).length === 0 &&
    !nextDeepeningCell(objectives, (id) => stateOf(states, id), policy);
  const last = REVIEW_INTERVAL_DAYS.length;
  // 기한보다 일찍 한 복습은 간격을 늘리지 않는다 (같은 날 여러 번 해서 끝내지 않도록)
  const early = !!review.dueAt && !isReviewDue(review, now);
  const stage = ok ? (early ? review.stage : Math.min(last, review.stage + 1)) : Math.min(last - 1, review.stage);
  const nextInDays = stage >= last ? null : REVIEW_INTERVAL_DAYS[stage];
  return { ok, nextInDays, review: { stage, dueAt: nextInDays === null ? null : inDays(now, nextInDays), lastCells: cells.map(cellKey), active: null } };
}
