/** 채점 점검: 사람이 AI의 판정을 보지 않고 내린 판정과 AI 판정을 기준(체크포인트) 단위로 비교한다 */
import type { RubricLevel } from "./objectives";

export const JUDGMENTS = ["met", "partial", "missed", "invalid"] as const;
export type Judgment = (typeof JUDGMENTS)[number];

export const JUDGMENT_LABELS: Record<Judgment, string> = {
  met: "충족",
  partial: "일부 충족",
  missed: "드러나지 않음",
  invalid: "기준이 잘못됨",
};

/** 정확도를 믿고 볼 수 있는 최소 답변 수 */
export const REVIEW_TARGET = 30;

export type ReviewSnapshot = {
  question: string;
  hint: string | null;
  answer: string;
  level: RubricLevel;
  unitTitle: string | null;
  objectiveTitle: string;
  checkpoints: Array<{ id: string; text: string; critical: boolean }>;
  /** AI의 최종 판정 (근거 인용이 없어 낮춘 것까지 반영) */
  ai: Record<string, Judgment>;
};

export type GradedPair = { level: RubricLevel; ai: Judgment; human: Judgment };

const RANK = { missed: 0, partial: 1, met: 2 } as const;

/** same 일치 / lenient AI가 후함 / strict AI가 박함 / rubric 기준 자체의 문제에 대한 의견이 갈림 */
export type Verdict = "same" | "lenient" | "strict" | "rubric";

export function compareJudgment(ai: Judgment, human: Judgment): Verdict {
  if (ai === human) return "same";
  if (ai === "invalid" || human === "invalid") return "rubric";
  return RANK[ai] > RANK[human] ? "lenient" : "strict";
}

export type ReviewStats = { total: number; same: number; lenient: number; strict: number; rubric: number; agreement: number | null };

export function reviewStats(pairs: GradedPair[]): ReviewStats {
  const s = { total: pairs.length, same: 0, lenient: 0, strict: 0, rubric: 0 };
  for (const p of pairs) s[compareJudgment(p.ai, p.human)]++;
  return { ...s, agreement: s.total === 0 ? null : Math.round((s.same / s.total) * 100) };
}

export function pairsOf(review: { snapshot: ReviewSnapshot; judgments: Record<string, Judgment> }): GradedPair[] {
  return review.snapshot.checkpoints.flatMap((c) => {
    const ai = review.snapshot.ai[c.id];
    const human = review.judgments[c.id];
    return ai && human ? [{ level: review.snapshot.level, ai, human }] : [];
  });
}

/** AI가 낸 결과에 근거 부족으로 낮춘 판정을 반영한다. 질문이 묻지 않은 기준은 비교하지 않는다 */
export function finalAiJudgments(
  stored: { results?: Array<{ id: string; status: string }>; demoted?: string[] } | null,
  targetIds: string[]
): Record<string, Judgment> {
  const out: Record<string, Judgment> = {};
  for (const r of stored?.results ?? []) {
    if (!targetIds.includes(r.id) || !(JUDGMENTS as readonly string[]).includes(r.status)) continue;
    out[r.id] = r.status === "met" && stored?.demoted?.includes(r.id) ? "partial" : (r.status as Judgment);
  }
  return out;
}
