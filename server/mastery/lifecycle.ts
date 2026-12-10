/**
 * 세션 이어가기 규칙 (설계서 3.11.3, 2d) — 순수 함수.
 * 숙달 상태는 세션이 아니라 학습 단위에 저장되므로, 같은 세션을 다시 열지 새 세션으로 이어갈지만 정하면 된다.
 */
export type SessionSnapshot = {
  status: string;
  masteryMode: number | null | undefined;
  totalQuestions: number | null | undefined;
  /** 숙달 세션에 답하지 않은 질문이 남아 있는지 */
  hasPendingQuestion: boolean;
};

/**
 * 같은 세션을 그대로 이어갈 수 있는지.
 * - 끝난 세션은 이어가지 않는다
 * - 숙달 세션: 첫 질문 전(준비 중)이거나 답하지 않은 질문이 남아 있을 때만.
 *   질문 수 상한으로 멈췄거나 단원이 끝난 세션은 같은 세션에서 더 물을 수 없다 → 새 세션
 * - 기존 방식 세션: 첫 질문이 있으면 (첫 질문 생성에 실패해 멈춘 세션은 제외)
 */
export function canContinueSameSession(s: SessionSnapshot): boolean {
  if (s.status === "completed") return false;
  if (s.masteryMode === 1) return (s.totalQuestions ?? 0) === 0 || s.hasPendingQuestion;
  return (s.totalQuestions ?? 0) > 0;
}
