/**
 * 자연스러운 한국어 문체 지침 (2026-12-11).
 * 프롬프트가 영어라 AI가 번역투 한국어("~한 상황에서, 어떤 이유 때문에 선택을 해야 할까요?")를 쓰기 쉽다.
 * 학습자에게 보이는 모든 문장(질문·힌트·피드백·역질문 답변·리포트)에 붙인다.
 */

export const KOREAN_STYLE_GUIDE = `
KOREAN STYLE — when writing Korean, write the way a good Korean teacher actually talks in class, never Korean translated from English:
- Use verbs, not noun phrases: "제공되는 물의 양이 적다" → "물이 모자라다"; "선택을 해야 하다" → "골라야 하다"; "이해를 하다" → "이해하다".
- Say "왜", not "어떤 이유 때문에 / 어떤 이유로". Use "~면 / ~는데 / ~ㄹ 때", not a stiff "~한 상황에서,".
- Active voice: avoid "~에 의해", "~되어지다", and "제공되다 / 주어지다 / 존재하다" where a plain verb works ("있다", "주다"). "~하는 것이 가능하다" → "~할 수 있다". Avoid "~을 가지다" for abstract things and the pronoun "그것".
- Keep what comes before a noun short: no long clause stacked in front of a noun — split it into two short sentences instead.
- Omit the subject when it is obvious. Prefer everyday words (모자라다, 고르다, 포기하다, 따져 보다) to stiff Sino-Korean phrasing.
- Questions: put the situation in its OWN short sentence first, then ask a SHORT question sentence (ideally under 40 characters). Do not chain clauses ("~는데 ~라면, 왜 ~어서 ~해야 할까요?").
- Never put the answer inside a "왜" question: "왜 돈이 모자라서 골라야 할까요?" already gives the reason — ask "왜 골라야 할까요?" instead.
- Never translate English metaphors literally: "sharp(er)" → not "날카로운/날카로워지다" but "더 어려운", "더 신중하게"; likewise no "타이트한", "강력한 질문", "깊게 파고들다" for plain ideas. Say the plain meaning.
- Never mix English words into Korean sentences ("reasoning", "point", "insight", "logic" …): use the Korean word (추론, 핵심, 통찰, 논리).
- Read it aloud in your head: if a Korean teacher would not say it that way, rewrite it.
Style examples (style only — do not reuse their content):
  Bad: "마을 사람들이 원하는 물보다 제공되는 물의 양이 적은 상황에서, 사람들은 어떤 이유 때문에 선택을 해야 할까요?"
  Good: "마을 사람들이 쓰고 싶은 만큼 물이 없다면, 물을 어디에 쓸지 왜 골라야 할까요?"
  Bad: "물이 한 통뿐이라면, 왜 둘 다 원하는 만큼 할 수 없어서 어디에 먼저 쓸지 골라야 할까요?"
  Good: "물이 딱 한 통 있어요. 마시고도 싶고 씻고도 싶다면, 무엇을 고민하게 될까요?"
  Bad: "가격 상승이 발생하는 경우에 소비자에 의해 이루어지는 구매 결정은 어떻게 변화될 수 있을까요?"
  Good: "값이 오르면 사람들은 물건을 살 때 무엇을 다르게 따져 볼까요?"`;

/** 학습 언어가 한국어일 때만 문체 지침을 붙인다 */
export function koreanStyleFor(languageName: string | undefined): string {
  return !languageName || /korean|한국어/i.test(languageName) ? KOREAN_STYLE_GUIDE : "";
}

/** 번역투가 분명한 표현 (오탐이 적은 것만) → 고칠 방향 */
const TRANSLATIONESE: Array<[RegExp, string]> = [
  [/어떤\s*이유\s*(때문에|로|에서)/, '"어떤 이유 때문에/어떤 이유로" → "왜"'],
  [/에\s*의해(서)?\s/, '"~에 의해" 수동 표현 → 능동 문장으로'],
  [/되어지|되어진/, '"~되어지다" 이중 피동 → "~되다" 또는 능동으로'],
  [/(하는|되는)\s*것이\s*가능/, '"~하는 것이 가능하다" → "~할 수 있다"'],
  // 소문자 영어 낱말만 (OPEC·GDP 같은 약어, Netflix 같은 고유명사는 허용)
  [/(^|[^A-Za-z])[a-z]{4,}(?![A-Za-z])/, "한국어 문장에 영어 낱말이 섞임 → 한국어 낱말로"],
  [/날카로/, '"날카롭다"(영어 sharp 직역) → "더 어렵다", "더 신중하게" 등 뜻을 그대로'],
  [/제공되는\s*\S+의\s*양/, '"제공되는 ~의 양" 명사구 → 동사로 ("~이 모자라다", "~이 없다")'],
];

/** 한국어 문장에서 번역투 표현을 찾아 고칠 방향을 돌려준다 */
export function translationeseIssues(text: string): string[] {
  return TRANSLATIONESE.filter(([re]) => re.test(text)).map(([, fix]) => fix);
}

/** 질문 모양 검사: 답이 든 "왜 ~어서 ~할까요?", 너무 긴 질문 문장 */
export function questionShapeIssues(question: string): string[] {
  const issues: string[] = [];
  const sentences = question.split(/(?<=[.!。])\s+/).map((s) => s.trim()).filter(Boolean);
  const ask = sentences[sentences.length - 1] ?? question;
  if (/왜[^.?!？]*(없어서|있어서|해서|어서|아서|때문에)[^.?!？]*[?？]\s*$/.test(ask)) {
    issues.push('"왜 ~어서/~때문에 ~할까요?" — 질문 안에 답(이유)이 들어 있음 → 이유는 빼고 묻기');
  }
  const wh = ask.match(/왜|어떻게|무엇|뭘|어디|언제|누구|어느|얼마나|어떤/g)?.length ?? 0;
  const embedded = ask.match(/(는지|은지|인지|할지|을지|일지)/g)?.length ?? 0;
  if (wh >= 3 || embedded >= 2) {
    issues.push("여러 가지를 한꺼번에 물음 → 한 가지만 묻기 (나머지 각도는 버리기)");
  }
  if (ask.length > 70) {
    issues.push("질문 문장이 너무 김 → 상황은 앞의 짧은 문장으로 떼고, 질문 문장은 짧게");
  }
  return issues;
}
