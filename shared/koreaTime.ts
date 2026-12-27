/** 한국 시간(UTC+9, 서머타임 없음) 기준 날짜. 서버는 UTC로 돌아가므로 "오늘"은 여기서 계산한다 */
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;

/** 한국 날짜 "YYYY-MM-DD" */
export function koreaDayKey(at: Date | string | number): string {
  return new Date(new Date(at).getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
}

/** 한국 요일 (0 = 일요일) */
export function koreaWeekday(at: Date | string | number): number {
  return new Date(new Date(at).getTime() + KST_OFFSET_MS).getUTCDay();
}

/** 두 시각 사이의 한국 날짜 차이 (같은 날 = 0) */
export function koreaDaysBetween(from: Date | string | number, to: Date | string | number): number {
  return Math.round((Date.parse(koreaDayKey(to)) - Date.parse(koreaDayKey(from))) / DAY_MS);
}
