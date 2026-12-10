/**
 * 문서 분석 범위(coverage) 기록/표시용 순수 유틸.
 *
 * 구조 분석은 LLM 입력 길이 제한 때문에 문서의 앞부분만 사용한다.
 * 이 모듈은 "전체 몇 자 중 몇 자가 분석에 반영됐는지"를 구조(JSON)에 함께 저장하고,
 * 화면에 안내하기 위한 문구를 만든다. (DB 컬럼 추가 없이 documents.structure JSON에 기록)
 */

/** 개별 문서 구조 분석에 사용되는 최대 글자 수 */
export const DOC_ANALYSIS_CHAR_LIMIT = 25000;
/** 그룹 통합 분석: 문서당 최대 글자 수 */
export const GROUP_DOC_CHAR_LIMIT = 30000;
/** 그룹 통합 분석: 합계 최대 글자 수 */
export const GROUP_COMBINED_CHAR_LIMIT = 60000;

export type AnalysisCoverage = {
  /** 추출된 전체 글자 수 */
  sourceChars: number;
  /** 분석에 실제로 반영된 글자 수 */
  analyzedChars: number;
};

export function buildAnalysisCoverage(sourceChars: number, analyzedChars: number): AnalysisCoverage {
  const source = Math.max(0, Math.floor(sourceChars));
  const analyzed = Math.min(source, Math.max(0, Math.floor(analyzedChars)));
  return { sourceChars: source, analyzedChars: analyzed };
}

/** 개별 문서: 앞 DOC_ANALYSIS_CHAR_LIMIT자까지 반영 */
export function computeDocumentCoverage(textLength: number): AnalysisCoverage {
  return buildAnalysisCoverage(textLength, Math.min(textLength, DOC_ANALYSIS_CHAR_LIMIT));
}

/**
 * 그룹: 문서당 GROUP_DOC_CHAR_LIMIT, 합계 GROUP_COMBINED_CHAR_LIMIT까지 반영.
 * (문서 제목 머리글·구분선 등 수백 자의 오버헤드는 무시한 근사값)
 */
export function computeGroupCoverage(textLengths: number[]): AnalysisCoverage {
  const source = textLengths.reduce((sum, n) => sum + Math.max(0, n), 0);
  const perDocAnalyzed = textLengths.reduce((sum, n) => sum + Math.min(Math.max(0, n), GROUP_DOC_CHAR_LIMIT), 0);
  return buildAnalysisCoverage(source, Math.min(perDocAnalyzed, GROUP_COMBINED_CHAR_LIMIT));
}

/**
 * 그룹(문서별 구조 병합 방식): 각 문서의 분석 범위를 합산한다.
 * 범위 정보가 없는 문서(예전 방식 분석)가 하나라도 있으면 null (정확한 합계를 알 수 없음).
 */
export function sumCoverages(list: Array<AnalysisCoverage | null | undefined>): AnalysisCoverage | null {
  if (list.length === 0) return null;
  let source = 0;
  let analyzed = 0;
  for (const c of list) {
    if (!c) return null;
    source += c.sourceChars;
    analyzed += c.analyzedChars;
  }
  return buildAnalysisCoverage(source, analyzed);
}

/** 구조 JSON에서 분석 범위를 읽는다 (없거나 형식이 틀리면 null) */
export function readAnalysisCoverage(structure: unknown): AnalysisCoverage | null {
  return readCoverage(structure);
}

export type CoverageScope = "document" | "group";

export type CoverageInfo =
  /** 구조가 없음(분석 전) */
  | { kind: "none" }
  /** 전체가 분석에 반영됨 */
  | { kind: "complete"; title: string }
  /** 일부만 반영됨 (뒷부분 누락) */
  | { kind: "partial"; title: string; detail: string; percent: number; sourceChars: number; analyzedChars: number }
  /** 범위 정보가 기록되지 않은 이전 방식 분석 */
  | { kind: "legacy"; title: string; detail: string };

const fmt = (n: number) => n.toLocaleString("ko-KR");

function readCoverage(structure: unknown): AnalysisCoverage | null {
  if (!structure || typeof structure !== "object") return null;
  const c = (structure as Record<string, unknown>).analysisCoverage;
  if (!c || typeof c !== "object") return null;
  const { sourceChars, analyzedChars } = c as Record<string, unknown>;
  if (typeof sourceChars !== "number" || typeof analyzedChars !== "number") return null;
  if (!Number.isFinite(sourceChars) || !Number.isFinite(analyzedChars)) return null;
  return buildAnalysisCoverage(sourceChars, analyzedChars);
}

export function describeAnalysisCoverage(structure: unknown, scope: CoverageScope = "document"): CoverageInfo {
  if (!structure || typeof structure !== "object") return { kind: "none" };

  const coverage = readCoverage(structure);

  if (!coverage) {
    return {
      kind: "legacy",
      title:
        scope === "group"
          ? `분석 범위: 문서당 앞 ${fmt(GROUP_DOC_CHAR_LIMIT)}자, 합계 ${fmt(GROUP_COMBINED_CHAR_LIMIT)}자까지 반영`
          : `분석 범위: 앞 ${fmt(DOC_ANALYSIS_CHAR_LIMIT)}자까지 반영`,
      detail:
        "이전 방식으로 분석되어 정확한 범위 정보가 없습니다. 자료가 위 분량보다 길다면 뒷부분은 학습 구조와 질문에 반영되지 않았을 수 있습니다. 다시 분석하면 정확한 범위가 표시됩니다.",
    };
  }

  if (coverage.analyzedChars >= coverage.sourceChars) {
    return { kind: "complete", title: `전체 ${fmt(coverage.sourceChars)}자 분석됨` };
  }

  const raw = Math.floor((coverage.analyzedChars / coverage.sourceChars) * 100);
  const percent = Math.min(99, Math.max(1, raw));
  const workaround =
    scope === "group"
      ? `그룹 안의 각 문서는 앞 ${fmt(DOC_ANALYSIS_CHAR_LIMIT)}자까지 분석됩니다. 긴 문서는 ${fmt(DOC_ANALYSIS_CHAR_LIMIT)}자 이하로 나눠서 그룹에 올려 주세요.`
      : `긴 자료는 ${fmt(DOC_ANALYSIS_CHAR_LIMIT)}자 이하로 나눠 문서를 따로 올리면 전체를 학습할 수 있습니다.`;

  return {
    kind: "partial",
    title: `분석 범위: 전체 ${fmt(coverage.sourceChars)}자 중 ${fmt(coverage.analyzedChars)}자 (${percent}%)`,
    detail: `뒷부분은 학습 구조와 질문에 반영되지 않았습니다. ${workaround}`,
    percent,
    sourceChars: coverage.sourceChars,
    analyzedChars: coverage.analyzedChars,
  };
}
