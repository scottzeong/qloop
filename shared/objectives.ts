/**
 * 학습목표(LO)·루브릭의 형식과 코드 품질 게이트 (설계서 3.1 / 3.1.1 / 1c)
 *
 * 수준: L1 기초 이해(정의·설명) / L2 심화 추론(근거·관계) / L3 응용·종합(새 상황 적용)
 * 체크포인트: 답변에서 관찰 가능한 행동. critical은 하나라도 놓치면 그 수준 통과 불가.
 */
import type { SourceKey, UnitSource } from "./learningUnits";
import { mergeUnitSources } from "./learningUnits";

export type RubricLevel = "L1" | "L2" | "L3";
export const RUBRIC_LEVELS: RubricLevel[] = ["L1", "L2", "L3"];

export type Checkpoint = { id: string; text: string; critical: boolean };
export type Rubric = Record<RubricLevel, Checkpoint[]>;

export type ObjectiveDraft = {
  id: string;
  position: number;
  title: string;
  statement: string;
  importance: "core" | "supporting";
  sources: UnitSource[];
  rubric: Rubric;
  /** 튜터 노트 (학습자에게 보이지 않음): 예상 오개념과 이 단원 안의 핵심 연결 — 질문 설계·평가에 쓰인다 */
  notes?: TutorNotes;
};

export type TutorNotes = { misconceptions: string[]; connections: string[] };

/** 내용 없이 "정의를 설명한다"류로만 쓴 체크포인트 (무엇을 이해해야 하는지가 빠짐) */
const CONTENTLESS_CHECKPOINT = /(의\s*(정의|개념|의미|특징)(를|을)|에\s*대(해|하여))\s*(각각\s*)?(정확히\s*|간단히\s*|자신의 말로\s*|명확히\s*)?(설명|서술)한다\.?$/;

/**
 * 무엇을 설명할지(이유·관계·과정…)만 말하고 그 내용은 없는 기준 (2026-12-11 확장).
 * 예: "희소성이 존재하기 때문에 사람들이 선택을 해야 하는 이유를 설명한다", "선택의 문제가 어떻게 발생하는지 논한다".
 * 내용을 담은 기준은 "~다는 관계", "~임을/~함을 설명한다"처럼 내용 절이 있으므로 제외한다.
 */
const SLOT_NOUN = "(이유|원인|과정|방법|영향|역할|필요성|중요성|차이|차이점|관계|원리|효과|결과|의미|특징|조건|방식|문제점)";
const VERB_END = "(설명|서술|논|논증|제시|말|분석|비교)(한다|할 수 있다)\\.?$";
const SLOT_ONLY = new RegExp(`(는|은|한|된|인|할|일|던|운)\\s+${SLOT_NOUN}(를|을)\\s*([^\\s]+\\s+){0,2}${VERB_END}`);
// "어떻게 ~하는지 논한다"처럼 설명 동사로 끝나는 경우만 (적용 수준의 "어떤 판단이 합리적인지 제시한다" 등 판단·예측 과제는 제외)
const OPEN_QUESTION = /(어떻게|왜|무엇|어떤|어느)[^.]*?(는지|은지|인지|할지|한지|을지)\s*([^\s]+\s+){0,2}(설명|서술|논|논증)(한다|할 수 있다)\.?$/;
const BARE_SHORT = new RegExp(VERB_END);
/** 내용 절 표지: "~다는/~라는", "~임을/~함을/~음을" 같은 명사절 */
const CONTENT_CLAUSE = /(다는|라는|이라는|냐는|다고|라고|이라고|냐고|(음|임|함|됨|짐|김|림|침|남|감)을)\s/;

export function isContentlessCheckpoint(text: string): boolean {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= 32 && CONTENTLESS_CHECKPOINT.test(t)) return true;
  if (CONTENT_CLAUSE.test(t + " ")) return false;
  return SLOT_ONLY.test(t) || OPEN_QUESTION.test(t) || (t.length <= 25 && BARE_SHORT.test(t));
}

export function parseTutorNotes(raw: unknown): TutorNotes {
  const list = (v: unknown) =>
    (Array.isArray(v) ? v : [])
      .map((x) => (typeof x === "string" ? x.trim() : ""))
      .filter((x) => x.length >= 4)
      .slice(0, 5)
      .map((x) => x.slice(0, 240));
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return { misconceptions: list(r.misconceptions), connections: list(r.connections ?? r.keyConnections) };
}

export const MAX_CHECKPOINTS_PER_LEVEL = 4;
const MIN_CHECKPOINT_CHARS = 8;

/**
 * 학습 단위가 다루는 원문 분량(추정)에 맞는 학습목표 개수 권장 범위.
 * 원문 조각 하나에 주제 여러 개가 함께 들어 있으므로 조각 전체가 아니라 단위의 몫(estimateUnitChars)으로 정한다
 * (첫 실측: 주제당 약 500자인데 조각 5,000자 기준으로 3~6개를 권장 → 짧은 주제에 질문 8~13개).
 */
export function objectiveCountRange(unitChars: number): { min: number; max: number } {
  if (unitChars < 900) return { min: 1, max: 2 };
  if (unitChars < 2000) return { min: 2, max: 3 };
  if (unitChars < 4000) return { min: 2, max: 4 };
  return { min: 3, max: 6 };
}

/**
 * 검사에서 강제하는 개수 범위.
 * 최소 개수는 강제하지 않는다(좁은 주제가 부당하게 반려되므로 — 첫 실측: "기회비용" 단위 3회 반려).
 * 최대 개수는 권장 범위 + 1까지 허용한다 (짧은 주제에 목표가 지나치게 많아지는 것을 막는다).
 */
export const OBJECTIVE_COUNT_LIMITS = { min: 1, max: 6 } as const;

export function objectiveCountLimits(range?: { min: number; max: number }): { min: number; max: number } {
  return { min: OBJECTIVE_COUNT_LIMITS.min, max: range ? Math.min(OBJECTIVE_COUNT_LIMITS.max, range.max + 1) : OBJECTIVE_COUNT_LIMITS.max };
}

type AnyNode = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const arr = (v: unknown): AnyNode[] =>
  Array.isArray(v) ? (v.filter((x) => !!x && typeof x === "object") as AnyNode[]) : [];
const norm = (s: string) => s.replace(/\s+/g, "").toLowerCase();

export type GateResult = { ok: boolean; objectives: ObjectiveDraft[]; issues: string[] };

/** 근거 표지를 "S숫자"로 정규화한다: "S1", "[[S1]]", "s 2", 3, "3" 모두 인식 */
export function normalizeSourceKeys(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : raw === undefined || raw === null ? [] : [raw];
  const out: string[] = [];
  for (const v of list) {
    if (typeof v === "number") {
      if (Number.isInteger(v) && v > 0) out.push(`S${v}`);
      continue;
    }
    const text = String(v);
    const matches = text.match(/S\s*(\d+)/gi);
    const numbers = matches ? matches.map((m) => Number(m.replace(/\D/g, ""))) : /^\s*\d+\s*$/.test(text) ? [Number(text)] : [];
    for (const n of numbers) if (n > 0) out.push(`S${n}`);
  }
  return out;
}

/**
 * 모델 출력({ objectives: [...] })을 검증하고 정규화한다.
 * 실패 사유(issues)는 재생성 프롬프트에 그대로 돌려준다.
 */
export function validateObjectives(
  raw: unknown,
  ctx: { sourceKeys: SourceKey[]; sourceChars: number; range?: { min: number; max: number } }
): GateResult {
  const issues: string[] = [];
  const list = arr((raw as AnyNode | null)?.objectives);
  const range = objectiveCountLimits(ctx.range);
  if (list.length < range.min || list.length > range.max) {
    issues.push(`학습목표는 ${range.min}~${range.max}개여야 합니다 (현재 ${list.length}개).`);
  }

  const keyMap = new Map(ctx.sourceKeys.map((k) => [k.key, k]));
  const usedKeys = new Set<string>();
  const seenTitles = new Set<string>();
  const objectives: ObjectiveDraft[] = [];

  list.forEach((o, i) => {
    const n = i + 1;
    const title = str(o.title);
    const statement = str(o.statement);
    const importance = o.importance === "core" || o.importance === "supporting" ? o.importance : null;
    if (title.length < 2) issues.push(`목표 ${n}: 제목이 비어 있습니다.`);
    if (statement.length < 10) issues.push(`목표 ${n}: 학습자가 할 수 있어야 하는 행동을 한 문장으로 쓰세요.`);
    if (!importance) issues.push(`목표 ${n}: importance는 core 또는 supporting이어야 합니다.`);
    if (title && seenTitles.has(norm(title))) issues.push(`목표 ${n}: 다른 목표와 제목이 중복됩니다.`);
    if (title) seenTitles.add(norm(title));

    const rawRubric = (o.rubric && typeof o.rubric === "object" ? o.rubric : {}) as AnyNode;
    const rubric = {} as Rubric;
    for (const level of RUBRIC_LEVELS) {
      const cps = arr(rawRubric[level]);
      if (cps.length < 1 || cps.length > MAX_CHECKPOINTS_PER_LEVEL) {
        issues.push(`목표 ${n} ${level}: 체크포인트는 1~${MAX_CHECKPOINTS_PER_LEVEL}개여야 합니다.`);
      }
      const normalized = cps.slice(0, MAX_CHECKPOINTS_PER_LEVEL).map((c, j) => ({
        id: `${level}-${j + 1}`,
        text: str(c.text),
        critical: c.critical === true,
      }));
      if (normalized.some((c) => c.text.length < MIN_CHECKPOINT_CHARS)) {
        issues.push(`목표 ${n} ${level}: 비어 있거나 너무 짧은 체크포인트가 있습니다.`);
      }
      for (const c of normalized) {
        if (c.text.length >= MIN_CHECKPOINT_CHARS && isContentlessCheckpoint(c.text)) {
          issues.push(`목표 ${n} ${c.id}: "${c.text}" — 무엇을 설명할지만 있고 내용이 없습니다. 그 이유·관계·과정이 무엇인지를 기준 안에 직접 쓰세요 (나쁜 예: "희소성 때문에 선택해야 하는 이유를 설명한다" → 좋은 예: "원하는 것을 모두 가질 만큼 자원이 없으므로 하나를 얻으려면 다른 것을 포기해야 함을 설명한다").`);
        }
      }
      if (normalized.length > 0 && !normalized.some((c) => c.critical)) {
        // 모델이 critical 표시를 빠뜨린 경우: 가장 먼저 쓴(가장 중요한) 체크포인트를 핵심으로 본다
        normalized[0].critical = true;
      }
      rubric[level] = normalized;
    }

    const valid = Array.from(new Set(normalizeSourceKeys(o.sources))).filter((k) => keyMap.has(k));
    if (valid.length === 0 && ctx.sourceKeys.length === 1) valid.push(ctx.sourceKeys[0].key);
    if (valid.length === 0) issues.push(`목표 ${n}: 근거 원문(sources: "S1" 등)을 최소 1개 표시하세요.`);
    valid.forEach((k) => usedKeys.add(k));

    objectives.push({
      id: `lo${n}`,
      position: n,
      title,
      statement,
      importance: importance ?? "supporting",
      sources: mergeUnitSources(valid.map((k) => ({ documentId: keyMap.get(k)!.documentId, chunkIdx: [keyMap.get(k)!.chunkIdx] }))),
      rubric,
      notes: parseTutorNotes({ misconceptions: o.misconceptions, connections: o.connections ?? o.keyConnections }),
    });
  });

  if (list.length > 0 && !list.some((o) => o.importance === "core")) {
    issues.push("핵심(core) 학습목표가 최소 1개 필요합니다.");
  }

  // 커버리지: 이 단위의 근거 원문이 학습목표에 빠짐없이 쓰였는가 (근거가 많은 단위는 절반 이상)
  if (ctx.sourceKeys.length > 0) {
    const needed = ctx.sourceKeys.length <= 3 ? ctx.sourceKeys.length : Math.ceil(ctx.sourceKeys.length / 2);
    if (usedKeys.size < needed) {
      const missing = ctx.sourceKeys.filter((k) => !usedKeys.has(k.key)).map((k) => k.key);
      issues.push(`근거 원문 중 학습목표에 연결되지 않은 부분이 있습니다: ${missing.join(", ")}`);
    }
  }

  return { ok: issues.length === 0, objectives, issues };
}

/**
 * AI 점검 결과 파싱: { ok, issues[] }.
 * 판정은 ok 값으로 한다 — 점검 모델이 "적합함" 같은 의견을 issues에 섞어도 ok=true면 통과.
 * ok가 boolean이 아니면 형식 오류로 통과시키지 않는다.
 */
export function parseReview(raw: unknown): { ok: boolean; issues: string[] } {
  const r = (raw && typeof raw === "object" ? raw : {}) as AnyNode;
  const issues = Array.isArray(r.issues)
    ? (r.issues as unknown[])
        .map((x) => (typeof x === "string" ? x : x && typeof x === "object" ? JSON.stringify(x) : ""))
        .filter(Boolean)
    : [];
  if (typeof r.ok !== "boolean") return { ok: false, issues: issues.length ? issues : ["점검 결과 형식이 올바르지 않습니다."] };
  return { ok: r.ok, issues };
}
