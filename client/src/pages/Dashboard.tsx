import { useAuth } from "@/_core/hooks/useAuth";
import { getLoginUrl } from "@/const";
import { trpc } from "@/lib/trpc";
import { useLocation } from "wouter";
import { useRef, useState, useCallback } from "react";
import { toast } from "sonner";
import PageHeader from "@/components/PageHeader";
import StatCard from "@/components/StatCard";
import AnalysisCoverageNotice from "@/components/AnalysisCoverageNotice";
import { useAnalysisDriver } from "@/hooks/useAnalysisDriver";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL, uploadTooLargeMessage } from "@shared/uploadLimits";
import {
  FileText,
  Upload,
  Clock,
  ChevronRight,
  BookOpen,
  Trash2,
  FolderPlus,
  Folder,
  FolderOpen,
  Plus,
  X,
  FileType,
  AlignLeft,
  Bell,
  RefreshCw,
  Layers,
  CheckCircle2,
  PlayCircle,
} from "lucide-react";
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

const ALLOWED_TYPES: Record<string, string> = {
  "application/pdf": "PDF",
  "application/msword": "DOC",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "DOCX",
  "application/vnd.ms-powerpoint": "PPT",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "PPTX",
};

const FILE_ACCEPT = ".pdf,.doc,.docx,.ppt,.pptx";

/** 화면에 아무것도 그리지 않고, 해당 문서의 구조 분석을 끝까지 이어서 실행한다 */
function AnalysisDriver({ documentId, onProgress }: { documentId: number; onProgress: () => void }) {
  useAnalysisDriver(documentId, true, onProgress);
  return null;
}

function FileTypeBadge({ fileType }: { fileType?: string }) {
  const label = (fileType ?? "pdf").toUpperCase();
  return (
    <span className="text-[10px] font-semibold tracking-wider px-1.5 py-[1px] rounded border border-[var(--line-strong)] text-[var(--subtle)] bg-[var(--surface)]">
      {label}
    </span>
  );
}

export default function Dashboard() {
  const { user, loading, isAuthenticated, logout } = useAuth();
  const [, navigate] = useLocation();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const groupFileInputRef = useRef<HTMLInputElement>(null);

  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [dragging, setDragging] = useState(false);

  // 그룹 관련 상태
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupDesc, setNewGroupDesc] = useState("");
  const [expandedGroupId, setExpandedGroupId] = useState<number | null>(null);
  const [uploadingToGroupId, setUploadingToGroupId] = useState<number | null>(null);

  // 삭제 확인 팝업 상태
  const [deleteDocConfirm, setDeleteDocConfirm] = useState<{ id: number; title: string } | null>(null);
  const [deleteGroupConfirm, setDeleteGroupConfirm] = useState<{ id: number; name: string } | null>(null);
  const [deleteGroupDocConfirm, setDeleteGroupDocConfirm] = useState<{ id: number; title: string } | null>(null);

  const utils = trpc.useUtils();

  const { data: documents, refetch: refetchDocs } = trpc.document.list.useQuery(undefined, {
    enabled: isAuthenticated,
    // 분석 중인 문서가 있을 때만 3초 폴링 (단일 쿼리로 통합)
    refetchInterval: (query) => {
      const docs = (query.state.data as typeof documents) ?? [];
      const analyzing = docs.some(
        (d) => d.analysisStatus === "analyzing" || (d.analysisStatus === "pending" && (d as any).analysisStep)
      );
      return analyzing ? 3000 : false;
    },
  });
  const { data: groups, refetch: refetchGroups } = trpc.group.list.useQuery(undefined, {
    enabled: isAuthenticated,
  });
  const { data: sessions } = trpc.session.list.useQuery(undefined, {
    enabled: isAuthenticated,
  });

  // ② 망각곡선 복습 알림
  const { data: reviewReminders } = trpc.session.getReviewReminders.useQuery(undefined, {
    enabled: isAuthenticated,
    refetchInterval: 5 * 60 * 1000, // 5분마다
  });

  // 텍스트 입력 모드 상태
  const [uploadMode, setUploadMode] = useState<"file" | "text">("file");
  const [textTitle, setTextTitle] = useState("");
  const [textContent, setTextContent] = useState("");
  const [textUploading, setTextUploading] = useState(false);

  const uploadMutation = trpc.document.upload.useMutation();
  const analyzeMutation = trpc.document.analyze.useMutation();
  const uploadTextMutation = trpc.document.uploadText.useMutation();
  const analyzeTextMutation = trpc.document.analyzeText.useMutation();
  const deleteDocMutation = trpc.document.delete.useMutation();
  const createGroupMutation = trpc.group.create.useMutation();
  const deleteGroupMutation = trpc.group.delete.useMutation();
  const analyzeGroupMutation = trpc.group.analyze.useMutation();

  const handleFile = useCallback(
    async (file: File, groupId?: number) => {
      if (!ALLOWED_TYPES[file.type]) {
        toast.error("PDF, DOC, DOCX, PPT, PPTX 파일만 업로드할 수 있습니다.");
        return;
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        toast.error(uploadTooLargeMessage(file.name, file.size, file.type), { duration: 8000 });
        return;
      }

      if (groupId) {
        setUploadingToGroupId(groupId);
      } else {
        setUploading(true);
        setUploadProgress(10);
      }

      try {
        const reader = new FileReader();
        const base64 = await new Promise<string>((resolve, reject) => {
          reader.onload = () => {
            const result = reader.result as string;
            resolve(result.split(",")[1]);
          };
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });

        if (!groupId) setUploadProgress(40);

        const { documentId } = await uploadMutation.mutateAsync({
          fileName: file.name,
          fileData: base64,
          fileSize: file.size,
          mimeType: file.type,
          groupId,
        });

        if (!groupId) {
          setUploadProgress(60);
          await analyzeMutation.mutateAsync({ documentId });
          setUploadProgress(100);
          await refetchDocs();
          // 문서 페이지로 이동 (analysisStatus "analyzing" 상태로 진입 → 폴링으로 완료 감지)
          navigate(`/documents/${documentId}`);
        } else {
          toast.success("파일이 그룹에 추가되었습니다.");
          await refetchGroups();
          utils.group.get.invalidate({ groupId });
        }
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : "업로드 실패";
        toast.error(msg);
      } finally {
        setUploading(false);
        setUploadProgress(0);
        setUploadingToGroupId(null);
      }
    },
    [uploadMutation, analyzeMutation, refetchDocs, refetchGroups, navigate, utils]
  );

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      const file = e.dataTransfer.files[0];
      if (file) handleFile(file);
    },
    [handleFile]
  );

  const handleTextSubmit = useCallback(async () => {
    if (!textTitle.trim()) { toast.error("제목을 입력해주세요."); return; }
    if (textContent.trim().length < 10) { toast.error("내용을 10자 이상 입력해주세요."); return; }
    setTextUploading(true);
    try {
      const { documentId } = await uploadTextMutation.mutateAsync({
        title: textTitle.trim(),
        text: textContent.trim(),
      });
      // 분석 요청 전송 (서버에서 백그라운드 처리 후 즉시 반환)
      await analyzeTextMutation.mutateAsync({ documentId, text: textContent.trim() });
      setTextTitle("");
      setTextContent("");
      await refetchDocs();
      // 문서 페이지로 이동 (analysisStatus "analyzing" 상태로 진입 → 폴링으로 완료 감지)
      navigate(`/documents/${documentId}`);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "분석 실패");
    } finally {
      setTextUploading(false);
    }
  }, [textTitle, textContent, uploadTextMutation, analyzeTextMutation, refetchDocs, navigate]);

  // 삭제 실행 함수들
  const confirmDeleteDoc = async (docId: number) => {
    try {
      await deleteDocMutation.mutateAsync({ documentId: docId });
      toast.success("학습자료와 관련 학습이력이 삭제되었습니다.");
      await refetchDocs();
      await refetchGroups();
    } catch {
      toast.error("삭제 실패");
    } finally {
      setDeleteDocConfirm(null);
    }
  };

  const confirmDeleteGroup = async (groupId: number) => {
    try {
      await deleteGroupMutation.mutateAsync({ groupId });
      toast.success("학습그룹과 관련 학습이력이 삭제되었습니다.");
      await refetchGroups();
      if (expandedGroupId === groupId) setExpandedGroupId(null);
    } catch {
      toast.error("삭제 실패");
    } finally {
      setDeleteGroupConfirm(null);
    }
  };

  const confirmDeleteGroupDoc = async (docId: number) => {
    try {
      await deleteDocMutation.mutateAsync({ documentId: docId });
      toast.success("자료와 관련 학습이력이 삭제되었습니다.");
      await refetchDocs();
      await refetchGroups();
    } catch {
      toast.error("삭제 실패");
    } finally {
      setDeleteGroupDocConfirm(null);
    }
  };

  const handleCreateGroup = async () => {
    if (!newGroupName.trim()) return;
    try {
      await createGroupMutation.mutateAsync({
        name: newGroupName.trim(),
        description: newGroupDesc.trim() || undefined,
      });
      toast.success("그룹이 생성되었습니다.");
      setNewGroupName("");
      setNewGroupDesc("");
      setShowCreateGroup(false);
      await refetchGroups();
    } catch {
      toast.error("그룹 생성 실패");
    }
  };

  const handleAnalyzeGroup = async (groupId: number, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      toast.info("그룹 통합 분석 중...", { duration: 5000 });
      await analyzeGroupMutation.mutateAsync({ groupId });
      toast.success("그룹 분석 완료!");
      await refetchGroups();
      navigate(`/groups/${groupId}`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "분석 실패");
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--paper)] flex items-center justify-center">
        <div className="flex items-center gap-2">
          <div className="w-4 h-4 rounded-full bg-[var(--navy)] animate-pulse" />
          <span className="text-sm text-[var(--subtle)] font-medium">로딩 중</span>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-[var(--paper)] flex flex-col items-center justify-center gap-4">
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

  const recentSessions = sessions?.slice(0, 3) ?? [];

  return (
    <div className="min-h-screen bg-[var(--paper)] flex flex-col">
      {/* 삭제 확인 팝업 - 학습자료 */}
      <AlertDialog open={!!deleteDocConfirm} onOpenChange={(open) => !open && setDeleteDocConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>학습자료 삭제</AlertDialogTitle>
            <AlertDialogDescription>
              <strong>"{deleteDocConfirm?.title}"</strong>을(를) 삭제하시겠습니까?<br />
              <span className="text-[var(--danger)] font-medium">관련 학습이력도 모두 함께 삭제됩니다.</span>
              <br />이 작업은 되돌릴 수 없습니다.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteDocConfirm && confirmDeleteDoc(deleteDocConfirm.id)}
              className="bg-[var(--danger)] hover:bg-[#8A2F23] text-white"
            >
              삭제
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 삭제 확인 팝업 - 학습그룹 */}
      <AlertDialog open={!!deleteGroupConfirm} onOpenChange={(open) => !open && setDeleteGroupConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>학습그룹 삭제</AlertDialogTitle>
            <AlertDialogDescription>
              <strong>"{deleteGroupConfirm?.name}"</strong> 그룹을 삭제하시겠습니까?<br />
              <span className="text-[var(--danger)] font-medium">그룹의 모든 학습이력도 함께 삭제됩니다.</span>
              <br />이 작업은 되돌릴 수 없습니다.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteGroupConfirm && confirmDeleteGroup(deleteGroupConfirm.id)}
              className="bg-[var(--danger)] hover:bg-[#8A2F23] text-white"
            >
              삭제
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 삭제 확인 팝업 - 그룹 내 자료 */}
      <AlertDialog open={!!deleteGroupDocConfirm} onOpenChange={(open) => !open && setDeleteGroupDocConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>자료 삭제</AlertDialogTitle>
            <AlertDialogDescription>
              <strong>"{deleteGroupDocConfirm?.title}"</strong>을(를) 삭제하시겠습니까?<br />
              <span className="text-[var(--danger)] font-medium">관련 학습이력도 모두 함께 삭제됩니다.</span>
              <br />그룹 구조 분석도 초기화됩니다.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteGroupDocConfirm && confirmDeleteGroupDoc(deleteGroupDocConfirm.id)}
              className="bg-[var(--danger)] hover:bg-[#8A2F23] text-white"
            >
              삭제
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <PageHeader />

      <main className="flex-1 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-16 w-full">
        {/* 머리말 + 지표 */}
        <section className="mb-8">
          <p className="q-eyebrow mb-1.5">
            {new Date().toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric", weekday: "long" })}
          </p>
          <h1 className="q-page-title text-[2rem] mb-6">학습 현황</h1>
          <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <StatCard icon={<FileText size={17} />} value={documents?.length ?? 0} label="문서" />
            <StatCard icon={<Layers size={17} />} value={groups?.length ?? 0} label="그룹" tone="neutral" />
            <StatCard icon={<CheckCircle2 size={17} />} value={sessions?.filter((s) => s.status === "completed").length ?? 0} label="완료 세션" tone="success" />
            <StatCard icon={<PlayCircle size={17} />} value={sessions?.filter((s) => s.status === "active" || s.status === "paused").length ?? 0} label="진행 중" tone="warning" />
          </dl>
        </section>

        {/* ② 망각곡선 복습 알림 */}
        {reviewReminders && reviewReminders.length > 0 && (
          <section className="mb-8 q-panel flex flex-col sm:flex-row sm:items-center gap-3 px-5 py-4 border-l-4 border-l-[var(--warning)]">
            <div className="flex items-center gap-3 flex-shrink-0">
              <span className="q-tile q-tile-warning">
                <Bell size={16} />
              </span>
              <div>
                <p className="text-sm font-semibold text-[var(--ink)]">복습 알림 — 망각이 시작됩니다!</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 sm:ml-auto">
              {reviewReminders.map((r) => (
                <button
                  key={r.sessionId}
                  onClick={() => navigate(`/sessions/${r.sessionId}`)}
                  className="text-xs bg-[var(--warning-light)] text-[var(--ink-soft)] border border-[var(--warning)]/20 px-3 py-1.5 rounded-full hover:border-[var(--warning)] hover:text-[var(--ink)] transition-colors"
                >
                  <span className="text-[var(--warning)] font-semibold">{r.daysAgo}일 전</span> · {r.topicTitle}
                </button>
              ))}
            </div>
          </section>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8">
          {/* Left: Upload + Groups + Docs */}
          <div className="lg:col-span-8 space-y-6">
            {/* Upload area */}
            <section className="q-panel">
              <div className="q-panel-head flex-wrap">
                <h2 className="q-panel-title">
                  <span className="q-tile q-tile-sm"><Upload size={14} /></span>
                  학습자료 등록
                </h2>
                {/* 모드 탭 */}
                <div className="q-segment">
                  <button data-active={uploadMode === "file"} onClick={() => setUploadMode("file")}>
                    <Upload size={12} /> 파일 업로드
                  </button>
                  <button data-active={uploadMode === "text"} onClick={() => setUploadMode("text")}>
                    <AlignLeft size={12} /> 텍스트 입력
                  </button>
                </div>
              </div>
              <div className="q-panel-body">

              {uploadMode === "file" ? (
                <>
                  <div
                    className={`border-2 border-dashed rounded-xl transition-all cursor-pointer px-6 sm:px-10 py-10 text-center ${
                      dragging ? "border-[var(--navy)] bg-[var(--navy-light)]" : "border-[var(--line-strong)] bg-[var(--paper)] hover:border-[var(--navy-mid)] hover:bg-[var(--navy-light)]/60"
                    }`}
                    onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={onDrop}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {uploading ? (
                      <div className="space-y-3 max-w-xs mx-auto">
                        <div className="w-full bg-[var(--wash)] h-1.5 rounded-full">
                          <div
                            className="h-1.5 bg-[var(--navy)] rounded-full transition-all duration-300"
                            style={{ width: `${uploadProgress}%` }}
                          />
                        </div>
                        <p className="text-xs text-[var(--subtle)]">업로드 및 분석 중... {uploadProgress}%</p>
                      </div>
                    ) : (
                      <>
                        <div className="w-12 h-12 bg-[var(--navy)] rounded-xl flex items-center justify-center mx-auto mb-4 shadow-[0_6px_16px_-6px_rgba(31,58,95,0.55)]">
                          <Upload size={20} className="text-white" />
                        </div>
                        <p className="text-[15px] font-semibold text-[var(--ink)] mb-1">파일을 드래그하거나 클릭하여 업로드</p>
                        <p className="text-xs text-[var(--subtle)]">PDF / DOC / DOCX / PPT / PPTX · 최대 {MAX_UPLOAD_LABEL}</p>
                      </>
                    )}
                  </div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={FILE_ACCEPT}
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleFile(file);
                      e.target.value = "";
                    }}
                  />
                </>
              ) : (
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--ink-soft)] mb-1.5">제목 <span className="text-[var(--danger)]">*</span></label>
                    <input
                      type="text"
                      placeholder="학습자료 제목을 입력하세요"
                      value={textTitle}
                      onChange={(e) => setTextTitle(e.target.value)}
                      className="w-full border border-[var(--line)] rounded-lg px-3 py-2.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--navy)] focus:ring-2 focus:ring-[var(--navy)]/10 transition-all"
                      disabled={textUploading}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--ink-soft)] mb-1.5">본문 <span className="text-[var(--danger)]">*</span></label>
                    <textarea
                      placeholder="학습할 내용을 여기에 붙여넣으세요."
                      value={textContent}
                      onChange={(e) => setTextContent(e.target.value)}
                      rows={8}
                      className="w-full border border-[var(--line)] rounded-lg px-3 py-2.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--navy)] focus:ring-2 focus:ring-[var(--navy)]/10 transition-all resize-y"
                      disabled={textUploading}
                    />
                    <p className="text-xs text-[var(--faint)] mt-1">{textContent.length.toLocaleString()}자</p>
                  </div>
                  <button
                    onClick={handleTextSubmit}
                    disabled={textUploading || !textTitle.trim() || textContent.trim().length < 10}
                    className="bg-[var(--navy)] text-white px-5 py-2.5 rounded-lg text-xs font-semibold hover:bg-[var(--navy-dark)] transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2"
                  >
                    {textUploading ? (
                      <><span className="inline-block w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />분석 중...</>
                    ) : (
                      <>분석 시작</>
                    )}
                  </button>
                </div>
              )}
              </div>
            </section>

            {/* Groups section */}
            <section className="q-panel">
              <div className="q-panel-head">
                <h2 className="q-panel-title">
                  <span className="q-tile q-tile-sm q-tile-neutral"><Layers size={14} /></span>
                  학습그룹
                  {groups && groups.length > 0 && <span className="q-count">{groups.length}</span>}
                </h2>
                <button
                  onClick={() => setShowCreateGroup(!showCreateGroup)}
                  className="flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[var(--line-strong)] text-[12.5px] font-semibold text-[var(--ink-soft)] hover:text-[var(--navy)] hover:border-[var(--navy-mid)] hover:bg-[var(--navy-light)] transition-colors"
                >
                  <FolderPlus size={14} /> 그룹 만들기
                </button>
              </div>

              {showCreateGroup && (
                <div className="bg-[var(--wash-2)] border-b border-[var(--line)] px-5 py-4 space-y-3">
                  <input
                    type="text"
                    placeholder="그룹 이름"
                    value={newGroupName}
                    onChange={(e) => setNewGroupName(e.target.value)}
                    className="pm-input"
                    onKeyDown={(e) => e.key === "Enter" && handleCreateGroup()}
                  />
                  <input
                    type="text"
                    placeholder="설명 (선택사항)"
                    value={newGroupDesc}
                    onChange={(e) => setNewGroupDesc(e.target.value)}
                    className="pm-input"
                  />
                  <div className="flex gap-2">
                    <button
                      onClick={handleCreateGroup}
                      className="bg-[var(--navy)] text-white px-4 py-2 rounded-lg text-xs font-semibold hover:bg-[var(--navy-dark)] transition-colors"
                    >
                      생성
                    </button>
                    <button
                      onClick={() => setShowCreateGroup(false)}
                      className="border border-[var(--line-strong)] bg-[var(--surface)] px-4 py-2 rounded-lg text-xs font-semibold text-[var(--subtle)] hover:border-[var(--faint)] transition-colors"
                    >
                      취소
                    </button>
                  </div>
                </div>
              )}

              {!groups || groups.length === 0 ? (
                <div className="q-empty">
                  <div className="q-empty-icon"><Folder size={18} /></div>
                  <p>그룹이 없습니다. 여러 파일을 묶어 함께 학습하세요.</p>
                </div>
              ) : (
                <div className="divide-y divide-[var(--line)]">
                  {groups.map((group, i) => (
                    <GroupRow
                      key={group.id}
                      group={group}
                      isLast={i === groups.length - 1}
                      isExpanded={expandedGroupId === group.id}
                      onToggle={() => setExpandedGroupId(expandedGroupId === group.id ? null : group.id)}
                      onDelete={(e) => { e.stopPropagation(); setDeleteGroupConfirm({ id: group.id, name: group.name }); }}
                      onAnalyze={(e) => handleAnalyzeGroup(group.id, e)}
                      onAddFile={(e) => {
                        e.stopPropagation();
                        groupFileInputRef.current?.setAttribute("data-group-id", String(group.id));
                        groupFileInputRef.current?.click();
                      }}
                      onDeleteDoc={(docId, docTitle) => setDeleteGroupDocConfirm({ id: docId, title: docTitle })}
                      isAnalyzing={analyzeGroupMutation.isPending}
                      navigate={navigate}
                    />
                  ))}
                </div>
              )}
              {/* Hidden file input for group uploads */}
              <input
                ref={groupFileInputRef}
                type="file"
                accept={FILE_ACCEPT}
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  const groupId = Number(groupFileInputRef.current?.getAttribute("data-group-id"));
                  if (file && groupId) handleFile(file, groupId);
                  e.target.value = "";
                }}
              />
            </section>

            {/* Standalone docs section */}
            <section className="q-panel">
              <div className="q-panel-head">
                <h2 className="q-panel-title">
                  <span className="q-tile q-tile-sm"><FileText size={14} /></span>
                  학습자료
                  <span className="q-count">{documents?.filter((d) => !d.groupId).length ?? 0}</span>
                </h2>
              </div>
              {!documents || documents.filter((d) => !d.groupId).length === 0 ? (
                <div className="q-empty">
                  <div className="q-empty-icon"><FileText size={18} /></div>
                  <p>업로드된 학습자료가 없습니다.</p>
                </div>
              ) : (
                <div>
                  {documents
                    .filter((d) => !d.groupId)
                    .map((doc) => (
                      <div
                        key={doc.id}
                        className="group q-row q-row-link justify-between"
                        onClick={() => navigate(`/documents/${doc.id}`)}
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <span
                            className={`q-tile ${
                              doc.analysisStatus === "done" ? "" : doc.analysisStatus === "analyzing" ? "q-tile-warning animate-pulse" : doc.analysisStatus === "error" ? "q-tile-danger" : "q-tile-neutral"
                            }`}
                          >
                            <FileText size={16} />
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                              <p className="text-[15px] font-semibold text-[var(--ink)] group-hover:text-[var(--navy)] transition-colors truncate">{doc.title}</p>
                              <FileTypeBadge fileType={doc.fileType} />
                              {/* 목록 화면에 있어도 분석이 계속 진행되도록 단계 실행 */}
                              {doc.analysisStatus === "analyzing" && (
                                <AnalysisDriver documentId={doc.id} onProgress={refetchDocs} />
                              )}
                              {doc.analysisStatus === "done" && (
                                <AnalysisCoverageNotice structure={(doc as any).structure} compact />
                              )}
                            </div>
                            <p className="text-xs text-[var(--subtle)]">
                              {doc.analysisStatus === "done"
                                ? "분석 완료"
                                : doc.analysisStatus === "analyzing"
                                ? (() => {
                                    const step = (doc as any).analysisStep;
                                    if (step === "extracting") return "텍스트 추출 중...";
                                    if (step === "structuring") return "AI 구조 분석 중...";
                                    return "분석 중...";
                                  })()
                                : doc.analysisStatus === "error"
                                ? "분석 실패"
                                : "분석 대기 중"} · {new Date(doc.createdAt).toLocaleDateString("ko-KR")}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 flex-shrink-0">
                          <button
                            onClick={(e) => { e.stopPropagation(); setDeleteDocConfirm({ id: doc.id, title: doc.title }); }}
                            className="p-2 rounded-lg transition-colors text-[var(--faint)] opacity-60 group-hover:opacity-100 hover:text-[var(--danger)] hover:bg-[var(--danger-light)]"
                            title="삭제"
                          >
                            <Trash2 size={14} />
                          </button>
                          <ChevronRight size={16} className="text-[var(--faint)] group-hover:text-[var(--navy)] group-hover:translate-x-0.5 transition-all" />
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </section>
          </div>

          {/* Right: Recent Sessions */}
          <aside className="lg:col-span-4">
            <div className="lg:sticky lg:top-24 q-panel">
              <div className="q-panel-head">
                <h2 className="q-panel-title">
                  <span className="q-tile q-tile-sm q-tile-success"><Clock size={14} /></span>
                  최근 학습 세션
                </h2>
                <button
                  onClick={() => navigate("/history")}
                  className="flex items-center gap-0.5 text-[12.5px] font-medium text-[var(--subtle)] hover:text-[var(--navy)] transition-colors"
                >
                  전체 보기 <ChevronRight size={14} />
                </button>
              </div>
              {recentSessions.length === 0 ? (
                <div className="q-empty">
                  <div className="q-empty-icon"><BookOpen size={18} /></div>
                  <p>학습 기록이 없습니다.</p>
                </div>
              ) : (
                <ol className="divide-y divide-[var(--line)]">
                  {recentSessions.map((s) => {
                    const st = s.status === "completed" ? { label: "완료", cls: "text-[var(--success)] bg-[var(--success-light)]" } : s.status === "paused" ? { label: "일시중지", cls: "text-[var(--subtle)] bg-[var(--wash)]" } : { label: "진행 중", cls: "text-[var(--navy)] bg-[var(--navy-light)]" };
                    return (
                      <li key={s.id}>
                        <button
                          className="w-full text-left px-5 py-3.5 hover:bg-[var(--wash-2)] transition-colors group"
                          onClick={() => navigate(`/sessions/${s.id}`)}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <p className="text-sm font-medium text-[var(--ink)] leading-snug group-hover:text-[var(--navy)] transition-colors">{s.startTopicTitle || "학습 세션"}</p>
                            <span className={`flex-shrink-0 text-[11px] font-medium px-2 py-0.5 rounded-full ${st.cls}`}>{st.label}</span>
                          </div>
                          <p className="flex items-center gap-1 text-xs text-[var(--faint)] mt-1">
                            <Clock size={11} />
                            {new Date(s.createdAt).toLocaleDateString("ko-KR", { month: "long", day: "numeric" })}
                            {(s as any).totalQuestions ? <span>· 질문 {(s as any).totalQuestions}개</span> : null}
                          </p>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}

// ─── GroupRow 컴포넌트 ────────────────────────────────────────────────────────

interface GroupDoc {
  id: number;
  title: string;
  fileType?: string | null;
  analysisStatus: string;
  createdAt: Date | string;
}

interface GroupData {
  id: number;
  name: string;
  description?: string | null;
  analysisStatus: string;
  createdAt: Date | string;
}

function GroupRow({
  group,
  isLast,
  isExpanded,
  onToggle,
  onDelete,
  onAnalyze,
  onAddFile,
  onDeleteDoc,
  isAnalyzing,
  navigate,
}: {
  group: GroupData;
  isLast: boolean;
  isExpanded: boolean;
  onToggle: () => void;
  onDelete: (e: React.MouseEvent) => void;
  onAnalyze: (e: React.MouseEvent) => void;
  onAddFile: (e: React.MouseEvent) => void;
  onDeleteDoc: (docId: number, docTitle: string) => void;
  isAnalyzing: boolean;
  navigate: (path: string) => void;
}) {
  const { data: groupDetail } = trpc.group.get.useQuery(
    { groupId: group.id },
    { enabled: isExpanded }
  );

  return (
    <div>
      {/* Group header row */}
      <div
        className="flex items-center justify-between gap-3 px-5 py-3.5 cursor-pointer hover:bg-[var(--wash-2)] transition-colors"
        onClick={onToggle}
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <span className={`q-tile ${isExpanded ? "" : "q-tile-neutral"}`}>
            {isExpanded ? <FolderOpen size={16} /> : <Folder size={16} />}
          </span>
          <div className="min-w-0">
            <p className="text-[15px] font-semibold text-[var(--ink)] truncate">{group.name}</p>
            {group.description && (
              <p className="text-xs text-[var(--subtle)] mt-0.5 truncate">{group.description}</p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <span
            className={`hidden sm:inline text-xs font-semibold px-2 py-0.5 rounded-full ${
              group.analysisStatus === "done"
                ? "bg-[var(--success-light)] text-[var(--success)]"
                : group.analysisStatus === "analyzing"
                ? "bg-[var(--warning-light)] text-[var(--warning)]"
                : "bg-[var(--wash)] text-[var(--subtle)]"
            }`}
          >
            {group.analysisStatus === "done" ? "분석 완료" : group.analysisStatus === "analyzing" ? "분석 중" : "미분석"}
          </span>
          {group.analysisStatus === "done" && (
            <button
              onClick={(e) => { e.stopPropagation(); navigate(`/groups/${group.id}`); }}
              className="text-xs font-semibold h-8 px-3.5 bg-[var(--navy)] text-white rounded-lg hover:bg-[var(--navy-dark)] transition-colors"
            >
              열기
            </button>
          )}
          <button
            onClick={onAnalyze}
            disabled={isAnalyzing}
            className="text-xs font-semibold h-8 px-3 border border-[var(--line-strong)] rounded-lg text-[var(--ink-soft)] hover:border-[var(--navy-mid)] hover:text-[var(--navy)] transition-colors disabled:opacity-40"
            title="그룹 전체 분석"
          >
            분석
          </button>
          <button
            onClick={onDelete}
            className="p-2 rounded-lg transition-colors text-[var(--faint)] hover:text-[var(--danger)] hover:bg-[var(--danger-light)]"
            title="그룹 삭제"
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>

      {/* Expanded: document list + add file */}
      {isExpanded && (
        <div className="border-t border-[var(--line)] bg-[var(--wash-2)]">
          {groupDetail?.documents && groupDetail.documents.length > 0 ? (
            <div>
              {groupDetail.documents.map((doc: GroupDoc) => (
                <div
                  key={doc.id}
                  className="flex items-center justify-between pl-[4.25rem] pr-5 py-3 border-b border-[var(--line)] last:border-b-0"
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                        doc.analysisStatus === "done" ? "bg-[var(--navy)]" : doc.analysisStatus === "analyzing" ? "bg-[var(--warning)]" : "bg-[var(--line-strong)]"
                      }`}
                    />
                    <span className="text-sm font-medium text-[var(--ink)]">{doc.title}</span>
                    <FileTypeBadge fileType={doc.fileType ?? undefined} />
                  </div>
                  <button
                    onClick={(e) => { e.stopPropagation(); onDeleteDoc(doc.id, doc.title); }}
                    className="p-1 transition-colors text-[var(--line-strong)] hover:text-[var(--danger)]"
                    title="삭제"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="pl-[4.25rem] pr-5 py-4 text-xs text-[var(--faint)]">파일이 없습니다.</div>
          )}
          <div className="pl-[4.25rem] pr-5 py-3 border-t border-[var(--line)]">
            <button
              onClick={onAddFile}
              className="flex items-center gap-1.5 text-xs font-semibold text-[var(--subtle)] hover:text-[var(--navy)] transition-colors"
            >
              <Plus size={12} /> 파일 추가 (PDF / DOC / DOCX / PPT / PPTX)
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
