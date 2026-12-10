/**
 * 학습 구조의 토픽/소주제를 원문 청크와 연결한다.
 * 분석 모델은 토픽마다 "sourceChunks": [1, 3] 처럼 청크 번호(1부터)를 돌려준다.
 * 이를 검증해 `sourceChunkIdx`(0부터)로 저장하고, 비어 있으면 제목이 등장하는 청크로 보완한다.
 * (이후 학습목표·루브릭 생성과 질문 근거 제공에 사용 — 설계서 3.8 / 1c)
 */
import type { TextChunk } from "./chunking";

type AnyNode = Record<string, unknown>;

function validIndexes(raw: unknown, chunkCount: number): number[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<number>();
  for (const v of raw) {
    const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[^\d]/g, "")) : NaN;
    if (Number.isInteger(n) && n >= 1 && n <= chunkCount) out.add(n - 1);
  }
  return Array.from(out).sort((a, b) => a - b);
}

/** 제목(또는 제목의 핵심 단어)이 등장하는 청크를 찾는다 — 모델이 번호를 주지 않았을 때의 보완 */
export function findChunksByTitle(title: string, chunks: Pick<TextChunk, "idx" | "text">[]): number[] {
  const t = title.trim();
  if (t.length < 2) return [];
  const direct = chunks.filter((c) => c.text.includes(t)).map((c) => c.idx);
  if (direct.length > 0) return direct;

  // "4.2 초과공급과 초과수요" → ["초과공급과", "초과수요"] 처럼 번호를 뺀 2글자 이상 단어
  const words = t
    .replace(/^[\d.\s]+/, "")
    .split(/[\s·,:/()\-]+/)
    .filter((w) => w.length >= 2);
  if (words.length === 0) return [];
  const need = Math.max(1, Math.ceil(words.length / 2));
  return chunks
    .filter((c) => words.filter((w) => c.text.includes(w)).length >= need)
    .map((c) => c.idx);
}

function attachToNode(node: AnyNode, chunks: Pick<TextChunk, "idx" | "text">[]): AnyNode {
  const fromModel = validIndexes(node.sourceChunks, chunks.length);
  const title = typeof node.title === "string" ? node.title : "";
  const sourceChunkIdx = fromModel.length > 0 ? fromModel : findChunksByTitle(title, chunks);
  const { sourceChunks: _drop, ...rest } = node;
  const next: AnyNode = { ...rest, sourceChunkIdx };
  if (Array.isArray(node.subtopics)) {
    next.subtopics = (node.subtopics as unknown[])
      .filter((s): s is AnyNode => !!s && typeof s === "object")
      .map((s) => attachToNode(s, chunks));
  }
  return next;
}

/** chapters → topics → subtopics 전체에 sourceChunkIdx를 붙인 새 배열을 돌려준다 */
export function attachTopicSources(chapters: unknown, chunks: Pick<TextChunk, "idx" | "text">[]): AnyNode[] {
  if (!Array.isArray(chapters)) return [];
  return chapters
    .filter((ch): ch is AnyNode => !!ch && typeof ch === "object")
    .map((ch) => ({
      ...ch,
      topics: Array.isArray(ch.topics)
        ? (ch.topics as unknown[])
            .filter((t): t is AnyNode => !!t && typeof t === "object")
            .map((t) => attachToNode(t, chunks))
        : [],
    }));
}
