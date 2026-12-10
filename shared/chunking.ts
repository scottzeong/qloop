/**
 * 원문을 분석·학습 근거용 청크로 나눈다.
 * - 문단(빈 줄) → 줄바꿈 → 문장 끝 순서로 자연스러운 경계를 찾는다
 * - 청크를 이어 붙이면 원문과 정확히 같다 (charStart/charEnd로 원문 위치 추적 가능)
 */

/** 청크 목표 길이 (글자) */
export const CHUNK_TARGET_CHARS = 6000;
/** 청크 최대 길이 (글자) */
export const CHUNK_MAX_CHARS = 8000;

export type TextChunk = {
  /** 0부터 시작하는 순번 */
  idx: number;
  text: string;
  /** 원문에서의 시작 위치 (포함) */
  charStart: number;
  /** 원문에서의 끝 위치 (미포함) */
  charEnd: number;
};

const SENTENCE_END = /[.!?。！？](?=\s)|다\.(?=\s)/g;

/** [from, to) 구간에서 마지막 경계 위치(경계 문자 바로 뒤)를 찾는다 */
function findBoundary(text: string, from: number, to: number): number {
  const window = text.slice(from, to);

  const para = window.lastIndexOf("\n\n");
  if (para >= 0) return from + para + 2;

  const line = window.lastIndexOf("\n");
  if (line >= 0) return from + line + 1;

  let lastSentence = -1;
  const re = new RegExp(SENTENCE_END.source, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(window)) !== null) {
    lastSentence = m.index + m[0].length;
  }
  if (lastSentence > 0) return from + lastSentence;

  const space = window.lastIndexOf(" ");
  if (space >= 0) return from + space + 1;

  return -1;
}

export function splitIntoChunks(
  text: string,
  targetChars: number = CHUNK_TARGET_CHARS,
  maxChars: number = CHUNK_MAX_CHARS
): TextChunk[] {
  if (!text) return [];
  const target = Math.max(1, Math.min(targetChars, maxChars));
  const max = Math.max(target, maxChars);
  const chunks: TextChunk[] = [];
  let pos = 0;

  while (pos < text.length) {
    let end: number;
    if (text.length - pos <= max) {
      end = text.length;
    } else {
      // 목표 길이 근처에서 경계를 찾되, 너무 짧은 청크는 피한다 (최소 목표의 절반)
      const minEnd = pos + Math.floor(target / 2);
      const boundary = findBoundary(text, minEnd, pos + max);
      end = boundary > pos ? boundary : pos + target;
    }
    chunks.push({ idx: chunks.length, text: text.slice(pos, end), charStart: pos, charEnd: end });
    pos = end;
  }
  return chunks;
}

/** 분석 프롬프트용: 각 청크 앞에 [[C1]], [[C2]] … 표지를 붙인다 (1부터 시작) */
export function labelChunks(chunks: TextChunk[]): string {
  return chunks.map((c) => `[[C${c.idx + 1}]]\n${c.text}`).join("\n");
}
