/** Open QLoop: 단원별 인터넷 자료를 한 번 찾아 저장해 두고 쓴다 */
import { and, eq } from "drizzle-orm";
import { unitWebNotes } from "../drizzle/schema";
import { getDb } from "./db";
import { searchForUnit, type SearchTopic, type WebNote, type WebSource } from "./ai/webSearch";
import { selectReference, type ReferenceQuery } from "./mastery/reference";
import type { MasteryOwner } from "./mastery/store";

const DAY = 24 * 60 * 60 * 1000;
/** 찾은 자료는 30일, 찾지 못한 결과는 10분 뒤에 다시 검색한다 */
export function isFresh(row: { notes: WebNote[]; searchedAt: number } | null, now: number): boolean {
  return !!row && now - row.searchedAt < (row.notes.length > 0 ? 30 * DAY : 10 * 60 * 1000);
}

export async function loadWebNotes(owner: MasteryOwner, unitId: string): Promise<{ notes: WebNote[]; searchedAt: number } | null> {
  const db = await getDb();
  if (!db) return null;
  const [row] = await db
    .select()
    .from(unitWebNotes)
    .where(and(eq(unitWebNotes.ownerType, owner.type), eq(unitWebNotes.ownerId, owner.id), eq(unitWebNotes.unitId, unitId)))
    .limit(1);
  if (!row) return null;
  const notes = typeof row.notesJson === "string" ? JSON.parse(row.notesJson) : row.notesJson;
  return { notes: Array.isArray(notes) ? (notes as WebNote[]) : [], searchedAt: Number(row.searchedAt) };
}

export async function hasFreshWebNotes(owner: MasteryOwner, unitId: string): Promise<boolean> {
  return isFresh(await loadWebNotes(owner, unitId), Date.now());
}

/** 저장된 자료가 없거나 오래됐으면 검색해 저장한다. 새로 찾지 못하면 전에 찾은 자료를 그대로 쓴다 */
export async function ensureWebNotes(userId: number, owner: MasteryOwner, unitId: string, topic: SearchTopic): Promise<WebNote[]> {
  const saved = await loadWebNotes(owner, unitId);
  if (saved && isFresh(saved, Date.now())) return saved.notes;
  const found = await searchForUnit(userId, topic);
  const notes = found.length > 0 ? found : saved?.notes ?? [];
  const db = await getDb();
  if (db) {
    const values = { notesJson: notes, searchedAt: Date.now() };
    await db.insert(unitWebNotes).values({ ownerType: owner.type, ownerId: owner.id, unitId, ...values }).onDuplicateKeyUpdate({ set: values });
  }
  return notes;
}

export type Reference = { text: string; sources: Record<string, WebSource[]> };
export const NO_REFERENCE: Reference = { text: "", sources: {} };

/** 지금 다루는 목표와 관련된 자료에 W1, W2 표지를 붙인다. 튜터가 쓴 표지로 출처를 찾는다 */
export function selectWebReference(notes: WebNote[], query: ReferenceQuery): Reference {
  if (notes.length === 0) return NO_REFERENCE;
  const items = notes.map((n, i) => ({ title: `W${i + 1}`, text: n.text }));
  // 모두 이 단원으로 찾은 자료라, 말이 겹치지 않아도 앞의 두 개는 참고하게 한다
  const text = selectReference(items, query) || items.slice(0, 2).map((i) => `[${i.title}]\n${i.text}`).join("\n\n");
  const sources: Reference["sources"] = {};
  notes.forEach((n, i) => {
    if (text.includes(`[W${i + 1}]`)) sources[`W${i + 1}`] = n.sources;
  });
  return { text, sources };
}

export function sourcesOf(reference: Reference, labels: unknown): WebSource[] {
  if (!Array.isArray(labels)) return [];
  const out: WebSource[] = [];
  for (const label of labels) {
    for (const s of reference.sources[String(label).replace(/[[\]\s]/g, "")] ?? []) if (!out.some((x) => x.url === s.url)) out.push(s);
  }
  return out.slice(0, 3);
}

/** 튜터가 표시를 빠뜨려도 출처를 밝히도록, 글 속의 숫자가 올린 자료에는 없고 인터넷 자료에 있으면 그 표지를 찾는다 */
export function detectReferences(text: string, reference: Reference, sourceText: string): string[] {
  const numbers = (text.match(/\d[\d,.]*\d/g) ?? []).filter((n) => !sourceText.includes(n));
  if (numbers.length === 0) return [];
  return reference.text
    .split(/\n\n(?=\[W\d+\])/)
    .filter((block) => numbers.some((n) => new RegExp(`(^|[^\\d.,])${n.replace(/\./g, "\\.")}(?![\\d]|[.,]\\d)`).test(block)))
    .flatMap((block) => block.match(/^\[(W\d+)\]/)?.[1] ?? []);
}

/** 질문·답변 끝에 붙는 출처 링크 */
export function formatSources(sources: WebSource[]): string {
  if (sources.length === 0) return "";
  const links = sources.map((s) => `[${s.title.replace(/[[\]\\]/g, " ").trim()}](${s.url.replace(/\(/g, "%28").replace(/\)/g, "%29")})`);
  return `\n\n참고: ${links.join(" · ")}`;
}

/** 튜터 답변 마지막 줄의 "SOURCES: W1, W2"를 떼어 출처로 바꾼다 */
export function splitUsedSources(answer: string, reference: Reference): { text: string; sources: WebSource[] } {
  const m = answer.match(/\n?\s*SOURCES?\s*:\s*([^\n]*)\s*$/i);
  if (!m) return { text: answer, sources: [] };
  return { text: answer.slice(0, m.index).trim(), sources: sourcesOf(reference, m[1].match(/W\d+/g) ?? []) };
}
