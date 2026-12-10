import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { useLocation, useParams, useSearch } from "wouter";
import { useState, useRef, useEffect, useMemo } from "react";
import { toast } from "sonner";
import PageHeader from "@/components/PageHeader";
import { useObjectivesDriver } from "@/hooks/useAnalysisDriver";
import { Send, CheckCircle, HelpCircle, MessageSquare, BookOpen, ChevronDown, BarChart2, X, PanelLeft, Mic, Volume2 } from "lucide-react";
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
  createdAt: Date;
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

  return (
    <div className={`flex ${isAI ? "justify-start" : "justify-end"} mb-5`}>
      <div className={`max-w-[88%] sm:max-w-[78%] ${isAI ? "" : "order-2"}`}>
        {/* Role label */}
        <div className={`flex items-center gap-2 mb-1.5 ${isAI ? "" : "justify-end"}`}>
          {isAI ? (
            <>
              <div className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: "var(--pm-indigo)" }} />
              <span className="pm-label">
                {isQuestion ? "Neural Tutor 질문" : "Neural Tutor"}
                {questionNumber ? ` #${questionNumber}` : ""}
              </span>
              {isQuestion && questionTypeLabel && (
                <span className="pm-badge pm-badge-indigo">{questionTypeLabel}</span>
              )}
              {onSpeak && (
                <button
                  type="button"
                  onClick={onSpeak}
                  title="다시 듣기"
                  aria-label="이 메시지 다시 듣기"
                  className="flex items-center justify-center w-6 h-6 rounded-md text-[#737373] hover:bg-[#F0EFED] hover:text-[#0F0F0F] transition-colors"
                >
                  <Volume2 size={13} />
                </button>
              )}
            </>
          ) : (
            <>
              <span className="pm-label">{isUserQuestion ? "역질문" : "내 답변"}</span>
              <div className="w-2 h-2 rounded-full bg-[#0F0F0F] flex-shrink-0" />
            </>
          )}
        </div>

        {/* Message content */}
        <div
          className={`px-5 py-4 rounded-2xl shadow-sm ${
            isAI
              ? isQuestion
                ? "bg-white border-l-4 border-[#E5E5E3]"
                : "bg-[#F8F7F5] border border-[#E5E5E3]"
              : isUserQuestion
              ? "text-white"
              : "bg-[#0F0F0F] text-white"
          }`}
          style={isAI && isQuestion ? { borderLeftColor: "var(--pm-indigo)" } :
                 !isAI && isUserQuestion ? { backgroundColor: "var(--pm-indigo)" } : {}}
        >
          {isAI ? (
            <div className="text-sm leading-relaxed prose-swiss">
              <Streamdown>{msg.content}</Streamdown>
            </div>
          ) : (
            <p className="text-sm leading-relaxed">{msg.content}</p>
          )}
        </div>
      </div>
    </div>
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
    const openQloopMode = (session as any).openQloopMode;
    if (openQloopMode === 1) setCurrentModel("open");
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

  const handleResume = async () => {
    if (lifecycleBusy) return;
    setLifecycleBusy(true);
    try {
      const r = await resumeSession.mutateAsync({ sessionId, learnerLevel });
      if (r.newSession) {
        toast.info("이전 세션의 질문 수 상한에 도달해 새 세션에서 이어서 학습합니다.");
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
        toast.success("학습 세션 완료! QLOOP Profile이 업데이트되었습니다.", { duration: 4000 });
      } catch (moduleErr: unknown) {
        const errMsg = moduleErr instanceof Error ? moduleErr.message : "";
        if (errMsg.includes("평가할 답변이 없습니다")) {
          toast.success("학습 세션이 완료되었습니다.");
        } else {
          toast.success("학습 세션이 완료되었습니다.");
          toast.error("QLOOP Profile 업데이트에 실패했습니다.", { duration: 5000 });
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

  const completedTopics = Array.isArray(session?.completedTopics) ? session.completedTopics : [];
  const MIN_QUESTIONS = 24;
  const masteryProgress = (masteryInfo as any)?.progress as { total: number; passed: number } | undefined;
  const progress =
    isMasterySession && masteryProgress && masteryProgress.total > 0
      ? Math.min(Math.round((masteryProgress.passed / masteryProgress.total) * 100), 100)
      : Math.min(Math.round(((session?.answeredQuestions ?? 0) / MIN_QUESTIONS) * 100), 100);
  const progressLabel =
    isMasterySession && masteryProgress && masteryProgress.total > 0 ? `${masteryProgress.passed}/${masteryProgress.total}칸` : `${progress}%`;
  const isCompleted = session?.status === "completed";
  const isPaused = session?.status === "paused";
  const remainingCells = (() => {
    const prog = (masteryInfo as any)?.progress as { total: number; passed: number } | undefined;
    return prog ? Math.max(0, prog.total - prog.passed) : 0;
  })();

  const modelConfig = {
    core: { label: "Core QLoop", color: "#0F0F0F", borderClass: "border-[#0F0F0F]" },
    curated: { label: "Curated QLoop", color: "var(--pm-indigo)", borderClass: "" },
    open: { label: "Open QLoop", color: "#2563EB", borderClass: "border-blue-500" },
  };

  if (!session) {
    return (
      <div className="min-h-[100dvh] bg-[#EDECEA] flex items-center justify-center">
        <div className="flex items-center gap-3">
          <div className="w-3 h-3 rounded-full animate-pulse" style={{ backgroundColor: "var(--pm-indigo)" }} />
          <span className="pm-label">세션 로딩 중</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-[#EDECEA] flex flex-col">
      <PageHeader
        title={session.startTopicTitle ?? ""}
        backTo={(session as any).groupId ? `/groups/${(session as any).groupId}` : `/documents/${session.documentId}`}
        backLabel={(session as any).groupId ? "그룹으로 돌아가기" : "문서로 돌아가기"}
      />

      {/* Session control bar */}
      <div className="sticky top-14 z-40 bg-white border-b border-[#E5E5E3]">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-10 flex items-center justify-between gap-2 sm:gap-4">
          {/* Mobile sidebar toggle */}
          <button
            className="md:hidden flex items-center justify-center w-7 h-7 rounded-md hover:bg-[#F0EFED] transition-colors flex-shrink-0"
            onClick={() => setShowSidebar((v) => !v)}
            title="진행 현황"
          >
            <PanelLeft size={15} className="text-[#737373]" />
          </button>
          {/* Progress */}
          <div className="flex items-center gap-2 sm:gap-2.5">
            <span className="pm-label hidden sm:block">진도</span>
            <div className="w-16 sm:w-24 bg-[#E5E5E3] h-1 rounded-full overflow-hidden">
              <div
                className="h-1 rounded-full transition-all duration-500"
                style={{ width: `${progress}%`, backgroundColor: "var(--pm-indigo)" }}
              />
            </div>
            <span
              className="text-xs font-bold tabular-nums"
              style={{ color: "var(--pm-indigo)" }}
              title={isMasterySession ? "학습 기준 통과 칸 (핵심 목표는 기초·심화·응용 3칸, 보조 목표는 2칸, 통합 질문 1칸)" : undefined}
            >
              {progressLabel}
            </span>
          </div>

          {/* Right controls */}
          <div className="flex items-center gap-2">
            {isCompleted && (
              <span className="px-2 py-0.5 rounded-full text-xs font-semibold" style={{ backgroundColor: "var(--pm-indigo-light)", color: "var(--pm-indigo)" }}>
                세션 완료
              </span>
            )}
            {/* 학습자 레벨 배지 */}
            {learnerLevel !== "general" && (
              <span className="px-2.5 py-1 text-[10px] font-black uppercase tracking-widest rounded-lg border border-[#5B5BD6]/30 bg-[#5B5BD6]/10 text-[#5B5BD6] whitespace-nowrap">
                {learnerLevel === "student" ? "Student" : "College"}
              </span>
            )}
            {/* QLoop 모델 선택 */}
            {!isCompleted && (
              <div className="relative">
                <button
                  onClick={() => setShowModelPicker(!showModelPicker)}
                  className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-lg border border-[#E5E5E3] bg-white hover:border-[#D4D4D2] transition-colors"
                >
                  <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: modelConfig[currentModel].color }} />
                  <span>{modelConfig[currentModel].label}</span>
                  <ChevronDown size={11} className="opacity-50" />
                </button>
                {showModelPicker && (
                  <div className="absolute right-0 top-full mt-1.5 w-56 bg-white rounded-xl border border-[#E5E5E3] shadow-lg z-50 overflow-hidden">
                    {(["core", "curated", "open"] as const).map((model) => {
                      const descs: Record<string, string> = {
                        core: "학습자료만 참조",
                        curated: "자료 + Knowledge Library",
                        open: "자료 + Library + 인터넷",
                      };
                      return (
                        <button
                          key={model}
                          onClick={async () => {
                            setCurrentModel(model);
                            setShowModelPicker(false);
                            try {
                              await updateModel.mutateAsync({ sessionId, qloopModel: model });
                              toast.success(`${modelConfig[model].label}로 변경되었습니다.`, { duration: 3000 });
                              refetchSession();
                            } catch { toast.error("모델 변경 실패"); }
                          }}
                          className={`w-full px-4 py-2.5 text-left hover:bg-[#F8F7F5] transition-colors border-b border-[#F0EFED] last:border-b-0 ${currentModel === model ? "bg-[#F0EFED]" : ""}`}
                        >
                          <div className="flex items-center gap-2.5">
                            <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: modelConfig[model].color }} />
                            <div>
                              <div className="text-xs font-semibold">{modelConfig[model].label}</div>
                              <div className="text-[10px] text-[#A3A3A3] mt-0.5">{descs[model]}</div>
                            </div>
                            {currentModel === model && <span className="ml-auto text-[10px] font-bold" style={{ color: "var(--pm-indigo)" }}>현재</span>}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {isMasterySession && !isPreparing && (
              <button
                onClick={() => setShowRestartConfirm(true)}
                disabled={lifecycleBusy}
                title="이 단원의 통과 기록을 지우고 처음부터 다시 학습합니다 (지난 답변 기록은 남습니다)"
                className="hidden sm:block px-3 py-1 text-xs font-semibold rounded-lg border border-[#E5E5E3] bg-white hover:bg-[#F8F7F5] transition-colors disabled:opacity-50"
              >
                처음부터 다시
              </button>
            )}
            {!isCompleted && !isPaused && (
              <button
                onClick={handlePauseLater}
                disabled={lifecycleBusy || sending}
                title="지금까지의 진행 상태를 저장하고 나중에 이어서 학습합니다"
                className="px-3 py-1 text-xs font-semibold rounded-lg border border-[#E5E5E3] bg-white hover:bg-[#F8F7F5] transition-colors disabled:opacity-50"
              >
                나중에 이어하기
              </button>
            )}
            {!isCompleted && (
              <button
                onClick={handleEndClick}
                disabled={completing}
                className="px-3 py-1 text-xs font-semibold rounded-lg border border-[#E5E5E3] bg-white hover:bg-[#F8F7F5] transition-colors disabled:opacity-50"
              >
                {completing ? "처리 중..." : "세션 종료"}
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="flex-1 flex max-w-7xl mx-auto w-full relative">
        {/* Mobile sidebar overlay */}
        {showSidebar && (
          <div
            className="md:hidden fixed inset-0 bg-black/40 z-30"
            onClick={() => setShowSidebar(false)}
          />
        )}
        {/* Sidebar */}
        <div className={`
          ${showSidebar ? "translate-x-0" : "-translate-x-full"} md:translate-x-0
          fixed md:sticky md:top-[96px]
          top-0 left-0 z-40 md:z-auto
          h-[100dvh] md:h-[calc(100vh-96px)]
          w-72 md:w-60 flex-shrink-0
          bg-white border-r border-[#E5E5E3] p-5
          overflow-y-auto
          transition-transform duration-200 ease-in-out
        `}>
          <div className="flex items-center justify-between mb-4">
            <p className="pm-label">학습 진행 상황</p>
            <button
              className="md:hidden text-[#A3A3A3] hover:text-[#0F0F0F] transition-colors"
              onClick={() => setShowSidebar(false)}
            >
              <X size={15} />
            </button>
          </div>

          <div className="space-y-2.5 mb-5">
            {[
              { label: "총 질문", value: session.totalQuestions ?? 0 },
              { label: "답변 완료", value: session.answeredQuestions ?? 0 },
              { label: "완료 토픽", value: completedTopics.length, accent: true },
            ].map(({ label, value, accent }) => (
              <div key={label} className="flex justify-between items-center">
                <span className="text-xs text-[#737373]">{label}</span>
                <span className="text-xs font-bold" style={accent ? { color: "var(--pm-indigo)" } : {}}>{value}</span>
              </div>
            ))}
          </div>

          <div className="h-px bg-[#E5E5E3] mb-5" />

          {/* Current topic */}
          <div className="mb-5">
            <p className="pm-label mb-2">현재 토픽</p>
            <div className="bg-[#F8F7F5] rounded-xl p-3 border-l-3" style={{ borderLeft: "3px solid var(--pm-indigo)" }}>
              <p className="text-xs font-semibold">{session.startTopicTitle}</p>
              <p className="text-[10px] text-[#A3A3A3] mt-1">{isCompleted ? "완료" : "학습 중"}</p>
            </div>
          </div>

          {/* Status */}
          <div className="flex items-center gap-2">
            <div className={`w-2 h-2 rounded-full ${isCompleted ? "" : "bg-amber-400"}`}
              style={isCompleted ? { backgroundColor: "var(--pm-indigo)" } : {}} />
            <span className="pm-label">{isCompleted ? "완료" : "진행 중"}</span>
          </div>

          {/* Summary */}
          {isCompleted && session.summary && (
            <>
              <div className="h-px bg-[#E5E5E3] my-4" />
              <div>
                <p className="pm-label mb-2">학습 요약</p>
                <div className="text-xs text-[#525252] leading-relaxed max-h-72 overflow-y-auto">
                  <Streamdown>{session.summary}</Streamdown>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Main chat area */}
        <div className="flex-1 flex flex-col">
          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-5 sm:py-7">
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
                <p className="text-sm font-semibold text-[#0F0F0F]">이 단원의 학습 기준을 준비하고 있어요</p>
                <p className="text-xs text-[#737373] leading-relaxed">
                  자료를 바탕으로 학습목표와 평가 기준(기초 이해·심화 추론·응용)을 만들고 점검합니다.
                  <br />
                  보통 30초~1분 걸리며, 단원마다 처음 한 번만 기다리면 됩니다.
                </p>
              </div>
            ) : !messages || messages.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full gap-4">
                <BookOpen size={32} className="text-[#D4D4D2]" />
                <p className="text-sm text-[#A3A3A3]">메시지를 불러오는 중...</p>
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
                  <div className="flex justify-start mb-5">
                    <div className="bg-white border border-[#E5E5E3] rounded-2xl px-5 py-4 flex items-center gap-3 shadow-sm">
                      <div className="flex gap-1">
                        {[0, 1, 2].map((i) => (
                          <div
                            key={i}
                            className="w-1.5 h-1.5 rounded-full animate-bounce"
                            style={{ backgroundColor: "var(--pm-indigo)", animationDelay: `${i * 0.15}s` }}
                          />
                        ))}
                      </div>
                      <span className="pm-label">Tutor 생각중...</span>
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </>
            )}
          </div>

          {/* Input area */}
          {isPreparing ? null : isPaused ? (
            <div className="bg-white border-t border-[#E5E5E3] px-4 sm:px-7 py-4 sm:py-5" style={{ paddingBottom: "calc(1rem + env(safe-area-inset-bottom))" }}>
              <div className="flex items-center gap-4">
                <div>
                  <p className="text-sm font-semibold">이번 세션은 일시중지되었습니다.</p>
                  <p className="text-xs text-[#A3A3A3]">
                    {isMasterySession ? "이어서 학습하면 통과한 칸은 건너뛰고 남은 부분부터 진행합니다." : "이어서 학습하면 마지막 질문부터 계속합니다."}
                  </p>
                </div>
                <button
                  onClick={() => navigate(backPath())}
                  className="ml-auto px-4 py-2.5 text-xs font-semibold rounded-lg border border-[#E5E5E3] bg-white hover:bg-[#F8F7F5] transition-colors"
                >
                  {(session as any).groupId ? "그룹으로" : "자료로"}
                </button>
                <button
                  onClick={handleResume}
                  disabled={lifecycleBusy}
                  className="px-5 py-2.5 text-xs font-semibold rounded-lg text-white transition-colors hover:opacity-90 disabled:opacity-50"
                  style={{ backgroundColor: "var(--pm-indigo)" }}
                >
                  {lifecycleBusy ? "여는 중..." : "이어서 학습하기"}
                </button>
              </div>
            </div>
          ) : !isCompleted ? (
            <div className="bg-white border-t border-[#E5E5E3] px-4 sm:px-7 py-4 sm:py-5" style={{ paddingBottom: "calc(1rem + env(safe-area-inset-bottom))" }}>
              {/* Mode toggle - pill segment */}
              <div className="flex items-center gap-3 mb-4">
                <div className="flex items-center bg-[#F0EFED] rounded-lg p-1 gap-0.5">
                  <button
                    className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${
                      !isUserQuestion ? "bg-white shadow-sm text-[#0F0F0F]" : "text-[#737373] hover:text-[#0F0F0F]"
                    }`}
                    onClick={() => setIsUserQuestion(false)}
                  >
                    <MessageSquare size={11} /> 답변하기
                  </button>
                  <button
                    className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${
                      isUserQuestion ? "bg-white shadow-sm" : "text-[#737373] hover:text-[#0F0F0F]"
                    }`}
                    style={isUserQuestion ? { color: "var(--pm-indigo)" } : {}}
                    onClick={() => setIsUserQuestion(true)}
                  >
                    <HelpCircle size={11} /> 역질문하기
                  </button>
                </div>
                <span className="text-xs text-[#A3A3A3]">
                  {isUserQuestion ? "AI에게 궁금한 점을 질문하세요" : "AI의 질문에 답변하세요"}
                </span>
                {voiceAvailable && (
                  <button
                    type="button"
                    onClick={handleToggleVoiceMode}
                    aria-pressed={voiceMode}
                    title={voiceMode ? "음성 모드 끄기" : "음성 모드 켜기 (질문을 읽어주고, 말로 답변할 수 있어요)"}
                    className={`ml-auto flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                      voiceMode ? "text-white border-transparent" : "bg-white text-[#737373] border-[#E5E5E3] hover:border-[#D4D4D2]"
                    }`}
                    style={voiceMode ? { backgroundColor: "var(--pm-indigo)" } : {}}
                  >
                    <Volume2 size={12} className={voice.speaking ? "animate-pulse" : ""} />
                    음성 {voiceMode ? "ON" : "OFF"}
                  </button>
                )}
              </div>

              {/* Textarea + Send */}
              <div className="flex gap-3">
                <textarea
                  ref={textareaRef}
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
                      : isUserQuestion ? "AI에게 질문을 입력하세요..." : "답변을 입력하세요... (Enter 전송, Shift+Enter 줄바꿈)"
                  }
                  className="flex-1 border border-[#E5E5E3] rounded-xl px-4 py-3 text-sm resize-none focus:outline-none transition-colors min-h-[80px] max-h-[160px] bg-[#F8F7F5]"
                  style={
                    voice.listening
                      ? { borderColor: "#EF4444", boxShadow: "0 0 0 3px rgba(239,68,68,0.12)" }
                      : isUserQuestion ? { borderColor: "var(--pm-indigo)", boxShadow: "0 0 0 3px rgba(91,91,214,0.1)" } : { borderColor: "#E5E5E3" }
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
                        voice.listening ? "bg-red-500 border-red-500 text-white animate-pulse" : "bg-white border-[#E5E5E3] text-[#525252] hover:border-[#D4D4D2]"
                      }`}
                    >
                      <Mic size={16} />
                    </button>
                  )}
                  <button
                    onClick={handleSend}
                    disabled={!input.trim() || sending}
                    className="w-11 h-11 flex items-center justify-center rounded-xl text-white transition-all disabled:opacity-30 hover:opacity-90"
                    style={{ backgroundColor: isUserQuestion ? "var(--pm-indigo)" : "#0F0F0F" }}
                  >
                    <Send size={15} />
                  </button>
                </div>
              </div>
              {voiceMode && (voice.listening || (voiceDraft && input.trim() !== "")) && (
                <p className="mt-2 text-xs flex items-center gap-1.5" style={{ color: voice.listening ? "#EF4444" : "#737373" }}>
                  {voice.listening ? (
                    <>
                      <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                      듣고 있어요. 말씀을 마치면 마이크 버튼을 눌러 멈추세요.
                    </>
                  ) : (
                    "음성으로 인식된 내용입니다. 확인하고 필요하면 수정한 뒤 전송 버튼을 눌러 주세요."
                  )}
                </p>
              )}
            </div>
          ) : (
            <div className="bg-white border-t border-[#E5E5E3] px-4 sm:px-7 py-4 sm:py-5" style={{ paddingBottom: "calc(1rem + env(safe-area-inset-bottom))" }}>
              <div className="flex items-center gap-4">
                <div className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0" style={{ backgroundColor: "var(--pm-indigo-light)" }}>
                  <CheckCircle size={18} style={{ color: "var(--pm-indigo)" }} />
                </div>
                <div>
                  <p className="text-sm font-semibold">학습 세션이 완료되었습니다.</p>
                  <p className="text-xs text-[#A3A3A3]">왼쪽 패널에서 학습 요약을 확인하세요.</p>
                </div>
                <button
                  onClick={() => navigate((session as any).groupId ? `/groups/${(session as any).groupId}` : `/documents/${session.documentId}`)}
                  className="ml-auto px-5 py-2.5 text-xs font-semibold rounded-lg text-white transition-colors hover:opacity-90"
                  style={{ backgroundColor: "var(--pm-indigo)" }}
                >
                  {(session as any).groupId ? "그룹으로 돌아가기" : "다른 토픽 학습하기"}
                </button>
              </div>
            </div>
          )}
        </div>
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
              className="bg-white text-[#0F0F0F] border border-[#E5E5E3] hover:bg-[#F8F7F5]"
            >
              그래도 종료
            </AlertDialogAction>
            <AlertDialogAction
              onClick={() => {
                setShowEndConfirm(false);
                handlePauseLater();
              }}
              className="bg-black text-white hover:bg-black/80"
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
            <AlertDialogAction onClick={handleRestart} className="bg-black text-white hover:bg-black/80">
              처음부터 다시
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ① 세션 완료 복습 리포트 모달 */}
      <Dialog open={showReport} onOpenChange={setShowReport}>
        <DialogContent className="max-w-lg w-full p-0 gap-0 overflow-hidden">
          <div className="bg-black text-white px-6 py-4 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <BarChart2 size={16} />
              <span className="font-bold text-sm uppercase tracking-widest">학습 리포트</span>
            </div>
            <button onClick={() => setShowReport(false)} className="text-white/60 hover:text-white">
              <X size={16} />
            </button>
          </div>
          {reportData ? (
            <div className="p-6 space-y-5">
              {/* 토픽 & 숙련도 */}
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-[#A3A3A3] mb-1">토픽</p>
                <p className="font-bold text-base">{reportData.topicTitle}</p>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <p className="text-xs font-bold uppercase tracking-widest text-[#A3A3A3]">이해도</p>
                  <span className="text-sm font-bold" style={{ color: reportData.masteryPct >= 70 ? "var(--pm-indigo)" : reportData.masteryPct >= 40 ? "#F59E0B" : "#EF4444" }}>
                    {reportData.masteryPct}%
                  </span>
                </div>
                <div className="w-full h-2 bg-[#F0EFED] rounded-full overflow-hidden">
                  <div
                    className="h-2 rounded-full transition-all duration-700"
                    style={{
                      width: `${reportData.masteryPct}%`,
                      backgroundColor: reportData.masteryPct >= 70 ? "var(--pm-indigo)" : reportData.masteryPct >= 40 ? "#F59E0B" : "#EF4444",
                    }}
                  />
                </div>
                <p className="text-xs text-[#A3A3A3] mt-1">{reportData.answeredCount}개 답변 / {reportData.totalAIQuestions}개 질문</p>
              </div>

              {/* 취약 개념 */}
              {reportData.weakConcepts.length > 0 && (
                <div>
                  <p className="text-xs font-bold uppercase tracking-widest text-[#A3A3A3] mb-2">복습 필요 개념</p>
                  <ul className="space-y-1.5">
                    {reportData.weakConcepts.map((c, i) => (
                      <li key={i} className="flex items-start gap-2 text-xs">
                        <span className="w-1.5 h-1.5 rounded-full bg-red-500 mt-1.5 flex-shrink-0" />
                        <span className="text-[#525252] leading-relaxed">{c}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* 잘 이해한 개념 */}
              {reportData.strongConcepts.length > 0 && (
                <div>
                  <p className="text-xs font-bold uppercase tracking-widest text-[#A3A3A3] mb-2">잘 이해한 개념</p>
                  <ul className="space-y-1.5">
                    {reportData.strongConcepts.map((c, i) => (
                      <li key={i} className="flex items-start gap-2 text-xs">
                        <span className="w-1.5 h-1.5 rounded-full mt-1.5 flex-shrink-0" style={{ backgroundColor: "var(--pm-indigo)" }} />
                        <span className="text-[#525252] leading-relaxed">{c}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* 권장 복습 */}
              {reportData.recommendedTopics.length > 0 && (
                <div className="border border-[#E5E5E3] rounded-xl p-4 bg-[#F8F7F5]">
                  <p className="text-xs font-bold uppercase tracking-widest text-[#A3A3A3] mb-1.5">복습 권장</p>
                  <p className="text-xs text-[#525252]">1일 · 3일 · 7일 후 대시보드에서 복습 알림을 확인하세요.</p>
                  <p className="text-xs font-semibold mt-1" style={{ color: "var(--pm-indigo)" }}>
                    → {reportData.recommendedTopics.join(", ")}
                  </p>
                </div>
              )}

              <button
                onClick={() => setShowReport(false)}
                className="w-full py-2.5 bg-black text-white text-xs font-bold uppercase tracking-widest hover:bg-black/80 transition-colors"
              >
                확인
              </button>
            </div>
          ) : (
            <div className="p-8 flex items-center justify-center gap-3">
              <div className="w-3 h-3 rounded-full animate-pulse" style={{ backgroundColor: "var(--pm-indigo)" }} />
              <span className="text-sm text-[#737373]">리포트 생성 중...</span>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
