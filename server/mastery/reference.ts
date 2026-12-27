/**
 * Open QLoop의 인터넷 자료에서 지금 다루는 내용과 관련된 부분을 고른다 (2026-12-27).
 * - 학습목표와 채점 기준은 올린 자료만으로 만든다. 인터넷 자료는 질문의 사례·연결과 역질문 답변에만 쓴다.
 * - 자료 전체가 아니라 지금 다루는 학습목표와 관련된 문단만 골라 넘긴다. 관련 문단이 없으면 넘기지 않는다.
 */
export type ReferenceItem = { title: string; text: string | null };
export type ReferenceQuery = { unitTitle: string; objectives: Array<{ title: string; statement: string }> };

/** 한 번의 AI 호출에 넣는 참고 자료 분량 */
export const REFERENCE_CHARS = 2400;
const MAX_PASSAGES = 4;
const PASSAGE_CHARS = 700;

const JOSA = /(으로써|으로서|에서는|에게서|이라는|라는|으로|에서|에게|까지|부터|처럼|보다|이나|이란|과의|와의|은|는|이|가|을|를|의|에|과|와|도|로|란)$/;
/** 어느 자료에나 나오는 말: 관련성의 근거가 되지 못한다 */
const COMMON = new Set(
  "학습자 학습자는 설명 설명할 설명한다 이해 이해한다 있다 있는 수 것 개념 의미 관계 이유 과정 방법 예시 사례 특징 정의 역할 중요성 기본 원리 대한 대해 통해 따라 위한 하는 되는 무엇 어떻게 자신의 the and for with that this from learner explain describe understand concept".split(" ")
);

/** 검색어: 두 글자 이상, 조사와 흔한 말 제외 */
export function referenceTerms(text: string): string[] {
  const words = text.toLowerCase().split(/[^0-9a-z가-힣]+/).filter(Boolean);
  const out = new Set<string>();
  for (const w of words) {
    if (COMMON.has(w)) continue;
    const stem = /[가-힣]/.test(w) && w.length >= 3 ? w.replace(JOSA, "") : w;
    const term = stem.length >= 2 ? stem : w;
    if (term.length < 2 || COMMON.has(term) || /^\d+$/.test(term) || (/^[a-z]+$/.test(term) && term.length < 3)) continue;
    out.add(term);
  }
  return Array.from(out);
}

/** 문단으로 나누고 짧은 조각은 이어 붙인다 */
export function splitPassages(text: string, size = PASSAGE_CHARS): string[] {
  const out: string[] = [];
  let buf = "";
  const flush = () => {
    if (buf.trim().length >= 30) out.push(buf.trim());
    buf = "";
  };
  for (const raw of text.split(/\n+/)) {
    let line = raw.trim();
    if (!line) continue;
    if (buf && buf.length + line.length + 1 > size) flush();
    while (line.length > size) {
      out.push(line.slice(0, size));
      line = line.slice(size);
    }
    buf = buf ? `${buf}\n${line}` : line;
  }
  flush();
  return out;
}

const hasTerm = (passage: string, term: string) =>
  /^[a-z0-9]+$/.test(term) ? new RegExp(`(^|[^a-z0-9])${term}`).test(passage) : passage.includes(term);

/**
 * 지금 다루는 학습목표와 관련된 참고 자료 문단. 없으면 빈 문자열.
 * 제목의 말이 하나 이상 있고, 서로 다른 검색어가 둘 이상 겹쳐야 관련 있다고 본다.
 */
export function selectReference(items: ReferenceItem[], query: ReferenceQuery, maxChars = REFERENCE_CHARS): string {
  const titleTerms = referenceTerms([query.unitTitle, ...query.objectives.map((o) => o.title)].join(" "));
  const titleSet = new Set(titleTerms);
  const terms = [...titleTerms, ...referenceTerms(query.objectives.map((o) => o.statement).join(" ")).filter((t) => !titleSet.has(t))];
  if (titleTerms.length === 0) return "";
  const passages = items.flatMap((item) =>
    isUsable(item.text) ? splitPassages(item.text).map((text) => ({ title: item.title, text, lower: text.toLowerCase() })) : []
  );
  if (passages.length === 0) return "";
  // 많은 문단에 두루 나오는 말일수록 가볍게 센다
  const weight = new Map(
    terms.map((t) => {
      const df = passages.filter((p) => hasTerm(p.lower, t)).length;
      return [t, df === 0 ? 0 : (titleSet.has(t) ? 2 : 1) * Math.log(1 + passages.length / df)] as const;
    })
  );
  const need = Math.min(2, terms.length);
  const ranked = passages
    .map((p, i) => {
      const hits = terms.filter((t) => hasTerm(p.lower, t));
      return { ...p, i, ok: hits.length >= need && hits.some((t) => titleSet.has(t)), score: hits.reduce((a, t) => a + (weight.get(t) ?? 0), 0) };
    })
    .filter((p) => p.ok)
    .sort((a, b) => b.score - a.score || a.i - b.i);
  const parts: string[] = [];
  let used = 0;
  for (const p of ranked) {
    const block = `[${p.title}]\n${p.text}`;
    if (parts.length >= MAX_PASSAGES) break;
    if (used + block.length > maxChars) continue;
    parts.push(block);
    used += block.length + 2;
  }
  return parts.join("\n\n");
}

function isUsable(text: string | null): text is string {
  return !!text && text.trim().length >= 30 && !text.includes("(텍스트 추출 실패)");
}
