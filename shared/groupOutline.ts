/**
 * 그룹 통합 분석용 순수 함수 (설계서 3.8.4 / 1b)
 *
 * 그룹 분석은 원문을 합치지 않고, 이미 분석된 각 문서의 구조(목차·개념)를 개요로 모아 병합한다.
 *  - buildGroupOutline: 문서별 개요 텍스트 + 토픽 키(D1:t3) 목록
 *  - attachGroupTopicSources: 병합된 토픽 → 원본 문서 토픽 → 원문 청크 연결
 *  - sanitizeGroupLearningPath: 학습 경로의 토픽 참조를 실제 병합 토픽으로 정리
 */

type AnyNode = Record<string, unknown>;

export type GroupDocInput = {
  id: number;
  title: string;
  structure: unknown;
};

export type DocTopicRef = {
  key: string; // "D1:t3"
  documentId: number;
  topicId: string;
  title: string;
  chunkIdx: number[];
};

export type GroupTopicSource = { documentId: number; chunkIdx: number[] };

const str = (v: unknown) => (typeof v === "string" ? v : "");
const arr = (v: unknown): AnyNode[] =>
  Array.isArray(v) ? (v.filter((x) => !!x && typeof x === "object") as AnyNode[]) : [];
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const numArr = (v: unknown): number[] =>
  Array.isArray(v) ? (v.filter((n) => Number.isInteger(n) && (n as number) >= 0) as number[]) : [];

/** 문서별 개요 텍스트와 토픽 키 목록을 만든다 (병합 프롬프트 입력) */
export function buildGroupOutline(
  docs: GroupDocInput[],
  opts: { maxDescription?: number; maxConcepts?: number } = {}
): { text: string; conceptText: string; topics: DocTopicRef[] } {
  const maxDesc = opts.maxDescription ?? 160;
  const maxConcepts = opts.maxConcepts ?? 12;
  const topics: DocTopicRef[] = [];
  const lines: string[] = [];
  const conceptLines: string[] = [];

  docs.forEach((doc, i) => {
    const dn = `D${i + 1}`;
    const s = (doc.structure && typeof doc.structure === "object" ? doc.structure : {}) as AnyNode;
    lines.push(`[${dn}] 문서: ${doc.title}`);
    if (str(s.summary)) lines.push(`요약: ${clip(str(s.summary), 300)}`);
    for (const ch of arr(s.chapters)) {
      lines.push(`- ${str(ch.title)}`);
      for (const t of arr(ch.topics)) {
        const topicId = str(t.id) || `t${topics.length + 1}`;
        const key = `${dn}:${topicId}`;
        topics.push({ key, documentId: doc.id, topicId, title: str(t.title), chunkIdx: numArr(t.sourceChunkIdx) });
        const desc = str(t.description);
        lines.push(`  - [${key}] ${str(t.title)}${desc ? `: ${clip(desc, maxDesc)}` : ""}`);
        const subs = arr(t.subtopics).map((st) => str(st.title)).filter(Boolean);
        if (subs.length) lines.push(`    · ${subs.join(" / ")}`);
      }
    }
    lines.push("");

    const cards = arr(s.keyConceptCards).slice(0, maxConcepts);
    const nodes = arr(s.conceptMap);
    conceptLines.push(`[${dn}] ${doc.title}`);
    for (const c of cards) conceptLines.push(`- ${str(c.term)}: ${clip(str(c.definition), 120)}`);
    if (nodes.length) conceptLines.push(`  개념 맵: ${nodes.map((n) => str(n.label) || str(n.concept)).filter(Boolean).join(", ")}`);
    conceptLines.push("");
  });

  return { text: lines.join("\n").trim(), conceptText: conceptLines.join("\n").trim(), topics };
}

function mergeSources(refs: DocTopicRef[]): GroupTopicSource[] {
  const byDoc = new Map<number, Set<number>>();
  for (const r of refs) {
    const set = byDoc.get(r.documentId) ?? new Set<number>();
    r.chunkIdx.forEach((c) => set.add(c));
    byDoc.set(r.documentId, set);
  }
  return Array.from(byDoc.entries()).map(([documentId, set]) => ({
    documentId,
    chunkIdx: Array.from(set).sort((a, b) => a - b),
  }));
}

function refsForTopic(node: AnyNode, topics: DocTopicRef[]): DocTopicRef[] {
  const keys = Array.isArray(node.sourceTopics) ? node.sourceTopics.map((k) => String(k).trim()) : [];
  const byKey = new Map(topics.map((t) => [t.key, t]));
  const fromModel = keys.map((k) => byKey.get(k)).filter((t): t is DocTopicRef => !!t);
  if (fromModel.length > 0) return fromModel;
  // 모델이 키를 주지 않았으면 제목이 같은(또는 포함하는) 문서 토픽으로 보완
  const title = str(node.title).trim();
  if (title.length < 2) return [];
  return topics.filter((t) => t.title && (t.title === title || t.title.includes(title) || title.includes(t.title)));
}

/** 병합된 chapters의 토픽마다 sources(문서·청크)를 붙이고 sourceTopics는 제거한다 */
export function attachGroupTopicSources(chapters: unknown, topics: DocTopicRef[]): AnyNode[] {
  return arr(chapters).map((ch) => ({
    ...ch,
    topics: arr(ch.topics).map((t) => {
      const { sourceTopics: _drop, ...rest } = t;
      return { ...rest, sources: mergeSources(refsForTopic(t, topics)) };
    }),
  }));
}

/**
 * 그룹 학습 경로의 topics 참조를 병합된 토픽(id 또는 제목)과 맞춘다.
 * 형식: [{ step, title, description, topics: [{ id, title }] }]
 */
export function sanitizeGroupLearningPath(path: unknown, chapters: unknown): AnyNode[] {
  const topicList = arr(chapters).flatMap((ch) => arr(ch.topics));
  const byId = new Map(topicList.map((t) => [str(t.id), t]));
  const byTitle = new Map(topicList.map((t) => [str(t.title), t]));
  return arr(path).map((step, i) => {
    const refs = arr(step.topics)
      .map((ref) => byId.get(str(ref.id)) ?? byTitle.get(str(ref.title)))
      .filter((t): t is AnyNode => !!t);
    const unique = Array.from(new Map(refs.map((t) => [str(t.id), t])).values());
    return {
      step: Number.isInteger(step.step) ? step.step : i + 1,
      title: str(step.title),
      description: str(step.description),
      topics: unique.map((t) => ({ id: str(t.id), title: str(t.title) })),
    };
  });
}
