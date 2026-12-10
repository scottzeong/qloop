import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { useLocation } from "wouter";
import { getLoginUrl } from "@/const";
import PageHeader from "@/components/PageHeader";
import { Flame, Trophy, Target, BookOpen, TrendingUp, Award, ChevronRight } from "lucide-react";
import StatCard from "@/components/StatCard";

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
      <PageHeader title="MY PAGE" backTo="/dashboard" backLabel="대시보드" />

      <main className="flex-1 max-w-3xl mx-auto px-4 sm:px-8 pt-10 pb-16 w-full">

        <header className="mb-6 flex items-center gap-4">
          <span className="w-14 h-14 rounded-2xl bg-[var(--navy)] text-white text-xl font-bold flex items-center justify-center shadow-[0_8px_20px_-8px_rgba(31,58,95,0.6)]">
            {(user?.name ?? "?").slice(0, 1)}
          </span>
          <div>
            <h1 className="q-page-title">{user?.name ?? "학습자"}</h1>
            <p className="text-sm text-[var(--subtle)] mt-0.5">학습 성취 기록</p>
          </div>
        </header>

        {/* 핵심 수치 */}
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 mb-6">
          <StatCard icon={<Flame size={17} />} value={stats.currentStreak} unit="일" label="연속 학습" tone="warning" />
          <StatCard icon={<Trophy size={17} />} value={stats.completedSessions} unit="회" label="완료 세션" />
          <StatCard icon={<Target size={17} />} value={stats.totalAnswered} unit="개" label="총 답변" tone="neutral" />
          <StatCard icon={<Award size={17} />} value={stats.longestStreak} unit="일" label="최장 연속" tone="success" />
        </dl>

        {/* 활동 히트맵 */}
        <section className="q-panel mb-6">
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

        {/* 토픽 숙련도 */}
        <section className="q-panel mb-6">
          <div className="q-panel-head">
            <h2 className="q-panel-title"><span className="q-tile q-tile-sm q-tile-success"><BookOpen size={14} /></span>토픽 숙련도</h2>
            <span className="text-[11px] text-[var(--faint)]">기준: 24문답 = 100%</span>
          </div>
          <div className="q-panel-body">
          {stats.topicMastery.length > 0 ? (
            <div className="space-y-3">
              {stats.topicMastery.map((t, i) => (
                <TopicBar key={i} topic={t.topic} pct={t.pct} />
              ))}
            </div>
          ) : (
            <p className="text-sm text-[var(--faint)]">완료된 세션이 없습니다.</p>
          )}
          </div>
        </section>

        {/* QLOOP Profile 바로가기 */}
        <button
          onClick={() => navigate("/profile/socratic")}
          className="group w-full q-panel px-5 py-4 text-left flex items-center gap-3.5 hover:border-[var(--navy-mid)] transition-colors"
        >
          <span className="q-tile"><Award size={16} /></span>
          <span className="flex-1 text-sm font-semibold text-[var(--ink)] group-hover:text-[var(--navy)] transition-colors">QLoop 프로파일 상세 보기 (소크라테스 평가)</span>
          <ChevronRight size={16} className="text-[var(--faint)] group-hover:text-[var(--navy)] transition-colors" />
        </button>
      </main>
    </div>
  );
}
