import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { useLocation } from "wouter";
import { getLoginUrl } from "@/const";
import PageHeader from "@/components/PageHeader";
import { Flame, Trophy, Target, BookOpen, TrendingUp, Award } from "lucide-react";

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
          <div key={i} className="w-[14px] text-[10px] text-[var(--subtle)] whitespace-nowrap">{label}</div>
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
                className={`w-[14px] h-[14px] rounded-sm ${intensity(day.count)}`}
              />
            ))}
          </div>
        ))}
      </div>
      {/* Legend */}
      <div className="flex items-center gap-1.5 mt-2">
        <span className="text-[10px] text-[var(--faint)]">적음</span>
        {["bg-[var(--wash)]", "bg-[var(--navy-tint)]", "bg-[var(--navy-mid)]", "bg-[var(--navy)]"].map((c, i) => (
          <div key={i} className={`w-3 h-3 rounded-sm ${c}`} />
        ))}
        <span className="text-[10px] text-[var(--faint)]">많음</span>
      </div>
    </div>
  );
}

// ─── 토픽 숙련도 바 ───────────────────────────────────────────────────────────

function TopicBar({ topic, pct }: { topic: string; pct: number }) {
  const color =
    pct >= 100 ? "var(--success)" : pct >= 60 ? "var(--navy)" : "var(--navy-mid)";
  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <span className="text-sm text-[var(--ink)] truncate max-w-[75%]">{topic}</span>
        <span className="text-xs font-semibold tabular-nums" style={{ color }}>{pct}%</span>
      </div>
      <div className="w-full h-1.5 bg-[var(--wash)] rounded-full overflow-hidden">
        <div
          className="h-1.5 rounded-full transition-all duration-700"
          style={{ width: `${pct}%`, backgroundColor: color }}
        />
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function MyPage() {
  const [, navigate] = useLocation();
  const { isAuthenticated, loading, user } = useAuth();

  const { data: stats, isLoading } = trpc.session.getStats.useQuery(undefined, {
    enabled: isAuthenticated,
  });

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
          className="bg-[var(--ink)] text-white px-6 py-2.5 rounded-lg text-sm font-semibold hover:bg-[var(--ink-2)] transition-colors"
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

  const streakColor = stats.currentStreak >= 3 ? "var(--warning)" : "var(--navy)";

  return (
    <div className="min-h-[100dvh] bg-[var(--paper)] flex flex-col">
      <PageHeader title="MY PAGE" backTo="/dashboard" backLabel="대시보드" />

      <main className="flex-1 max-w-3xl mx-auto px-4 sm:px-8 pt-10 pb-16 w-full">

        <header className="mb-10">
          <h1 className="q-page-title">{user?.name ?? "학습자"}</h1>
          <p className="text-sm text-[var(--subtle)] mt-2">학습 성취 기록</p>
        </header>

        {/* 핵심 수치 */}
        <dl className="grid grid-cols-2 sm:grid-cols-4 bg-card border border-[var(--line)] rounded-2xl overflow-hidden mb-8">
          {[
            {
              icon: <Flame size={16} style={{ color: streakColor }} />,
              value: stats.currentStreak,
              label: "연속 학습",
              unit: "일",
              accent: streakColor,
            },
            {
              icon: <Trophy size={16} className="text-[var(--navy)]" />,
              value: stats.completedSessions,
              label: "완료 세션",
              unit: "회",
              accent: "var(--navy)",
            },
            {
              icon: <Target size={16} className="text-[var(--subtle)]" />,
              value: stats.totalAnswered,
              label: "총 답변",
              unit: "개",
              accent: "var(--ink)",
            },
            {
              icon: <Award size={16} className="text-[var(--subtle)]" />,
              value: stats.longestStreak,
              label: "최장 연속",
              unit: "일",
              accent: "var(--ink)",
            },
          ].map(({ icon, value, label, unit, accent }, k) => (
            <div key={label} className={`p-5 flex flex-col gap-3 ${k % 2 === 1 ? "border-l border-[var(--line)]" : ""} ${k >= 2 ? "border-t sm:border-t-0 border-[var(--line)]" : ""} ${k === 2 ? "sm:border-l" : ""}`}>
              {icon}
              <div>
                <dd className="q-serif text-[1.75rem] font-semibold leading-none" style={{ color: accent }}>
                  {value}<span className="text-sm font-normal text-[var(--faint)] ml-1 font-sans">{unit}</span>
                </dd>
                <dt className="text-xs text-[var(--subtle)] mt-1.5">{label}</dt>
              </div>
            </div>
          ))}
        </dl>

        {/* 활동 히트맵 */}
        <section className="bg-card border border-[var(--line)] rounded-2xl p-6 mb-6">
          <div className="flex items-center gap-2 mb-5">
            <TrendingUp size={15} className="text-[var(--navy)]" />
            <h2 className="text-lg font-semibold">최근 12주 학습 활동</h2>
          </div>
          {stats.dailyActivity.length > 0 ? (
            <ActivityHeatmap data={stats.dailyActivity} />
          ) : (
            <p className="text-sm text-[var(--faint)]">아직 학습 기록이 없습니다.</p>
          )}
        </section>

        {/* 토픽 숙련도 */}
        <section className="bg-card border border-[var(--line)] rounded-2xl p-6 mb-6">
          <div className="flex items-center gap-2 mb-5">
            <BookOpen size={15} className="text-[var(--navy)]" />
            <h2 className="text-lg font-semibold">토픽 숙련도</h2>
            <span className="ml-auto text-[11px] text-[var(--faint)]">기준: 24문답 = 100%</span>
          </div>
          {stats.topicMastery.length > 0 ? (
            <div className="space-y-3">
              {stats.topicMastery.map((t, i) => (
                <TopicBar key={i} topic={t.topic} pct={t.pct} />
              ))}
            </div>
          ) : (
            <p className="text-sm text-[var(--faint)]">완료된 세션이 없습니다.</p>
          )}
        </section>

        {/* QLOOP Profile 바로가기 */}
        <button
          onClick={() => navigate("/profile/socratic")}
          className="w-full py-3.5 border border-[var(--line-strong)] bg-[var(--surface)] text-sm font-medium text-[var(--ink-soft)] hover:border-[var(--faint)] hover:text-[var(--ink)] transition-colors rounded-xl flex items-center justify-center gap-2"
        >
          <Award size={14} />
          QLOOP Profile 상세 보기 (소크라테스 평가)
        </button>
      </main>
    </div>
  );
}
