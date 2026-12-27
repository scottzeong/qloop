import { useState } from "react";
import { toast } from "sonner";
import { useLocation } from "wouter";
import { CheckCircle2, ChevronRight, FileText, Plus, Sparkles, Target } from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { getLoginUrl } from "@/const";
import { trpc } from "@/lib/trpc";
import PageHeader from "@/components/PageHeader";
import StatCard from "@/components/StatCard";
import MaterialsTable, { isInProgress, toMaterialRows } from "@/components/MaterialsTable";
import { LEVEL_LABELS, LevelSteps } from "@/components/MasteryLevels";

type Filter = "all" | "progress" | "groups";
const MAX_ROWS = 8;

export default function Dashboard() {
  const { loading, isAuthenticated } = useAuth();
  const [, navigate] = useLocation();
  const [filter, setFilter] = useState<Filter>("all");

  const { data: documents, refetch: refetchDocs } = trpc.document.list.useQuery(undefined, {
    enabled: isAuthenticated,
    // 분석 중인 문서가 있을 때만 3초 폴링
    refetchInterval: (query) => ((query.state.data as Array<{ analysisStatus: string }> | undefined)?.some((d) => d.analysisStatus === "analyzing") ? 3000 : false),
  });
  const { data: groups } = trpc.group.list.useQuery(undefined, { enabled: isAuthenticated });
  const { data: sessions } = trpc.session.list.useQuery(undefined, { enabled: isAuthenticated });
  const { data: overview, isLoading: overviewLoading } = trpc.session.overview.useQuery(undefined, { enabled: isAuthenticated });
  const { data: reviewReminders } = trpc.session.getReviewReminders.useQuery(undefined, {
    enabled: isAuthenticated,
    refetchInterval: 5 * 60 * 1000,
  });
  const resumeSession = trpc.session.resume.useMutation();
  const startReview = async (sessionId: number) => {
    if (resumeSession.isPending) return;
    try {
      const r = await resumeSession.mutateAsync({ sessionId });
      navigate(`/sessions/${r.sessionId}`);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "복습을 시작하지 못했습니다.");
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--paper)] flex items-center justify-center">
        <span className="text-sm text-[var(--subtle)] font-medium">로딩 중</span>
      </div>
    );
  }
  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-[var(--paper)] flex flex-col items-center justify-center gap-4">
        <p className="text-sm text-[var(--subtle)]">로그인이 필요합니다</p>
        <a href={getLoginUrl()} className="pm-btn pm-btn-primary">로그인</a>
      </div>
    );
  }

  const rows = toMaterialRows(documents, groups, sessions, overview?.owners);
  const progressCount = rows.filter(isInProgress).length;
  const groupCount = rows.filter((r) => r.type === "group").length;
  const shown = rows.filter((r) => (filter === "progress" ? isInProgress(r) : filter === "groups" ? r.type === "group" : true));
  const openSessions = sessions?.filter((s) => s.status === "active" || s.status === "paused") ?? [];
  const cells = overview?.cells ?? { passed: 0, assisted: 0 };
  const current = overview?.current ?? null;

  return (
    <div className="min-h-screen">
      <PageHeader />
      <main className="q-page">
        <header className="flex flex-wrap items-end justify-between gap-4 mb-8">
          <div>
            <p className="q-eyebrow mb-1.5">
              {new Date().toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric", weekday: "long" })}
            </p>
            <h1 className="q-page-title">학습 현황</h1>
          </div>
          <button type="button" onClick={() => navigate("/materials?view=upload")} className="pm-btn pm-btn-primary">
            <Plus size={18} /> 학습자료 등록
          </button>
        </header>

        <dl className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4 xl:gap-6 mb-8">
          <StatCard
            icon={<Target size={18} />}
            label="통과한 학습 목표"
            value={overview?.objectives.passed ?? "–"}
            unit={overview ? ` / ${overview.objectives.total}` : undefined}
            note="학습을 시작한 단원 기준"
          />
          <StatCard
            icon={<CheckCircle2 size={18} />}
            tone="success"
            label="스스로 통과한 비율"
            value={cells.passed > 0 ? Math.round(((cells.passed - cells.assisted) / cells.passed) * 100) : "–"}
            unit={cells.passed > 0 ? "%" : undefined}
            note={cells.passed > 0 ? `힌트 도움으로 통과한 단계 ${cells.assisted}개` : "단계를 통과하면 표시됩니다"}
          />
          <StatCard
            icon={<Sparkles size={18} />}
            tone="warning"
            label="진행 중 세션"
            value={sessions ? openSessions.length : "–"}
            note={`완료한 세션 ${sessions?.filter((s) => s.status === "completed").length ?? 0}개`}
          />
          <StatCard icon={<FileText size={18} />} tone="neutral" label="학습자료" value={documents?.length ?? "–"} note={`학습그룹 ${groups?.length ?? 0}개`} />
        </dl>

        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_400px] gap-6 xl:gap-8 items-start">
          <div className="space-y-6 xl:space-y-8 min-w-0">
            {/* 이어서 학습하기 */}
            <section className="q-panel p-6 sm:p-8">
              {current ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
                    <div className="min-w-0">
                      <p className="q-eyebrow text-[var(--navy)] mb-1">이어서 학습하기{current.ownerTitle ? ` · ${current.ownerTitle}` : ""}</p>
                      <h2 className="text-xl font-bold">{current.topicTitle ?? "학습 세션"}</h2>
                    </div>
                    <button type="button" onClick={() => navigate(`/sessions/${current.sessionId}`)} className="pm-btn pm-btn-primary min-h-12 px-6 text-sm">
                      학습 이어가기
                    </button>
                  </div>
                  {current.objective ? (
                    <>
                      <p className="text-base text-[var(--ink-soft)] mb-6 max-w-[900px]">
                        이 단원의 학습 목표 {current.objectiveCount}개 중 {current.objectivePassed}개를 통과했습니다. 다음은{" "}
                        <strong className="font-semibold text-[var(--ink)]">{current.objective.title}</strong>
                        {current.nextLevel ? ` — ${LEVEL_LABELS[current.nextLevel as keyof typeof LEVEL_LABELS]} 단계입니다.` : "입니다."}
                      </p>
                      <LevelSteps levels={current.objective.levels} currentLevel={current.nextLevel} direction="row" />
                    </>
                  ) : (
                    <p className="text-base text-[var(--ink-soft)]">지금까지 {current.answeredQuestions}개의 질문에 답했습니다. 마지막 질문부터 이어서 진행합니다.</p>
                  )}
                </>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="text-xl font-bold mb-1">{overviewLoading ? "학습 현황을 불러오는 중입니다" : "진행 중인 학습이 없습니다"}</h2>
                    {!overviewLoading && (
                      <p className="text-base text-[var(--ink-soft)]">
                        {rows.length > 0 ? "아래 학습자료에서 단원을 골라 튜터와 대화를 시작하세요." : "학습자료를 등록하면 튜터가 질문을 준비합니다."}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* 내 학습자료 */}
            <section className="q-panel">
              <div className="q-panel-head flex-wrap">
                <h2 className="q-panel-title">내 학습자료</h2>
                <div className="q-segment" role="group" aria-label="자료 보기">
                  {([
                    ["all", `전체 ${rows.length}`],
                    ["progress", `진행 중 ${progressCount}`],
                    ["groups", `그룹 ${groupCount}`],
                  ] as Array<[Filter, string]>).map(([key, label]) => (
                    <button key={key} type="button" data-active={filter === key} aria-pressed={filter === key} onClick={() => setFilter(key)}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <MaterialsTable
                rows={shown.slice(0, MAX_ROWS)}
                onProgress={refetchDocs}
                empty={filter === "all" ? "등록한 학습자료가 없습니다." : filter === "progress" ? "진행 중인 자료가 없습니다." : "학습그룹이 없습니다."}
              />
              {shown.length > MAX_ROWS && (
                <button type="button" onClick={() => navigate("/materials")} className="w-full h-12 border-t border-[var(--line)] text-label font-semibold text-[var(--navy)] hover:bg-[var(--wash-2)]">
                  전체 {shown.length}개 보기
                </button>
              )}
            </section>
          </div>

          <aside className="space-y-6 min-w-0">
            <section className="q-panel p-6">
              <h2 className="text-lg font-semibold mb-1">오늘의 복습</h2>
              {reviewReminders && reviewReminders.length > 0 ? (
                <>
                  <p className="text-sm text-[var(--ink-soft)] mb-4">잊어버리기 전에 다시 떠올려 볼 때가 된 단원입니다.</p>
                  <ul className="space-y-3">
                    {reviewReminders.map((r) => (
                      <li key={r.sessionId}>
                        <button
                          type="button"
                          disabled={resumeSession.isPending}
                          onClick={() => startReview(r.sessionId)}
                          className="w-full flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl border border-[var(--line)] text-left hover:border-[var(--navy-mid)] hover:bg-[var(--wash-2)] transition-colors disabled:opacity-60"
                        >
                          <span className="min-w-0">
                            <span className="block text-sm font-semibold text-[var(--ink)]">{r.topicTitle}</span>
                            <span className="block text-xs text-[var(--subtle)]">
                              {resumeSession.isPending && resumeSession.variables?.sessionId === r.sessionId
                                ? "튜터가 질문을 준비하고 있습니다"
                                : `${r.weakCells === null ? "다시 학습하기" : r.weakCells > 0 ? `다시 다듬을 단계 ${r.weakCells}개` : "기억에서 떠올려 보기"}${r.overdueDays > 0 ? ` · ${r.overdueDays}일 지남` : ""}`}
                            </span>
                          </span>
                          <ChevronRight size={18} className="flex-shrink-0 text-[var(--faint)]" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="text-sm text-[var(--ink-soft)]">오늘 복습할 단원이 없습니다. 단원을 마치면 다음 날부터 1일·3일·7일 간격으로 알려 드립니다.</p>
              )}
            </section>

            <section className="q-panel p-6">
              <h2 className="text-lg font-semibold mb-3">튜터의 관찰</h2>
              {overview?.strength || overview?.weakness ? (
                <div className="space-y-4">
                  {overview.strength && (
                    <div>
                      <p className="text-xs font-semibold text-[var(--success)] mb-1">강점</p>
                      <p className="text-sm text-[var(--ink-soft)]">{overview.strength}</p>
                    </div>
                  )}
                  {overview.weakness && (
                    <div>
                      <p className="text-xs font-semibold text-[var(--warning)] mb-1">더 다듬을 부분</p>
                      <p className="text-sm text-[var(--ink-soft)]">{overview.weakness}</p>
                    </div>
                  )}
                  <button type="button" onClick={() => navigate("/profile/socratic")} className="text-label font-semibold text-[var(--navy)] hover:underline">
                    프로파일 전체 보기
                  </button>
                </div>
              ) : (
                <p className="text-sm text-[var(--ink-soft)]">튜터의 질문에 답하면 강점과 더 다듬을 부분을 정리해 드립니다.</p>
              )}
            </section>
          </aside>
        </div>
      </main>
    </div>
  );
}
