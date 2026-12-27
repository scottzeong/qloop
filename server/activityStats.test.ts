import { describe, expect, it } from "vitest";
import { koreaDayKey, koreaDaysBetween } from "../shared/koreaTime";
import { buildActivityStats } from "./activityStats";

describe("한국 시간 날짜", () => {
  it("오전 9시 이전도 한국 날짜로 센다", () => {
    expect(koreaDayKey("2026-12-26T23:30:00Z")).toBe("2026-12-27"); // 한국 27일 08:30
    expect(koreaDaysBetween("2026-12-26T14:59:00Z", "2026-12-26T15:01:00Z")).toBe(1); // 자정을 넘김
  });
});

describe("buildActivityStats", () => {
  const now = new Date("2026-12-27T00:30:00Z"); // 한국 27일(일) 09:30
  it("아침 학습을 그날로 세어 연속 학습일이 끊기지 않는다", () => {
    const s = buildActivityStats(["2026-12-26T23:00:00Z", "2026-12-25T22:00:00Z", "2026-12-25T01:00:00Z"], now); // 27, 26, 25일
    expect(s.currentStreak).toBe(3);
    expect(s.dailyActivity).toHaveLength(84);
    expect(s.dailyActivity.at(-1)).toEqual({ date: "2026-12-27", count: 1 });
    expect(s.weeklyActivity).toHaveLength(12);
    expect(s.weeklyActivity.at(-1)).toEqual({ date: "2026-12-27", count: 1 });
    expect(s.weeklyActivity.at(-2)).toEqual({ date: "2026-12-20", count: 2 });
  });
  it("끊긴 뒤의 예전 기록은 현재 연속이 아니라 최장 연속에만 센다", () => {
    const s = buildActivityStats(["2026-12-27T00:00:00Z", "2026-12-20T03:00:00Z", "2026-12-19T03:00:00Z", "2026-12-18T03:00:00Z"], now);
    expect(s).toMatchObject({ currentStreak: 1, longestStreak: 3 });
  });
});
