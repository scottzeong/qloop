import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { getLoginUrl } from "@/const";
import PageHeader from "@/components/PageHeader";
import { Flame, Trophy, Target, BookOpen, TrendingUp, Award } from "lucide-react";
import StatCard from "@/components/StatCard";
import UnitProgressBar, { unitProgressText } from "@/components/UnitProgressBar";

// ─── 84일 히트맵 (GitHub-style) ──────────────────────────────────────────────

function ActivityHeatmap({ data }: { data: Array<{ date: string; count: number }> }) {
  const weeks: Array<typeof data> = [];
  for (let i = 0; i < data.length; i += 7) {
    weeks.push(data.slice(i, i + 7));
  }

  const intensity = (count: number) => {
    if (count === 0) return "bg-[var(--wash)]";
    if (count === 1) return "bg-[var(--navy-tint)]";
    if (count === 2) return "bg-[var(--navy-mid)]";
    return "bg-[var(--navy)]";
  };

  const monthLabels: string[] = [];
  let lastMonth = "";
  weeks.forEach((week) => {
    const month = new Date(week[0]?.date ?? "").toLocaleDateString("ko-KR", { month: "short" });
    monthLabels.push(month !== lastMonth ? month : "");
    lastMonth = month;
  });

  return (
    <div className="overflow-x-auto">
      {/* Month labels */}
      <div className="flex gap-1 mb-1 pl-0">
        {monthLabels.map((label, i) => (
          <div key={i} className="w-5 text-micro text-[var(--subtle)] whitespace-nowrap">{label}</div>
        ))}
      </div>
      {/* Grid */}
      <div className="flex gap-1">
        {weeks.map((week, wi) => (
          <div key={wi} className="flex flex-col gap-1">
            {week.map((day, di) => (
              <div
                key={di}
                title={`${day.date}: ${day.count}세션`}
                className={`w-5 h-5 rounded-sm ${intensity(day.count)}`}
              />
            ))}
          </div>
        ))}
      </div>
      {/* Legend */}
      <div className="flex items-center gap-1.5 mt-2">
        <span className="text-micro text-[var(--faint)]">적음</span>
        {["bg-[var(--wash)]", "bg-[var(--navy-tint)]", "bg-[var(--navy-mid)]", "bg-[var(--navy)]"].map((c, i) => (
          <div key={i} className={`w-3 h-3 rounded-sm ${c}`} />
        ))}
        <span className="text-micro text-[var(--faint)]">많음</span>
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function MyPage() {
  const { isAuthenticated, loading, user } = useAuth();

  const { data: stats, isLoading } = trpc.session.getStats.useQuery(undefined, {
    enabled: isAuthenticated,
  });
  const { data: units, isError: unitsFailed } = trpc.session.unitProgress.useQuery(undefined, { enabled: isAuthenticated });

  if (loading) {
    return (
      <div className="min-h-[100dvh] bg-[var(--paper)] flex items-center justify-center">
        <div className="flex items-center gap-3">
          <div className="w-2.5 h-2.5 rounded-full animate-pulse bg-[var(--navy)]" />
          <span className="text-sm text-[var(--subtle)]">로딩 중</span>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="min-h-[100dvh] bg-[var(--paper)] flex flex-col items-center justify-center gap-4">
        <p className="text-sm text-[var(--subtle)]">로그인이 필요합니다</p>
        <a
          href={getLoginUrl()}
          className="bg-[var(--navy)] text-white px-6 py-2.5 rounded-lg text-sm font-semibold hover:bg-[var(--navy-dark)] transition-colors"
        >
          로그인
        </a>
      </div>
    );
  }

  if (isLoading || !stats) {
    return (
      <div className="min-h-[100dvh] bg-[var(--paper)] flex items-center justify-center">
        <div className="flex items-center gap-3">
          <div className="w-2.5 h-2.5 rounded-full animate-pulse bg-[var(--navy)]" />
          <span className="text-sm text-[var(--subtle)]">로딩 중</span>
        </div>
      </div>
    );
  }


  return (
    <div className="min-h-[100dvh] bg-[var(--paper)] flex flex-col">
      <PageHeader />

      <main className="q-page">

        <header className="mb-8">
          <p className="q-eyebrow mb-1.5">{user?.name ?? "학습자"}</p>
          <h1 className="q-page-title">학습 성취</h1>
        </header>

        {/* 핵심 수치 */}
        <dl className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4 xl:gap-6 mb-8">
          <StatCard icon={<Flame size={17} />} value={stats.currentStreak} unit="일" label="연속 학습" tone="warning" />
          <StatCard icon={<Trophy size={17} />} value={stats.completedSessions} unit="회" label="완료 세션" />
          <StatCard icon={<Target size={17} />} value={stats.totalAnswered} unit="개" label="총 답변" tone="neutral" />
          <StatCard icon={<Award size={17} />} value={stats.longestStreak} unit="일" label="최장 연속" tone="success" />
        </dl>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 xl:gap-8 items-start">
        {/* 활동 히트맵 */}
        <section className="q-panel">
          <div className="q-panel-head">
            <h2 className="q-panel-title"><span className="q-tile q-tile-sm"><TrendingUp size={14} /></span>최근 12주 학습 활동</h2>
          </div>
          <div className="q-panel-body">
          {stats.dailyActivity.length > 0 ? (
            <ActivityHeatmap data={stats.dailyActivity} />
          ) : (
            <p className="text-sm text-[var(--faint)]">아직 학습 기록이 없습니다.</p>
          )}
          </div>
        </section>

        {/* 단원별 숙달 진도 */}
        <section className="q-panel">
          <div className="q-panel-head">
            <h2 className="q-panel-title"><span className="q-tile q-tile-sm q-tile-success"><BookOpen size={14} /></span>단원별 숙달 진도</h2>
            <span className="text-xs text-[var(--subtle)]">1칸 = 학습목표 하나의 한 단계</span>
          </div>
          <div className="q-panel-body">
          {units && units.length > 0 ? (
            <ul className="space-y-5">
              {units.map((u) => (
                <li key={`${u.ownerType}:${u.ownerId}:${u.unitId}`}>
                  <div className="flex items-baseline justify-between gap-4 mb-1.5">
                    <span className="text-sm font-semibold text-[var(--ink)] truncate">{u.title}</span>
                    <span className="text-xs text-[var(--ink-soft)] tabular-nums whitespace-nowrap">{unitProgressText(u)}</span>
                  </div>
                  <UnitProgressBar progress={u} />
                  <p className="text-xs text-[var(--subtle)] mt-1.5">
                    {u.topicStatus === "mastered" ? "숙달" : u.topicStatus === "completed_with_gaps" ? "학습 마침 · 복습할 부분 있음" : "학습 중"}
                    {u.reviewDue ? " · 오늘 복습할 차례" : u.reviewDueAt ? ` · 다음 복습 ${new Date(u.reviewDueAt).toLocaleDateString("ko-KR", { month: "long", day: "numeric", timeZone: "Asia/Seoul" })}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-[var(--subtle)]">
              {unitsFailed ? "진도를 불러오지 못했습니다. 잠시 후 다시 열어 주세요." : units ? "아직 학습한 단원이 없습니다." : "불러오는 중"}
            </p>
          )}
          </div>
        </section>

        </div>
      </main>
    </div>
  );
}
