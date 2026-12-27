/**
 * 숙달 판정 규칙 (설계서 3.3) — 순수 함수. AI는 체크포인트별 결과만 보고하고, 통과·실패는 여기서 결정한다.
 *
 * 한 (학습목표, 수준) 칸의 판정:
 *   점수   met 1 / partial 0.5 / missed 0, 가중치 critical 2 / 일반 1
 *   커버리지 = Σ(가중치 × 점수) / Σ가중치   (체크포인트별 최고 도달 상태를 시도 간 누적)
 *   통과 ⟺ 커버리지 ≥ θ(수준) AND critical 중 missed 없음 AND 해소되지 않은 오개념 없음
 *   판정 보류: 평가 확신도 < 기준이면 상태를 바꾸지 않고 확인 질문 1회 (확인 질문의 답은 반드시 판정)
 *   시도 상한(기본 3회)을 넘기면 gap(이 수준에서 소진)
 */
import { RUBRIC_LEVELS, type Checkpoint, type RubricLevel } from "../../shared/objectives";

export type CheckpointStatus = "met" | "partial" | "missed";
/** invalid: 평가 AI가 "이 기준 자체가 원문과 맞지 않는다"고 보고한 체크포인트 (채점에서 제외하고 기록) */
export type CheckpointResult = { id: string; status: CheckpointStatus | "invalid"; evidence?: string };
export type Misconception = { checkpointId?: string; text?: string };
export type Evaluation = { results: CheckpointResult[]; misconceptions: Misconception[]; confidence: number };

export type LevelStatus = "untested" | "in_progress" | "passed" | "gap" | "skipped";
export type LevelState = {
  status: LevelStatus;
  /** 판정된 시도 수 (판정 보류는 세지 않음) */
  attempts: number;
  /** 체크포인트별 최고 도달 상태 (시도 간 누적 — 여러 질문이 함께 한 수준을 채울 수 있음) */
  best: Record<string, CheckpointStatus>;
  /** 원문과 맞지 않는 기준으로 보고된 체크포인트 */
  invalid: string[];
  /** 아직 해소되지 않은 오개념 ("*" = 특정 체크포인트에 연결되지 않은 오개념) */
  misconceptions: string[];
  bestCoverage: number;
  /** 복습 라운드에서 다시 시도했는지 */
  reviewed: boolean;
  /** 힌트를 받고서야 충족한 체크포인트 (힌트 없이 다시 충족하면 빠진다). 예전 저장 상태에는 없을 수 있음 */
  assisted?: string[];
  /** 체크포인트별로 학습자가 앞선 답에서 이미 보여 준 말 (부분 충족·충족 근거, 최근 3개). 여러 답에 걸쳐 드러난 이해를 합쳐 판정하기 위함 */
  evidence?: Record<string, string[]>;
};
export type ObjectiveState = { levels: Record<RubricLevel, LevelState> };

/** 통합 질문(여러 학습목표를 잇는 L3) 상태 — 기록용이며 숙달 판정을 막지 않는다 */
export type SynthesisState = { status: "untested" | "answered"; passed?: boolean; coverage?: number };

export type MasteryPolicy = {
  theta: Record<RubricLevel, number>;
  maxAttempts: number;
  minConfidence: number;
  requiredLevel: { core: RubricLevel; supporting: RubricLevel };
  reviewRound: boolean;
  /** 세션당 질문 수 상한의 절대 최대값 (실제 상한 = min(이 값, max(minQuestionsPerSession, ceil(N × capFactor)))) */
  maxQuestionsPerSession: number;
  /** 학습목표가 적은 단원도 재질문·심화할 여유를 갖도록 보장하는 상한의 최소값 */
  minQuestionsPerSession: number;
  capFactor: number;
  /** 예상 질문 수 계수 (검증 전 가정값) */
  expectedFactor: number;
  /** 단원 첫 질문을 단원 전체의 기존 지식을 묻는 진단용 도입 질문으로 (설계서 3.4) */
  diagnostic: boolean;
  /** 같은 칸에서 이만큼 실패하면 다음 질문에 힌트(1단계)를 준다. 복습 라운드의 gap 칸은 2단계 힌트 */
  hintAfterFailures: number;
  /** 힌트 단계별 점수 반영 비율 [힌트 없음, 1단계, 2단계] — 프로파일 점수에 차등 반영 */
  hintScoreFactor: [number, number, number];
};

export const DEFAULT_MASTERY_POLICY: MasteryPolicy = {
  theta: { L1: 0.8, L2: 0.7, L3: 0.6 },
  maxAttempts: 3,
  minConfidence: 0.6,
  requiredLevel: { core: "L3", supporting: "L2" },
  reviewRound: true,
  maxQuestionsPerSession: 60,
  minQuestionsPerSession: 15,
  capFactor: 2.5,
  expectedFactor: 1.3,
  diagnostic: true,
  hintAfterFailures: 2,
  hintScoreFactor: [1, 0.8, 0.6],
};

export type HintLevel = 0 | 1 | 2;

/** 힌트 도움으로 통과한 칸인지 (통과는 했지만 독립적 숙달로 보지 않음) */
export function isAssisted(ls: LevelState): boolean {
  return ls.status === "passed" && (ls.assisted?.length ?? 0) > 0;
}

export type Importance = "core" | "supporting";
export type MasteryObjective = {
  id: string;
  importance: Importance;
  rubric: Record<RubricLevel, Checkpoint[]>;
};

const SCORE: Record<CheckpointStatus, number> = { met: 1, partial: 0.5, missed: 0 };
const RANK: Record<CheckpointStatus, number> = { missed: 0, partial: 1, met: 2 };

export function emptyLevelState(): LevelState {
  return { status: "untested", attempts: 0, best: {}, invalid: [], misconceptions: [], bestCoverage: 0, reviewed: false, assisted: [] };
}

export function initialObjectiveState(): ObjectiveState {
  return { levels: { L1: emptyLevelState(), L2: emptyLevelState(), L3: emptyLevelState() } };
}

/** 이 학습목표가 통과해야 하는 수준들 (core → L1~L3, supporting → L1~L2) */
export function requiredLevels(importance: Importance, policy: MasteryPolicy = DEFAULT_MASTERY_POLICY): RubricLevel[] {
  const top = RUBRIC_LEVELS.indexOf(policy.requiredLevel[importance]);
  return RUBRIC_LEVELS.slice(0, top + 1);
}

// ── 근거 인용 검사 ────────────────────────────────────────────────────────────

const squash = (s: string) => s.replace(/[\s"'“”‘’`.,!?;:()[\]{}<>~·…\-]/g, "").toLowerCase();

function bigrams(s: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2));
  return out;
}

/**
 * 평가가 인용한 근거가 실제 답변에 있는지. 공백·문장부호 차이는 무시하고,
 * 그대로 들어 있지 않으면 두 글자 조각의 75% 이상이 답변에 있어야 인정한다 (사소한 어미 변형 허용).
 */
export function evidenceInAnswer(evidence: string | undefined, answer: string): boolean {
  const e = squash(evidence ?? "");
  const a = squash(answer);
  if (e.length < 2 || a.length === 0) return false;
  if (a.includes(e)) return true;
  const grams = bigrams(e);
  const pool = new Set(bigrams(a));
  const hit = grams.filter((g) => pool.has(g)).length;
  return hit / grams.length >= 0.75;
}

/** 근거를 답변에서 찾을 수 없는 met은 partial로 낮춘다 (평가 환각 억제). 낮춘 체크포인트 ID도 돌려준다 */
export function demoteUnsupported(results: CheckpointResult[], answer: string): { results: CheckpointResult[]; demoted: string[] } {
  const demoted: string[] = [];
  const out = results.map((r) => {
    if (r.status === "met" && !evidenceInAnswer(r.evidence, answer)) {
      demoted.push(r.id);
      return { ...r, status: "partial" as const };
    }
    return r;
  });
  return { results: out, demoted };
}

// ── 커버리지와 판정 ───────────────────────────────────────────────────────────

export type Judgement = { coverage: number; criticalMissed: string[]; scored: number; passed: boolean };

/** 체크포인트 목록과 상태로 커버리지·통과를 계산 (invalid 제외, 상태가 없는 체크포인트는 missed) */
export function judge(
  checkpoints: Checkpoint[],
  statusOf: (id: string) => CheckpointStatus | undefined,
  theta: number,
  opts: { invalid?: string[]; openMisconceptions?: number } = {}
): Judgement {
  const invalid = new Set(opts.invalid ?? []);
  const scoredCps = checkpoints.filter((c) => !invalid.has(c.id));
  let num = 0;
  let den = 0;
  const criticalMissed: string[] = [];
  for (const c of scoredCps) {
    const w = c.critical ? 2 : 1;
    const st = statusOf(c.id) ?? "missed";
    num += w * SCORE[st];
    den += w;
    if (c.critical && st === "missed") criticalMissed.push(c.id);
  }
  const coverage = den === 0 ? 0 : Math.round((num / den) * 1000) / 1000;
  const passed = den > 0 && coverage >= theta && criticalMissed.length === 0 && (opts.openMisconceptions ?? 0) === 0;
  return { coverage, criticalMissed, scored: scoredCps.length, passed };
}

export type AnswerMode = "confirm" | "remediate" | "sweep" | "review" | "synthesis" | "diagnostic";
export type AnswerOutcome = "passed" | "failed" | "gap" | "inconclusive" | "skipped";

/**
 * 한 칸(학습목표, 수준)에 대한 답변 평가를 반영한다.
 * mode는 이 답변이 응답한 질문의 종류 (confirm이면 판정 보류 없이 반드시 판정).
 */
/** 부분 충족·충족 근거(학습자 본인의 말)를 체크포인트별로 쌓는다 (최근 3개, 중복 제외) */
export function mergeEvidence(prev: Record<string, string[]> | undefined, results: CheckpointResult[]): Record<string, string[]> {
  const out: Record<string, string[]> = { ...(prev ?? {}) };
  for (const r of results) {
    const q = r.evidence?.trim();
    if (!q || (r.status !== "met" && r.status !== "partial")) continue;
    const list = (out[r.id] ?? []).filter((x) => x !== q);
    out[r.id] = [...list, q.slice(0, 160)].slice(-3);
  }
  return out;
}

export function applyAnswer(args: {
  state: LevelState;
  level: RubricLevel;
  checkpoints: Checkpoint[];
  evaluation: Evaluation;
  answer: string;
  mode: AnswerMode;
  policy?: MasteryPolicy;
  /** 이 답변이 응답한 질문에 준 힌트 단계 (0 = 힌트 없음) */
  hintLevel?: number;
}): { state: LevelState; outcome: AnswerOutcome; coverage: number; demoted: string[] } {
  const policy = args.policy ?? DEFAULT_MASTERY_POLICY;
  const prev = args.state;
  const hinted = (args.hintLevel ?? 0) > 0;
  // 힌트 도움으로 통과한 칸의 복습: 힌트 없이 다시 충족하면 독립 통과로 인정 (칸은 계속 통과 상태)
  if (isAssisted(prev) && args.mode === "review") {
    const ids = new Set(args.checkpoints.map((c) => c.id));
    const { results, demoted } = demoteUnsupported(args.evaluation.results.filter((r) => ids.has(r.id)), args.answer);
    const metNow = new Set(results.filter((r) => r.status === "met").map((r) => r.id));
    const assisted = hinted ? prev.assisted ?? [] : (prev.assisted ?? []).filter((id) => !metNow.has(id));
    const state: LevelState = { ...prev, assisted, reviewed: true };
    return { state, outcome: assisted.length === 0 ? "passed" : "failed", coverage: prev.bestCoverage, demoted };
  }
  if (prev.status === "passed" || prev.status === "skipped") {
    return { state: prev, outcome: prev.status === "passed" ? "passed" : "skipped", coverage: prev.bestCoverage, demoted: [] };
  }
  const ids = new Set(args.checkpoints.map((c) => c.id));
  const { results, demoted } = demoteUnsupported(
    args.evaluation.results.filter((r) => ids.has(r.id)),
    args.answer
  );

  // 판정 보류: 확신도가 낮으면 상태를 바꾸지 않고 확인 질문 1회 (연속 보류는 최대 1회)
  if (args.evaluation.confidence < policy.minConfidence && args.mode !== "confirm") {
    const st = prev.status === "untested" ? { ...prev, status: "in_progress" as const } : prev;
    return { state: st, outcome: "inconclusive", coverage: prev.bestCoverage, demoted };
  }

  const best = { ...prev.best };
  const invalid = new Set(prev.invalid);
  const assisted = new Set(prev.assisted ?? []);
  // 이번 답에서 어떤 체크포인트든 한 단계라도 올라섰는지 (진전 — 시도 상한에 걸려 끊기지 않게)
  let improved = false;
  for (const r of results) {
    if (r.status === "invalid") {
      invalid.add(r.id);
      continue;
    }
    const cur = best[r.id];
    if (r.status === "met") {
      // 힌트를 받고 처음 충족 → 힌트 도움으로 기록. 힌트 없이 충족 → 도움 기록 해제
      if (!hinted) assisted.delete(r.id);
      else if (cur !== "met") assisted.add(r.id);
    }
    if (!cur || RANK[r.status] > RANK[cur]) {
      if (r.status !== "missed") improved = true;
      best[r.id] = r.status;
    }
  }

  // 오개념: 새로 보고된 것은 추가, 이번 답에서 met이고 새 보고가 없으면 해소. 연결되지 않은 오개념은 "*"
  const reported = new Set<string>();
  for (const m of args.evaluation.misconceptions ?? []) {
    const id = m.checkpointId && ids.has(m.checkpointId) ? m.checkpointId : "*";
    reported.add(id);
  }
  const metNow = new Set(results.filter((r) => r.status === "met").map((r) => r.id));
  const misconceptions = new Set<string>();
  for (const id of prev.misconceptions) {
    const cleared = id === "*" ? !reported.has("*") : metNow.has(id) && !reported.has(id);
    if (!cleared) misconceptions.add(id);
  }
  reported.forEach((id) => misconceptions.add(id));

  const attempts = prev.attempts + 1;
  const j = judge(args.checkpoints, (id) => best[id], policy.theta[args.level], {
    invalid: Array.from(invalid),
    openMisconceptions: misconceptions.size,
  });
  const base: LevelState = {
    ...prev,
    attempts,
    best,
    invalid: Array.from(invalid),
    misconceptions: Array.from(misconceptions),
    bestCoverage: Math.max(prev.bestCoverage, j.coverage),
    assisted: Array.from(assisted).filter((id) => best[id] === "met" && !invalid.has(id)),
    evidence: mergeEvidence(prev.evidence, results),
  };

  if (j.scored === 0) return { state: { ...base, status: "skipped" }, outcome: "skipped", coverage: 0, demoted };
  if (j.passed) return { state: { ...base, status: "passed" }, outcome: "passed", coverage: j.coverage, demoted };
  // gap 칸에 대한 시도(복습, 또는 복습의 확인 질문)는 한 번뿐 — 실패하면 복습 완료로 기록
  if (args.mode === "review" || prev.status === "gap") {
    return { state: { ...base, status: "gap", reviewed: true }, outcome: "gap", coverage: j.coverage, demoted };
  }
  // 시도 상한: 다만 이번 답에서 진전이 있었으면 한 번 더 (체크포인트 단계는 유한하므로 끝없이 이어지지 않음)
  if (attempts >= policy.maxAttempts && !improved) return { state: { ...base, status: "gap" }, outcome: "gap", coverage: j.coverage, demoted };
  return { state: { ...base, status: "in_progress" }, outcome: "failed", coverage: j.coverage, demoted };
}

/**
 * 이미 스스로 통과한 칸을 복습에서 떠올려 보게 한 답의 판정. 물어본 체크포인트만 보며, 칸의 상태는 바꾸지 않는다
 * (한 번 떠올리지 못했다고 통과 기록을 지우지 않는다 — 복습 간격만 다시 좁힌다).
 */
export function judgeRecall(args: { level: RubricLevel; checkpoints: Checkpoint[]; evaluation: Evaluation; answer: string; policy?: MasteryPolicy }): {
  outcome: AnswerOutcome;
  coverage: number;
  demoted: string[];
} {
  const policy = args.policy ?? DEFAULT_MASTERY_POLICY;
  const ids = new Set(args.checkpoints.map((c) => c.id));
  const { results, demoted } = demoteUnsupported(args.evaluation.results.filter((r) => ids.has(r.id)), args.answer);
  const status = new Map(results.filter((r) => r.status !== "invalid").map((r) => [r.id, r.status as CheckpointStatus]));
  const j = judge(args.checkpoints, (id) => status.get(id), policy.theta[args.level], {
    invalid: results.filter((r) => r.status === "invalid").map((r) => r.id),
    openMisconceptions: (args.evaluation.misconceptions ?? []).length,
  });
  return { outcome: j.scored === 0 ? "skipped" : j.passed ? "passed" : "failed", coverage: j.coverage, demoted };
}

/**
 * 통합 질문 답변 반영. 대상 체크포인트는 "학습목표ID:체크포인트ID" 형식이며 기준은 L3 θ.
 * 통합 질문은 한 번만 묻고 결과를 기록한다 (숙달 판정을 막지 않음).
 */
export function applySynthesisAnswer(args: {
  checkpoints: Checkpoint[];
  evaluation: Evaluation;
  answer: string;
  policy?: MasteryPolicy;
}): { state: SynthesisState; demoted: string[] } {
  const policy = args.policy ?? DEFAULT_MASTERY_POLICY;
  const ids = new Set(args.checkpoints.map((c) => c.id));
  const { results, demoted } = demoteUnsupported(
    args.evaluation.results.filter((r) => ids.has(r.id)),
    args.answer
  );
  const invalid = results.filter((r) => r.status === "invalid").map((r) => r.id);
  const status = new Map(results.filter((r) => r.status !== "invalid").map((r) => [r.id, r.status as CheckpointStatus]));
  const j = judge(args.checkpoints, (id) => status.get(id), policy.theta.L3, {
    invalid,
    openMisconceptions: (args.evaluation.misconceptions ?? []).length,
  });
  return { state: { status: "answered", passed: j.passed, coverage: j.coverage }, demoted };
}

/**
 * 진단용 도입 질문 답변 반영 (설계서 3.4). 단원 전체를 넓게 묻는 첫 질문의 답을 모든 학습목표의 L1 기준에 비춘다.
 * 대상 체크포인트는 "학습목표ID:체크포인트ID". 근거를 가지고 드러난 부분(met/partial)만 누적하고,
 * 시도 횟수·오개념은 기록하지 않는다(감점 없음). 반영 결과 L1 기준을 넘은 목표는 L1 통과 → 기초 질문을 건너뛴다.
 * 평가 확신도가 낮으면 아무것도 반영하지 않는다.
 */
export function applyDiagnosticAnswer(args: {
  objectives: MasteryObjective[];
  states: Record<string, ObjectiveState>;
  evaluation: Evaluation;
  answer: string;
  policy?: MasteryPolicy;
}): { states: Record<string, ObjectiveState>; credited: string[]; demoted: string[]; coverage: number } {
  const policy = args.policy ?? DEFAULT_MASTERY_POLICY;
  const { results, demoted } = demoteUnsupported(args.evaluation.results, args.answer);
  const byId = new Map(results.map((r) => [r.id, r]));
  const all: Checkpoint[] = args.objectives.flatMap((o) => o.rubric.L1.map((c) => ({ ...c, id: `${o.id}:${c.id}` })));
  const overall = judge(all, (id) => {
    const s = byId.get(id)?.status;
    return s === "met" || s === "partial" || s === "missed" ? s : undefined;
  }, policy.theta.L1).coverage;
  if (args.evaluation.confidence < policy.minConfidence) return { states: args.states, credited: [], demoted, coverage: overall };

  const states = { ...args.states };
  const credited: string[] = [];
  for (const o of args.objectives) {
    const st = states[o.id] ?? initialObjectiveState();
    const ls = st.levels.L1;
    if (ls.status === "passed" || ls.status === "skipped" || ls.status === "gap") continue;
    const best = { ...ls.best };
    let changed = false;
    for (const c of o.rubric.L1) {
      if (ls.invalid.includes(c.id)) continue;
      const s = byId.get(`${o.id}:${c.id}`)?.status;
      if (s !== "met" && s !== "partial") continue;
      const cur = best[c.id];
      if (!cur || RANK[s] > RANK[cur]) {
        best[c.id] = s;
        changed = true;
      }
    }
    if (!changed) continue;
    const j = judge(o.rubric.L1, (id) => best[id], policy.theta.L1, { invalid: ls.invalid, openMisconceptions: ls.misconceptions.length });
    const next: LevelState = { ...ls, best, bestCoverage: Math.max(ls.bestCoverage, j.coverage), status: j.passed ? "passed" : ls.status };
    if (j.passed) credited.push(o.id);
    states[o.id] = { levels: { ...st.levels, L1: next } };
  }
  return { states, credited, demoted, coverage: overall };
}

// ── 학습목표·토픽 상태 ─────────────────────────────────────────────────────────

/** 하위 수준을 모두 통과해서 이 수준을 물을 수 있는지 (L2는 L1 통과 후, L3는 L2 통과 후) */
export function lowerLevelsPassed(state: ObjectiveState, level: RubricLevel): boolean {
  const idx = RUBRIC_LEVELS.indexOf(level);
  for (let i = 0; i < idx; i++) if (state.levels[RUBRIC_LEVELS[i]].status !== "passed") return false;
  return true;
}

/**
 * 이 수준을 물을 수 있는지 (튜토리얼 진행 규칙, 2026-12-11).
 * L2는 L1 통과 후. L3는 L1 통과 + L2가 통과 또는 gap — L2의 "왜"를 끝내 다 설명하지 못해도
 * 적용(L3)은 시도한다 (gap은 기록·복습 대상으로 남음). L1이 gap이면 토대가 없으므로 더 묻지 않는다.
 */
export function levelOpen(state: ObjectiveState, level: RubricLevel): boolean {
  if (level === "L1") return true;
  if (state.levels.L1.status !== "passed") return false;
  if (level === "L2") return true;
  const l2 = state.levels.L2.status;
  return l2 === "passed" || l2 === "gap";
}

/** 하위 수준 때문에 (복습에서 통과하지 않는 한) 더 진행할 수 없는 수준인지 */
export function isBlocked(state: ObjectiveState, level: RubricLevel): boolean {
  if (level === "L1") return false;
  const l1 = state.levels.L1.status;
  if (l1 === "gap" || l1 === "skipped") return true;
  return level === "L3" && state.levels.L2.status === "skipped";
}

/** 독립적 숙달: 요구 수준을 모두 힌트 없이 통과 */
export function isObjectiveMastered(o: MasteryObjective, state: ObjectiveState, policy = DEFAULT_MASTERY_POLICY): boolean {
  return requiredLevels(o.importance, policy).every((lv) => state.levels[lv].status === "passed" && !isAssisted(state.levels[lv]));
}

export type TopicStatus = "in_progress" | "mastered" | "completed_with_gaps";

/** 숙달되지 않은 칸 (리포트·복습 대상) */
export function listGaps(
  objectives: MasteryObjective[],
  states: Record<string, ObjectiveState>,
  policy = DEFAULT_MASTERY_POLICY
): { objectiveId: string; level: RubricLevel; reason: "gap" | "blocked" | "skipped" | "untested" | "assisted" }[] {
  const out: { objectiveId: string; level: RubricLevel; reason: "gap" | "blocked" | "skipped" | "untested" | "assisted" }[] = [];
  for (const o of objectives) {
    const st = states[o.id] ?? initialObjectiveState();
    for (const lv of requiredLevels(o.importance, policy)) {
      const s = st.levels[lv].status;
      if (s === "passed") {
        if (isAssisted(st.levels[lv])) out.push({ objectiveId: o.id, level: lv, reason: "assisted" });
        continue;
      }
      const reason = s === "gap" ? "gap" : s === "skipped" ? "skipped" : isBlocked(st, lv) ? "blocked" : "untested";
      out.push({ objectiveId: o.id, level: lv, reason });
    }
  }
  return out;
}

// ── 진행 칸과 질문 수 (설계서 3.11) ───────────────────────────────────────────

export type Progress = {
  /** 진행 칸 수 N = 3×core + 2×supporting + (학습목표 2개 이상이면 통합 1) */
  total: number;
  /** 통과한 칸 수 k (통합 질문은 답하면 1칸) */
  passed: number;
  /** 통과한 칸 중 힌트 도움으로 통과한 칸 수 */
  assisted: number;
  gaps: number;
  minQuestions: number;
  expectedQuestions: number;
  maxQuestions: number;
};

export function sessionQuestionCap(total: number, policy = DEFAULT_MASTERY_POLICY): number {
  return Math.min(policy.maxQuestionsPerSession, Math.max(policy.minQuestionsPerSession ?? 0, Math.ceil(total * policy.capFactor)));
}

export function computeProgress(
  objectives: MasteryObjective[],
  states: Record<string, ObjectiveState>,
  synthesis: SynthesisState,
  policy = DEFAULT_MASTERY_POLICY
): Progress {
  let total = 0;
  let passed = 0;
  let assisted = 0;
  let gaps = 0;
  for (const o of objectives) {
    const st = states[o.id] ?? initialObjectiveState();
    for (const lv of requiredLevels(o.importance, policy)) {
      total += 1;
      const s = st.levels[lv].status;
      if (s === "passed") {
        passed += 1;
        if (isAssisted(st.levels[lv])) assisted += 1;
      } else if (s === "gap" || s === "skipped") gaps += 1;
    }
  }
  if (objectives.length >= 2) {
    total += 1;
    if (synthesis.status === "answered") passed += 1;
  }
  return {
    total,
    passed,
    assisted,
    gaps,
    minQuestions: total,
    expectedQuestions: Math.ceil(total * policy.expectedFactor),
    maxQuestions: sessionQuestionCap(total, policy),
  };
}
