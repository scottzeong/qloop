import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { useLocation } from "wouter";
import PageHeader from "@/components/PageHeader";
import { Brain, Target, TrendingUp, Award, ChevronDown, ChevronUp, MessageSquare, Gauge, GraduationCap, BarChart3 } from "lucide-react";
import { useState } from "react";

const DIMENSION_LABELS: Record<string, string> = {
  accuracy: "정확성",
  reasoning: "추론",
  evidence: "근거",
  clarity: "명확성",
  depth: "깊이",
  application: "적용",
};

const LEVEL_CONFIG: Record<string, { badge: string; bg: string; text: string }> = {
  Advanced:   { badge: "pm-badge-green",  bg: "bg-[var(--success-light)]",  text: "text-[var(--success)]" },
  Proficient: { badge: "pm-badge-indigo", bg: "bg-[var(--navy-light)]", text: "text-[var(--navy-dark)]" },
  Developing: { badge: "pm-badge-amber",  bg: "bg-[var(--warning-light)]",  text: "text-[var(--warning)]" },
  Emerging:   { badge: "pm-badge-amber",  bg: "bg-[var(--warning-light)]", text: "text-[var(--warning)]" },
  Fragmented: { badge: "pm-badge-red",    bg: "bg-[var(--danger-light)]",    text: "text-[var(--danger)]" },
};

function ScoreBar({ score, max = 100, color }: { score: number; max?: number; color?: string }) {
  const pct = Math.min(100, Math.round((score / max) * 100));
  return (
    <div className="flex items-center gap-3">
      <div className="flex-1 bg-[var(--wash)] h-2 rounded-full overflow-hidden">
        <div
          className="h-2 rounded-full transition-all duration-700"
          style={{ width: `${pct}%`, backgroundColor: color ?? "var(--pm-indigo)" }}
        />
      </div>
      <span className="text-xs font-bold w-8 text-right">{score}</span>
    </div>
  );
}

export default function SocraticProfile() {
  const [, navigate] = useLocation();
  const { isAuthenticated } = useAuth();
  const [expandedType, setExpandedType] = useState<string | null>(null);

  const { data: profile, isLoading: profileLoading } = trpc.socratic.getLearnerProfile.useQuery(
    undefined,
    { enabled: isAuthenticated, staleTime: 0, refetchOnMount: "always" }
  );
  const { data: evaluations, isLoading: evalsLoading } = trpc.socratic.getLearnerEvaluations.useQuery(
    { limit: 100 },
    { enabled: isAuthenticated, staleTime: 0, refetchOnMount: "always" }
  );
  const { data: modelStats } = trpc.session.getModelStats.useQuery(
    undefined,
    { enabled: isAuthenticated, staleTime: 0, refetchOnMount: "always" }
  );

  const isLoading = profileLoading || evalsLoading;

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-[var(--paper)] flex items-center justify-center">
        <p className="pm-label">로그인이 필요합니다.</p>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[var(--paper)] flex items-center justify-center">
        <div className="flex items-center gap-3">
          <div className="w-3 h-3 rounded-full animate-pulse" style={{ backgroundColor: "var(--pm-indigo)" }} />
          <span className="pm-label">프로파일 로딩 중...</span>
        </div>
      </div>
    );
  }

  const computed = profile?.computedStats ?? null;
  const profileData = profile?.profile ?? null;
  const totalEvals = computed?.totalAnswered ?? profileData?.totalQuestionsAnswered ?? 0;
  const avgScore = computed?.avgScore ?? profileData?.slciScore ?? 0;
  const dominantLevel = profileData?.slciLevel ?? (
    avgScore >= 80 ? "Advanced" : avgScore >= 65 ? "Proficient" :
    avgScore >= 50 ? "Developing" : avgScore >= 35 ? "Emerging" :
    totalEvals > 0 ? "Fragmented" : "—"
  );
  const dimStats = computed?.dimScores ?? (profileData?.dimensionScoresJson as Record<string, number>) ?? {};
  const typeStats = computed?.typeScores ?? {};
  const strengths = computed?.allStrengths ?? (profileData?.dominantStrengthsJson as string[]) ?? [];
  const weaknesses = computed?.allWeaknesses ?? (profileData?.recurringWeaknessesJson as string[]) ?? [];
  const hasData = totalEvals > 0;

  const evalsByType: Record<string, typeof evaluations> = {};
  if (evaluations) {
    for (const ev of evaluations) {
      const snap = ev.questionTypeSnapshotJson as { displayName?: string; name?: string } | null;
      const typeName = snap?.displayName ?? snap?.name ?? "기타";
      if (!evalsByType[typeName]) evalsByType[typeName] = [];
      evalsByType[typeName]!.push(ev);
    }
  }

  const levelCfg = LEVEL_CONFIG[dominantLevel] ?? { badge: "pm-badge-gray", bg: "bg-[var(--wash-2)]", text: "text-[var(--ink-soft)]" };

  return (
    <div className="min-h-screen bg-[var(--paper)]">
      <PageHeader title="QLoop 프로파일" />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-16">
        <header className="mb-6">
          <h1 className="q-page-title">QLoop 프로파일</h1>
        </header>

        {/* No data notice */}
        {!hasData && (
          <div className="q-panel px-5 py-4 mb-6 flex items-center gap-3">
            <span className="q-tile q-tile-neutral"><Brain size={16} /></span>
            <span className="text-xs text-[var(--subtle)]">아직 평가 데이터가 없습니다. 학습 세션을 진행하면 실제 데이터로 업데이트됩니다.</span>
            <button
              onClick={() => navigate("/dashboard")}
              className="ml-auto text-xs font-semibold px-4 py-1.5 rounded-lg border border-[var(--line)] hover:bg-[var(--wash)] transition-colors flex-shrink-0"
            >
              학습 시작
            </button>
          </div>
        )}

        {/* Overview cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 mb-6">
          <div className="q-stat">
            <span className="q-tile q-tile-neutral"><MessageSquare size={17} /></span>
            <div>
              <div className="q-stat-value">{totalEvals}</div>
              <p className="q-stat-label">총 평가 횟수 · 답변 평가 완료</p>
            </div>
          </div>
          <div className="q-stat">
            <span className="q-tile"><Gauge size={17} /></span>
            <div>
              <div className="q-stat-value" style={hasData ? { color: "var(--navy)" } : {}}>
                {hasData ? Math.round(avgScore) : "—"}<span className="ml-0.5 text-sm font-medium text-[var(--subtle)]">/ 100점</span>
              </div>
              <p className="q-stat-label">평균 점수</p>
            </div>
          </div>
          <div className="q-stat">
            <span className="q-tile q-tile-success"><GraduationCap size={17} /></span>
            <div>
              {hasData ? (
                <div className={`inline-block px-2.5 py-1 rounded-lg text-sm font-bold ${levelCfg.bg} ${levelCfg.text}`}>
                  {dominantLevel}
                </div>
              ) : (
                <div className="q-stat-value text-[var(--line-strong)]">—</div>
              )}
              <p className="q-stat-label">학습 수준</p>
            </div>
          </div>
        </div>

        {/* Scores grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5 mb-6">
          {/* Dimension scores */}
          <div className="q-panel">
            <div className="q-panel-head">
              <h2 className="q-panel-title"><span className="q-tile q-tile-sm"><Target size={14} /></span>평가 요소별 점수</h2>
            </div>
            <div className="q-panel-body space-y-4">
              {Object.entries(dimStats).length > 0 ? (
                Object.entries(dimStats).map(([dim, score]) => (
                  <div key={dim}>
                    <div className="flex justify-between mb-1.5">
                      <span className="text-xs text-[var(--ink-soft)]">{DIMENSION_LABELS[dim] ?? dim}</span>
                      
                    </div>
                    <ScoreBar score={Math.round(score)} />
                  </div>
                ))
              ) : (
                <p className="text-xs text-[var(--faint)]">학습 세션을 완료하면 데이터가 표시됩니다.</p>
              )}
            </div>
          </div>

          {/* Question type stats */}
          <div className="q-panel">
            <div className="q-panel-head">
              <h2 className="q-panel-title"><span className="q-tile q-tile-sm q-tile-neutral"><TrendingUp size={14} /></span>질문 유형별 성취도</h2>
            </div>
            <div className="q-panel-body space-y-4">
              {Object.entries(typeStats).length > 0 ? (
                Object.entries(typeStats).map(([type, s]) => (
                  <div key={type}>
                    <div className="flex justify-between mb-1.5">
                      <span className="text-xs text-[var(--ink-soft)]">{type}</span>
                      <span className="text-xs text-[var(--faint)]">{s.count}회</span>
                    </div>
                    <ScoreBar score={Math.round(s.avgScore)} />
                  </div>
                ))
              ) : (
                <p className="text-xs text-[var(--faint)]">학습 세션을 완료하면 데이터가 표시됩니다.</p>
              )}
            </div>
          </div>
        </div>

        {/* Strengths & Weaknesses */}
        {(strengths.length > 0 || weaknesses.length > 0) && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5 mb-6">
            {strengths.length > 0 && (
              <div className="q-panel">
                <div className="q-panel-head">
                  <h2 className="q-panel-title"><span className="q-tile q-tile-sm q-tile-success"><Award size={14} /></span>강점</h2>
                </div>
                <ul className="q-panel-body space-y-2.5">
                  {strengths.slice(0, 5).map((s, i) => (
                    <li key={i} className="flex items-start gap-2.5 text-[13px] leading-relaxed text-[var(--ink-soft)]">
                      <div className="w-1.5 h-1.5 rounded-full bg-[var(--success)] mt-2 flex-shrink-0" />
                      <span>{s}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {weaknesses.length > 0 && (
              <div className="q-panel">
                <div className="q-panel-head">
                  <h2 className="q-panel-title"><span className="q-tile q-tile-sm q-tile-warning"><Target size={14} /></span>개선 영역</h2>
                </div>
                <ul className="q-panel-body space-y-2.5">
                  {weaknesses.slice(0, 5).map((w, i) => (
                    <li key={i} className="flex items-start gap-2.5 text-[13px] leading-relaxed text-[var(--ink-soft)]">
                      <div className="w-1.5 h-1.5 rounded-full bg-[var(--warning)] mt-2 flex-shrink-0" />
                      <span>{w}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* QLoop 모델별 통계 */}
        {modelStats && (
          <div className="q-panel mb-6">
            <div className="q-panel-head">
              <h2 className="q-panel-title"><span className="q-tile q-tile-sm"><BarChart3 size={14} /></span>QLoop 모델별 학습 통계</h2>
            </div>
            <div className="q-panel-body">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
              {[
                { key: "core" as const, label: "Core QLoop", color: "var(--ink)", borderColor: "var(--ink)" },
                { key: "curated" as const, label: "Curated QLoop", color: "var(--pm-indigo)", borderColor: "var(--pm-indigo)" },
                { key: "open" as const, label: "Open QLoop", color: "var(--navy)", borderColor: "var(--navy)" },
              ].map(({ key, label, color, borderColor }) => {
                const stat = modelStats[key];
                return (
                  <div key={key} className="rounded-xl border border-[var(--line)] bg-[var(--paper)] p-4">
                    <p className="flex items-center gap-1.5 text-xs font-semibold mb-3" style={{ color }}><span className="w-2 h-2 rounded-full" style={{ backgroundColor: borderColor }} />{label}</p>
                    <div className="flex items-end gap-1.5 mb-3">
                      <div className="text-3xl font-bold">{stat.count}</div>
                      <div className="text-xs text-[var(--faint)] mb-1">세션</div>
                    </div>
                    <p className="text-xs text-[var(--faint)] mb-2">평균 점수</p>
                    {stat.avgScore !== null ? (
                      <ScoreBar score={stat.avgScore} color={color} />
                    ) : (
                      <div className="text-xs text-[var(--line-strong)]">평가 데이터 없음</div>
                    )}
                  </div>
                );
              })}
            </div>

            {(modelStats.core.count + modelStats.curated.count + modelStats.open.count) > 0 && (
              <div className="border-t border-[var(--wash)] pt-5">
                <p className="pm-label mb-4">세션 수 비교</p>
                <div className="space-y-3">
                  {[
                    { label: "Core QLoop", count: modelStats.core.count, color: "var(--ink)" },
                    { label: "Curated QLoop", count: modelStats.curated.count, color: "var(--pm-indigo)" },
                    { label: "Open QLoop", count: modelStats.open.count, color: "var(--navy)" },
                  ].map(({ label, count, color }) => {
                    const total = modelStats.core.count + modelStats.curated.count + modelStats.open.count;
                    const pct = total > 0 ? Math.round((count / total) * 100) : 0;
                    return (
                      <div key={label} className="flex items-center gap-3">
                        <div className="w-28 text-xs text-[var(--ink-soft)] flex-shrink-0">{label}</div>
                        <div className="flex-1 bg-[var(--wash)] h-2.5 rounded-full overflow-hidden">
                          <div className="h-2.5 rounded-full transition-all duration-700" style={{ width: `${pct}%`, backgroundColor: color }} />
                        </div>
                        <div className="text-xs font-bold w-16 text-right text-[var(--ink-soft)]">{count}회 ({pct}%)</div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            </div>
          </div>
        )}

        {/* 질문유형별 평가 이력 */}
        {Object.keys(evalsByType).length > 0 && (
          <div className="q-panel">
            <div className="q-panel-head justify-start">
              <h2 className="q-panel-title"><span className="q-tile q-tile-sm q-tile-neutral"><Brain size={14} /></span>질문 유형별 평가 이력</h2>
            </div>
            <div className="divide-y divide-[var(--wash)]">
              {Object.entries(evalsByType).map(([typeName, evs]) => {
                const avgTypeScore = evs && evs.length > 0
                  ? Math.round(evs.reduce((s, e) => s + (e.weightedScore ?? 0), 0) / evs.length)
                  : 0;
                const isExpanded = expandedType === typeName;
                const typeLevel = typeStats[typeName]?.level ?? "Developing";
                const tlCfg = LEVEL_CONFIG[typeLevel] ?? { badge: "pm-badge-gray", bg: "bg-[var(--wash-2)]", text: "text-[var(--ink-soft)]" };

                return (
                  <div key={typeName}>
                    <button
                      className="w-full flex items-center justify-between px-6 py-4 hover:bg-[var(--wash-2)] transition-colors"
                      onClick={() => setExpandedType(isExpanded ? null : typeName)}
                    >
                      <div className="flex items-center gap-4">
                        <span className="text-sm font-semibold">{typeName}</span>
                        <span className="text-xs text-[var(--faint)]">{evs?.length ?? 0}회</span>
                        <span className={`pm-badge ${tlCfg.badge}`}>{typeLevel}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-sm font-bold">{avgTypeScore}</span>
                        {isExpanded ? <ChevronUp size={14} className="text-[var(--faint)]" /> : <ChevronDown size={14} className="text-[var(--faint)]" />}
                      </div>
                    </button>
                    {isExpanded && evs && (
                      <div className="border-t border-[var(--wash)] divide-y divide-[var(--wash-2)]">
                        {evs.slice(0, 5).map((ev) => {
                          const evLevel = ev.level ?? "Developing";
                          const evCfg = LEVEL_CONFIG[evLevel] ?? { badge: "pm-badge-gray", bg: "", text: "" };
                          return (
                            <div key={ev.id} className="px-6 py-4 bg-[var(--wash-2)]">
                              <div className="flex items-center justify-between mb-2">
                                <span className={`pm-badge ${evCfg.badge}`}>{evLevel}</span>
                                <span className="text-xs font-bold">{ev.weightedScore ?? 0}점</span>
                              </div>
                              <p className="text-xs text-[var(--ink-soft)] line-clamp-2 mb-2">{ev.responseText}</p>
                              {(ev.strengthsJson as string[])?.length > 0 && (
                                <div className="text-xs text-[var(--success)] mb-1">
                                  <span className="font-semibold">강점: </span>
                                  {(ev.strengthsJson as string[]).slice(0, 2).join(" / ")}
                                </div>
                              )}
                              {(ev.weaknessesJson as string[])?.length > 0 && (
                                <div className="text-xs text-[var(--warning)]">
                                  <span className="font-semibold">보완: </span>
                                  {(ev.weaknessesJson as string[]).slice(0, 2).join(" / ")}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {!hasData && (
          <div className="text-center py-16 text-[var(--line-strong)]">
            <Brain size={48} className="mx-auto mb-4 opacity-30" />
            <p className="pm-label">학습 세션을 시작하면 프로파일이 생성됩니다.</p>
          </div>
        )}
      </div>
    </div>
  );
}
