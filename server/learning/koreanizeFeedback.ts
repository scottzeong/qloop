/**
 * 학습 프로파일의 강점·개선 영역 문장을 한국어로 맞춘다.
 *
 * 예전 평가 경로(runSocraticEvaluation)는 언어 지시 없이 평가해 영어 문장이 저장된 경우가 있다.
 * 프로파일을 열 때 한글이 없는 문장만 모아 한 번에 번역하고, 결과를 다시 저장해 다음부터는 번역하지 않는다.
 */

/** 한글이 한 글자도 없으면 번역 대상 */
export function needsKorean(text: unknown): text is string {
  return typeof text === "string" && text.trim().length > 0 && !/[가-힣]/.test(text);
}

export type FeedbackRow = { id: number; strengths: unknown; weaknesses: unknown };

/** 번역이 필요한 문장들(중복 제거, 등장 순서 유지) */
export function collectForeignTexts(rows: FeedbackRow[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    for (const list of [r.strengths, r.weaknesses]) {
      if (!Array.isArray(list)) continue;
      for (const t of list) {
        if (needsKorean(t) && !seen.has(t)) {
          seen.add(t);
          out.push(t);
        }
      }
    }
  }
  return out;
}

/** 번역표를 적용한 목록. 번역이 없는 문장은 원문 유지 */
export function applyTranslations(list: unknown, map: Map<string, string>): string[] {
  if (!Array.isArray(list)) return [];
  return list.filter((t): t is string => typeof t === "string").map((t) => map.get(t) ?? t);
}

/** 모델 응답(JSON)에서 원문 순서대로 번역 목록을 읽어 번역표를 만든다. 개수가 맞지 않거나 한글이 없으면 그 문장은 건너뜀 */
export function parseTranslations(raw: string, originals: string[]): Map<string, string> {
  const map = new Map<string, string>();
  let items: unknown;
  try {
    const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim();
    const parsed = JSON.parse(cleaned);
    items = Array.isArray(parsed) ? parsed : (parsed as { items?: unknown }).items;
  } catch {
    return map;
  }
  if (!Array.isArray(items) || items.length !== originals.length) return map;
  originals.forEach((orig, i) => {
    const t = items[i];
    if (typeof t === "string" && /[가-힣]/.test(t)) map.set(orig, t.trim());
  });
  return map;
}

export function buildTranslatePrompt(texts: string[]): string {
  return [
    "다음은 학습자 답변 평가에서 나온 강점·개선점 문장입니다. 각 문장을 자연스러운 한국어 한 문장으로 번역하세요.",
    "학습자를 지칭할 때는 '학생' 대신 '학습자'를 쓰고, 뜻을 더하거나 빼지 마세요.",
    '입력과 같은 순서·같은 개수로 {"items": ["...", "..."]} 형식의 JSON만 출력하세요.',
    "",
    JSON.stringify(texts),
  ].join("\n");
}
