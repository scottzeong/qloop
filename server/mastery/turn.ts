/**
 * 숙달 모드 한 턴 처리 (설계서 5장, 2c) — DB·AI는 주입받는다.
 *
 * 첫 질문:  상태 로드 → planner → 질문 생성 → 저장
 * 답변 턴:  대기 중인 질문 평가(AI) → rules로 판정 → 상태 저장 → planner → 다음 질문 생성(AI) 또는 완료/일시중지
 * 평가가 실패하면 진행 상태를 바꾸지 않고 확인 질문으로 대체한다 (설계서 6장).
 */
import { RUBRIC_LEVELS, type Checkpoint, type RubricLevel } from "../../shared/objectives";
import { mergeUnitSources, type UnitSource } from "../../shared/learningUnits";
import { evaluateAnswer, type DimensionScores, type EvalCheckpoint, type JsonInvoke } from "./evaluate";
import { generateQuestion, type LastExchange, type QuestionTypeGuide } from "./generate";
import type { ReferenceQuery } from "./reference";
import { NO_REFERENCE, detectReferences, sourcesOf, type Reference } from "../webNotes";
import type { WebSource } from "../ai/webSearch";
import { failedRecalls, beginReview, finishReview, scheduleFirstReview, type ReviewState } from "./review";
import { planNext, type HistoryItem, type LastOutcome, type Plan, type PlanMode } from "./planner";
import {
  applyAnswer,
  applyDiagnosticAnswer,
  applySynthesisAnswer,
  computeProgress,
  initialObjectiveState,
  isAssisted,
  judgeRecall,
  listGaps,
  type AnswerOutcome,
  type CheckpointResult,
  type MasteryPolicy,
  type Misconception,
  type Progress,
  type TopicStatus,
} from "./rules";
import { reconcileMastery, resetMastery, type UnitMastery, type UnitObjective } from "./store";

/** 이 세션에서 한 숙달 질문 (오래된 것 → 최근) */
export type MasteryQuestionRecord = {
  id: number;
  objectiveId: string | null;
  level: RubricLevel;
  questionType: string;
  mode: PlanMode;
  targetCheckpointIds: string[];
  questionText: string;
  /** 튜터가 질문과 함께 준 힌트 (단계 0 = 힌트 없음) */
  hintLevel?: number;
  hintText?: string | null;
  /** 평가 결과 (아직 답하지 않았으면 null) */
  outcome: AnswerOutcome | null;
};

export type NewQuestion = Omit<MasteryQuestionRecord, "id" | "outcome">;

export type EvaluationRecord = {
  questionId: number;
  objectiveId: string | null;
  level: RubricLevel;
  responseText: string;
  outcome: AnswerOutcome;
  coverage: number | null;
  passed: boolean;
  checkpointResults: CheckpointResult[];
  misconceptions: Misconception[];
  confidence: number | null;
  dimensionScores: DimensionScores;
  shortFeedback: string;
  /** 근거 인용이 없어 met → partial로 낮춘 체크포인트 */
  demoted: string[];
  issues: string[];
  /** 이 답변이 응답한 질문에 튜터가 준 힌트 단계 — 점수에 차등 반영 */
  hintLevel: number;
  /** 튜터 판단: 이 지점에서 막혀 있음 */
  stuck: boolean;
  /** 이 답에서 드러난 사고의 강점 / 연습할 요소 (프로파일용) */
  strengths: string[];
  weaknesses: string[];
};

export type MasteryTurnDeps = {
  /** 이 세션 ID — 진행 중인 복습이 이 세션의 것인지 구분 */
  sessionId?: number;
  /** 이전 세션까지 포함해 이 학습목표에서 했던 최근 질문 (복습에서 같은 질문을 되풀이하지 않도록) */
  loadPastQuestions?(objectiveId: string): Promise<string[]>;
  loadObjectives(): Promise<{ version: number; objectives: UnitObjective[] }>;
  loadMastery(): Promise<UnitMastery | null>;
  saveMastery(m: UnitMastery): Promise<void>;
  loadSourceText(sources: UnitSource[], maxChars: number): Promise<string>;
  /** 지금 다루는 목표와 관련된 인터넷 자료 (Open 세션만) */
  loadReference?(query: ReferenceQuery): Promise<Reference>;
  listSessionQuestions(): Promise<MasteryQuestionRecord[]>;
  saveQuestion(q: NewQuestion): Promise<number>;
  saveEvaluation(e: EvaluationRecord): Promise<void>;
  typeGuide(name: string): Promise<QuestionTypeGuide | null>;
  evaluateInvoke: JsonInvoke;
  generateInvoke: JsonInvoke;
  now(): number;
  /** 숙달 정책 (없으면 기본값) */
  policy?: MasteryPolicy;
};

export type TurnContext = {
  unitTitle: string;
  languageName: string;
  learnerLevelInstruction?: string;
  recentConversation?: string;
  /** 이 요청이 시작된 시각 (재시도 마감 계산) */
  startedAt: number;
};

/** 요청 시작 후 이 시간 안에서만 평가 재시도 / 질문 재시도 (함수 제한 30초) */
export const EVAL_RETRY_BUDGET_MS = 10_000;
export const GENERATE_RETRY_BUDGET_MS = 20_000;
/** 한 번의 AI 호출에 넣는 원문 분량 */
export const TURN_SOURCE_CHARS = 6000;

export type TurnResult = {
  feedback: string;
  outcome: AnswerOutcome | null;
  next:
    | { kind: "question"; question: string; questionId: number; hint: string | null; sources: WebSource[]; plan: Extract<Plan, { action: "ask" }> }
    | { kind: "complete"; topicStatus: Exclude<TopicStatus, "in_progress">; message: string }
    | { kind: "pause"; message: string };
  progress: Progress;
};

const LEVEL_LABEL: Record<RubricLevel, string> = { L1: "기초 이해", L2: "심화 추론", L3: "응용" };

function toHistory(records: MasteryQuestionRecord[]): HistoryItem[] {
  return records.map((r) => ({ objectiveId: r.objectiveId, level: r.level, questionType: r.questionType, mode: r.mode, outcome: r.outcome }));
}

/** 통합·진단 질문의 "학습목표ID:체크포인트ID"를 체크포인트로 풀어낸다 */
function synthesisCheckpoints(objectives: UnitObjective[], targetIds: string[]): Checkpoint[] {
  const out: Checkpoint[] = [];
  for (const q of targetIds) {
    const [oid, cid] = q.split(":");
    const o = objectives.find((x) => x.id === oid);
    if (!o) continue;
    for (const lv of RUBRIC_LEVELS) {
      const c = o.rubric[lv].find((x) => x.id === cid);
      if (c) {
        out.push({ id: q, text: `[${o.title}] ${c.text}`, critical: c.critical });
        break;
      }
    }
  }
  return out;
}

async function sourcesFor(deps: MasteryTurnDeps, objectives: UnitObjective[]): Promise<string> {
  const merged = mergeUnitSources(objectives.flatMap((o) => o.sources));
  if (merged.length === 0) return "";
  return deps.loadSourceText(merged, TURN_SOURCE_CHARS);
}

function involvedObjectives(objectives: UnitObjective[], plan: { objectiveId: string | null; targetCheckpointIds: string[] }): UnitObjective[] {
  if (plan.objectiveId) return objectives.filter((o) => o.id === plan.objectiveId);
  const ids = new Set(plan.targetCheckpointIds.map((t) => t.split(":")[0]));
  return objectives.filter((o) => ids.has(o.id));
}

async function askPlanned(
  deps: MasteryTurnDeps,
  ctx: TurnContext,
  objectives: UnitObjective[],
  plan: Extract<Plan, { action: "ask" }>,
  records: MasteryQuestionRecord[],
  thread: { lastExchange?: LastExchange; established?: string[]; recall?: boolean } = {}
): Promise<{ question: string; questionId: number; hint: string | null; sources: WebSource[] }> {
  const involved = involvedObjectives(objectives, plan);
  const checkpoints =
    plan.objectiveId === null
      ? synthesisCheckpoints(objectives, plan.targetCheckpointIds)
      : (involved[0]?.rubric[plan.level] ?? []).filter((c) => plan.targetCheckpointIds.includes(c.id));
  // 이 학습목표에서 한 질문 전체(수준 무관)를 넘겨 같은 질문을 다른 수준에서 되풀이하지 않게 한다
  const asked = records.filter((r) => r.objectiveId === plan.objectiveId).map((r) => r.questionText);
  const past = plan.mode === "review" && plan.objectiveId && deps.loadPastQuestions ? await deps.loadPastQuestions(plan.objectiveId) : [];
  const previousQuestions = Array.from(new Set([...past, ...asked])).slice(-8);
  const lastRecord = records[records.length - 1];
  const previousObjectiveTitle =
    plan.objectiveId && lastRecord?.objectiveId && lastRecord.objectiveId !== plan.objectiveId
      ? objectives.find((o) => o.id === lastRecord.objectiveId)?.title
      : undefined;
  const [typeGuide, sourceText, reference] = await Promise.all([
    deps.typeGuide(plan.questionType),
    sourcesFor(deps, involved),
    // 진단 질문은 이미 아는 것을 묻는 자리라 인터넷 자료를 쓰지 않는다
    plan.mode === "diagnostic" || !deps.loadReference
      ? NO_REFERENCE
      : deps.loadReference({ unitTitle: ctx.unitTitle, objectives: involved.map((o) => ({ title: o.title, statement: o.statement })) }),
  ]);
  const generated = await generateQuestion(
    deps.generateInvoke,
    {
      unitTitle: ctx.unitTitle,
      // 진단 질문은 단원 전체를 묻는다 → 목표 제목만 넘기고 체크포인트는 넘기지 않는다 (질문이 좁아지지 않도록)
      level: plan.level,
      mode: plan.mode,
      questionType: plan.questionType,
      typeGuide,
      objectives: involved.map((o) => ({ title: o.title, statement: o.statement })),
      tutorNotes: notesOf(involved),
      checkpoints: plan.mode === "diagnostic" ? [] : checkpoints.map((c) => ({ id: c.id, text: c.text })),
      sourceText,
      referenceText: reference.text,
      languageName: ctx.languageName,
      learnerLevelInstruction: ctx.learnerLevelInstruction,
      recentConversation: ctx.recentConversation,
      previousQuestions,
      lastExchange: thread.lastExchange,
      // 지금 묻는 목표는 제외 (연결 대상은 이미 다룬 다른 개념)
      established: thread.established?.filter((e) => !involved.some((o) => e.startsWith(`${o.title} (`))),
      previousObjectiveTitle,
      hintLevel: plan.hintLevel,
      recall: thread.recall,
    },
    { deadline: ctx.startedAt + GENERATE_RETRY_BUDGET_MS, now: deps.now }
  );
  const hint = generated.hint;
  const sources = sourcesOf(reference, [...generated.usedReferences, ...detectReferences(`${hint ?? ""} ${generated.question}`, reference, sourceText)]);
  const questionId = await deps.saveQuestion({
    objectiveId: plan.objectiveId,
    level: plan.level,
    questionType: plan.questionType,
    mode: plan.mode,
    targetCheckpointIds: plan.mode === "diagnostic" ? plan.targetCheckpointIds : generated.targetCheckpointIds,
    questionText: generated.question,
    // 실제로 힌트를 준 경우에만 단계 기록 (생성에 실패해 기본 질문을 썼으면 힌트 없음)
    hintLevel: hint ? plan.hintLevel : 0,
    hintText: hint,
  });
  return { question: hint ? formatHinted(hint, generated.question) : generated.question, questionId, hint, sources };
}

/** 학습자가 이미 통과한 수준이 있는 학습목표: "제목 (기초 이해·심화 추론)" */
export function establishedConcepts(objectives: UnitObjective[], mastery: UnitMastery): string[] {
  const out: string[] = [];
  for (const o of objectives) {
    const st = mastery.states[o.id] ?? initialObjectiveState();
    const passed = RUBRIC_LEVELS.filter((lv) => st.levels[lv].status === "passed");
    if (passed.length > 0) out.push(`${o.title} (${passed.map((lv) => LEVEL_LABEL[lv]).join("·")})`);
  }
  return out;
}

/** 관련 학습목표들의 튜터 노트를 합친다 (없으면 undefined) */
function notesOf(objs: UnitObjective[]): { misconceptions: string[]; connections: string[] } | undefined {
  const misconceptions = objs.flatMap((o) => o.notes?.misconceptions ?? []);
  const connections = objs.flatMap((o) => o.notes?.connections ?? []);
  return misconceptions.length || connections.length ? { misconceptions, connections } : undefined;
}

/** 튜터의 힌트를 질문 앞에 인용 블록으로 */
export function formatHinted(hint: string, question: string): string {
  return `> 💡 **힌트** — ${hint}\n\n${question}`;
}

/** 이 칸의 체크포인트에 대해 앞선 답에서 이미 보인 근거 (아직 충족되지 않은 것만) */
function priorEvidenceOf(mastery: UnitMastery, objectiveId: string | null, level: RubricLevel, ids: string[]) {
  if (!objectiveId) return undefined;
  const ls = mastery.states[objectiveId]?.levels[level];
  if (!ls?.evidence) return undefined;
  const list = ids.filter((id) => ls.best[id] !== "met" && ls.evidence![id]?.length).map((id) => ({ id, quotes: ls.evidence![id] }));
  return list.length ? list : undefined;
}

export function completionMessage(topicStatus: "mastered" | "completed_with_gaps", objectives: UnitObjective[], mastery: UnitMastery): string {
  if (topicStatus === "mastered") {
    return "이 단원의 학습 기준을 모두 통과했어요. 핵심 목표는 응용까지, 보조 목표는 심화 추론까지 스스로 설명해 냈습니다.";
  }
  const all = listGaps(objectives, mastery.states);
  const linesFor = (items: typeof all) => {
    const byObjective = new Map<string, RubricLevel[]>();
    for (const g of items) byObjective.set(g.objectiveId, [...(byObjective.get(g.objectiveId) ?? []), g.level]);
    return objectives
      .filter((o) => byObjective.has(o.id))
      .map((o) => `- ${o.title}: ${byObjective.get(o.id)!.map((lv) => LEVEL_LABEL[lv]).join(", ")}`);
  };
  const gapLines = linesFor(all.filter((g) => g.reason !== "assisted"));
  const helpedLines = linesFor(all.filter((g) => g.reason === "assisted"));
  // 문단 사이에 빈 줄: 마크다운에서 목록 다음 줄이 목록 항목에 이어 붙지 않도록
  const parts = ["이 단원 학습을 마쳤어요."];
  if (gapLines.length) parts.push(`**아직 기준에 못 미친 부분**\n${gapLines.join("\n")}`);
  if (helpedLines.length) parts.push(`**힌트의 도움을 받아 통과한 부분** — 혼자 힘으로 설명할 수 있는지 다시 확인해 볼 만해요.\n${helpedLines.join("\n")}`);
  parts.push("이 부분들은 복습할 때 다시 다뤄요.");
  return parts.join("\n\n");
}

/** 복습을 마쳤을 때의 안내: 아직 다듬을 부분과 다음 복습 날짜 */
export function reviewCompleteMessage(
  r: { ok: boolean; nextInDays: number | null },
  topicStatus: "mastered" | "completed_with_gaps",
  objectives: UnitObjective[],
  mastery: UnitMastery,
  forgotten: { objectiveId: string; level: RubricLevel }[]
): string {
  const next =
    r.nextInDays === null
      ? "이 단원의 복습을 모두 마쳤어요."
      : `다음 복습은 ${r.nextInDays === 1 ? "내일" : `${r.nextInDays}일 뒤에`} 학습 현황에서 알려 드릴게요.`;
  if (r.ok) return `복습을 마쳤어요. 이번에 다룬 내용을 모두 혼자 힘으로 설명해 냈습니다.\n\n${next}`;
  const parts = ["이번 복습을 마쳤어요."];
  if (topicStatus !== "mastered") {
    // 완료 안내에서 앞뒤 문장을 뺀 목록만
    parts.push(...completionMessage(topicStatus, objectives, mastery).split("\n\n").slice(1, -1));
  }
  if (forgotten.length) {
    const lines = forgotten.map((c) => `- ${objectives.find((o) => o.id === c.objectiveId)?.title ?? ""}: ${LEVEL_LABEL[c.level]}`);
    parts.push(`**이번에 떠올리기 어려웠던 부분** — 통과 기록은 그대로 남아 있어요.\n${lines.join("\n")}`);
  }
  parts.push(next);
  return parts.join("\n\n");
}

function pauseMessage(progress: Progress): string {
  return `이번 세션의 질문 수 상한(${progress.maxQuestions}개)에 도달해서 여기서 잠시 멈출게요. 지금까지 ${progress.passed}/${progress.total}칸을 통과했어요. 같은 주제로 다시 시작하면 이어서 학습할 수 있어요.`;
}

async function loadState(deps: MasteryTurnDeps) {
  const { version, objectives } = await deps.loadObjectives();
  if (objectives.length === 0) throw new Error("이 학습 단위의 학습목표가 없습니다.");
  const mastery = reconcileMastery(await deps.loadMastery(), version, objectives.map((o) => o.id));
  return { objectives, mastery };
}

/** 다음 행동을 계획하고 질문을 만들거나 완료/일시중지 처리. 상태를 저장한다 */
async function proceed(
  deps: MasteryTurnDeps,
  ctx: TurnContext,
  objectives: UnitObjective[],
  mastery: UnitMastery,
  records: MasteryQuestionRecord[],
  lastOutcome: LastOutcome,
  lastExchange?: LastExchange
): Promise<Omit<TurnResult, "feedback" | "outcome">> {
  const history = toHistory(records);
  // 진행 중인 복습은 그것을 시작한 세션에서만 이어진다
  const reviewing: ReviewState | null = mastery.review?.active && mastery.review.active.sessionId === deps.sessionId ? mastery.review : null;
  const plan = planNext({
    objectives,
    states: mastery.states,
    synthesis: mastery.synthesis,
    history,
    reviewCells: reviewing?.active?.cells,
    lastOutcome,
    questionsAsked: records.length,
    policy: deps.policy,
  });
  if (plan.action === "complete") {
    const finished = reviewing ? finishReview(reviewing, objectives, mastery.states, history, deps.now(), deps.policy) : null;
    const next: UnitMastery = {
      ...mastery,
      review: finished?.review ?? mastery.review ?? scheduleFirstReview(deps.now()),
      topicStatus: plan.topicStatus,
      masteredAt: plan.topicStatus === "mastered" ? mastery.masteredAt ?? new Date(deps.now()) : mastery.masteredAt,
    };
    await deps.saveMastery(next);
    return {
      next: {
        kind: "complete",
        topicStatus: plan.topicStatus,
        message: finished
          ? reviewCompleteMessage(finished, plan.topicStatus, objectives, next, failedRecalls(reviewing?.active?.cells ?? [], next.states, history))
          : completionMessage(plan.topicStatus, objectives, next),
      },
      progress: computeProgress(objectives, next.states, next.synthesis),
    };
  }
  await deps.saveMastery(mastery);
  const progress = computeProgress(objectives, mastery.states, mastery.synthesis);
  if (plan.action === "pause") return { next: { kind: "pause", message: pauseMessage(progress) }, progress };
  const cell = plan.mode === "review" && plan.objectiveId ? mastery.states[plan.objectiveId]?.levels[plan.level] : undefined;
  const recall = !!reviewing && cell?.status === "passed" && !isAssisted(cell);
  const asked = await askPlanned(deps, ctx, objectives, plan, records, { lastExchange, established: establishedConcepts(objectives, mastery), recall });
  return { next: { kind: "question", ...asked, plan }, progress };
}

/**
 * 세션의 첫 질문. 이미 끝난 단원(숙달·소진)을 다시 열면 통과 기록을 지우지 않고 복습으로 시작한다.
 * "처음부터 다시"는 이 함수를 부르기 전에 상태를 초기화한다(restartUnit). 복습할 것이 전혀 없는 단원만 여기서 초기화한다.
 */
export async function startMasteryTurn(deps: MasteryTurnDeps, ctx: TurnContext): Promise<TurnResult> {
  const loaded = await loadState(deps);
  let mastery: UnitMastery = loaded.mastery;
  let intro = "";
  if (mastery.topicStatus !== "in_progress") {
    const begun = beginReview(mastery, loaded.objectives, deps.now(), deps.sessionId, deps.policy);
    mastery = begun ? { ...mastery, review: begun.review } : resetMastery(mastery);
    if (begun) {
      intro =
        begun.kind === "weak"
          ? "복습을 시작할게요. 지난번에 더 다듬기로 한 부분부터 다시 이야기해 봐요."
          : "복습을 시작할게요. 지난번에 스스로 설명해 낸 내용을 기억에서 다시 꺼내 보는 시간이에요.";
    }
  }
  const records = await deps.listSessionQuestions();
  return { feedback: intro, outcome: null, ...(await proceed(deps, ctx, loaded.objectives, mastery, records, null)) };
}

/** 학습자 답변 한 턴 */
export async function answerMasteryTurn(deps: MasteryTurnDeps, ctx: TurnContext, answer: string): Promise<TurnResult> {
  const { objectives, mastery } = await loadState(deps);
  const records = await deps.listSessionQuestions();
  const pending = [...records].reverse().find((r) => r.outcome === null) ?? null;
  if (!pending) {
    // 대기 중인 질문이 없음(이미 평가됨) → 평가 없이 다음 질문
    return { feedback: "", outcome: null, ...(await proceed(deps, ctx, objectives, mastery, records, null)) };
  }

  const involved = involvedObjectives(objectives, pending);
  const isDiagnostic = pending.mode === "diagnostic";
  const isMulti = pending.objectiveId === null; // 통합 또는 진단
  const isSynthesis = isMulti && !isDiagnostic;
  const target = new Set(pending.targetCheckpointIds);
  const cellState = !isMulti ? (mastery.states[pending.objectiveId!] ?? initialObjectiveState()).levels[pending.level] : null;
  const checkpoints: Checkpoint[] = isMulti
    ? synthesisCheckpoints(objectives, pending.targetCheckpointIds)
    : (involved[0]?.rubric[pending.level] ?? []).filter((c) => !cellState!.invalid.includes(c.id));
  const evalCheckpoints: EvalCheckpoint[] = checkpoints.map((c) => ({ ...c, target: isMulti || target.has(c.id) }));

  const evaluated = await evaluateAnswer(
    deps.evaluateInvoke,
    {
      question: pending.questionText,
      answer,
      level: pending.level,
      checkpoints: evalCheckpoints,
      objectiveTitles: involved.map((o) => o.title),
      sourceText: await sourcesFor(deps, involved),
      languageName: ctx.languageName,
      recentConversation: ctx.recentConversation,
      diagnostic: isDiagnostic,
      hint: pending.hintText ?? undefined,
      knownMisconceptions: isDiagnostic ? undefined : notesOf(involved)?.misconceptions,
      priorEvidence: isDiagnostic || isSynthesis ? undefined : priorEvidenceOf(mastery, pending.objectiveId, pending.level, checkpoints.map((c) => c.id)),
    },
    { deadline: ctx.startedAt + EVAL_RETRY_BUDGET_MS, now: deps.now }
  );

  let outcome: AnswerOutcome;
  let coverage: number | null = null;
  let demoted: string[] = [];
  const next = { ...mastery, states: { ...mastery.states } };
  if (!evaluated.output) {
    outcome = "inconclusive"; // 평가 실패 → 상태 유지, 확인 질문 (진단 질문이면 그냥 본 질문으로)
  } else if (isDiagnostic) {
    // 감점 없음: 드러난 부분만 L1에 반영, 시도 횟수는 쓰지 않는다
    const r = applyDiagnosticAnswer({ objectives, states: next.states, evaluation: evaluated.output.evaluation, answer, policy: deps.policy });
    next.states = r.states;
    outcome = r.credited.length > 0 ? "passed" : "skipped";
    coverage = r.coverage;
    demoted = r.demoted;
  } else if (isSynthesis) {
    const r = applySynthesisAnswer({ checkpoints, evaluation: evaluated.output.evaluation, answer, policy: deps.policy });
    next.synthesis = r.state;
    outcome = r.state.passed ? "passed" : "failed";
    coverage = r.state.coverage ?? null;
    demoted = r.demoted;
  } else {
    const st = next.states[pending.objectiveId!] ?? initialObjectiveState();
    const ls = st.levels[pending.level];
    if (pending.mode === "review" && ls.status === "passed" && !isAssisted(ls)) {
      const recall = judgeRecall({ level: pending.level, checkpoints: checkpoints.filter((c) => target.has(c.id)), evaluation: evaluated.output.evaluation, answer, policy: deps.policy });
      outcome = recall.outcome;
      coverage = recall.coverage;
      demoted = recall.demoted;
    } else {
      const r = applyAnswer({
        state: ls,
        level: pending.level,
        checkpoints,
        evaluation: evaluated.output.evaluation,
        answer,
        mode: pending.mode,
        policy: deps.policy,
        hintLevel: pending.hintLevel ?? 0,
      });
      next.states[pending.objectiveId!] = { levels: { ...st.levels, [pending.level]: r.state } };
      outcome = r.outcome;
      coverage = r.coverage;
      demoted = r.demoted;
    }
  }

  await deps.saveEvaluation({
    questionId: pending.id,
    objectiveId: pending.objectiveId,
    level: pending.level,
    responseText: answer,
    outcome,
    coverage,
    passed: outcome === "passed",
    checkpointResults: evaluated.output?.evaluation.results ?? [],
    misconceptions: evaluated.output?.evaluation.misconceptions ?? [],
    confidence: evaluated.output?.evaluation.confidence ?? null,
    dimensionScores: evaluated.output?.dimensionScores ?? {},
    shortFeedback: evaluated.output?.shortFeedback ?? "",
    demoted,
    issues: evaluated.issues,
    hintLevel: pending.hintLevel ?? 0,
    stuck: evaluated.output?.stuck ?? false,
    strengths: evaluated.output?.strengths ?? [],
    weaknesses: evaluated.output?.weaknesses ?? [],
  });

  // 평가된 질문에 결과를 반영한 이력으로 다음 계획 (통합 질문의 실패는 재질문하지 않음)
  const updatedRecords = records.map((r) => (r.id === pending.id ? { ...r, outcome } : r));
  const lastOutcome: LastOutcome = { objectiveId: pending.objectiveId, level: pending.level, result: outcome, stuck: evaluated.output?.stuck ?? false };
  const results = evaluated.output?.evaluation.results ?? [];
  const cpText = new Map(checkpoints.map((c) => [c.id, c.text]));
  const lastExchange: LastExchange = {
    question: pending.questionText,
    answer,
    missed: results
      .filter((x) => (x.status === "missed" || x.status === "partial") && (isMulti || target.has(x.id)))
      .map((x) => cpText.get(x.id))
      .filter((t): t is string => !!t),
    misconceptions: (evaluated.output?.evaluation.misconceptions ?? []).map((m) => m.text).filter((t): t is string => !!t),
  };
  const rest = await proceed(deps, ctx, objectives, next, updatedRecords, lastOutcome, lastExchange);
  return { feedback: evaluated.output?.shortFeedback ?? "", outcome, ...rest };
}
