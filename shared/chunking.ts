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

/** 정규식에 맞는 경계 위치(일치 문자열 바로 뒤)를 모두 찾는다 */
function boundaryPositions(window: string, offset: number, re: RegExp): number[] {
  const out: number[] = [];
  const g = new RegExp(re.source, "g");
  let m: RegExpExecArray | null;
  while ((m = g.exec(window)) !== null) {
    out.push(offset + m.index + m[0].length);
    if (m[0].length === 0) g.lastIndex++;
  }
  return out;
}

/**
 * [from, to) 구간에서 ideal에 가장 가까운 경계를 찾는다.
 * 우선순위: 문단(빈 줄) → 줄바꿈 → 문장 끝 → 공백. 높은 우선순위 경계가 있으면 그중 가장 가까운 것.
 */
function findBoundaryNear(text: string, ideal: number, from: number, to: number): number {
  const window = text.slice(from, to);
  const tiers = [/\n\n/, /\n/, SENTENCE_END, / /];
  for (const re of tiers) {
    const positions = boundaryPositions(window, from, re).filter((p) => p > from && p <= to);
    if (positions.length > 0) {
      return positions.reduce((best, p) => (Math.abs(p - ideal) < Math.abs(best - ideal) ? p : best));
    }
  }
  return -1;
}

/**
 * 남은 길이를 목표 길이 기준으로 균등하게 나눈 지점 근처에서 자른다.
 * (예: 24,800자 → 약 5,000자 × 5개. 앞 청크만 크고 끝 청크가 짧게 남는 일을 막는다)
 */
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
    const remaining = text.length - pos;
    let end: number;
    if (remaining <= max) {
      end = text.length;
    } else {
      const pieces = Math.ceil(remaining / target);
      const ideal = pos + Math.ceil(remaining / pieces);
      const slack = Math.max(1, Math.floor(target / 4));
      const from = Math.max(pos + 1, ideal - slack);
      const to = Math.min(pos + max, ideal + slack);
      const boundary = findBoundaryNear(text, ideal, from, to);
      end = boundary > pos ? boundary : Math.min(ideal, pos + max);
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
