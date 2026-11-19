/**
 * 음성 모드(TTS/STT)용 순수 텍스트 처리 유틸.
 * 브라우저 API에 의존하지 않아 서버 환경(vitest)에서도 테스트할 수 있다.
 */

/** 학습 언어(ISO 639-1) → 음성 인식/합성용 BCP-47 코드 */
const SPEECH_LANG_MAP: Record<string, string> = {
  ko: "ko-KR",
  en: "en-US",
  ja: "ja-JP",
  zh: "zh-CN",
  fr: "fr-FR",
  de: "de-DE",
  es: "es-ES",
  pt: "pt-BR",
  ar: "ar-SA",
  ru: "ru-RU",
  it: "it-IT",
  nl: "nl-NL",
};

export function toSpeechLang(code: string | null | undefined): string {
  if (!code) return "ko-KR";
  const key = code.trim().toLowerCase();
  if (key.includes("-")) return code.trim(); // 이미 BCP-47 형식
  return SPEECH_LANG_MAP[key] ?? key;
}

/**
 * 마크다운 AI 메시지를 낭독하기 좋은 평문으로 변환한다.
 * (코드블록·URL 등은 읽어봐야 의미가 없으므로 제거)
 */
export function stripMarkdownForSpeech(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ") // 코드 블록
    .replace(/`([^`]*)`/g, "$1") // 인라인 코드
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ") // 이미지
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1") // 링크 → 링크 텍스트
    .replace(/<[^>]+>/g, " ") // HTML 태그
    .replace(/https?:\/\/\S+/g, " ") // 맨 URL
    .replace(/^\s{0,3}#{1,6}\s+/gm, "") // 제목 기호
    .replace(/^\s{0,3}>\s?/gm, "") // 인용 기호
    .replace(/^\s*[-*+]\s+/gm, "") // 글머리 기호
    .replace(/^\s*\d+[.)]\s+/gm, "") // 번호 목록 기호
    .replace(/^\s*([-*_]\s*){3,}$/gm, " ") // 구분선
    .replace(/(\*\*|__)(.*?)\1/g, "$2") // 굵게
    .replace(/(\*|_)(.*?)\1/g, "$2") // 기울임
    .replace(/~~(.*?)~~/g, "$1") // 취소선
    .replace(/\|/g, " ") // 표 구분자
    .replace(/[ \t]+/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

/**
 * 긴 텍스트를 낭독용 조각으로 나눈다.
 * (Chrome은 긴 발화를 15초 안팎에서 끊어버리는 문제가 있어 문장 단위로 쪼개 순차 재생한다)
 */
export function splitForSpeech(text: string, maxLen = 180): string[] {
  const sentences = text.match(/[^.!?。！？\n]+[.!?。！？]*\s*/g) ?? [text];
  const chunks: string[] = [];
  let current = "";

  const flush = () => {
    const t = current.trim();
    if (t) chunks.push(t);
    current = "";
  };

  for (const raw of sentences) {
    let sentence = raw;
    // 문장 하나가 maxLen보다 길면 공백 기준으로 강제 분할
    while (sentence.length > maxLen) {
      let cut = sentence.lastIndexOf(" ", maxLen);
      if (cut <= 0) cut = maxLen;
      flush();
      chunks.push(sentence.slice(0, cut).trim());
      sentence = sentence.slice(cut);
    }
    if (current.length + sentence.length > maxLen) flush();
    current += sentence;
  }
  flush();
  return chunks.filter(Boolean);
}

/** 기존 입력 텍스트 뒤에 음성 인식 결과를 이어 붙인다 (필요하면 공백 한 칸 삽입). */
export function appendSpeech(base: string, addition: string): string {
  if (!addition) return base;
  if (!base) return addition.trimStart();
  return /\s$/.test(base) || /^\s/.test(addition) ? base + addition : `${base} ${addition}`;
}
