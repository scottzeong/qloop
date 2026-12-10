import { useState, useRef, useCallback } from "react";
import { useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import PageHeader from "@/components/PageHeader";
import {
  BookOpen, Search, Tag, Library,
  Trash2, Upload, FileText,
  Loader2, CheckCircle2, X, ChevronDown, ChevronUp,
} from "lucide-react";
import { toast } from "sonner";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL, uploadTooLargeMessage } from "@shared/uploadLimits";

// ─── 파일 타입 뱃지 ──────────────────────────────────────────────────────────
function FileTypeBadge({ fileType }: { fileType?: string | null }) {
  if (!fileType) return null;
  const label = fileType.toUpperCase();
  const cls = "border border-[var(--line-strong)] text-[var(--subtle)]";
  return <span className={`text-[10px] font-medium tracking-wide px-1.5 py-0.5 rounded ${cls}`}>{label}</span>;
}

// ─── 태그 파싱 헬퍼 ──────────────────────────────────────────────────────────
function parseTags(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw.split(",").map((t) => t.trim()).filter(Boolean);
}

const ALLOWED_TYPES: Record<string, string> = {
  "application/pdf": "PDF",
  "application/msword": "DOC",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "DOCX",
  "application/vnd.ms-powerpoint": "PPT",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "PPTX",
};
const FILE_ACCEPT = ".pdf,.doc,.docx,.ppt,.pptx";

// ─── 메인 페이지 ─────────────────────────────────────────────────────────────
export default function KnowledgeLibrary() {
  const [, navigate] = useLocation();
  const { user } = useAuth();

  // 업로드 상태
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 검색/필터 상태
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  // 미리보기 펼침 상태 (item.id → boolean)
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());
  const toggleExpand = (id: number) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  // 내 Library 목록 조회
  const { data: myData, refetch } = trpc.library.listMyLibrary.useQuery();
  const myItems = myData?.items ?? [];

  // 업로드 뮤테이션
  const uploadMutation = trpc.library.uploadFile.useMutation({
    onSuccess: () => {
      toast.success("Knowledge Library에 등록되었습니다.");
      setPendingFile(null);
      setTitle("");
      setDescription("");
      setTags("");
      setUploadProgress(0);
      refetch();
    },
    onError: (err) => {
      toast.error(err.message || "등록에 실패했습니다.");
      setUploading(false);
      setUploadProgress(0);
    },
  });

  // 삭제 뮤테이션
  const deleteMutation = trpc.library.deleteMyLibraryItem.useMutation({
    onSuccess: () => {
      toast.success("삭제되었습니다.");
      refetch();
    },
    onError: (err) => toast.error(err.message || "삭제에 실패했습니다."),
  });

  // 파일 선택 처리
  const handleFileSelect = useCallback((file: File) => {
    if (!ALLOWED_TYPES[file.type]) {
      toast.error("PDF, DOC, DOCX, PPT, PPTX 파일만 지원합니다.");
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      toast.error(uploadTooLargeMessage(file.name, file.size, file.type), { duration: 8000 });
      return;
    }
    setPendingFile(file);
    setTitle(file.name.replace(/\.[^.]+$/, ""));
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFileSelect(file);
  }, [handleFileSelect]);

  // 업로드 실행
  const handleUpload = async () => {
    if (!pendingFile || !title.trim()) {
      toast.error("제목을 입력해주세요.");
      return;
    }
    setUploading(true);
    setUploadProgress(20);
    try {
      const reader = new FileReader();
      reader.onload = async (e) => {
        const base64 = (e.target?.result as string).split(",")[1];
        setUploadProgress(50);
        const ext = pendingFile.name.split(".").pop()?.toLowerCase() ?? "pdf";
        await uploadMutation.mutateAsync({
          fileData: base64,
          fileName: pendingFile.name,
          mimeType: pendingFile.type,
          fileSize: pendingFile.size,
          title: title.trim(),
          description: description.trim() || undefined,
          tags: tags.trim() || undefined,
          isPublic: false,
        });
        setUploadProgress(100);
        setUploading(false);
      };
      reader.readAsDataURL(pendingFile);
    } catch {
      setUploading(false);
      setUploadProgress(0);
    }
  };

  // 검색/필터 적용
  const allTags = Array.from(new Set(myItems.flatMap((item) => parseTags(item.tags as string | null))));
  const filteredItems = myItems.filter((item) => {
    const matchSearch = !searchQuery || item.title.toLowerCase().includes(searchQuery.toLowerCase());
    const matchTag = !selectedTag || parseTags(item.tags as string | null).includes(selectedTag);
    return matchSearch && matchTag;
  });

  return (
    <div className="min-h-screen bg-[var(--paper)]">
      <PageHeader
        title="KNOWLEDGE LIBRARY"

      />

      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-16">
        <header className="mb-8">
          <p className="q-eyebrow mb-2">KNOWLEDGE LIBRARY</p>
          <h1 className="q-page-title">Knowledge Library</h1>
          <p className="text-[15px] text-[var(--ink-soft)] mt-2 max-w-2xl leading-relaxed">
            Knowledge Library는 학습자가 자신의 지식으로 활용하고 싶은 공통자료로 Curated Qloop나 Open Qloop를 활용할 때 참고하게 됩니다.
          </p>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* 왼쪽: 업로드 영역 */}
          <div className="q-panel">
            <div className="q-panel-head">
              <h2 className="q-panel-title"><span className="q-tile q-tile-sm"><Upload size={14} /></span>새 자료 등록</h2>
            </div>
            <div className="q-panel-body">
            {!pendingFile ? (
              <div
                className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-colors ${
                  isDragging ? "border-[var(--navy)] bg-[var(--navy-light)]" : "border-[var(--line-strong)] bg-[var(--paper)] hover:border-[var(--navy-mid)] hover:bg-[var(--navy-light)]/60"
                }`}
                onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
              >
                <div className="w-12 h-12 bg-[var(--navy)] rounded-xl flex items-center justify-center mx-auto mb-4 shadow-[0_6px_16px_-6px_rgba(31,58,95,0.55)]">
                  <Upload size={20} className="text-white" />
                </div>
                <p className="text-[15px] font-semibold text-[var(--ink)] mb-1">파일을 드래그하거나 클릭하여 업로드</p>
                <div className="flex justify-center gap-2 flex-wrap mt-2">
                  {["PDF", "DOC", "DOCX", "PPT", "PPTX"].map((t) => (
                    <span key={t} className="text-[10px] font-semibold tracking-wider border border-[var(--line-strong)] bg-[var(--surface)] rounded px-1.5 py-[1px] text-[var(--subtle)]">{t}</span>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground mt-2">최대 {MAX_UPLOAD_LABEL}</p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={FILE_ACCEPT}
                  className="hidden"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFileSelect(f); }}
                />
              </div>
            ) : (
              <div className="space-y-4">
                {/* 파일 정보 */}
                <div className="flex items-center gap-3 p-3 bg-[var(--paper)] border border-[var(--line)] rounded-xl">
                  <span className="q-tile"><FileText size={16} /></span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{pendingFile.name}</p>
                    <p className="text-xs text-muted-foreground">{(pendingFile.size / 1024 / 1024).toFixed(2)} MB</p>
                  </div>
                  <button onClick={() => setPendingFile(null)} className="text-muted-foreground hover:text-foreground">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                {/* 메타 입력 */}
                <div className="space-y-3">
                  <div>
                    <label className="text-xs font-medium text-muted-foreground mb-1 block">제목 *</label>
                    <Input
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="자료 제목"
                      className="h-9 text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-muted-foreground mb-1 block">설명 (선택)</label>
                    <Input
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="간단한 설명"
                      className="h-9 text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-muted-foreground mb-1 block">태그 (쉼표로 구분)</label>
                    <Input
                      value={tags}
                      onChange={(e) => setTags(e.target.value)}
                      placeholder="예: 경제학, 미시경제, 수요공급"
                      className="h-9 text-sm"
                    />
                  </div>
                </div>
                {/* 진행 바 */}
                {uploading && (
                  <div className="w-full bg-[var(--wash)] rounded-full h-1.5">
                    <div
                      className="bg-[var(--navy)] h-1.5 rounded-full transition-all duration-300"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                )}
                {/* 버튼 */}
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => setPendingFile(null)} disabled={uploading}>
                    취소
                  </Button>
                  <Button
                    size="sm"
                    className="flex-1 bg-[var(--navy)] hover:bg-[var(--navy-dark)] text-white gap-2"
                    onClick={handleUpload}
                    disabled={uploading || !title.trim()}
                  >
                    {uploading ? (
                      <><Loader2 className="w-4 h-4 animate-spin" /> AI 분석 중...</>
                    ) : (
                      <><CheckCircle2 className="w-4 h-4" /> Library에 등록</>
                    )}
                  </Button>
                </div>
              </div>
            )}
            </div>
          </div>

          {/* 오른쪽: 등록된 자료 목록 */}
          <div className="q-panel">
            <div className="q-panel-head">
              <h2 className="q-panel-title">
                <span className="q-tile q-tile-sm q-tile-success"><Library size={14} /></span>
                내 지식 목록 <span className="q-count">{filteredItems.length}/{myItems.length}</span>
              </h2>
            </div>
            <div className="q-panel-body">

            {/* 검색 + 태그 필터 */}
            {myItems.length > 0 && (
              <div className="space-y-2 mb-4">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="제목으로 검색..."
                    className="pl-9 h-9 text-sm"
                  />
                </div>
                {allTags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      onClick={() => setSelectedTag(null)}
                      className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${
                        !selectedTag ? "bg-[var(--navy)] text-white border-[var(--navy)]" : "border-border text-muted-foreground hover:border-[var(--navy-mid)]/25"
                      }`}
                    >
                      전체
                    </button>
                    {allTags.map((tag) => (
                      <button
                        key={tag}
                        onClick={() => setSelectedTag(selectedTag === tag ? null : tag)}
                        className={`text-xs px-2.5 py-1 rounded-full border transition-colors flex items-center gap-1 ${
                          selectedTag === tag ? "bg-[var(--navy)] text-white border-[var(--navy)]" : "border-border text-muted-foreground hover:border-[var(--navy-mid)]/25"
                        }`}
                      >
                        <Tag className="w-2.5 h-2.5" />
                        {tag}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 목록 */}
            {myItems.length === 0 ? (
              <div className="q-empty py-10">
                <div className="q-empty-icon"><Library size={18} /></div>
                <p className="text-sm">등록된 지식이 없습니다.</p>
                <p className="text-xs mt-1">왼쪽에서 파일을 업로드하여 등록하세요.</p>
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="q-empty py-10">
                <div className="q-empty-icon"><Search size={18} /></div>
                <p className="text-sm">검색 결과가 없습니다.</p>
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1">
                {filteredItems.map((item) => {
                  const itemTags = parseTags(item.tags as string | null);
                  return (
                    <div key={item.id} className="border border-[var(--line)] rounded-xl p-4 hover:border-[var(--line-strong)] hover:bg-[var(--wash-2)] transition-colors">
                      <div className="flex items-start gap-3">
                        <span className="q-tile"><BookOpen size={16} /></span>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-[15px] text-[var(--ink)]">{item.title}</span>
                            <FileTypeBadge fileType={item.fileType} />
                          </div>
                          {(item as any).description && (
                            <p className="text-xs text-muted-foreground mt-1 line-clamp-1">{(item as any).description}</p>
                          )}
                          <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                            {itemTags.map((tag) => (
                              <Badge key={tag} variant="secondary" className="text-xs gap-1 py-0">
                                <Tag className="w-2.5 h-2.5" />
                                {tag}
                              </Badge>
                            ))}
                            <span className="text-xs text-muted-foreground">
                              {new Date(item.createdAt as unknown as string).toLocaleDateString("ko-KR")}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 flex-shrink-0">
                          {(item as any).extractedText && (
                            <button
                              onClick={() => toggleExpand(item.id)}
                              className="text-xs text-muted-foreground hover:text-foreground transition-colors flex items-center gap-0.5 px-1.5 py-1 rounded hover:bg-muted"
                              title="내용 미리보기"
                            >
                              {expandedIds.has(item.id) ? (
                                <><ChevronUp className="w-3.5 h-3.5" /><span>접기</span></>
                              ) : (
                                <><ChevronDown className="w-3.5 h-3.5" /><span>미리보기</span></>
                              )}
                            </button>
                          )}
                          <button
                            onClick={() => {
                              if (!window.confirm("Library에서 삭제하시겠습니까?")) return;
                              deleteMutation.mutate({ libraryItemId: item.id });
                            }}
                            className="text-[var(--faint)] hover:text-[var(--danger)] transition-colors p-1.5 rounded-lg hover:bg-[var(--danger-light)]"
                            title="삭제"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                      {/* 미리보기 펼침 영역 */}
                      {expandedIds.has(item.id) && (item as any).extractedText && (
                        <div className="mt-3 ml-12 p-3 bg-[var(--paper)] rounded-lg text-xs text-muted-foreground leading-relaxed border border-border/50">
                          <div className="font-semibold text-foreground mb-1.5 text-[11px]">추출 텍스트 미리보기</div>
                          {((item as any).extractedText as string).slice(0, 500)}
                          {((item as any).extractedText as string).length > 500 && (
                            <span className="text-muted-foreground/60"> ...이하 {((item as any).extractedText as string).length - 500}자 생략</span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
