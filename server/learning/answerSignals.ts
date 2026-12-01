/**
 * 학습 세션 대화에서 신호를 뽑아내는 순수 함수 모음.
 *
 * routers.ts에 흩어져 있던 로직을 한곳으로 모은 것이다.
 * (설계서 docs/mastery-learning-design.md 0단계)
 *  - 질문 유형 반복 방지용 "최근 유형" 추출
 *  - 약점 개념으로 보여줄 "질문 문장" 추출 (피드백 문장이 아니라)
 *  - 답변이 약한지(어려워하는지) 판정 — 지금은 길이/키워드 휴리스틱이며,
 *    숙달 모드(체크포인트 기반 평가)가 도입되면 이 함수를 교체한다.
 */

/** 학습자가 어려워한다는 표현 */
const WEAK_ANSWER_PATTERN = /모르|잘 모르|어렵다|이해가 안|몰라|뭐지|잘 모르겠|어렵습니다/;

/** 이 길이 미만의 답변은 약한 답변으로 본다 (휴리스틱) */
export const WEAK_ANSWER_MIN_LENGTH = 20;

/**
 * 답변이 약한지 판정한다 (길이 또는 "모르겠다" 류 표현).
 * NOTE: 휴리스틱이다. 짧지만 정확한 답도 약한 답으로 분류될 수 있다.
 */
export function isWeakAnswer(text: string): boolean {
  const t = (text ?? "").trim();
  return t.length < WEAK_ANSWER_MIN_LENGTH || WEAK_ANSWER_PATTERN.test(t);
}

/**
 * AI 질문 메시지에서 "질문 문장"만 꺼낸다.
 * AI 메시지는 `피드백\n\n다음 질문` 형태라서, 마지막 문단이 질문이다.
 * (첫 질문처럼 문단이 하나뿐이면 전체를 돌려준다)
 */
export function extractQuestionText(content: string): string {
  const parts = (content ?? "")
    .trim()
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : "";
}

type HistoryItem = { role: string; messageType: string };

/**
 * 최근에 사용된 질문 유형을 최신순으로 최대 limit개 돌려준다.
 * 대화 이력의 AI 질문은 `messageType`이 `question:유형` 형태로 변환되어 전달된다.
 */
export function extractRecentQuestionTypes(history: HistoryItem[], limit = 2): string[] {
  const recent: string[] = [];
  for (let i = history.length - 1; i >= 0 && recent.length < limit; i--) {
    const m = history[i];
    if (m.role !== "ai") continue;
    const match = /^question:(.+)$/.exec(m.messageType);
    if (match) recent.push(match[1]);
  }
  return recent;
}
