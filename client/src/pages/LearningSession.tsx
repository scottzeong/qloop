import { QLOOP_MODELS, qloopModelOf } from "@shared/qloopModel";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { useLocation, useParams, useSearch } from "wouter";
import { useState, useRef, useEffect, useMemo } from "react";
import { toast } from "sonner";
import PageHeader from "@/components/PageHeader";
import { SessionNotesPanel, SessionProgressPanel } from "@/components/SessionPanels";
import { useObjectivesDriver } from "@/hooks/useAnalysisDriver";
import { Send, CheckCircle, HelpCircle, MessageSquare, BookOpen, ChevronDown, BarChart2, X, PanelLeft, Mic, Volume2, GraduationCap } from "lucide-react";
import { Streamdown } from "streamdown";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useVoice, type VoiceErrorCode } from "@/hooks/useVoice";
import { appendSpeech, toSpeechLang } from "@shared/speech";

const VOICE_ERROR_MESSAGES: Record<VoiceErrorCode, string> = {
  "not-allowed": "마이크 권한이 필요합니다. 브라우저 주소창의 마이크 설정에서 허용해 주세요.",
  "no-mic": "사용할 수 있는 마이크를 찾지 못했습니다.",
  network: "음성 인식 서비스에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.",
  "idle-timeout": "오랫동안 음성이 없어 마이크를 껐습니다.",
  "tts-blocked": "브라우저가 자동 읽기를 막았습니다. 질문 옆 스피커 버튼을 눌러 주세요.",
  unknown: "음성 기능에 문제가 생겼습니다. 다시 시도해 주세요.",
};

type MessageType = "question" | "answer" | "feedback" | "user_question" | "ai_answer" | "system";

interface Message {
  id: number;
  role: "ai" | "user";
  messageType: MessageType;
  content: string;
  topicId?: string | null;
  topicTitle?: string | null;
  questionIndex?: number | null;
  questionTypeName?: string | null;
  socraticQuestionId?: number | null;
  createdAt: Date | string;
}

const QUESTION_TYPE_LABELS: Record<string, string> = {
  definition: "정의",
  clarification: "명료화",
  justification: "근거",
  assumption: "전제",
  counterexample: "반례",
  consistency: "일관성",
  perspective: "관점",
  implication: "함의",
  value: "가치",
  synthesis: "종합",
  application: "적용",
  reflection: "성찰",
};

function MessageBubble({ msg, questionNumber, onSpeak }: { msg: Message & { questionTypeName?: string | null }; questionNumber?: number; onSpeak?: () => void }) {
  const isAI = msg.role === "ai";
  const isQuestion = msg.messageType === "question";
  const isUserQuestion = msg.messageType === "user_question";
  const questionTypeLabel = msg.questionTypeName ? (QUESTION_TYPE_LABELS[msg.questionTypeName] ?? msg.questionTypeName) : null;

  const speakBtn = onSpeak && (
    <button
      type="button"
      onClick={onSpeak}
      title="다시 듣기"
      aria-label="이 메시지 다시 듣기"
      className="flex items-center justify-center w-6 h-6 rounded-md text-[var(--faint)] hover:bg-[var(--wash)] hover:text-[var(--ink)] transition-colors"
    >
      <Volume2 size={13} />
    </button>
  );

  const tutorHead = (label: string) => (
    <div className="flex items-center gap-2.5 mb-2.5 min-h-7">
      <span aria-hidden="true" className="flex-shrink-0 w-7 h-7 rounded-lg bg-[var(--navy)] text-white flex items-center justify-center">
        <GraduationCap size={16} />
      </span>
      <span className="text-label font-semibold text-[var(--ink)]">튜터</span>
      <span className="text-xs text-[var(--subtle)]">{label}</span>
      {speakBtn}
    </div>
  );

  // 튜터의 질문: 가장 눈에 띄는 본문 카드
  if (isAI && isQuestion) {
    return (
      <article className="mb-8">
        {tutorHead([questionNumber ? `질문 ${questionNumber}` : "질문", questionTypeLabel].filter(Boolean).join(" · "))}
        <div className="bg-card border border-[var(--line)] rounded-2xl px-6 sm:px-7 py-5 sm:py-6 text-[var(--ink)] prose-swiss">
          <Streamdown>{msg.content}</Streamdown>
        </div>
      </article>
    );
  }

  // 튜터의 피드백·답변·안내
  if (isAI) {
    return (
      <article className="mb-8">
        {tutorHead("안내")}
        <div className="px-1 sm:pl-[38px] text-[var(--ink-soft)] prose-swiss">
          <Streamdown>{msg.content}</Streamdown>
        </div>
      </article>
    );
  }

  // 학습자
  return (
    <article className="flex justify-end mb-8">
      <div className="max-w-[92%] sm:max-w-[620px]">
        <p className={`text-right mb-2 text-label font-semibold ${isUserQuestion ? "text-[var(--navy)]" : "text-[var(--subtle)]"}`}>{isUserQuestion ? "내 질문" : "내 답변"}</p>
        <div className={`px-6 py-4 rounded-2xl text-[var(--ink)] ${isUserQuestion ? "bg-[var(--surface)] border border-[var(--navy-mid)]" : "bg-[var(--navy-light)]"}`}>
          <p className="text-base whitespace-pre-wrap">{msg.content}</p>
        </div>
      </div>
    </article>
  );
}

export default function LearningSession() {
  const { id } = useParams<{ id: string }>();
  const sessionId = parseInt(id ?? "0");
  const [, navigate] = useLocation();
  const { isAuthenticated } = useAuth();
  const [input, setInput] = useState("");
  const [isUserQuestion, setIsUserQuestion] = useState(false);
  const [sending, setSending] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [showModelPicker, setShowModelPicker] = useState(false);
  const [showSidebar, setShowSidebar] = useState(false);
  const [currentModel, setCurrentModel] = useState<"core" | "curated" | "open">("core");
  const search = useSearch();
  const [learnerLevel, setLearnerLevel] = useState<"student" | "college" | "general">(() => {
    const params = new URLSearchParams(search);
    const lvl = params.get("level");
    if (lvl === "student" || lvl === "college") return lvl;
    return "general";
  });
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const { data: session, refetch: refetchSession } = trpc.session.get.useQuery(
    { sessionId },
    { enabled: isAuthenticated && !!sessionId }
  );

  const { data: messages, refetch: refetchMessages } = trpc.session.getMessages.useQuery(
    { sessionId },
    { enabled: isAuthenticated && !!sessionId }
  );

  const { data: doc } = trpc.document.get.useQuery(
    { documentId: session?.documentId ?? 0 },
    { enabled: !!session?.documentId }
  );
  const { data: groupData } = trpc.group.get.useQuery({ groupId: session?.groupId ?? 0 }, { enabled: !!session?.groupId });

  // 이 학습 단위의 학습 기준(학습목표) 생성이 진행 중이면 조용히 이어서 처리 (설계서 1c, 서버 백그라운드의 보조)
  const objOwnerType: "document" | "group" = (session as any)?.groupId ? "group" : "document";
  const objOwnerId: number | undefined = (session as any)?.groupId ?? session?.documentId;
  const { data: objStatus, refetch: refetchObjStatus } = trpc.objectives.status.useQuery(
    { ownerType: objOwnerType, ownerId: objOwnerId ?? 0 },
    { enabled: isAuthenticated && !!objOwnerId }
  );
  useObjectivesDriver(objOwnerType, objOwnerId, (objStatus as any)?.phase === "generating", () => {
    refetchObjStatus();
  });

  // 숙달 세션 (설계서 2c): 통과 칸 진도, 학습 기준 준비 대기
  const isMasterySession = (session as any)?.masteryMode === 1;
  const { data: masteryInfo, refetch: refetchMastery } = trpc.session.mastery.useQuery(
    { sessionId },
    { enabled: isAuthenticated && !!sessionId && isMasterySession }
  );
  const utils = trpc.useUtils();
  const prepareMastery = trpc.session.prepareMastery.useMutation();
  const isPreparing =
    isMasterySession && session?.status === "active" && (session?.totalQuestions ?? 0) === 0 && !!messages && messages.length === 0;
  const prepareStartRef = useRef<number | null>(null);
  useEffect(() => {
    if (!isPreparing) {
      prepareStartRef.current = null;
      return;
    }
    if (prepareStartRef.current === null) prepareStartRef.current = Date.now();
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      if (cancelled) return;
      // 2분 30초가 지나도 준비되지 않으면 기존 방식으로 시작
      const giveUp = Date.now() - (prepareStartRef.current ?? Date.now()) > 150_000;
      try {
        const r = await prepareMastery.mutateAsync({ sessionId, learnerLevel, giveUp });
        if (cancelled) return;
        if ((r as any)?.status === "ready") {
          await refetchMessages();
          await refetchSession();
          refetchMastery();
          return;
        }
      } catch (e: unknown) {
        if (cancelled) return;
        toast.error(e instanceof Error ? e.message : "학습 준비 중 오류가 발생했습니다.");
      }
      timer = setTimeout(tick, 3000);
    };
    tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPreparing, sessionId]);

  const sendMessage = trpc.session.sendMessage.useMutation();
  const updateModel = trpc.session.updateModel.useMutation();
  const completeSession = trpc.session.complete.useMutation();
  const { data: reportData, refetch: fetchReport } = trpc.session.getReport.useQuery(
    { sessionId },
    { enabled: false }
  );
  const completeModule = trpc.socratic.completeModule.useMutation();

  // ── 음성 모드 ────────────────────────────────────────────────────────────
  // 켜면 AI 메시지를 자동으로 읽어주고, 마이크 버튼으로 말한 내용이 입력창에 텍스트로 채워진다.
  // (자동 재생 정책상 새로고침 후에는 사용자가 다시 켜야 하므로 저장하지 않는다)
  const [voiceMode, setVoiceMode] = useState(false);
  const [voiceDraft, setVoiceDraft] = useState(false); // 입력창 내용이 음성 인식 결과인지
  const voiceBaseRef = useRef(""); // 마이크를 켜는 순간 입력창에 있던 텍스트
  const lastSpokenIdRef = useRef<number | null>(null);

  const voice = useVoice({
    lang: toSpeechLang((doc as any)?.learningLanguage),
    onTranscript: (text) => {
      setInput(appendSpeech(voiceBaseRef.current, text));
      setVoiceDraft(true);
    },
    onError: (code) => {
      if (code === "idle-timeout") toast.info(VOICE_ERROR_MESSAGES[code]);
      else toast.error(VOICE_ERROR_MESSAGES[code]);
    },
  });
  const voiceAvailable = voice.sttSupported || voice.ttsSupported;

  const handleToggleVoiceMode = () => {
    if (voiceMode) {
      setVoiceMode(false);
      voice.cancelSpeech();
      voice.stopListening(true);
      return;
    }
    lastSpokenIdRef.current = null; // 켜는 순간 현재 질문부터 읽어준다
    setVoiceMode(true);
    if (!voice.sttSupported) toast.info("이 브라우저는 음성 입력을 지원하지 않아 읽어주기만 가능합니다. (Chrome, Edge, Safari 권장)");
    else if (!voice.ttsSupported) toast.info("이 브라우저는 읽어주기를 지원하지 않아 음성 입력만 가능합니다.");
  };

  const handleToggleMic = () => {
    if (voice.listening) {
      voice.stopListening();
      return;
    }
    voiceBaseRef.current = input;
    voice.startListening();
  };

  const numberedMessages = useMemo(() => {
    if (!messages) return [];
    let count = 0;
    return messages.map((msg) => {
      const typedMsg = msg as Message;
      if (typedMsg.role === "ai" && typedMsg.messageType === "question") {
        count += 1;
        return { ...typedMsg, _questionNumber: count };
      }
      return { ...typedMsg, _questionNumber: undefined };
    });
  }, [messages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    if (!session) return;
    setCurrentModel(qloopModelOf(session));
  }, [session]);

  useEffect(() => {
    // 음성 모드에서는 모바일 키보드가 불쑥 올라오지 않도록 자동 포커스를 하지 않는다
    if (!messages || messages.length === 0 || sending || voiceMode) return;
    const lastMsg = messages[messages.length - 1] as Message;
    if (lastMsg.role === "ai") {
      setTimeout(() => { textareaRef.current?.focus(); }, 150);
    }
  }, [messages, sending, voiceMode]);

  // 음성 모드: 새 AI 메시지(질문/역질문 답변/토픽 완료 피드백)가 오면 자동으로 읽어준다
  useEffect(() => {
    if (!voiceMode || !messages || messages.length === 0) return;
    const last = messages[messages.length - 1] as Message;
    if (last.role !== "ai" || last.messageType === "system") return;
    if (lastSpokenIdRef.current === last.id) return;
    lastSpokenIdRef.current = last.id;
    voice.speak(last.content);
  }, [messages, voiceMode]);

  const handleSend = async () => {
    if (!input.trim() || sending) return;
    const content = input.trim();
    voice.cancelSpeech();
    voice.stopListening(true);
    setVoiceDraft(false);
    setInput("");
    setSending(true);
    try {
      const result = await sendMessage.mutateAsync({ sessionId, content, isUserQuestion, learnerLevel });
      await refetchMessages();
      await refetchSession();
      if (isMasterySession) refetchMastery();
      if (result.isTopicComplete) toast.success("토픽 학습 완료!", { duration: 3000 });
      if ((result as any).paused) toast.info("이번 세션의 질문 수 상한에 도달해 일시중지했어요.", { duration: 4000 });
      setIsUserQuestion(false);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "메시지 전송 실패";
      toast.error(msg);
      setInput(content);
    } finally {
      setSending(false);
    }
  };

  // ── 나중에 이어하기 / 이어하기 / 처음부터 다시 (설계서 3.11.3, 2d) ─────────────────
  const pauseSession = trpc.session.pause.useMutation();
  const resumeSession = trpc.session.resume.useMutation();
  const restartUnit = trpc.session.restartUnit.useMutation();
  const [showEndConfirm, setShowEndConfirm] = useState(false);
  const [showRestartConfirm, setShowRestartConfirm] = useState(false);
  const [lifecycleBusy, setLifecycleBusy] = useState(false);
  const backPath = () => ((session as any)?.groupId ? `/groups/${(session as any).groupId}` : `/documents/${session?.documentId}`);

  const handlePauseLater = async () => {
    if (lifecycleBusy) return;
    setLifecycleBusy(true);
    try {
      voice.cancelSpeech();
      await pauseSession.mutateAsync({ sessionId });
      toast.success("진행 상태를 저장했어요. 같은 주제를 다시 시작하면 이어서 학습합니다.");
      navigate(backPath());
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "일시중지 실패");
    } finally {
      setLifecycleBusy(false);
    }
  };

  const unitFinished = !!masteryInfo && masteryInfo.topicStatus !== "in_progress";

  const handleResume = async () => {
    if (lifecycleBusy) return;
    setLifecycleBusy(true);
    try {
      const r = await resumeSession.mutateAsync({ sessionId, learnerLevel });
      if (r.newSession) {
        toast.info(unitFinished ? "복습을 시작합니다." : "새 세션에서 이어서 학습합니다.");
        navigate(`/sessions/${r.sessionId}?level=${learnerLevel}`);
      } else {
        await refetchSession();
        await refetchMessages();
      }
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "이어하기 실패");
    } finally {
      setLifecycleBusy(false);
    }
  };

  const handleRestart = async () => {
    if (lifecycleBusy) return;
    setShowRestartConfirm(false);
    setLifecycleBusy(true);
    try {
      voice.cancelSpeech();
      const r = await restartUnit.mutateAsync({ sessionId, learnerLevel });
      toast.success("처음부터 다시 시작합니다.");
      navigate(`/sessions/${r.sessionId}?level=${learnerLevel}`);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "처음부터 다시 시작하지 못했습니다.");
    } finally {
      setLifecycleBusy(false);
    }
  };

  /** 세션 종료: 숙달 세션에 남은 칸이 있으면 먼저 확인 */
  const handleEndClick = () => {
    const prog = (masteryInfo as any)?.progress as { total: number; passed: number } | undefined;
    if (isMasterySession && prog && prog.total - prog.passed > 0 && (masteryInfo as any)?.topicStatus === "in_progress") {
      setShowEndConfirm(true);
      return;
    }
    handleComplete();
  };

  const handleComplete = async () => {
    if (completing) return;
    setCompleting(true);
    try {
      await completeSession.mutateAsync({ sessionId });
      try {
        await completeModule.mutateAsync({ sessionId, moduleTitle: session?.startTopicTitle ?? undefined });
        toast.success("학습 세션 완료! QLoop 프로파일이 업데이트되었습니다.", { duration: 4000 });
      } catch (moduleErr: unknown) {
        const errMsg = moduleErr instanceof Error ? moduleErr.message : "";
        if (errMsg.includes("평가할 답변이 없습니다")) {
          toast.success("학습 세션이 완료되었습니다.");
        } else {
          toast.success("학습 세션이 완료되었습니다.");
          toast.error("QLoop 프로파일 업데이트에 실패했습니다.", { duration: 5000 });
        }
      }
      await refetchSession();
      // ① 복습 리포트 자동 표시
      await fetchReport();
      setShowReport(true);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "세션 종료 실패");
    } finally {
      setCompleting(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); }
  };

  const MIN_QUESTIONS = 24;
  const masteryProgress = (masteryInfo as any)?.progress as { total: number; passed: number; assisted?: number } | undefined;
  const progress =
    isMasterySession && masteryProgress && masteryProgress.total > 0
      ? Math.min(Math.round((masteryProgress.passed / masteryProgress.total) * 100), 100)
      : Math.min(Math.round(((session?.answeredQuestions ?? 0) / MIN_QUESTIONS) * 100), 100);
  const progressLabel =
    isMasterySession && masteryProgress && masteryProgress.total > 0
      ? `${masteryProgress.passed}/${masteryProgress.total}칸${masteryProgress.assisted ? ` (힌트 ${masteryProgress.assisted})` : ""}`
      : `${progress}%`;
  const isCompleted = session?.status === "completed";
  const isPaused = session?.status === "paused";
  const remainingCells = (() => {
    const prog = (masteryInfo as any)?.progress as { total: number; passed: number } | undefined;
    return prog ? Math.max(0, prog.total - prog.passed) : 0;
  })();

  const modelConfig = {
    core: { label: "Core QLoop", color: "var(--ink)", borderClass: "border-[var(--ink)]" },
    curated: { label: "Curated QLoop", color: "var(--pm-indigo)", borderClass: "" },
    open: { label: "Open QLoop", color: "var(--navy)", borderClass: "border-[var(--navy)]" },
  };

  const objectives = masteryInfo?.objectives ?? [];
  const ownerTitle = ((session as any)?.groupId ? groupData?.name : doc?.title) ?? "내 학습자료";
  const notesPanel = session ? (
    <SessionNotesPanel
      sessionId={sessionId}
      isOpen={currentModel === "open" && !isPreparing}
      isMastery={isMasterySession}
      quotes={masteryInfo?.quotes ?? []}
      questions={session.totalQuestions ?? 0}
      answers={session.answeredQuestions ?? 0}
      assisted={masteryInfo?.progress.assisted ?? null}
      summary={isCompleted ? session.summary : null}
    />
  ) : null;

  if (!session) {
    return (
      <div className="min-h-[100dvh] bg-[var(--paper)] flex items-center justify-center">
        <div className="flex items-center gap-3">
          <div className="w-3 h-3 rounded-full animate-pulse" style={{ backgroundColor: "var(--pm-indigo)" }} />
          <span className="pm-label">세션 로딩 중</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-[var(--paper)] flex flex-col">
      <PageHeader
        title={session.startTopicTitle ?? ""}
        backTo={backPath()}
        backLabel={ownerTitle}
        actions={
          <>
            <button
              type="button"
              className="lg:hidden flex items-center gap-1.5 h-10 px-3 rounded-[10px] border border-[var(--line-strong)] text-label font-semibold text-[var(--ink-soft)]"
              onClick={() => setShowSidebar(true)}
            >
              <PanelLeft size={16} /> 진도 {progressLabel}
            </button>
            {isCompleted && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-[var(--success-light)] text-[var(--success)]">
                세션 완료
              </span>
            )}
            {/* 학습자 레벨 배지 */}
            {learnerLevel !== "general" && (
              <span className="px-2.5 py-0.5 text-micro font-medium rounded-full bg-[var(--navy-light)] text-[var(--navy)] whitespace-nowrap">
                {learnerLevel === "student" ? "Student" : "College"}
              </span>
            )}
            {/* QLoop 모델 선택 */}
            {!isCompleted && currentModel === "curated" && (
              <span className="hidden sm:inline-flex items-center h-10 px-3 text-label font-semibold whitespace-nowrap text-[var(--ink-soft)]" title={QLOOP_MODELS.curated.description}>
                {QLOOP_MODELS.curated.label}
              </span>
            )}
            {!isCompleted && currentModel !== "curated" && (
              <div className="relative">
                <button
                  disabled={updateModel.isPending || sending || isPreparing}
                  onClick={() => setShowModelPicker(!showModelPicker)}
                  className="flex items-center gap-1.5 h-10 px-4 text-label font-semibold whitespace-nowrap rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface)] text-[var(--ink-soft)] hover:border-[var(--faint)] transition-colors"
                >
                  <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: modelConfig[currentModel].color }} />
                  <span className="hidden sm:inline">{updateModel.isPending ? "바꾸는 중..." : modelConfig[currentModel].label}</span>
                  <ChevronDown size={11} className="opacity-50" />
                </button>
                {showModelPicker && (
                  <div className="absolute right-0 top-full mt-1.5 w-56 bg-card rounded-xl border border-[var(--line)] shadow-lg z-50 overflow-hidden">
                    {(["core", "open"] as const).map((model) => {
                      return (
                        <button
                          key={model}
                          onClick={async () => {
                            setShowModelPicker(false);
                            if (model === currentModel) return;
                            const wait = model === "open" ? toast.loading("이 단원과 관련된 인터넷 자료를 찾고 있습니다. 30초쯤 걸립니다.") : undefined;
                            try {
                              const r = await updateModel.mutateAsync({ sessionId, qloopModel: model });
                              setCurrentModel(model);
                              if (model === "open" && r.webNotes === 0) toast.info("관련 인터넷 자료를 찾지 못했습니다. 올린 자료로 학습을 이어 갑니다.");
                              else toast.success(`${modelConfig[model].label}로 바꾸었습니다. 다음 질문부터 적용됩니다.`, { duration: 3000 });
                              refetchSession();
                              utils.session.webNotes.invalidate({ sessionId });
                            } catch (e: unknown) {
                              toast.error(e instanceof Error ? e.message : "학습 방식을 바꾸지 못했습니다.");
                            } finally {
                              if (wait !== undefined) toast.dismiss(wait);
                            }
                          }}
                          className={`w-full px-4 py-2.5 text-left hover:bg-[var(--wash-2)] transition-colors border-b border-[var(--wash)] last:border-b-0 ${currentModel === model ? "bg-[var(--wash)]" : ""}`}
                        >
                          <div className="flex items-center gap-2.5">
                            <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: modelConfig[model].color }} />
                            <div>
                              <div className="text-xs font-semibold">{modelConfig[model].label}</div>
                              <div className="text-micro text-[var(--faint)] mt-0.5">{QLOOP_MODELS[model].description}</div>
                            </div>
                            {currentModel === model && <span className="ml-auto text-micro font-medium text-[var(--navy)]">현재</span>}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {masteryInfo?.review && !isCompleted && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-medium whitespace-nowrap bg-[var(--navy-light)] text-[var(--navy)]">
                복습 {masteryInfo.review.done}/{masteryInfo.review.total}
              </span>
            )}
            {isMasterySession && isCompleted && (
              <button
                onClick={handleResume}
                disabled={lifecycleBusy}
                title={unitFinished ? "통과 기록은 그대로 두고 더 다듬을 부분부터 다시 확인합니다" : "통과한 칸은 건너뛰고 남은 부분부터 이어서 학습합니다"}
                className="h-10 px-4 text-label font-semibold whitespace-nowrap rounded-[10px] bg-[var(--navy)] text-white hover:bg-[var(--navy-dark)] transition-colors disabled:opacity-50"
              >
                {lifecycleBusy ? "여는 중..." : unitFinished ? "복습하기" : "이어서 학습하기"}
              </button>
            )}
            {isMasterySession && !isPreparing && (
              <button
                onClick={() => setShowRestartConfirm(true)}
                disabled={lifecycleBusy}
                title="이 단원의 통과 기록을 지우고 처음부터 다시 학습합니다 (지난 답변 기록은 남습니다)"
                className="hidden sm:block h-10 px-4 text-label font-semibold whitespace-nowrap rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface)] text-[var(--ink-soft)] hover:border-[var(--faint)] hover:text-[var(--ink)] transition-colors disabled:opacity-50"
              >
                처음부터 다시
              </button>
            )}
            {!isCompleted && !isPaused && (
              <button
                onClick={handlePauseLater}
                disabled={lifecycleBusy || sending}
                title="지금까지의 진행 상태를 저장하고 나중에 이어서 학습합니다"
                className="h-10 px-4 text-label font-semibold whitespace-nowrap rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface)] text-[var(--ink-soft)] hover:border-[var(--faint)] hover:text-[var(--ink)] transition-colors disabled:opacity-50"
              >
                나중에 이어하기
              </button>
            )}
            {!isCompleted && (
              <button
                onClick={handleEndClick}
                disabled={completing}
                className="h-10 px-4 text-label font-semibold whitespace-nowrap rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface)] text-[var(--ink-soft)] hover:border-[var(--faint)] hover:text-[var(--ink)] transition-colors disabled:opacity-50"
              >
                {completing ? "처리 중..." : "세션 종료"}
              </button>
            )}
          </>
        }
      />

      <div className="flex-1 flex w-full relative">
        {showSidebar && <div className="lg:hidden fixed inset-0 bg-[#15181E]/40 z-50" onClick={() => setShowSidebar(false)} />}
        {/* 왼쪽: 학습 목표와 숙달 단계. 화면이 좁으면 학습 기록도 이 아래에 이어진다 */}
        <aside
          aria-label="학습 진도"
          className={`${showSidebar ? "translate-x-0" : "-translate-x-full"} lg:translate-x-0 fixed lg:sticky top-0 lg:top-16 left-0 z-50 lg:z-auto h-[100dvh] lg:h-[calc(100dvh-4rem)] w-[min(320px,88vw)] lg:w-[300px] 2xl:w-[340px] flex-shrink-0 bg-[var(--surface)] border-r border-[var(--line)] p-6 overflow-y-auto transition-transform duration-200 motion-reduce:transition-none space-y-7`}
        >
          <div className="lg:hidden flex justify-end -mb-6">
            <button type="button" aria-label="진도 닫기" className="flex items-center justify-center w-10 h-10 rounded-lg text-[var(--faint)] hover:bg-[var(--wash)]" onClick={() => setShowSidebar(false)}>
              <X size={18} />
            </button>
          </div>
          <SessionProgressPanel
            topicTitle={session.startTopicTitle ?? ""}
            objectives={objectives}
            current={masteryInfo?.current ?? null}
            progress={progress}
            progressLabel={progressLabel}
          />
          <div className="xl:hidden border-t border-[var(--line)] pt-7">{notesPanel}</div>
        </aside>

        {/* Main chat area */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-8 sm:py-10">
           <div className="max-w-[760px] mx-auto w-full h-full">
            {isPreparing ? (
              <div className="flex flex-col items-center justify-center h-full gap-3 text-center px-6">
                <div className="flex gap-1">
                  {[0, 1, 2].map((i) => (
                    <div
                      key={i}
                      className="w-2 h-2 rounded-full animate-bounce"
                      style={{ backgroundColor: "var(--pm-indigo)", animationDelay: `${i * 0.15}s` }}
                    />
                  ))}
                </div>
                <h2 className="text-lg font-semibold text-[var(--ink)]">이 단원의 학습 기준을 준비하고 있어요</h2>
                <p className="text-xs text-[var(--subtle)] leading-relaxed">
                  자료를 바탕으로 학습목표와 평가 기준(기초 이해·심화 추론·응용)을 만들고 점검합니다.
                  {currentModel === "open" && " 이어서 관련 인터넷 자료도 찾습니다."}
                  <br />
                  보통 30초~1분 걸리며, 단원마다 처음 한 번만 기다리면 됩니다.
                </p>
              </div>
            ) : !messages || messages.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full gap-4">
                <BookOpen size={32} className="text-[var(--faint)]" />
                <p className="text-sm text-[var(--faint)]">메시지를 불러오는 중...</p>
              </div>
            ) : (
              <>
                {numberedMessages.map((msg) => (
                  <MessageBubble
                    key={msg.id}
                    msg={msg}
                    questionNumber={msg._questionNumber}
                    onSpeak={voiceMode && voice.ttsSupported && msg.role === "ai" && msg.messageType !== "system" ? () => voice.speak(msg.content) : undefined}
                  />
                ))}
                {sending && (
                  <div className="flex justify-start mb-8">
                    <div className="py-1 flex items-center gap-3" role="status">
                      <div className="flex gap-1">
                        {[0, 1, 2].map((i) => (
                          <div
                            key={i}
                            className="w-1.5 h-1.5 rounded-full animate-bounce"
                            style={{ backgroundColor: "var(--pm-indigo)", animationDelay: `${i * 0.15}s` }}
                          />
                        ))}
                      </div>
                      <span className="text-xs text-[var(--subtle)]">튜터가 답변을 읽고 있습니다</span>
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </>
            )}
           </div>
          </div>

          {/* Input area */}
          {isPreparing ? null : isPaused ? (
            <div className="sticky bottom-0 bg-[var(--paper)]/95 backdrop-blur-md border-t border-[var(--line)] px-4 sm:px-8 py-4 sm:py-5" style={{ paddingBottom: "calc(1rem + env(safe-area-inset-bottom))" }}>
             <div className="max-w-[760px] mx-auto w-full">
              <div className="flex items-center gap-4">
                <div>
                  <p className="text-sm font-semibold">이번 세션은 일시중지되었습니다.</p>
                  <p className="text-xs text-[var(--faint)]">
                    {isMasterySession ? "이어서 학습하면 통과한 칸은 건너뛰고 남은 부분부터 진행합니다." : "이어서 학습하면 마지막 질문부터 계속합니다."}
                  </p>
                </div>
                <button
                  onClick={() => navigate(backPath())}
                  className="ml-auto px-4 py-2.5 text-sm font-medium rounded-lg border border-[var(--line-strong)] bg-[var(--surface)] hover:border-[var(--faint)] transition-colors"
                >
                  {(session as any).groupId ? "그룹으로" : "자료로"}
                </button>
                <button
                  onClick={handleResume}
                  disabled={lifecycleBusy}
                  className="px-5 py-2.5 text-sm font-semibold rounded-lg bg-[var(--navy)] text-white hover:bg-[var(--navy-dark)] transition-colors disabled:opacity-50"
                >
                  {lifecycleBusy ? "여는 중..." : "이어서 학습하기"}
                </button>
              </div>
             </div>
            </div>
          ) : !isCompleted ? (
            <div className="sticky bottom-0 bg-[var(--paper)]/95 backdrop-blur-md border-t border-[var(--line)] px-4 sm:px-8 py-4 sm:py-5" style={{ paddingBottom: "calc(1rem + env(safe-area-inset-bottom))" }}>
             <div className="max-w-[760px] mx-auto w-full">
              {/* Mode toggle - pill segment */}
              <div className="flex items-center gap-3 mb-4">
                <div className="flex items-center bg-[var(--wash)] rounded-full p-1 gap-0.5">
                  <button
                    className={`flex items-center gap-1.5 h-9 px-4 text-label font-semibold whitespace-nowrap rounded-full transition-all ${
                      !isUserQuestion ? "bg-card shadow-sm text-[var(--ink)]" : "text-[var(--subtle)] hover:text-[var(--ink)]"
                    }`}
                    onClick={() => setIsUserQuestion(false)}
                  >
                    <MessageSquare size={15} /> 답변하기
                  </button>
                  <button
                    className={`flex items-center gap-1.5 h-9 px-4 text-label font-semibold whitespace-nowrap rounded-full transition-all ${
                      isUserQuestion ? "bg-card shadow-sm" : "text-[var(--subtle)] hover:text-[var(--ink)]"
                    }`}
                    style={isUserQuestion ? { color: "var(--pm-indigo)" } : {}}
                    onClick={() => setIsUserQuestion(true)}
                  >
                    <HelpCircle size={15} /> 튜터에게 질문
                  </button>
                </div>
                <span className="hidden 2xl:inline text-xs text-[var(--faint)]">
                  {isUserQuestion ? "궁금한 점을 튜터에게 물어보세요" : "정답보다 이유가 중요합니다. 생각한 과정을 적어 주세요"}
                </span>
                {voiceAvailable && (
                  <button
                    type="button"
                    onClick={handleToggleVoiceMode}
                    aria-pressed={voiceMode}
                    title={voiceMode ? "음성 모드 끄기" : "음성 모드 켜기 (질문을 읽어주고, 말로 답변할 수 있어요)"}
                    className={`ml-auto flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full border transition-colors ${
                      voiceMode ? "bg-[var(--navy)] text-white border-[var(--navy)]" : "bg-[var(--surface)] text-[var(--subtle)] border-[var(--line-strong)] hover:border-[var(--faint)]"
                    }`}
                  >
                    <Volume2 size={12} className={voice.speaking ? "animate-pulse" : ""} />
                    <span className="whitespace-nowrap">음성 {voiceMode ? "ON" : "OFF"}</span>
                  </button>
                )}
              </div>

              {/* Textarea + Send */}
              <div className="flex gap-3">
                <textarea
                  ref={textareaRef}
                  aria-label={isUserQuestion ? "튜터에게 할 질문" : "답변"}
                  value={input}
                  onChange={(e) => {
                    // 직접 타이핑을 시작하면 음성 인식을 멈춘다 (이미 인식된 텍스트는 그대로 유지)
                    if (voice.listening) voice.stopListening(true);
                    setInput(e.target.value);
                  }}
                  onKeyDown={handleKeyDown}
                  placeholder={
                    voice.listening
                      ? "듣고 있어요... 말씀해 주세요"
                      : isUserQuestion ? "궁금한 점을 적어 주세요" : "생각한 과정을 자기 말로 적어 주세요 (Enter 보내기, Shift+Enter 줄바꿈)"
                  }
                  className="flex-1 border rounded-2xl px-5 py-4 text-base resize-none focus:outline-none focus:border-[var(--navy-mid)] focus:shadow-[0_0_0_3px_rgba(31,63,117,0.10)] transition-shadow min-h-[104px] max-h-[240px] bg-[var(--surface)] placeholder:text-[var(--faint)]"
                  style={
                    voice.listening
                      ? { borderColor: "var(--danger)", boxShadow: "0 0 0 3px rgba(180,35,27,0.12)" }
                      : isUserQuestion ? { borderColor: "var(--navy-mid)" } : { borderColor: "var(--line-strong)" }
                  }
                  disabled={sending}
                />
                <div className="flex flex-col gap-2 mt-auto flex-shrink-0">
                  {voiceMode && voice.sttSupported && (
                    <button
                      type="button"
                      onClick={handleToggleMic}
                      disabled={sending}
                      aria-pressed={voice.listening}
                      aria-label={voice.listening ? "음성 입력 멈추기" : "음성으로 답변하기"}
                      title={voice.listening ? "음성 입력 멈추기" : "음성으로 답변하기"}
                      className={`w-11 h-11 flex items-center justify-center rounded-xl border transition-all disabled:opacity-30 ${
                        voice.listening ? "bg-[var(--danger)] border-[var(--danger)] text-white animate-pulse" : "bg-[var(--surface)] border-[var(--line-strong)] text-[var(--ink-soft)] hover:border-[var(--faint)]"
                      }`}
                    >
                      <Mic size={16} />
                    </button>
                  )}
                  <button
                    onClick={handleSend}
                    disabled={!input.trim() || sending}
                    aria-label="보내기"
                    className="w-12 h-12 flex items-center justify-center rounded-xl bg-[var(--navy)] text-white transition-all disabled:opacity-30 hover:bg-[var(--navy-dark)]"
                  >
                    <Send size={18} />
                  </button>
                </div>
              </div>
              {voiceMode && (voice.listening || (voiceDraft && input.trim() !== "")) && (
                <p className="mt-2 text-xs flex items-center gap-1.5" style={{ color: voice.listening ? "var(--danger)" : "var(--subtle)" }}>
                  {voice.listening ? (
                    <>
                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--danger)] animate-pulse" />
                      듣고 있어요. 말씀을 마치면 마이크 버튼을 눌러 멈추세요.
                    </>
                  ) : (
                    "음성으로 인식된 내용입니다. 확인하고 필요하면 수정한 뒤 전송 버튼을 눌러 주세요."
                  )}
                </p>
              )}
             </div>
            </div>
          ) : (
            <div className="sticky bottom-0 bg-[var(--paper)]/95 backdrop-blur-md border-t border-[var(--line)] px-4 sm:px-8 py-4 sm:py-5" style={{ paddingBottom: "calc(1rem + env(safe-area-inset-bottom))" }}>
             <div className="max-w-[760px] mx-auto w-full">
              <div className="flex items-center gap-4">
                <div className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 bg-[var(--success-light)]">
                  <CheckCircle size={18} className="text-[var(--success)]" />
                </div>
                <div>
                  <p className="text-sm font-semibold">학습 세션이 완료되었습니다.</p>
                  <p className="text-xs text-[var(--faint)]">옆 패널에서 학습 요약을 확인하세요.</p>
                </div>
                <button
                  onClick={() => navigate((session as any).groupId ? `/groups/${(session as any).groupId}` : `/documents/${session.documentId}`)}
                  className="ml-auto px-5 py-2.5 text-sm font-semibold rounded-lg bg-[var(--navy)] text-white hover:bg-[var(--navy-dark)] transition-colors"
                >
                  {(session as any).groupId ? "그룹으로 돌아가기" : "다른 토픽 학습하기"}
                </button>
              </div>
             </div>
            </div>
          )}
        </div>

        {/* 오른쪽: 인정된 내 답변·관련 원문·세션 기록 */}
        <aside aria-label="학습 기록" className="hidden xl:block sticky top-16 h-[calc(100dvh-4rem)] w-[340px] 2xl:w-[380px] flex-shrink-0 bg-[var(--surface)] border-l border-[var(--line)] p-6 overflow-y-auto">
          {notesPanel}
        </aside>
      </div>
      {/* 세션 종료 확인: 남은 칸이 있으면 나중에 이어하기 권장 (설계서 3.11.3) */}
      <AlertDialog open={showEndConfirm} onOpenChange={setShowEndConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>아직 {remainingCells}칸이 남았어요</AlertDialogTitle>
            <AlertDialogDescription>
              지금 종료해도 통과한 칸은 저장되지만, 이 단원은 "학습 중"으로 남습니다.
              <br />
              나중에 이어서 학습하기를 권장합니다.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setShowEndConfirm(false);
                handleComplete();
              }}
              className="bg-[var(--surface)] text-[var(--ink)] border border-[var(--line-strong)] hover:bg-[var(--wash-2)]"
            >
              그래도 종료
            </AlertDialogAction>
            <AlertDialogAction
              onClick={() => {
                setShowEndConfirm(false);
                handlePauseLater();
              }}
              className="bg-[var(--navy)] text-white hover:bg-[var(--navy-dark)]"
            >
              나중에 이어하기
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 처음부터 다시 확인 */}
      <AlertDialog open={showRestartConfirm} onOpenChange={setShowRestartConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>이 단원을 처음부터 다시 학습할까요?</AlertDialogTitle>
            <AlertDialogDescription>
              지금까지 통과한 칸이 모두 초기화되고 첫 질문부터 다시 시작합니다.
              <br />
              지난 답변과 평가 기록은 지워지지 않습니다.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction onClick={handleRestart} className="bg-[var(--navy)] text-white hover:bg-[var(--navy-dark)]">
              처음부터 다시
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ① 세션 완료 복습 리포트 모달 */}
      <Dialog open={showReport} onOpenChange={setShowReport}>
        <DialogContent className="max-w-lg w-full p-0 gap-0 overflow-hidden">
          <div className="px-6 pt-6 pb-4 border-b border-[var(--line)] flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <BarChart2 size={16} className="text-[var(--navy)]" />
              <span className="q-serif font-semibold text-lg">학습 리포트</span>
            </div>
            <button onClick={() => setShowReport(false)} className="text-[var(--faint)] hover:text-[var(--ink)]">
              <X size={16} />
            </button>
          </div>
          {reportData ? (
            <div className="p-6 space-y-5">
              {/* 토픽 & 숙련도 */}
              <div>
                <p className="q-eyebrow mb-1">토픽</p>
                <p className="q-serif font-semibold text-lg">{reportData.topicTitle}</p>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <p className="q-eyebrow">{reportData.cells ? "단원 진도" : "이해도"}</p>
                  <span className="text-sm font-bold" style={{ color: reportData.masteryPct >= 70 ? "var(--success)" : reportData.masteryPct >= 40 ? "var(--warning)" : "var(--danger)" }}>
                    {reportData.cells ? `${reportData.cells.passed}/${reportData.cells.total}칸 통과` : `${reportData.masteryPct}%`}
                  </span>
                </div>
                <div className="w-full h-2 bg-[var(--wash)] rounded-full overflow-hidden">
                  <div
                    className="h-2 rounded-full transition-all duration-700"
                    style={{
                      width: `${reportData.masteryPct}%`,
                      backgroundColor: reportData.masteryPct >= 70 ? "var(--success)" : reportData.masteryPct >= 40 ? "var(--warning)" : "var(--danger)",
                    }}
                  />
                </div>
                <p className="text-xs text-[var(--faint)] mt-1">{reportData.answeredCount}개 답변 / {reportData.totalAIQuestions}개 질문</p>
              </div>

              {/* 취약 개념 */}
              {reportData.weakConcepts.length > 0 && (
                <div>
                  <p className="q-eyebrow mb-2">{reportData.cells ? "다시 볼 부분" : "복습 필요 개념"}</p>
                  <ul className="space-y-1.5">
                    {reportData.weakConcepts.map((c, i) => (
                      <li key={i} className="flex items-start gap-2 text-xs">
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--danger)] mt-1.5 flex-shrink-0" />
                        <span className="text-[var(--ink-soft)] leading-relaxed">{c}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* 잘 이해한 개념 */}
              {reportData.strongConcepts.length > 0 && (
                <div>
                  <p className="q-eyebrow mb-2">{reportData.cells ? "스스로 통과한 부분" : "잘 이해한 개념"}</p>
                  <ul className="space-y-1.5">
                    {reportData.strongConcepts.map((c, i) => (
                      <li key={i} className="flex items-start gap-2 text-xs">
                        <span className="w-1.5 h-1.5 rounded-full mt-1.5 flex-shrink-0 bg-[var(--success)]" />
                        <span className="text-[var(--ink-soft)] leading-relaxed">{c}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* 권장 복습 */}
              {reportData.recommendedTopics.length > 0 && (
                <div className="border border-[var(--line)] rounded-xl p-4 bg-[var(--wash-2)]">
                  <p className="q-eyebrow mb-1.5">복습 권장</p>
                  <p className="text-xs text-[var(--ink-soft)]">
                    {!reportData.cells
                      ? "1일 · 3일 · 7일 뒤 학습 현황에서 복습 알림을 확인하세요."
                      : reportData.nextReviewAt
                        ? `${new Date(reportData.nextReviewAt).toLocaleDateString("ko-KR", { month: "long", day: "numeric", timeZone: "Asia/Seoul" })}부터 학습 현황에서 복습을 알려 드립니다.`
                        : "단원을 끝까지 마치면 복습 날짜를 알려 드립니다. 남은 부분은 이어서 학습할 수 있습니다."}
                  </p>
                  <p className="text-xs font-medium mt-1 text-[var(--navy)]">
                    → {reportData.recommendedTopics.join(", ")}
                  </p>
                </div>
              )}

              <button
                onClick={() => setShowReport(false)}
                className="w-full py-2.5 rounded-lg bg-[var(--navy)] text-white text-sm font-semibold hover:bg-[var(--navy-dark)] transition-colors"
              >
                확인
              </button>
            </div>
          ) : (
            <div className="p-8 flex items-center justify-center gap-3">
              <div className="w-3 h-3 rounded-full animate-pulse" style={{ backgroundColor: "var(--pm-indigo)" }} />
              <span className="text-sm text-[var(--subtle)]">리포트 생성 중...</span>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
