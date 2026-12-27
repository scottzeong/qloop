import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { useLocation, useSearch } from "wouter";
import PageHeader from "@/components/PageHeader";
import { BookOpen, Play, Award, Trash2, X, Layers, CheckCircle2, MessageSquare, Clock, PauseCircle, MessagesSquare } from "lucide-react";
import StatCard from "@/components/StatCard";
import UnitProgressBar, { unitProgressText } from "@/components/UnitProgressBar";
import { Streamdown } from "streamdown";
import { useState, useMemo } from "react";
import { toast } from "sonner";

type SortMode = "time" | "progress" | "toc";

const SORT_LABELS: Record<SortMode, string> = {
  time: "학습순",
  progress: "진도율",
  toc: "목차순",
};

export default function SessionHistory() {
  const [, navigate] = useLocation();
  const { isAuthenticated } = useAuth();
  const statusParam = new URLSearchParams(useSearch()).get("status");
  const statusFilter = statusParam === "open" || statusParam === "completed" ? statusParam : "all";
  const [selectedSession, setSelectedSession] = useState<number | null>(null);
  const [sortMode, setSortMode] = useState<SortMode>("time");
  const [deleteConfirm, setDeleteConfirm] = useState<number | null>(null);

  const { data: sessions, isLoading, refetch } = trpc.session.list.useQuery(undefined, {
    enabled: isAuthenticated,
  });

  const { data: units } = trpc.session.unitProgress.useQuery(undefined, { enabled: isAuthenticated });
  type SessionRow = NonNullable<typeof sessions>[number];
  /** 이 세션이 다룬 단원의 숙달 진도 (예전 방식 세션이나 첫 질문 전이면 없음) */
  const unitOf = (s: SessionRow) =>
    s.masteryMode === 1
      ? units?.find((u) => u.unitId === s.masteryUnitId && u.ownerType === (s.groupId ? "group" : "document") && u.ownerId === (s.groupId ?? s.documentId))
      : undefined;
  /** 진도는 단원 단위이므로 그 단원을 가장 최근에 학습한 세션에만 보여 준다 */
  const progressOf = (s: SessionRow) => {
    const unit = unitOf(s);
    return unit?.latestSessionId === s.id ? unit : undefined;
  };

  const { data: selectedSessionData } = trpc.session.get.useQuery(
    { sessionId: selectedSession ?? 0 },
    { enabled: !!selectedSession }
  );

  const { data: selectedMessages } = trpc.session.getMessages.useQuery(
    { sessionId: selectedSession ?? 0 },
    { enabled: !!selectedSession }
  );

  const deleteSession = trpc.session.delete.useMutation({
    onSuccess: () => {
      toast.success("세션이 삭제되었습니다.");
      setDeleteConfirm(null);
      if (selectedSession === deleteConfirm) setSelectedSession(null);
      refetch();
    },
    onError: (e) => toast.error(e.message),
  });

  const isVisible = (st: string) => st === "active" || st === "paused" || st === "completed";
  const visibleSessions = sessions?.filter((s) => isVisible(s.status)) ?? [];
  const completedSessions = visibleSessions.filter((s) => s.status === "completed");
  const masteredCount = units?.filter((u) => u.topicStatus === "mastered").length;

  const sortedSessions = useMemo(() => {
    if (!sessions) return [];
    const arr = sessions.filter(
      (s) => isVisible(s.status) && (statusFilter === "all" || (statusFilter === "completed") === (s.status === "completed"))
    );
    if (sortMode === "time") return arr.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    if (sortMode === "progress") {
      const ratio = (s: SessionRow) => {
        const p = progressOf(s);
        return p && p.total > 0 ? p.passed / p.total : -1;
      };
      return arr.sort((a, b) => ratio(b) - ratio(a));
    }
    return arr.sort((a, b) => (a.startTopicId ?? "").localeCompare(b.startTopicId ?? "", undefined, { numeric: true }));
  }, [sessions, units, sortMode, statusFilter]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[var(--paper)] flex items-center justify-center">
        <div className="flex items-center gap-3">
          <div className="w-2.5 h-2.5 rounded-full animate-pulse bg-[var(--navy)]" />
          <span className="text-sm text-[var(--subtle)]">로딩 중</span>
        </div>
      </div>
    );
  }

  const statusPill = (st: string) =>
    st === "completed"
      ? <span className="px-2 py-0.5 rounded-full text-micro font-medium bg-[var(--success-light)] text-[var(--success)]">완료</span>
      : st === "paused"
      ? <span className="px-2 py-0.5 rounded-full text-micro font-medium bg-[var(--wash)] text-[var(--subtle)]">일시중지</span>
      : <span className="px-2 py-0.5 rounded-full text-micro font-medium bg-[var(--navy-light)] text-[var(--navy)]">진행 중</span>;

  const modelLabel = (mode: unknown) => (mode === 1 ? "Open" : mode === 2 ? "Curated" : "Core");

  return (
    <div className="min-h-screen bg-[var(--paper)] flex flex-col">
      <PageHeader />

      <main className="q-page">
        <header className="mb-8">
          <h1 className="q-page-title mb-6">학습 기록</h1>
          <dl className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4 xl:gap-6">
            <StatCard icon={<Layers size={17} />} value={visibleSessions.length} label="전체 세션" tone="neutral" />
            <StatCard icon={<CheckCircle2 size={17} />} value={completedSessions.length} label="완료 세션" tone="success" />
            <StatCard icon={<Award size={17} />} value={masteredCount ?? "–"} label="숙달한 단원" />
            <StatCard icon={<MessageSquare size={17} />} value={visibleSessions.reduce((acc, s) => acc + (s.answeredQuestions ?? 0), 0)} label="총 답변 수" tone="warning" />
          </dl>
        </header>

        {visibleSessions.length === 0 ? (
          <div className="q-panel p-16 text-center">
            <span className="q-tile w-12 h-12 rounded-xl mx-auto mb-4">
              <BookOpen size={20} />
            </span>
            <h2 className="text-lg font-semibold mb-1">학습 기록이 없습니다</h2>
            <p className="text-sm text-[var(--subtle)] mb-6">문서를 업로드하고 학습을 시작해보세요.</p>
            <button
              onClick={() => navigate("/materials")}
              className="px-6 py-2.5 text-sm font-semibold rounded-lg bg-[var(--navy)] text-white hover:bg-[var(--navy-dark)] transition-colors"
            >
              학습 시작하기
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 xl:gap-8">
            {/* 목록 */}
            <section className={`q-panel self-start ${selectedSession ? "xl:col-span-5" : "xl:col-span-12"}`}>
              <div className="q-panel-head flex-wrap">
                <h2 className="q-panel-title">
                  <span className="q-tile q-tile-sm"><Clock size={14} /></span>
                  {statusFilter === "open" ? "진행 중인 세션" : statusFilter === "completed" ? "완료한 세션" : "전체 세션"} <span className="q-count">{sortedSessions.length}</span>
                </h2>
                <div className="q-segment">
                  {(["time", "progress", "toc"] as SortMode[]).map((mode) => (
                    <button key={mode} data-active={sortMode === mode} onClick={() => setSortMode(mode)}>
                      {SORT_LABELS[mode]}
                    </button>
                  ))}
                </div>
              </div>

              {sortedSessions.length === 0 && <div className="q-empty">해당하는 세션이 없습니다.</div>}
              <ol className="divide-y divide-[var(--line)]">
                {sortedSessions.map((s) => {
                  const isSelected = selectedSession === s.id;
                  const progress = progressOf(s);
                  const continuedLater = !progress && !!unitOf(s);
                  const isDeleting = deleteConfirm === s.id;

                  return (
                    <li
                      key={s.id}
                      className={`relative px-6 py-4 cursor-pointer transition-colors ${isSelected ? "bg-[var(--navy-light)]/50" : "hover:bg-[var(--wash-2)]"}`}
                      onClick={() => !isDeleting && setSelectedSession(isSelected ? null : s.id)}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <span className={`q-tile mt-0.5 ${s.status === "completed" ? "q-tile-success" : s.status === "paused" ? "q-tile-neutral" : ""}`}>
                          {s.status === "completed" ? <CheckCircle2 size={16} /> : s.status === "paused" ? <PauseCircle size={16} /> : <Play size={15} />}
                        </span>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1 flex-wrap">
                            <p className="text-sm font-semibold truncate">{s.startTopicTitle || "학습 세션"}</p>
                            {statusPill(s.status)}
                            {progress?.topicStatus === "mastered" && (
                              <span className="flex items-center gap-0.5 text-micro text-[var(--navy)]">
                                <Award size={11} /> 단원 숙달
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[var(--subtle)]">
                            {new Date(s.createdAt).toLocaleDateString("ko-KR")} · 답변 {s.answeredQuestions ?? 0}개 · {modelLabel((s as any).openQloopMode)}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 flex-shrink-0">
                          {s.status !== "completed" && (
                            <button
                              onClick={(e) => { e.stopPropagation(); navigate(`/sessions/${s.id}`); }}
                              className="flex items-center gap-1 h-8 px-3 text-xs font-semibold rounded-lg bg-[var(--navy)] text-white hover:bg-[var(--navy-dark)] transition-colors"
                            >
                              <Play size={10} /> 계속
                            </button>
                          )}
                          {isDeleting ? (
                            <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                              <button
                                onClick={() => deleteSession.mutate({ sessionId: s.id })}
                                disabled={deleteSession.isPending}
                                className="px-2.5 py-1 text-xs font-semibold rounded-full bg-[var(--danger)] text-white hover:bg-[#8F1B15] disabled:opacity-50"
                              >
                                삭제
                              </button>
                              <button
                                onClick={() => setDeleteConfirm(null)}
                                className="p-1 rounded-md hover:bg-[var(--wash)] text-[var(--subtle)]"
                              >
                                <X size={12} />
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={(e) => { e.stopPropagation(); setDeleteConfirm(s.id); }}
                              className="p-1.5 rounded-md text-[var(--faint)] hover:text-[var(--danger)] hover:bg-[var(--danger-light)] transition-colors"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="mt-3 pl-[3.125rem] flex items-center gap-3">
                        {progress ? (
                          <>
                            <UnitProgressBar progress={progress} />
                            <span className="text-xs tabular-nums whitespace-nowrap text-[var(--ink-soft)]">{unitProgressText(progress)}</span>
                          </>
                        ) : continuedLater ? (
                          <span className="text-xs text-[var(--subtle)]">같은 단원을 이후 세션에서 이어서 학습했습니다</span>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>

            {/* 상세 */}
            {selectedSession && (
              <section className="xl:col-span-7">
                {!selectedSessionData ? (
                  <div className="q-panel p-10 text-center text-sm text-[var(--subtle)]">로딩 중</div>
                ) : (
                  <>
                    <div className="q-panel p-7 mb-5">
                      <div className="flex items-start justify-between gap-4 mb-6">
                        <div>
                          <p className="q-eyebrow mb-1">진도 리포트</p>
                          <h2 className="text-2xl font-semibold">{selectedSessionData.startTopicTitle}</h2>
                          <p className="text-xs text-[var(--subtle)] mt-1">
                            {new Date(selectedSessionData.createdAt).toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric" })}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          {statusPill(selectedSessionData.status)}
                          <button
                            onClick={() => setSelectedSession(null)}
                            className="p-1.5 rounded-lg hover:bg-[var(--wash)] text-[var(--faint)] transition-colors"
                            title="닫기"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      </div>

                      <dl className="grid grid-cols-3 rounded-xl bg-[var(--paper)] border border-[var(--line)] mb-5 px-4">
                        {(() => {
                          const unit = progressOf(selectedSessionData);
                          return [
                            { value: selectedSessionData.answeredQuestions ?? 0, label: "답변 수" },
                            { value: unit ? `${unit.passed}/${unit.total}` : "–", label: "통과한 칸", accent: true },
                            { value: unit ? unit.assisted : "–", label: "힌트 도움 통과" },
                          ];
                        })().map(({ value, label, accent }, k) => (
                          <div key={label} className={`py-4 ${k > 0 ? "pl-5 border-l border-[var(--line)]" : ""}`}>
                            <dd className={`q-serif text-2xl font-semibold ${accent ? "text-[var(--navy)]" : "text-[var(--ink)]"}`}>{value}</dd>
                            <dt className="text-xs text-[var(--subtle)] mt-0.5">{label}</dt>
                          </div>
                        ))}
                      </dl>

                      {selectedSessionData.summary ? (
                        <div>
                          <p className="q-eyebrow mb-2">학습 요약</p>
                          <div className="q-serif text-sm text-[var(--ink-soft)]">
                            <Streamdown>{selectedSessionData.summary}</Streamdown>
                          </div>
                        </div>
                      ) : null}
                    </div>

                    {selectedMessages && selectedMessages.length > 0 ? (
                      <div className="q-panel overflow-hidden">
                        <div className="q-panel-head">
                          <h3 className="q-panel-title"><span className="q-tile q-tile-sm q-tile-neutral"><MessagesSquare size={14} /></span>학습 대화 기록</h3>
                          <span className="text-xs text-[var(--subtle)]">{selectedMessages.length}개 메시지</span>
                        </div>
                        <div className="max-h-[640px] overflow-y-auto px-6 py-5 space-y-5">
                          {selectedMessages.map((msg) => {
                            const isAI = msg.role === "ai";
                            const isQ = isAI && msg.messageType === "question";
                            return (
                              <div key={msg.id} className={isAI ? "" : "pl-6"}>
                                <p className={`text-micro font-medium mb-1 ${isQ ? "text-[var(--navy)]" : "text-[var(--subtle)]"}`}>
                                  {isAI ? "AI Tutor 질문" : msg.messageType === "user_question" ? "역질문" : "내 답변"}
                                </p>
                                {isAI ? (
                                  <div className={`leading-relaxed prose-swiss ${isQ ? "q-serif text-sm text-[var(--ink)]" : "text-sm text-[var(--ink-soft)]"}`}>
                                    <Streamdown>{msg.content}</Streamdown>
                                  </div>
                                ) : (
                                  <p className="leading-relaxed whitespace-pre-wrap text-sm text-[var(--ink)] bg-[var(--wash)] rounded-xl px-4 py-2.5">{msg.content}</p>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <div className="q-panel p-8 text-center">
                        <p className="text-sm text-[var(--faint)]">대화 기록이 없습니다.</p>
                      </div>
                    )}
                  </>
                )}
              </section>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
