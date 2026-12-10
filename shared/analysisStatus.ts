/**
 * 분석 진행 상태 비교 유틸.
 *
 * 문서 상세 화면은 분석 중에 가벼운 상태 엔드포인트(getAnalysisStatus)만 폴링하고,
 * 상태가 바뀌었을 때만 문서 전체를 다시 불러온다.
 * (React Query v5에서는 useQuery의 onSuccess가 제거되어, 이 비교를 useEffect에서 한다)
 */

export type AnalysisStatusSnapshot = {
  analysisStatus?: string | null;
  analysisStep?: string | null;
  contextaStatus?: string | null;
  contextaStep?: string | null;
};

const FIELDS: Array<keyof AnalysisStatusSnapshot> = [
  "analysisStatus",
  "analysisStep",
  "contextaStatus",
  "contextaStep",
];

/**
 * 폴링한 상태가 화면에 표시 중인 문서와 다르면 true.
 * null과 undefined는 같은 값으로 본다 (없는 필드 때문에 재조회가 반복되지 않도록).
 */
export function hasAnalysisStatusChanged(
  polled: AnalysisStatusSnapshot | null | undefined,
  shown: AnalysisStatusSnapshot | null | undefined
): boolean {
  if (!polled || !shown) return false;
  return FIELDS.some((f) => (polled[f] ?? null) !== (shown[f] ?? null));
}
