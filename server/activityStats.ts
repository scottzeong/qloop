/** 학습 성취 화면의 연속 학습일·활동 기록 — 순수 함수. 날짜는 모두 한국 시간 기준 */
import { DAY_MS, koreaDayKey, koreaWeekday } from "../shared/koreaTime";

export function buildActivityStats(activities: Array<Date | string>, now: Date) {
  const perDay = new Map<string, number>();
  for (const at of activities) {
    const key = koreaDayKey(at);
    perDay.set(key, (perDay.get(key) ?? 0) + 1);
  }
  const keyAgo = (days: number) => koreaDayKey(now.getTime() - days * DAY_MS);

  // 오늘부터 거슬러 올라가며 센다. 오늘 활동이 없으면 현재 연속은 0
  let currentStreak = 0;
  while (currentStreak < 365 && perDay.has(keyAgo(currentStreak))) currentStreak++;
  let longestStreak = 0;
  let run = 0;
  for (let i = 0; i < 365; i++) {
    run = perDay.has(keyAgo(i)) ? run + 1 : 0;
    longestStreak = Math.max(longestStreak, run);
  }

  // 최근 12주: 주(일요일 시작)마다 학습한 날 수
  const weekday = koreaWeekday(now);
  const weeklyActivity = Array.from({ length: 12 }, (_, n) => {
    const startAgo = weekday + (11 - n) * 7;
    const days = Array.from({ length: 7 }, (_, d) => koreaDayKey(now.getTime() - (startAgo - d) * DAY_MS));
    return { date: days[0], count: days.filter((k) => perDay.has(k)).length };
  });
  // 최근 84일: 날짜별 세션 수
  const dailyActivity = Array.from({ length: 84 }, (_, n) => {
    const date = keyAgo(83 - n);
    return { date, count: perDay.get(date) ?? 0 };
  });
  return { currentStreak, longestStreak, weeklyActivity, dailyActivity };
}
