/**
 * 확정된 학습 구조에서 "학습 단위" 목록을 만든다 (설계서 3.1 / 1c).
 * 학습목표(LO)는 이 단위마다 생성하며, unitId는 화면이 학습 세션을 시작할 때 쓰는
 * topicId와 같은 규칙을 따른다 (DocumentDetail / GroupDetail 참고) — 숙달 엔진에서 바로 연결하기 위해.
 */
import { findChunksByTitle } from "./structureSources";

export type UnitSource = { documentId: number; chunkIdx: number[] };

export type LearningUnit = {
  unitId: string;
  title: string;
  description: string;
  subtopics: string[];
  sources: UnitSource[];
};

export type SelectedStructure = "tree" | "conceptMap" | "learningPath";
export type UnitOwner = { type: "document"; documentId: number } | { type: "group" };

type AnyNode = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const arr = (v: unknown): AnyNode[] =>
  Array.isArray(v) ? (v.filter((x) => !!x && typeof x === "object") as AnyNode[]) : [];
const nums = (v: unknown): number[] =>
  Array.isArray(v) ? (v.filter((n) => Number.isInteger(n) && (n as number) >= 0) as number[]) : [];

/** 문서 화면의 개념 맵 세션 ID 규칙: concept-{공백을 -로, 소문자} */
export function conceptUnitId(label: string): string {
  return `concept-${label.replace(/\s+/g, "-").toLowerCase()}`;
}

export function mergeUnitSources(list: UnitSource[]): UnitSource[] {
  const byDoc = new Map<number, Set<number>>();
  for (const s of list) {
    const set = byDoc.get(s.documentId) ?? new Set<number>();
    s.chunkIdx.forEach((c) => set.add(c));
    byDoc.set(s.documentId, set);
  }
  return Array.from(byDoc.entries())
    .map(([documentId, set]) => ({ documentId, chunkIdx: Array.from(set).sort((a, b) => a - b) }))
    .filter((s) => s.chunkIdx.length > 0);
}

/** 토픽 노드의 원문 연결: 문서는 sourceChunkIdx, 그룹은 sources */
function topicSources(node: AnyNode, owner: UnitOwner): UnitSource[] {
  if (owner.type === "document") {
    const idx = nums(node.sourceChunkIdx);
    return idx.length ? [{ documentId: owner.documentId, chunkIdx: idx }] : [];
  }
  return arr(node.sources).map((s) => ({ documentId: Number(s.documentId), chunkIdx: nums(s.chunkIdx) }));
}

type TreeEntry = { id: string; node: AnyNode; isSub: boolean; parent?: AnyNode };

function treeEntries(structure: AnyNode, owner: UnitOwner): TreeEntry[] {
  const out: TreeEntry[] = [];
  arr(structure.chapters).forEach((ch, i) => {
    const topics = arr(ch.topics);
    if (topics.length === 0) {
      out.push({ id: str(ch.id) || `ch${i}`, node: ch, isSub: false });
      return;
    }
    topics.forEach((t, j) => {
      const id = owner.type === "group" ? str(t.id) || `ch${i}_t${j}` : str(t.id);
      if (id) out.push({ id, node: t, isSub: false });
      for (const st of arr(t.subtopics)) {
        if (str(st.id)) out.push({ id: str(st.id), node: st, isSub: true, parent: t });
      }
    });
  });
  return out;
}

function unitFromTopic(id: string, node: AnyNode, owner: UnitOwner, parent?: AnyNode): LearningUnit {
  const own = topicSources(node, owner);
  return {
    unitId: id,
    title: str(node.title),
    description: str(node.description),
    subtopics: arr(node.subtopics).map((s) => str(s.title)).filter(Boolean),
    sources: mergeUnitSources(own.length ? own : parent ? topicSources(parent, owner) : []),
  };
}

export function listLearningUnits(structure: unknown, selected: SelectedStructure, owner: UnitOwner): LearningUnit[] {
  if (!structure || typeof structure !== "object") return [];
  const s = structure as AnyNode;
  const entries = treeEntries(s, owner);
  const units = new Map<string, LearningUnit>();
  const add = (u: LearningUnit) => {
    if (u.unitId && !units.has(u.unitId)) units.set(u.unitId, u);
  };

  if (selected === "tree") {
    for (const e of entries) if (!e.isSub) add(unitFromTopic(e.id, e.node, owner));
  } else if (selected === "learningPath") {
    const byId = new Map(entries.map((e) => [e.id, e]));
    arr(s.learningPath).forEach((step, i) => {
      // 화면 규칙: 단계의 첫 토픽(없으면 단계 자체)으로 세션을 시작한다
      const topicIds = Array.isArray(step.topicIds) ? (step.topicIds as unknown[]).map(String) : [];
      const refIds = (owner.type === "group" ? [...topicIds, ...arr(step.topics).map((t) => str(t.id))] : topicIds).filter(Boolean);
      const first = refIds[0] ? byId.get(refIds[0]) : undefined;
      if (first) {
        add(unitFromTopic(first.id, first.node, owner, first.parent));
        return;
      }
      const stepId =
        owner.type === "group"
          ? str(step.id) || `step_${Number.isInteger(step.step) ? step.step : i + 1}`
          : str(step.id);
      const refSources = refIds.flatMap((rid) => (byId.get(rid) ? topicSources(byId.get(rid)!.node, owner) : []));
      add({
        unitId: stepId,
        title: str(step.title),
        description: str(step.description),
        subtopics: [],
        sources: mergeUnitSources(refSources),
      });
    });
  } else {
    const nodes = arr(s.conceptMap);
    nodes.forEach((n, i) => {
      const label = str(n.label) || str(n.concept);
      if (!label) return;
      const unitId = owner.type === "group" ? str(n.id) || `concept_${i}` : conceptUnitId(label);
      add({ unitId, title: label, description: str(n.description), subtopics: [], sources: [] });
    });
    if (owner.type === "document") {
      for (const c of arr(s.keyConceptCards)) {
        const term = str(c.term);
        if (term) add({ unitId: conceptUnitId(term), title: term, description: str(c.definition), subtopics: [], sources: [] });
      }
    }
  }
  return Array.from(units.values());
}

/** 원문 연결이 없는 단위(개념 등)는 제목이 등장하는 청크로 보완한다 */
export function resolveSourcesByTitle(
  title: string,
  chunksByDoc: Map<number, Array<{ idx: number; text: string }>>
): UnitSource[] {
  const out: UnitSource[] = [];
  chunksByDoc.forEach((chunks, documentId) => {
    const idx = findChunksByTitle(title, chunks);
    if (idx.length) out.push({ documentId, chunkIdx: idx });
  });
  return out;
}

/**
 * 학습 단위가 다루는 원문 분량 추정: 단위가 가리키는 조각마다 (조각 글자 수 ÷ 그 조각을 가리키는 단위 수)의 합.
 * 조각 하나에 주제 여러 개가 들어 있는 구조에서 단위의 몫을 어림한다.
 */
export function estimateUnitChars(
  sources: UnitSource[],
  allUnits: Pick<LearningUnit, "sources">[],
  chunksByDoc: Map<number, Array<{ idx: number; text: string }>>
): number {
  const share = new Map<string, number>();
  for (const u of allUnits) {
    for (const s of u.sources) for (const idx of Array.from(new Set(s.chunkIdx))) share.set(`${s.documentId}:${idx}`, (share.get(`${s.documentId}:${idx}`) ?? 0) + 1);
  }
  let total = 0;
  for (const s of sources) {
    const chunks = chunksByDoc.get(s.documentId) ?? [];
    for (const idx of Array.from(new Set(s.chunkIdx))) {
      const chunk = chunks.find((c) => c.idx === idx);
      if (!chunk) continue;
      total += chunk.text.length / Math.max(1, share.get(`${s.documentId}:${idx}`) ?? 1);
    }
  }
  return Math.round(total);
}

export type SourceKey = { key: string; documentId: number; chunkIdx: number };

/**
 * 단위의 근거 원문을 [[S1]] 표지와 함께 묶는다 (최대 maxChars자, 최소 청크 1개).
 * 모델은 학습목표마다 "sources": ["S1"] 처럼 근거를 표시한다.
 */
export function buildSourceBundle(
  sources: UnitSource[],
  chunksByDoc: Map<number, Array<{ idx: number; text: string }>>,
  maxChars = 12_000
): { text: string; keys: SourceKey[] } {
  const keys: SourceKey[] = [];
  const parts: string[] = [];
  let used = 0;
  for (const s of sources) {
    const chunks = chunksByDoc.get(s.documentId) ?? [];
    for (const idx of s.chunkIdx) {
      const chunk = chunks.find((c) => c.idx === idx);
      if (!chunk) continue;
      if (keys.length > 0 && used + chunk.text.length > maxChars) return { text: parts.join("\n"), keys };
      const key = `S${keys.length + 1}`;
      keys.push({ key, documentId: s.documentId, chunkIdx: idx });
      parts.push(`[[${key}]]\n${chunk.text}`);
      used += chunk.text.length;
    }
  }
  return { text: parts.join("\n"), keys };
}

/**
 * 학습 세션의 topicId를 학습 단위 ID로 바꾼다.
 * 단위에 바로 있으면 그대로, 소주제로 시작한 세션이면 부모 토픽 단위로 연결한다.
 */
export function resolveUnitId(units: LearningUnit[], structure: unknown, topicId: string): string | null {
  if (units.some((u) => u.unitId === topicId)) return topicId;
  if (!structure || typeof structure !== "object") return null;
  for (const ch of arr((structure as AnyNode).chapters)) {
    for (const t of arr(ch.topics)) {
      if (arr(t.subtopics).some((st) => str(st.id) === topicId)) {
        const parentId = str(t.id);
        if (units.some((u) => u.unitId === parentId)) return parentId;
      }
    }
  }
  return null;
}
