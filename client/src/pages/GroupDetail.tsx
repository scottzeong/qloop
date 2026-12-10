
import { getLoginUrl } from "@/const";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { useLocation, useParams } from "wouter";
import React, { useState } from "react";
import { toast } from "sonner";
import PageHeader from "@/components/PageHeader";
import AnalysisCoverageNotice from "@/components/AnalysisCoverageNotice";
import ObjectivesProgress from "@/components/ObjectivesProgress";
import { useGroupAnalysisDriver } from "@/hooks/useAnalysisDriver";
import {
  Folder, ChevronRight,
  AlertCircle, CheckCircle2, Lock, GitBranch, Map, Route,
  Pencil, Check, X
} from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const STRUCTURE_LABELS: Record<string, string> = {
  tree: "목차 트리",
  conceptMap: "개념 맵",
  learningPath: "학습 경로",
};

export default function GroupDetail() {
  const { user, loading, isAuthenticated, logout } = useAuth();
  const [, navigate] = useLocation();
  const params = useParams<{ id: string }>();
  const groupId = Number(params.id);

  const { data: groupDetail, isLoading, refetch } = trpc.group.get.useQuery(
    { groupId },
    { enabled: isAuthenticated && !isNaN(groupId) }
  );
  const startSessionMutation = trpc.session.start.useMutation();
  const { data: topicProgressData } = trpc.session.getGroupTopicProgress.useQuery(
    { groupId },
    { enabled: isAuthenticated && !isNaN(groupId) }
  );
  const topicProgress: Record<string, "completed" | "active"> = topicProgressData ?? {};
  const { data: policies } = trpc.socratic.getPolicies.useQuery(undefined, { enabled: isAuthenticated });

  const [showEvalModal, setShowEvalModal] = useState(false);
  const [pendingTopic, setPendingTopic] = useState<{ id: string; title: string; documentId: number } | null>(null);
  const [evalEnabled, setEvalEnabled] = useState<boolean | null>(null);
  const [selectedPolicyId, setSelectedPolicyId] = useState<number | null>(null);
  const [starting, setStarting] = useState(false);
  const [qloopModel, setQloopModel] = useState<"core" | "curated" | "open">("core");

  const [isEditingGroup, setIsEditingGroup] = useState(false);
  const [editGroupName, setEditGroupName] = useState("");
  const [editGroupDescription, setEditGroupDescription] = useState("");

  const updateGroupMutation = trpc.group.update.useMutation({
    onSuccess: () => { refetch(); setIsEditingGroup(false); toast.success("그룹 정보가 수정되었습니다."); },
    onError: (e) => toast.error(e.message),
  });

  const handleStartEditGroup = () => {
    setEditGroupName(groupDetail?.name ?? "");
    setEditGroupDescription(groupDetail?.description ?? "");
    setIsEditingGroup(true);
  };
  const handleSaveGroup = () => {
    if (!editGroupName.trim()) { toast.error("그룹 이름을 입력해주세요."); return; }
    updateGroupMutation.mutate({ groupId, name: editGroupName.trim(), description: editGroupDescription.trim() });
  };

  const [groupPreviewStructure, setGroupPreviewStructure] = useState<"tree" | "conceptMap" | "learningPath" | null>(null);

  const analyzeGroupMutation = trpc.group.analyze.useMutation({
    onSuccess: () => { refetch(); toast.success("통합 분석을 시작했습니다. 문서별 분석 후 통합 구조를 만듭니다."); },
    onError: (e) => toast.error(e.message),
  });
  // 통합 분석(문서별 단계 분석 → 구조 병합)을 완료될 때까지 이어서 실행 (서버도 스스로 진행)
  useGroupAnalysisDriver(groupId, isAuthenticated && groupDetail?.analysisStatus === "analyzing", () => { refetch(); });
  const setGroupStructureMutation = trpc.group.setGroupStructure.useMutation({
    onSuccess: () => { refetch(); setGroupPreviewStructure(null); },
    onError: (e) => toast.error(e.message),
  });
  const unlockGroupStructureMutation = trpc.group.unlockGroupStructure.useMutation({
    onSuccess: () => refetch(),
    onError: (e) => toast.error(e.message),
  });

  // group.structure에서 topicId/topicTitle에 맞는 description을 찾아 반환
  const findTopicDescription = (topicId: string, topicTitle: string): string => {
    const gs = groupDetail?.structure as any;
    if (!gs) return "";
    // chapters 탐색
    for (const ch of gs.chapters ?? []) {
      for (const t of ch.topics ?? []) {
        if (t.id === topicId || t.title === topicTitle) return t.description ?? "";
        for (const sub of t.subtopics ?? []) {
          if (sub.id === topicId || sub.title === topicTitle) return sub.description ?? "";
        }
      }
    }
    // conceptMap 탐색
    for (const c of gs.conceptMap ?? []) {
      if (c.id === topicId || c.label === topicTitle || c.concept === topicTitle) return c.description ?? "";
    }
    // learningPath 탐색
    for (const step of gs.learningPath ?? []) {
      if (step.id === topicId || step.title === topicTitle) return step.description ?? "";
      for (const t of step.topics ?? []) {
        if (t.id === topicId || t.title === topicTitle) return step.description ?? ""; // 단계 설명으로 대체
      }
    }
    return "";
  };

  const handleStartLearning = (topicId: string, topicTitle: string, documentId: number) => {
    setPendingTopic({ id: topicId, title: topicTitle, documentId });
    setEvalEnabled(null);
    setSelectedPolicyId(null);
    setQloopModel("core");
    setShowEvalModal(true);
  };

  const handleConfirmStart = async () => {
    if (!pendingTopic || starting) return;
    if (evalEnabled === null) { toast.error("평가 여부를 선택해주세요."); return; }
    if (evalEnabled && !selectedPolicyId) { toast.error("평가 정책을 선택해주세요."); return; }
    setShowEvalModal(false);
    setStarting(true);
    try {
      const { sessionId } = await startSessionMutation.mutateAsync({
        documentId: pendingTopic.documentId,
        topicId: pendingTopic.id,
        topicTitle: pendingTopic.title,
        topicDescription: findTopicDescription(pendingTopic.id, pendingTopic.title),
        groupId,
        evaluationEnabled: evalEnabled,
        evaluationPolicyId: evalEnabled ? (selectedPolicyId ?? undefined) : undefined,
        qloopModel,
      });
      navigate(`/sessions/${sessionId}`);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "학습 시작 실패");
      setStarting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--paper)] flex items-center justify-center">
        <div className="flex items-center gap-3">
          <div className="w-3 h-3 rounded-full animate-pulse" style={{ backgroundColor: "var(--pm-indigo)" }} />
          <span className="pm-label">로딩 중</span>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-[var(--paper)] flex flex-col items-center justify-center gap-6">
        <div className="pm-label">로그인이 필요합니다</div>
        <a
          href={getLoginUrl()}
          className="px-8 py-3 text-sm font-semibold rounded-xl text-white hover:opacity-90 transition-colors"
          style={{ backgroundColor: "var(--pm-indigo)" }}
        >
          로그인
        </a>
      </div>
    );
  }

  // 학습 버튼 헬퍼
  const TopicButton = ({ topicId, topicTitle, docId, size = "md" }: { topicId: string; topicTitle: string; docId: number; size?: "sm" | "md" }) => {
    const st = topicProgress[topicId];
    const sizeClass = size === "sm" ? "px-2.5 py-1 text-[11px]" : "px-3.5 py-1.5 text-xs";
    const configs = {
      active: { cls: "bg-[var(--navy-light)] text-[var(--navy)] hover:bg-[var(--navy-tint)]", label: "진행중" },
      completed: { cls: "border border-[var(--line-strong)] text-[var(--ink-soft)] bg-[var(--surface)] hover:border-[var(--faint)]", label: "재학습" },
      default: { cls: "border border-[var(--navy)] text-[var(--navy)] bg-[var(--surface)] hover:bg-[var(--navy)] hover:text-white", label: size === "sm" ? "학습" : "학습 시작" },
    };
    const { cls, label } = configs[st ?? "default"];
    return (
      <button
        onClick={() => handleStartLearning(topicId, topicTitle, docId)}
        className={`flex-shrink-0 font-medium rounded-full transition-colors ${sizeClass} ${cls}`}
      >
        {label}
      </button>
    );
  };

  return (
    <div className="min-h-screen bg-[var(--paper)] flex flex-col">
      <PageHeader title={groupDetail?.name ?? "그룹"} />

      <main className="flex-1 max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-16 w-full">
        {isLoading ? (
          <div className="flex items-center gap-3">
            <div className="w-2.5 h-2.5 rounded-full animate-pulse" style={{ backgroundColor: "var(--pm-indigo)" }} />
            <span className="pm-label">로딩 중...</span>
          </div>
        ) : !groupDetail ? (
          <div className="text-center py-20">
            <p className="pm-label text-[var(--faint)]">그룹을 찾을 수 없습니다.</p>
          </div>
        ) : (
          <>
            {/* Group header */}
            <div className="mb-10 pb-8 border-b border-[var(--line)]">
              {isEditingGroup ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <Folder size={20} className="flex-shrink-0" style={{ color: "var(--pm-indigo)" }} />
                    <input
                      type="text"
                      value={editGroupName}
                      onChange={(e) => setEditGroupName(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") handleSaveGroup(); if (e.key === "Escape") setIsEditingGroup(false); }}
                      className="text-2xl font-bold border-b-2 border-[var(--line)] focus:border-[var(--pm-indigo)] focus:outline-none flex-1 bg-transparent transition-colors pb-1"
                      autoFocus placeholder="그룹 이름"
                    />
                  </div>
                  <textarea
                    value={editGroupDescription}
                    onChange={(e) => setEditGroupDescription(e.target.value)}
                    className="w-full text-sm text-[var(--subtle)] border border-[var(--line)] rounded-xl focus:border-[var(--pm-indigo)] focus:outline-none p-3 resize-none transition-colors"
                    rows={2} placeholder="그룹 설명 (선택사항)"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleSaveGroup}
                      disabled={updateGroupMutation.isPending}
                      className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg text-white hover:opacity-90 disabled:opacity-50 transition-colors"
                      style={{ backgroundColor: "var(--pm-indigo)" }}
                    >
                      <Check size={12} /> 저장
                    </button>
                    <button
                      onClick={() => setIsEditingGroup(false)}
                      className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg border border-[var(--line)] hover:bg-[var(--wash)] transition-colors"
                    >
                      <X size={12} /> 취소
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-3 mb-2 group">
                    <h1 className="q-page-title text-[2rem]">{groupDetail.name}</h1>
                    <button
                      onClick={handleStartEditGroup}
                      className="opacity-0 group-hover:opacity-100 transition-opacity p-1.5 rounded-lg hover:bg-[var(--wash)] text-[var(--faint)]"
                      title="그룹 이름/설명 수정"
                    >
                      <Pencil size={14} />
                    </button>
                  </div>
                  {groupDetail.description ? (
                    <p className="text-[15px] text-[var(--ink-soft)] mt-1 mb-4 max-w-2xl leading-relaxed">{groupDetail.description}</p>
                  ) : (
                    <button onClick={handleStartEditGroup} className="text-xs text-[var(--line-strong)] mt-1 mb-3 hover:text-[var(--faint)] transition-colors italic">
                      + 그룹 설명 추가
                    </button>
                  )}
                  <div className="flex items-center gap-3">
                    <span className="text-sm text-[var(--subtle)]">{groupDetail.documents?.length ?? 0}개 문서</span>
                    <span className={`pm-badge ${groupDetail.analysisStatus === "done" ? "pm-badge-green" : "pm-badge-gray"}`}>
                      {groupDetail.analysisStatus === "done"
                        ? "분석 완료"
                        : groupDetail.analysisStatus === "analyzing"
                          ? "분석 중"
                          : groupDetail.analysisStatus === "error"
                            ? "분석 실패"
                            : "미분석"}
                    </span>
                  </div>
                </>
              )}
            </div>

            {/* 통합 분석 섹션 */}
            <div className="mb-7">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-xl font-semibold">통합 분석</h2>
                <button
                  onClick={() => analyzeGroupMutation.mutate({ groupId })}
                  disabled={analyzeGroupMutation.isPending || groupDetail.analysisStatus === "analyzing"}
                  className={`flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-full transition-colors disabled:opacity-50 ${groupDetail.structure ? "border border-[var(--line-strong)] bg-[var(--surface)] text-[var(--ink-soft)] hover:border-[var(--faint)]" : "bg-[var(--navy)] text-white hover:bg-[var(--navy-dark)]"}`}
                >
                  {analyzeGroupMutation.isPending || groupDetail.analysisStatus === "analyzing" ? (
                    <><div className="w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin" /> 분석 중...</>
                  ) : (
                    <><GitBranch size={12} /> {groupDetail.structure ? "재분석" : "통합 분석 시작"}</>
                  )}
                </button>
              </div>

              {/* 미분석 */}
              {!groupDetail.structure && !analyzeGroupMutation.isPending && groupDetail.analysisStatus !== "analyzing" && (
                <div className="pm-card p-12 text-center rounded-lg border-2 border-dashed border-[var(--line)] shadow-none">
                  <GitBranch size={28} className="mx-auto mb-3 text-[var(--line-strong)]" />
                  <p className="text-sm text-[var(--faint)] mb-1">그룹 내 모든 문서를 통합 분석하여</p>
                  <p className="text-xs text-[var(--line-strong)]">단일 목차 · 개념맵 · 학습경로를 생성합니다</p>
                </div>
              )}

              {/* 통합 분석 오류 */}
              {groupDetail.analysisStatus === "error" && !analyzeGroupMutation.isPending && (
                <div className="pm-card p-5 mb-4 rounded-lg border border-[var(--danger)]/25 bg-[var(--danger-light)]">
                  <p className="text-sm font-semibold text-[var(--danger)] mb-1">통합 분석 중 오류가 발생했습니다.</p>
                  {(groupDetail as any).analysisError && (
                    <p className="text-xs text-[var(--danger)] leading-relaxed mb-3">{(groupDetail as any).analysisError}</p>
                  )}
                  <button
                    onClick={() => analyzeGroupMutation.mutate({ groupId })}
                    className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-[var(--navy)] text-white hover:bg-[var(--navy-dark)] transition-colors"
                  >
                    통합 분석 다시 시도
                  </button>
                </div>
              )}

              {/* 분석 중 — 문서별 분석 → 통합 구조 생성 진행 표시 */}
              {(analyzeGroupMutation.isPending || groupDetail.analysisStatus === "analyzing") && (() => {
                const groupDocs = (groupDetail.documents ?? []) as any[];
                const docsTotal = groupDocs.length;
                const docsDone = groupDocs.filter((d) => d.analysisStatus === "done" && !!d.structure).length;
                const merging = docsTotal > 0 && docsDone === docsTotal;
                return (
                  <div className="pm-card p-10 text-center">
                    <div className="w-6 h-6 border-2 border-t-transparent rounded-full animate-spin mx-auto mb-3" style={{ borderColor: "var(--pm-indigo)", borderTopColor: "transparent" }} />
                    <p className="text-sm font-semibold mb-1">
                      {merging ? "통합 구조를 만드는 중..." : `문서별 분석 중 (${docsDone}/${docsTotal})`}
                    </p>
                    <p className="text-xs text-[var(--faint)]">
                      {merging
                        ? "각 문서의 목차와 개념을 하나의 학습 구조로 합치고 있습니다."
                        : "각 문서의 학습 구조를 먼저 분석한 뒤 하나로 합칩니다. 이미 분석된 문서는 다시 분석하지 않습니다."}
                    </p>
                  </div>
                );
              })()}

              {/* 분석 완료 */}
              {!!groupDetail.structure && !analyzeGroupMutation.isPending && groupDetail.analysisStatus !== "analyzing" && (() => {
                const gs = groupDetail.structure as any;
                const selectedGroupStructure = (groupDetail as any).selectedStructure as "tree" | "conceptMap" | "learningPath" | null;
                const isLocked = (groupDetail as any).structureLocked === 1;
                const firstDoc = groupDetail.documents?.[0];

                type StructureKey = "tree" | "conceptMap" | "learningPath";
                const structureOptions: Array<{
                  key: StructureKey;
                  label: string;
                  icon: React.ReactNode;
                  stat: string;
                  available: boolean;
                }> = [
                  { key: "tree", label: "목차 트리", icon: <GitBranch size={18} />, stat: `${gs.chapters?.length ?? 0}개 챕터`, available: !!(gs.chapters?.length > 0) },
                  { key: "conceptMap", label: "개념 맵", icon: <Map size={18} />, stat: `${gs.conceptMap?.length ?? 0}개 개념`, available: !!(gs.conceptMap?.length > 0) },
                  { key: "learningPath", label: "학습 경로", icon: <Route size={18} />, stat: `${gs.learningPath?.length ?? 0}단계`, available: !!(gs.learningPath?.length > 0) },
                ];

                return (
                  <div>
                    {/* 요약 */}
                    {gs.summary && (
                      <div className="q-panel px-7 py-6 mb-5">
                        <p className="q-serif text-[15px] leading-[1.9] text-[var(--ink-soft)]">{gs.summary}</p>
                      </div>
                    )}

                    {/* 분석 범위 안내 */}
                    <div className="mb-4">
                      <AnalysisCoverageNotice structure={gs} scope="group" />
                    </div>

                    {/* ===== 구조 고정 후 ===== */}
                    {isLocked && selectedGroupStructure && (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Lock size={12} className="text-[var(--subtle)]" />
                            <span className="text-xs text-[var(--subtle)]">{STRUCTURE_LABELS[selectedGroupStructure]} 고정됨</span>
                          </div>
                          <button
                            onClick={() => unlockGroupStructureMutation.mutate({ groupId })}
                            disabled={unlockGroupStructureMutation.isPending}
                            className="text-xs font-semibold text-[var(--faint)] hover:text-[var(--ink)] transition-colors disabled:opacity-50"
                          >
                            구조 변경
                          </button>
                        </div>
                        {/* 학습 기준(학습목표·루브릭) 생성 진행 — 설계서 1c */}
                        <ObjectivesProgress ownerType="group" ownerId={groupId} locked={isLocked} />

                        {/* 목차 트리 */}
                        {selectedGroupStructure === "tree" && gs.chapters && (
                          <div className="space-y-5">
                            {gs.chapters.map((ch: any, i: number) => (
                              <section key={ch.id || i} className="q-panel">
                                <header className="px-5 py-4 flex items-center gap-4 border-b border-[var(--line)] bg-[var(--wash-2)]">
                                  <span className="flex-shrink-0 w-11 h-11 rounded-xl bg-[var(--navy)] text-white flex flex-col items-center justify-center leading-none shadow-[0_4px_12px_-4px_rgba(31,58,95,0.5)]">
                  <span className="text-[8.5px] font-semibold tracking-[0.12em] opacity-70">CH.</span>
                  <span className="text-[15px] font-bold mt-0.5 tabular-nums">{String(i + 1).padStart(2, "0")}</span>
                </span>
                                  <h3 className="text-[17px] font-semibold min-w-0">{ch.title}</h3>
                                </header>
                                <div className="divide-y divide-[var(--line)]">
                                  {(ch.topics ?? []).map((t: any, j: number) => {
                                    const tid = t.id || `ch${i}_t${j}`;
                                    const st = topicProgress[tid];
                                    return (
                                      <div key={tid} className="flex items-center justify-between px-6 py-3.5 gap-3 hover:bg-[var(--wash-2)] transition-colors">
                                        <div className="flex items-center gap-3 text-[15px] text-[var(--ink)] flex-1 min-w-0">
                                          {st === "completed" ? <CheckCircle2 size={17} className="flex-shrink-0 text-[var(--success)]" /> :
                                           st === "active" ? <span className="w-[17px] h-[17px] rounded-full border-[1.5px] border-[var(--navy)] flex-shrink-0" style={{ background: "linear-gradient(90deg, var(--navy) 50%, transparent 50%)" }} /> :
                                           <span className="w-[17px] h-[17px] rounded-full border-[1.5px] border-[var(--line-strong)] flex-shrink-0" />}
                                          <span className="text-[var(--faint)] text-sm tabular-nums">{i + 1}.{j + 1}</span>
                                          <span className="truncate font-medium">{t.title}</span>
                                          {st === "completed" && <span className="flex-shrink-0 text-[11px] font-medium px-2 py-0.5 rounded-full bg-[var(--success-light)] text-[var(--success)]">완료</span>}
                                        </div>
                                        {firstDoc && <TopicButton topicId={tid} topicTitle={t.title} docId={firstDoc.id} />}
                                      </div>
                                    );
                                  })}
                                </div>
                              </section>
                            ))}
                          </div>
                        )}

                        {/* 개념 맵 */}
                        {selectedGroupStructure === "conceptMap" && gs.conceptMap && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {gs.conceptMap.map((c: any, i: number) => {
                              const cid = c.id || `concept_${i}`;
                              return (
                                <div key={cid} className="bg-card border border-[var(--line)] rounded-xl p-4 flex items-start justify-between gap-3 shadow-[var(--shadow-card)]">
                                  <div className="flex-1 min-w-0">
                                    <span className="font-semibold text-sm block truncate">{c.label || c.concept}</span>
                                    {(c.connections || c.relatedConcepts) && (
                                      <span className="text-[var(--faint)] text-xs truncate block mt-0.5">
                                        → {(c.connections || c.relatedConcepts || []).slice(0, 2).join(", ")}
                                      </span>
                                    )}
                                    {c.description && <span className="text-[var(--faint)] text-xs line-clamp-1 block mt-0.5">{c.description}</span>}
                                  </div>
                                  {firstDoc && <TopicButton topicId={cid} topicTitle={c.label || c.concept} docId={firstDoc.id} size="sm" />}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {/* 학습 경로 */}
                        {selectedGroupStructure === "learningPath" && gs.learningPath && (
                          <div className="space-y-2.5">
                            {gs.learningPath.map((step: any, i: number) => {
                              const sid = step.topicIds?.[0] || step.topics?.[0]?.id || step.id || `step_${step.step ?? i + 1}`;
                              return (
                                <div key={step.id || step.step || i} className="bg-card border border-[var(--line)] rounded-xl overflow-hidden shadow-[var(--shadow-card)]">
                                  <div className="flex items-center gap-4 px-5 py-4 hover:bg-[var(--wash-2)] transition-colors">
                                    <div className="q-serif w-8 text-xl font-semibold text-[var(--navy)] text-center flex-shrink-0">
                                      {step.step ?? step.order ?? i + 1}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                      <div className="font-semibold text-sm truncate">{step.title}</div>
                                      {step.description && <div className="text-xs text-[var(--faint)] truncate mt-0.5">{step.description}</div>}
                                    </div>
                                    {firstDoc && <TopicButton topicId={sid} topicTitle={step.topics?.[0]?.title || step.title} docId={firstDoc.id} />}
                                  </div>
                                  {step.topics && step.topics.length > 0 && (
                                    <div className="divide-y divide-[var(--wash-2)] border-t border-[var(--wash)]">
                                      {step.topics.map((t: any, j: number) => {
                                        const stid = t.id || `step${i}_t${j}`;
                                        return (
                                          <div key={stid} className="flex items-center justify-between px-5 py-2.5 gap-3 pl-16 hover:bg-[var(--wash-2)] transition-colors">
                                            <span className="text-xs text-[var(--subtle)] flex-1 min-w-0 truncate">{t.title}</span>
                                            {firstDoc && <TopicButton topicId={stid} topicTitle={t.title} docId={firstDoc.id} size="sm" />}
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {/* ===== 구조 미고정 ===== */}
                    {!isLocked && (
                      <>
                        <div className="mb-3">
                          <div className="flex items-center justify-between mb-3">
                            <p className="text-sm font-semibold text-[var(--ink)]">학습 구조 선택</p>
                            {selectedGroupStructure && (
                              <span className="pm-badge pm-badge-indigo flex items-center gap-1">
                                <Lock size={9} /> {STRUCTURE_LABELS[selectedGroupStructure]} 확정됨
                              </span>
                            )}
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            {structureOptions.map((s) => {
                              const isSelected = groupPreviewStructure === s.key;
                              const isConfirmed = selectedGroupStructure === s.key;
                              return (
                                <button
                                  key={s.key}
                                  onClick={() => s.available && setGroupPreviewStructure(prev => prev === s.key ? null : s.key)}
                                  disabled={!s.available}
                                  className={`p-5 text-left rounded-xl border transition-all bg-[var(--surface)] ${
                                    !s.available ? "opacity-45 cursor-not-allowed border-[var(--line)]" :
                                    isSelected || isConfirmed ? "border-[var(--navy)] ring-2 ring-[var(--navy)]/15 shadow-sm" :
                                    "border-[var(--line)] hover:border-[var(--line-strong)] hover:shadow-sm"
                                  }`}
                                >
                                  <div className="mb-3 text-[var(--navy)]">{s.icon}</div>
                                  <div className="q-serif text-base font-semibold mb-1 text-[var(--ink)]">{s.label}</div>
                                  <div className="text-xs text-[var(--subtle)]">{s.stat}</div>
                                  {isConfirmed && <div className="mt-2 text-xs text-[var(--navy)] font-medium">✓ 확정됨</div>}
                                  {isSelected && !isConfirmed && <div className="mt-2 text-xs text-[var(--navy)]">미리보기 중</div>}
                                  {!s.available && <div className="mt-1 text-xs text-[var(--faint)]">데이터 없음</div>}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* 미리보기 */}
                        {groupPreviewStructure && (
                          <div className="q-panel mt-4">
                            <div className="px-6 py-4 border-b border-[var(--line)] flex items-center justify-between gap-3">
                              <span className="q-serif text-base font-semibold">미리보기 — {STRUCTURE_LABELS[groupPreviewStructure]}</span>
                              {(groupDetail as any).selectedStructure !== groupPreviewStructure && (
                                <button
                                  onClick={() => setGroupStructureMutation.mutate({ groupId, structure: groupPreviewStructure })}
                                  disabled={setGroupStructureMutation.isPending}
                                  className="flex items-center gap-1.5 text-sm font-semibold px-4 py-2 rounded-lg bg-[var(--navy)] text-white hover:bg-[var(--navy-dark)] disabled:opacity-50 transition-colors"
                                >
                                  <Lock size={11} /> {setGroupStructureMutation.isPending ? "확정 중…" : "이 구조로 확정"}
                                </button>
                              )}
                            </div>

                            <div className="px-5 py-4 max-h-96 overflow-y-auto">
                              {groupPreviewStructure === "tree" && gs.chapters && (
                                <div className="space-y-3">
                                  {gs.chapters.map((ch: any, i: number) => (
                                    <div key={ch.id || i}>
                                      <div className="q-serif text-sm font-semibold text-[var(--ink)] mb-2 px-1">{ch.title}</div>
                                      <div className="space-y-1">
                                        {(ch.topics ?? []).map((t: any, j: number) => (
                                          <div key={t.id || j} className="flex items-center justify-between px-3 py-2 rounded-lg hover:bg-[var(--wash-2)] gap-3 transition-colors">
                                            <div className="flex items-center gap-2 text-xs text-[var(--ink-soft)] flex-1 min-w-0">
                                              <ChevronRight size={10} className="flex-shrink-0 text-[var(--line-strong)]" />
                                              <span className="truncate">{t.title}</span>
                                            </div>
                                            {firstDoc && (
                                              <button onClick={() => handleStartLearning(t.id || `ch${i}_t${j}`, t.title, firstDoc.id)}
                                                className="flex-shrink-0 text-xs font-medium px-3 py-1 rounded-full border border-[var(--navy)] text-[var(--navy)] hover:bg-[var(--navy)] hover:text-white transition-colors">
                                                학습
                                              </button>
                                            )}
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}

                              {groupPreviewStructure === "conceptMap" && gs.conceptMap && (
                                <div className="grid grid-cols-2 gap-2">
                                  {gs.conceptMap.map((c: any, i: number) => (
                                    <div key={c.id || i} className="flex items-start justify-between gap-2 p-3 rounded-xl bg-[var(--wash-2)]">
                                      <div className="flex-1 min-w-0">
                                        <span className="font-semibold text-xs block truncate">{c.label || c.concept}</span>
                                        {c.description && <span className="text-[var(--faint)] text-xs line-clamp-1 block mt-0.5">{c.description}</span>}
                                      </div>
                                      {firstDoc && (
                                        <button onClick={() => handleStartLearning(c.id || `concept_${i}`, c.label || c.concept, firstDoc.id)}
                                          className="flex-shrink-0 text-xs font-medium px-2.5 py-1 rounded-full border border-[var(--navy)] text-[var(--navy)] hover:bg-[var(--navy)] hover:text-white transition-colors">
                                          학습
                                        </button>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}

                              {groupPreviewStructure === "learningPath" && gs.learningPath && (
                                <div className="space-y-2">
                                  {gs.learningPath.map((step: any, i: number) => (
                                    <div key={step.id || step.step || i} className="rounded-xl overflow-hidden bg-[var(--wash-2)]">
                                      <div className="flex items-center gap-3 px-4 py-3">
                                        <div className="q-serif w-7 text-lg font-semibold text-[var(--navy)] text-center flex-shrink-0">
                                          {step.step ?? step.order ?? i + 1}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                          <div className="font-semibold text-sm truncate">{step.title}</div>
                                          {step.description && <div className="text-xs text-[var(--faint)] truncate">{step.description}</div>}
                                        </div>
                                        {firstDoc && (
                                          <button
                                            onClick={() => {
                                              const topicId = step.topicIds?.[0] || step.topics?.[0]?.id || step.id || `step_${step.step ?? i + 1}`;
                                              handleStartLearning(topicId, step.topics?.[0]?.title || step.title, firstDoc.id);
                                            }}
                                            className="flex-shrink-0 text-xs font-medium px-3 py-1.5 rounded-full border border-[var(--navy)] text-[var(--navy)] hover:bg-[var(--navy)] hover:text-white transition-colors">
                                            학습 시작
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        )}

                        {!groupPreviewStructure && (
                          <p className="text-xs text-[var(--line-strong)] text-center mt-3">위 카드를 클릭하면 구조를 미리볼 수 있습니다.</p>
                        )}
                      </>
                    )}
                  </div>
                );
              })()}
            </div>
          </>
        )}
      </main>

      {/* 평가 선택 모달 */}
      <Dialog open={showEvalModal} onOpenChange={(open) => { if (!open) { setShowEvalModal(false); setPendingTopic(null); } }}>
        <DialogContent className="max-w-md p-0 flex flex-col max-h-[90vh] rounded-2xl overflow-hidden">
          <DialogHeader className="px-6 py-5 border-b border-[var(--line)] shrink-0">
            <DialogTitle className="text-lg font-semibold">평가 설정</DialogTitle>
          </DialogHeader>
          <div className="px-6 py-5 space-y-5 overflow-y-auto flex-1">
            {pendingTopic && (
              <div className="bg-[var(--wash-2)] rounded-xl px-4 py-3">
                <p className="pm-label mb-1">선택된 토픽</p>
                <p className="text-sm font-semibold">{pendingTopic.title}</p>
              </div>
            )}

            {/* QLoop 모델 선택 */}
            <div>
              <p className="pm-label mb-3">QLoop 모델 선택</p>
              <div className="space-y-2">
                {([
                  { key: "core" as const, name: "Core QLoop", desc: "업로드한 학습자료와 학습그룹만으로 학습", color: "var(--ink)" },
                  { key: "curated" as const, name: "Curated QLoop", desc: "Core QLoop + Knowledge Library 전체 자동 참조", color: "var(--pm-indigo)" },
                  { key: "open" as const, name: "Open QLoop", desc: "Curated QLoop + 인터넷 검색으로 최신 정보까지 참조", color: "var(--navy)" },
                ]).map(({ key, name, desc }) => (
                  <button
                    key={key}
                    onClick={() => setQloopModel(key)}
                    className={`w-full rounded-xl p-3.5 text-left border transition-all bg-[var(--surface)] ${
                      qloopModel === key ? "border-[var(--navy)] ring-2 ring-[var(--navy)]/15" : "border-[var(--line)] hover:border-[var(--line-strong)]"
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <div className={`w-4 h-4 rounded-full border-2 flex-shrink-0 flex items-center justify-center ${qloopModel === key ? "border-[var(--navy)]" : "border-[var(--line-strong)]"}`}>
                        {qloopModel === key && <div className="w-2 h-2 rounded-full bg-[var(--navy)]" />}
                      </div>
                      <div>
                        <div className="text-sm font-semibold text-[var(--ink)]">{name}</div>
                        <div className="text-xs mt-0.5 text-[var(--subtle)]">{desc}</div>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* 평가 여부 */}
            <div>
              <p className="pm-label mb-3">평가 여부 선택 <span className="text-[var(--danger)]">*필수</span></p>
              <div className="grid grid-cols-2 gap-3">
                <button
                  onClick={() => { setEvalEnabled(false); setSelectedPolicyId(null); }}
                  className={`rounded-xl p-4 text-left border transition-all bg-[var(--surface)] ${evalEnabled === false ? "border-[var(--navy)] ring-2 ring-[var(--navy)]/15" : "border-[var(--line)] hover:border-[var(--line-strong)]"}`}
                >
                  <div className="text-sm font-semibold mb-1 text-[var(--ink)]">평가 없이 학습</div>
                  <div className="text-xs text-[var(--subtle)]">자유롭게 학습합니다</div>
                </button>
                <button
                  onClick={() => setEvalEnabled(true)}
                  className={`rounded-xl p-4 text-left border transition-all bg-[var(--surface)] ${evalEnabled === true ? "border-[var(--navy)] ring-2 ring-[var(--navy)]/15" : "border-[var(--line)] hover:border-[var(--line-strong)]"}`}
                >
                  <div className="text-sm font-semibold mb-1 text-[var(--ink)]">평가 포함 학습</div>
                  <div className="text-xs text-[var(--subtle)]">학습 중 평가가 진행됩니다</div>
                </button>
              </div>
            </div>

            {/* 평가 정책 */}
            {evalEnabled === true && (
              <div>
                <p className="pm-label mb-3">평가 정책 선택 <span className="text-[var(--danger)]">*필수</span></p>
                {!policies || policies.length === 0 ? (
                  <div className="flex items-center gap-2.5 text-sm text-[var(--subtle)] border border-[var(--line)] rounded-xl p-4">
                    <AlertCircle size={14} />
                    <span>등록된 평가 정책이 없습니다. 관리자에게 평가 정책 설정을 요청하세요.</span>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {policies.map((policy) => (
                      <button
                        key={policy.id}
                        onClick={() => setSelectedPolicyId(policy.id)}
                        className={`w-full rounded-xl p-3.5 text-left border transition-all ${
                          selectedPolicyId === policy.id ? "border-[var(--navy)] bg-[var(--navy-light)]" : "border-[var(--line)] bg-card hover:border-[var(--line-strong)]"
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          {selectedPolicyId === policy.id && <CheckCircle2 size={14} style={{ color: "var(--pm-indigo)" }} className="flex-shrink-0" />}
                          <div>
                            <div className="text-sm font-semibold">{policy.name}</div>
                            {policy.description && <div className="text-xs text-[var(--subtle)] mt-0.5">{policy.description}</div>}
                            <div className="text-xs text-[var(--faint)] mt-0.5">모드: {policy.mode}</div>
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 버튼 */}
            <div className="flex gap-3 pt-1">
              <button
                onClick={() => { setShowEvalModal(false); setPendingTopic(null); }}
                className="flex-1 rounded-xl border border-[var(--line)] py-2.5 text-xs font-semibold hover:bg-[var(--wash)] transition-colors"
              >
                취소
              </button>
              <button
                onClick={handleConfirmStart}
                disabled={evalEnabled === null || (evalEnabled === true && !selectedPolicyId)}
                className="flex-1 rounded-xl py-2.5 text-sm font-semibold bg-[var(--navy)] text-white hover:bg-[var(--navy-dark)] disabled:opacity-40 transition-colors"
              >
                학습 시작
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* 세션 시작 로딩 오버레이 */}
      {starting && (
        <div className="fixed inset-0 bg-[#1D1B17]/30 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="flex items-center gap-4 bg-card rounded-2xl px-8 py-6 shadow-xl">
            <div className="w-5 h-5 border-2 border-t-transparent rounded-full animate-spin" style={{ borderColor: "var(--pm-indigo)", borderTopColor: "transparent" }} />
            <div>
              <p className="font-semibold text-sm">학습 세션 준비 중</p>
              <p className="text-xs text-[var(--faint)] mt-0.5">AI가 첫 번째 질문을 생성하고 있습니다…</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
