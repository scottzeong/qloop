/**
 * 질문 계획기 (설계서 3.4) — 순수 함수. 같은 입력이면 항상 같은 계획을 돌려준다.
 * AI는 질문 유형·수준을 고르지 않는다. 여기서 정한 {학습목표, 수준, 유형, 대상 체크포인트}로 문장만 만든다.
 *
 * 우선순위
 *   0. 진단(diagnostic): 단원의 첫 질문 — 단원 전체의 기존 지식을 넓게 묻고, 답을 모든 목표의 L1 기준에 비춘다 (정책)
 *   1. 확인(confirm)   : 직전 답이 판정 보류 → 같은 칸, 다른 유형으로 1회
 *   2. 재질문(remediate): 직전 답이 실패, 시도 < 상한 → 같은 칸, 다른 각도 (시도 상한이 곧 연속 상한)
 *   3. 심화(sweep)     : 수직 진행 — 학습목표 하나를 L1 → L2 → (필요하면) L3까지 이어서 깊게 묻고 다음 목표로.
 *                        (2026-12-10 변경: 수평 스윕은 개념을 건너뛰며 단편적으로 느껴진다는 실사용 피드백 → 튜토리얼식 심화)
 *                        한 칸이 gap이 되면 그 목표의 상위 수준은 막히므로 다음 목표로 넘어간다
 *   4. 통합(synthesis) : 스윕이 끝나면 여러 목표를 잇는 L3 질문 1개 (목표 2개 이상)
 *   5. 복습(review)    : gap 칸을 새로운 각도로 1회 더 (정책)
 *   복습 세션(reviewCells)에서는 3번보다 먼저 복습할 칸을 칸당 최대 2번(처음은 힌트 없이, 못 하면 힌트와 함께) 묻는다.
 *   막혀 있던 상위 단계가 열리면 3번부터 이어서 심화한다
 *   6. 완료            : mastered | completed_with_gaps
 *   세션 질문 수 상한에 닿으면 완료·실패가 아니라 일시중지(pause)
 */
import { RUBRIC_LEVELS, type RubricLevel } from "../../shared/objectives";
import {
  DEFAULT_MASTERY_POLICY,
  computeProgress,
  initialObjectiveState,
  isAssisted,
  isObjectiveMastered,
  levelOpen,
  requiredLevels,
  type AnswerOutcome,
  type HintLevel,
  type MasteryObjective,
  type MasteryPolicy,
  type ObjectiveState,
  type SynthesisState,
} from "./rules";

/** 인지 수준별 질문 유형 (설계서 3.2 — 각 유형은 한 수준에만 속함) */
export const LEVEL_QUESTION_TYPES: Record<RubricLevel, string[]> = {
  L1: ["definition", "clarification"],
  L2: ["justification", "assumption", "consistency", "perspective", "value"],
  L3: ["application", "implication", "counterexample", "synthesis", "reflection"],
};

export type PlanMode = "confirm" | "remediate" | "sweep" | "synthesis" | "review" | "diagnostic";

/** 진단용 도입 질문의 유형 (수준별 유형 목록에는 넣지 않는다 — 스윕에서 쓰지 않도록) */
export const DIAGNOSTIC_QUESTION_TYPE = "prior_knowledge";

export type HistoryItem = {
  /** null = 통합 질문 또는 진단용 도입 질문 */
  objectiveId: string | null;
  level: RubricLevel;
  questionType: string;
  mode: PlanMode;
  /** 판정 결과 (아직 답하지 않았으면 null) */
  outcome?: AnswerOutcome | null;
};

/** 복습 세션에서 다룰 칸 */
export type ReviewCell = { objectiveId: string; level: RubricLevel };

/** 복습 세션에서 한 칸에 묻는 판정된 질문 수 / 평가 오류까지 포함한 상한 */
const REVIEW_JUDGED_PER_CELL = 2;
const REVIEW_ASKED_PER_CELL = 3;

const answeredOn = (cell: ReviewCell, history: HistoryItem[]) =>
  history.filter((h) => h.objectiveId === cell.objectiveId && h.level === cell.level && h.outcome);

/** 복습 세션에서 이 칸을 다 다뤘는지: 통과했거나, 두 번 판정했거나, 평가 오류까지 세 번 물었으면 끝 */
export function reviewCellDone(cell: ReviewCell, history: HistoryItem[]): boolean {
  const asked = answeredOn(cell, history);
  const judged = asked.filter((h) => h.outcome !== "inconclusive");
  return judged.some((h) => h.outcome === "passed" || h.outcome === "skipped") || judged.length >= REVIEW_JUDGED_PER_CELL || asked.length >= REVIEW_ASKED_PER_CELL;
}

export type LastOutcome = {
  objectiveId: string | null;
  level: RubricLevel;
  result: AnswerOutcome;
  /** 튜터(평가)가 학습자가 이 지점에서 막혀 있다고 판단 → 같은 칸을 다시 물을 때 힌트 */
  stuck?: boolean;
} | null;

export type PlannerInput = {
  /** 학습목표 (구조 순서대로) */
  objectives: MasteryObjective[];
  states: Record<string, ObjectiveState>;
  synthesis: SynthesisState;
  /** 이 세션에서 지금까지 한 질문 (오래된 것 → 최근) */
  history: HistoryItem[];
  /** 마지막으로 판정된 답변의 결과 (마지막 history 항목에 대한 것) */
  lastOutcome: LastOutcome;
  /** 이 세션에서 한 질문 수 */
  questionsAsked: number;
  policy?: MasteryPolicy;
  /** 정책에서 켠 질문 유형 (없으면 전부) */
  enabledTypes?: string[];
  /** 복습 세션이면 이번에 다룰 칸 (review.ts) */
  reviewCells?: ReviewCell[];
};

export type Plan =
  | {
      action: "ask";
      objectiveId: string | null;
      level: RubricLevel;
      questionType: string;
      mode: PlanMode;
      /** 대상 체크포인트 ID (통합 질문은 "학습목표ID:체크포인트ID") */
      targetCheckpointIds: string[];
      /** 질문과 함께 줄 힌트 단계 (0 없음, 1 방향 힌트, 2 단계 힌트) */
      hintLevel: HintLevel;
    }
  | { action: "complete"; topicStatus: "mastered" | "completed_with_gaps" }
  | { action: "pause"; reason: "session_cap" };

/** 통합 질문에 넣는 학습목표 수 */
const SYNTHESIS_MAX_OBJECTIVES = 3;

type Cell = { objectiveId: string; level: RubricLevel; position: number };

/**
 * 수준에 맞는 유형 중 하나를 고른다.
 * 최근 2개 유형과 이 칸에서 이미 쓴 유형을 피하고(없으면 단계적으로 완화), 이 세션에서 덜 쓴 유형을 우선한다.
 */
export function chooseQuestionType(
  level: RubricLevel,
  history: HistoryItem[],
  opts: { cell?: { objectiveId: string | null; level: RubricLevel }; enabledTypes?: string[]; prefer?: string } = {}
): string {
  const all = LEVEL_QUESTION_TYPES[level];
  const enabled = opts.enabledTypes ? all.filter((t) => opts.enabledTypes!.includes(t)) : all;
  let base = enabled.length > 0 ? enabled : all; // 한 수준의 유형을 모두 끈 정책은 무시 (그 수준을 물을 수 없게 되므로)
  if (opts.prefer && base.includes(opts.prefer)) return opts.prefer;
  // 통합 유형은 통합 질문용, 성찰 유형("생각이 어떻게 바뀌었나요")은 체크포인트를 보여 줄 기회를 주지 못한다
  // → 다른 유형이 있으면 단일 목표 질문에는 쓰지 않는다
  const narrowed = base.filter((t) => t !== "synthesis" && t !== "reflection");
  if (narrowed.length > 0) base = narrowed;

  const recent = history.slice(-2).map((h) => h.questionType);
  const last = recent.slice(-1);
  const cellUsed = opts.cell
    ? history.filter((h) => h.objectiveId === opts.cell!.objectiveId && h.level === opts.cell!.level).map((h) => h.questionType)
    : [];
  const tiers = [new Set([...recent, ...cellUsed]), new Set([...last, ...cellUsed]), new Set(last), new Set<string>()];
  const usage = new Map<string, number>();
  for (const h of history) usage.set(h.questionType, (usage.get(h.questionType) ?? 0) + 1);

  for (const excluded of tiers) {
    const pool = base.filter((t) => !excluded.has(t));
    if (pool.length === 0) continue;
    // 덜 쓴 유형 우선, 같으면 정의된 순서 (결정적)
    return pool.reduce((a, b) => ((usage.get(b) ?? 0) < (usage.get(a) ?? 0) ? b : a));
  }
  return base[0];
}

/** 이 칸에서 아직 충족되지 않은 체크포인트 (critical 먼저). 모두 충족됐으면 전체 */
export function targetCheckpoints(o: MasteryObjective, state: ObjectiveState, level: RubricLevel): string[] {
  const ls = state.levels[level];
  const invalid = new Set(ls.invalid);
  const cps = o.rubric[level].filter((c) => !invalid.has(c.id));
  // 힌트 도움으로 통과한 칸은 도움을 받은 체크포인트를 다시 (힌트 없이) 확인
  const helped = new Set(isAssisted(ls) ? ls.assisted ?? [] : []);
  const open = cps.filter((c) => helped.has(c.id) || ls.best[c.id] !== "met" || ls.misconceptions.includes(c.id));
  const list = open.length > 0 ? open : cps;
  return [...list.filter((c) => c.critical), ...list.filter((c) => !c.critical)].map((c) => c.id);
}

/** 통합 질문의 대상: 통과한 수준이 있는 목표(핵심 먼저)마다 가장 높은 통과 수준의 핵심 체크포인트 1개 */
export function synthesisTargets(objectives: MasteryObjective[], states: Record<string, ObjectiveState>): string[] {
  const ordered = [...objectives.filter((o) => o.importance === "core"), ...objectives.filter((o) => o.importance !== "core")];
  const out: string[] = [];
  for (const o of ordered) {
    const st = states[o.id] ?? initialObjectiveState();
    const passed = RUBRIC_LEVELS.filter((lv) => st.levels[lv].status === "passed");
    if (passed.length === 0) continue;
    const top = passed[passed.length - 1];
    const cps = o.rubric[top].filter((c) => !st.levels[top].invalid.includes(c.id));
    const cp = cps.find((c) => c.critical) ?? cps[0];
    if (cp) out.push(`${o.id}:${cp.id}`);
    if (out.length >= SYNTHESIS_MAX_OBJECTIVES) break;
  }
  return out;
}

/** 진단 질문의 대상: 모든 목표의 L1 체크포인트 ("학습목표ID:체크포인트ID") */
export function diagnosticTargets(objectives: MasteryObjective[], states: Record<string, ObjectiveState>): string[] {
  return objectives.flatMap((o) => {
    const invalid = (states[o.id] ?? initialObjectiveState()).levels.L1.invalid;
    return o.rubric.L1.filter((c) => !invalid.includes(c.id)).map((c) => `${o.id}:${c.id}`);
  });
}

/** 아직 아무것도 평가되지 않은 단원인지 (처음 시작하거나 처음부터 다시 시작한 단원) */
function untouched(objectives: MasteryObjective[], states: Record<string, ObjectiveState>, synthesis: SynthesisState): boolean {
  if (synthesis.status !== "untested") return false;
  return objectives.every((o) => {
    const st = states[o.id] ?? initialObjectiveState();
    return RUBRIC_LEVELS.every((lv) => st.levels[lv].status === "untested" && st.levels[lv].attempts === 0 && Object.keys(st.levels[lv].best).length === 0);
  });
}

/** 심화 순서의 다음 칸: 구조 순서상 첫 목표 중 아직 묻을 수 있는 가장 낮은 수준 */
export function nextDeepeningCell(
  objectives: MasteryObjective[],
  stateOf: (id: string) => ObjectiveState,
  policy: MasteryPolicy
): Cell | null {
  for (let position = 0; position < objectives.length; position++) {
    const o = objectives[position];
    const st = stateOf(o.id);
    for (const lv of requiredLevels(o.importance, policy)) {
      const s = st.levels[lv].status;
      if (s === "passed") continue;
      if ((s === "untested" || s === "in_progress") && levelOpen(st, lv)) return { objectiveId: o.id, level: lv, position };
      if (s === "gap" && lv === "L2") continue; // L2 gap이어도 적용(L3)은 시도
      break; // L1 gap·skipped → 이 목표의 상위 수준은 막힘 → 다음 목표
    }
  }
  return null;
}

export function planNext(input: PlannerInput): Plan {
  const policy = input.policy ?? DEFAULT_MASTERY_POLICY;
  const { objectives, history, lastOutcome } = input;
  const stateOf = (id: string) => input.states[id] ?? initialObjectiveState();
  const byId = new Map(objectives.map((o, i) => [o.id, { o, position: i }]));
  const typeOpts = { enabledTypes: input.enabledTypes };

  const ask = (cell: { objectiveId: string; level: RubricLevel }, mode: PlanMode): Plan => {
    const o = byId.get(cell.objectiveId)!.o;
    const ls = stateOf(cell.objectiveId).levels[cell.level];
    // 힌트는 튜터가 판단해 준다 (학습자가 요청하는 것이 아님):
    //  - 같은 칸을 다시 묻는데 튜터가 "막혀 있다"고 판단했거나, 이 칸에서 계속 실패했으면 1단계(방향 힌트)
    //  - 세 번 실패한 칸의 복습은 2단계(단계 힌트), 힌트로 통과한 칸의 복습은 힌트 없이 독립 확인
    const stuckHere =
      !!input.lastOutcome?.stuck && input.lastOutcome.objectiveId === cell.objectiveId && input.lastOutcome.level === cell.level;
    //  - 복습 세션에서는 시간이 지났으므로 먼저 힌트 없이 묻고, 못 하면 1단계 힌트와 함께 한 번 더
    const inReviewSession = input.reviewCells?.some((c) => c.objectiveId === cell.objectiveId && c.level === cell.level);
    const hintLevel: HintLevel = inReviewSession
      ? answeredOn(cell, history).some((h) => h.outcome !== "inconclusive") ? 1 : 0
      : mode === "review" ? (ls.status === "gap" ? 2 : 0) : ls.attempts > 0 && (stuckHere || ls.attempts >= policy.hintAfterFailures) ? 1 : 0;
    return {
      hintLevel,
      action: "ask",
      objectiveId: cell.objectiveId,
      level: cell.level,
      questionType: chooseQuestionType(cell.level, history, { ...typeOpts, cell }),
      mode,
      targetCheckpointIds: targetCheckpoints(o, stateOf(cell.objectiveId), cell.level),
    };
  };

  const plan = ((): Plan => {
    if (objectives.length === 0) return { action: "complete", topicStatus: "completed_with_gaps" };

    // 0) 진단용 도입 질문: 이 세션의 첫 질문이고 단원에 아무 평가도 없을 때
    if (policy.diagnostic && history.length === 0 && untouched(objectives, input.states, input.synthesis)) {
      const targets = diagnosticTargets(objectives, input.states);
      if (targets.length > 0) {
        return { action: "ask", objectiveId: null, level: "L1", questionType: DIAGNOSTIC_QUESTION_TYPE, mode: "diagnostic", targetCheckpointIds: targets, hintLevel: 0 };
      }
    }

    // 1) 확인 질문
    if (lastOutcome?.result === "inconclusive" && lastOutcome.objectiveId && byId.has(lastOutcome.objectiveId)) {
      const st = stateOf(lastOutcome.objectiveId).levels[lastOutcome.level].status;
      if (st === "in_progress" || st === "untested" || st === "gap") {
        return ask({ objectiveId: lastOutcome.objectiveId, level: lastOutcome.level }, "confirm");
      }
    }

    // 2) 재질문
    if (lastOutcome?.result === "failed" && lastOutcome.objectiveId && byId.has(lastOutcome.objectiveId)) {
      const ls = stateOf(lastOutcome.objectiveId).levels[lastOutcome.level];
      // 시도 상한을 넘었어도 진전이 있어 in_progress로 남은 칸은 이어서 묻는다
      if (ls.status === "in_progress") {
        return ask({ objectiveId: lastOutcome.objectiveId, level: lastOutcome.level }, "remediate");
      }
    }

    // 복습 세션: 정해 둔 칸을 먼저 (심화보다 앞)
    const reviewCell = input.reviewCells?.find((c) => byId.has(c.objectiveId) && !reviewCellDone(c, history));
    if (reviewCell) return ask(reviewCell, "review");

    // 3) 심화: 구조 순서대로 학습목표를 하나씩, 그 목표의 다음 미통과 수준(하위 수준 통과)을 묻는다
    const pick = nextDeepeningCell(objectives, stateOf, policy);
    if (pick) {
      const st = stateOf(pick.objectiveId).levels[pick.level];
      return ask(pick, st.attempts > 0 ? "remediate" : "sweep");
    }

    // 4) 통합 질문
    if (objectives.length >= 2 && input.synthesis.status === "untested") {
      const targets = synthesisTargets(objectives, input.states);
      if (targets.length >= 2) {
        return {
          action: "ask",
          objectiveId: null,
          level: "L3",
          questionType: chooseQuestionType("L3", history, { ...typeOpts, prefer: "synthesis" }),
          mode: "synthesis",
          targetCheckpointIds: targets,
          hintLevel: 0,
        };
      }
    }

    // 5) 복습 라운드: 아직 복습하지 않은 gap 칸(2단계 힌트와 함께)과 힌트 도움으로 통과한 칸(힌트 없이 독립 확인)
    if (policy.reviewRound) {
      const review: Cell[] = [];
      for (const lv of RUBRIC_LEVELS) {
        objectives.forEach((o, position) => {
          if (!requiredLevels(o.importance, policy).includes(lv)) return;
          const st = stateOf(o.id);
          const ls = st.levels[lv];
          if (ls.reviewed) return;
          if ((ls.status === "gap" && levelOpen(st, lv)) || isAssisted(ls)) review.push({ objectiveId: o.id, level: lv, position });
        });
      }
      if (review.length > 0) {
        // 직전 질문과 다른 목표를 먼저 (같은 목표만 남았으면 그대로)
        const last = history[history.length - 1]?.objectiveId;
        return ask(review.find((c) => c.objectiveId !== last) ?? review[0], "review");
      }
    }

    // 6) 완료
    const mastered = objectives.every((o) => isObjectiveMastered(o, stateOf(o.id), policy));
    return { action: "complete", topicStatus: mastered ? "mastered" : "completed_with_gaps" };
  })();

  if (plan.action === "ask") {
    const { maxQuestions } = computeProgress(objectives, input.states, input.synthesis, policy);
    if (input.questionsAsked >= maxQuestions) return { action: "pause", reason: "session_cap" };
  }
  return plan;
}
