/**
 * 질문 생성 (설계서 3.5) — planner가 정한 {학습목표, 수준, 유형, 대상 체크포인트}로 질문 문장만 만든다.
 * 체크포인트는 숨김(질문에 드러내거나 힌트를 주지 않음). 출력 검증에 실패하면 시간이 남을 때 1회 재시도하고,
 * 그래도 실패하면 수준별 기본 문장으로 대체한다(학습이 멈추지 않도록).
 */
import type { RubricLevel } from "../../shared/objectives";
import type { JsonInvoke } from "./evaluate";
import type { PlanMode } from "./planner";

export type QuestionTypeGuide = { name: string; displayName?: string | null; purpose?: string | null; promptInstruction?: string | null };

/** 유형 설명 기본값 (DB의 questionTypes에 purpose/promptInstruction이 있으면 그것을 우선) */
export const DEFAULT_TYPE_GUIDES: Record<string, string> = {
  definition: "Ask the learner to define or explain a key term in their own words — name the specific term.",
  clarification: "Ask the learner to clarify a specific idea: what it means, how it works, or how it differs from a similar idea.",
  justification: "Ask the learner to give a reason or evidence for a specific claim.",
  assumption: "Ask the learner to identify the assumption behind a specific idea or claim.",
  consistency: "Ask the learner whether two specific ideas fit together, and why.",
  perspective: "Ask the learner to look at a specific idea from another viewpoint (another actor, another side).",
  value: "Ask the learner why a specific concept matters in this context.",
  application: "Give a concrete new situation and ask the learner to apply the principle to it.",
  implication: "Ask the learner what follows from a specific idea or change — predict a consequence.",
  counterexample: "Ask the learner for a case where a specific claim would not hold, and why.",
  synthesis: "Ask the learner to connect two or more specific ideas and explain how they relate.",
  reflection: "Ask the learner to examine how a specific idea changes or limits their own understanding or a decision.",
  prior_knowledge:
    "Ask ONE broad, open question about what the learner already knows, thinks or has experienced about the unit's topic as a whole (e.g. what the topic means to them, where they have seen it in daily life). Name the topic, but do not narrow it to one term or detail.",
};

const LEVEL_INTENT: Record<RubricLevel, string> = {
  L1: "L1 basic understanding: the learner explains or defines the idea in their own words.",
  L2: "L2 deeper reasoning: the learner gives reasons/evidence, explains relationships or compares.",
  L3: "L3 application: the learner applies the principle to a NEW situation, predicts, or combines ideas. You MAY invent a new situation; the principle must come from the source.",
};

const MODE_GUIDE: Record<PlanMode, string> = {
  sweep: "This is the first question on this point.",
  remediate: "The learner has not yet shown these checkpoints. Ask about the same point from a DIFFERENT angle (a simpler framing is fine) — but give no hints and do not reveal the answer.",
  confirm: "The learner's previous answer on this point was unclear. Ask them to clarify or elaborate on the same point from a slightly different angle.",
  review: "The learner struggled with this point earlier. Revisit it from a fresh angle.",
  synthesis: "Ask ONE question that makes the learner connect the ideas of ALL the listed objectives.",
  diagnostic:
    "This is the OPENING question of the unit. Find out what the learner already knows about the topic as a whole. It must be easy to start answering even with everyday knowledge; any answer is welcome (it is not graded as right/wrong).",
};

export type QuestionContext = {
  unitTitle: string;
  level: RubricLevel;
  mode: PlanMode;
  questionType: string;
  typeGuide?: QuestionTypeGuide | null;
  objectives: { title: string; statement: string }[];
  /** 대상 체크포인트 (숨김) */
  checkpoints: { id: string; text: string }[];
  sourceText: string;
  languageName: string;
  /** 학습자 수준 문체 지침 (student/college/general) */
  learnerLevelInstruction?: string;
  recentConversation?: string;
  /** 이 칸에서 이미 한 질문 (반복 방지) */
  previousQuestions?: string[];
};

export function buildQuestionPrompt(ctx: QuestionContext, feedback?: string[]): { system: string; user: string } {
  const guide =
    [ctx.typeGuide?.purpose, ctx.typeGuide?.promptInstruction].filter((s) => s && s.trim()).join(" ") ||
    DEFAULT_TYPE_GUIDES[ctx.questionType] ||
    "";
  const retry = feedback?.length
    ? `\n\nYour previous output was rejected for these reasons. Fix ALL of them:\n${feedback.map((f) => `- ${f}`).join("\n")}`
    : "";
  const system = `You are a Socratic tutor in a mastery-learning system. Write exactly ONE question for the learner.
Level: ${LEVEL_INTENT[ctx.level]}
Situation: ${MODE_GUIDE[ctx.mode]}
Question type "${ctx.questionType}": ${guide}
${ctx.mode === "diagnostic" ? "The learner may answer from everyday knowledge; they will later be asked about the specific objectives." : "The question must give the learner a fair chance to demonstrate the HIDDEN CHECKPOINTS below."}
Rules:
- Do NOT reveal the checkpoints, the expected answer, or hints.
- Do NOT ask the learner to read or refer to any document, book or material ("according to the text", "자료에 따르면" ...).
${ctx.mode === "diagnostic" ? "- Keep it broad and inviting: name the unit's topic, but do not ask about one specific term, definition or detail." : "- Be concrete: mention the specific concept, term or situation. No vague, generic questions."}
- One question only, at most 3 short sentences. Write it in ${ctx.languageName}.
- Base facts on the SOURCE TEXT.
- Do not repeat a question that was already asked.${ctx.learnerLevelInstruction ?? ""}
Return ONLY raw JSON: {"question":string,"targetCheckpointIds":[string]}${retry}`;
  const objs = ctx.objectives.map((o, i) => `${i + 1}. ${o.title} — ${o.statement}`).join("\n");
  const cps = ctx.checkpoints.map((c) => `- ${c.id}: ${c.text}`).join("\n");
  const prev = ctx.previousQuestions?.length ? `\nALREADY ASKED ON THIS POINT (do not repeat):\n${ctx.previousQuestions.map((q) => `- ${q}`).join("\n")}\n` : "";
  const user = `Learning unit: "${ctx.unitTitle}"
Learning objective(s):
${objs}

HIDDEN CHECKPOINTS (the question targets these; never show them):
${cps}

SOURCE TEXT:
${ctx.sourceText}
${ctx.recentConversation ? `\nRECENT CONVERSATION:\n${ctx.recentConversation}\n` : ""}${prev}`;
  return { system, user };
}

const DOC_REFERENCE = /(문서|자료|본문|교재|텍스트|지문)\s*(에서|에 따르면|를 보면|을 보면|에 나온|에 제시된|에 나와|에서는)|according to the (document|text|material)|in the (document|text|passage)/i;

/** AI 출력 검증. 대상 체크포인트가 비거나 잘못되면 계획의 대상을 그대로 쓴다(계획이 기준) */
export function parseGeneratedQuestion(
  raw: unknown,
  planTargets: string[]
): { ok: boolean; question: string; targetCheckpointIds: string[]; issues: string[] } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const issues: string[] = [];
  let question = typeof r.question === "string" ? r.question.trim() : "";
  question = question.replace(/^["'“”]+|["'“”]+$/g, "").trim();
  if (question.length < 5) issues.push("question is empty or too short");
  if (question.length > 700) issues.push("question is too long (max 3 short sentences)");
  if (DOC_REFERENCE.test(question)) issues.push("the question refers to the document/text — ask about the concept itself");
  if ((question.match(/[?？]/g) ?? []).length > 2) issues.push("ask only ONE question");
  const allowed = new Set(planTargets);
  const ids = Array.isArray(r.targetCheckpointIds)
    ? (r.targetCheckpointIds as unknown[]).map((x) => String(x).trim()).filter((x) => allowed.has(x))
    : [];
  return { ok: issues.length === 0, question, targetCheckpointIds: ids.length > 0 ? Array.from(new Set(ids)) : planTargets, issues };
}

/** 생성에 실패했을 때 쓰는 수준별 기본 질문 */
export function fallbackQuestion(ctx: Pick<QuestionContext, "level" | "mode" | "objectives" | "languageName"> & { unitTitle?: string }): string {
  const ko = ctx.languageName === "Korean";
  const titles = ctx.objectives.map((o) => `"${o.title}"`);
  if (ctx.mode === "diagnostic") {
    const topic = ctx.unitTitle ? `"${ctx.unitTitle}"` : titles[0] ?? "";
    return ko
      ? `본격적으로 시작하기 전에, ${topic}에 대해 이미 알고 있거나 떠오르는 것, 일상에서 보거나 겪은 예가 있다면 자유롭게 이야기해 주세요.`
      : `Before we begin, tell me freely what you already know or think about ${topic}, or any example you have seen in daily life.`;
  }
  if (ctx.mode === "synthesis") {
    return ko
      ? `${titles.join(", ")}이(가) 서로 어떻게 연결되는지 하나의 예를 들어 설명해 주세요.`
      : `Explain with one example how ${titles.join(", ")} are connected.`;
  }
  const t = titles[0] ?? "";
  if (ctx.level === "L1") return ko ? `${t}에 대해 자신의 말로 설명해 주세요.` : `Explain ${t} in your own words.`;
  if (ctx.level === "L2") return ko ? `${t}이(가) 왜 그런지, 이유나 근거를 들어 설명해 주세요.` : `Explain why ${t} holds, giving a reason or evidence.`;
  return ko
    ? `${t}의 원리를 새로운 상황에 적용한다면 어떤 결과가 나올지 예를 들어 설명해 주세요.`
    : `Apply the principle of ${t} to a new situation of your choice and explain what would happen.`;
}

export async function generateQuestion(
  invoke: JsonInvoke,
  ctx: QuestionContext,
  opts: { deadline?: number; now?: () => number } = {}
): Promise<{ question: string; targetCheckpointIds: string[]; source: "ai" | "fallback"; issues: string[]; calls: number }> {
  const now = opts.now ?? Date.now;
  const planTargets = ctx.checkpoints.map((c) => c.id);
  let feedback: string[] | undefined;
  let calls = 0;
  const allIssues: string[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0 && opts.deadline !== undefined && now() >= opts.deadline) break;
    const { system, user } = buildQuestionPrompt(ctx, feedback);
    calls++;
    try {
      const parsed = parseGeneratedQuestion(await invoke(system, user), planTargets);
      if (parsed.ok) return { question: parsed.question, targetCheckpointIds: parsed.targetCheckpointIds, source: "ai", issues: allIssues, calls };
      feedback = parsed.issues;
      allIssues.push(...parsed.issues);
    } catch (e) {
      allIssues.push(`질문 생성 호출 실패: ${e instanceof Error ? e.message : String(e)}`);
      feedback = undefined;
    }
  }
  return { question: fallbackQuestion(ctx), targetCheckpointIds: planTargets, source: "fallback", issues: allIssues, calls };
}
