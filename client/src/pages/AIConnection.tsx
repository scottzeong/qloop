import { useState } from "react";
import { useAuth } from "@/_core/hooks/useAuth";
import { getLoginUrl } from "@/const";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { useLocation } from "wouter";
import PageHeader from "@/components/PageHeader";
import {
  Cpu,
  Plus,
  Trash2,
  Star,
  StarOff,
  CheckCircle,
  XCircle,
  Loader2,
  Eye,
  EyeOff,
  Zap,
  Shield,
  ChevronDown,
  Server,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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

const PROVIDER_INFO: Record<
  string,
  { name: string; color: string; bg: string; border: string; description: string; keyHint: string }
> = {
  openai: {
    name: "OpenAI",
    color: "text-[var(--success)]",
    bg: "bg-[var(--success-light)]",
    border: "border-[var(--success)]/25",
    description: "GPT-5.5, GPT-5.4-mini 등 OpenAI의 최신 모델을 사용합니다.",
    keyHint: "sk-... 형태의 API Key",
  },
  gemini: {
    name: "Google Gemini",
    color: "text-[var(--navy)]",
    bg: "bg-[var(--navy-light)]",
    border: "border-[var(--navy-tint)]",
    description: "Gemini 2.5 Pro, Flash 등 Google의 최신 모델을 사용합니다.",
    keyHint: "AIza... 형태의 API Key",
  },
  claude: {
    name: "Anthropic Claude",
    color: "text-[var(--warning)]",
    bg: "bg-[var(--warning-light)]",
    border: "border-[var(--warning)]/25",
    description: "Claude Opus 4.7, Sonnet 4.6 등 Anthropic의 최신 모델을 사용합니다.",
    keyHint: "sk-ant-... 형태의 API Key",
  },
};

export default function AIConnection() {
  const { user, loading: authLoading } = useAuth();
  const [, navigate] = useLocation();

  // 폼 상태
  const [selectedProvider, setSelectedProvider] = useState<"openai" | "gemini" | "claude">("openai");
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [selectedModel, setSelectedModel] = useState("");
  const [setAsDefault, setSetAsDefault] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<number | null>(null);

  // tRPC
  const { data: connections = [], refetch } = trpc.aiConnection.list.useQuery(undefined, {
    enabled: !!user,
  });
  const { data: providerModels = {} } = trpc.aiConnection.getProviderModels.useQuery(undefined, {
    enabled: !!user,
  });
  const { data: systemAi } = trpc.aiConnection.systemAiStatus.useQuery(undefined, {
    enabled: !!user,
  });

  const saveMutation = trpc.aiConnection.save.useMutation({
    onSuccess: () => {
      toast.success("AI Connection이 저장되었습니다.");
      setApiKey("");
      setSelectedModel("");
      setSetAsDefault(false);
      refetch();
    },
    onError: (err) => toast.error(err.message),
  });

  const deleteMutation = trpc.aiConnection.delete.useMutation({
    onSuccess: () => {
      toast.success("AI Connection이 삭제되었습니다.");
      setDeleteTarget(null);
      refetch();
    },
    onError: (err) => toast.error(err.message),
  });

  const setDefaultMutation = trpc.aiConnection.setDefault.useMutation({
    onSuccess: () => {
      toast.success("기본 AI Provider가 변경되었습니다.");
      refetch();
    },
    onError: (err) => toast.error(err.message),
  });

  const testMutation = trpc.aiConnection.test.useMutation({
    onSuccess: (data) => {
      if (data.success) {
        toast.success("연결 테스트 성공!");
      } else {
        toast.error(`연결 테스트 실패: ${data.errorMessage ?? "알 수 없는 오류"}`);
      }
      refetch();
    },
    onError: (err) => toast.error(err.message),
  });

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[var(--paper)] flex items-center justify-center">
        <Loader2 className="animate-spin" size={24} />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[var(--paper)] flex items-center justify-center">
        <div className="text-center">
          <p className="text-sm font-bold mb-4">로그인이 필요합니다</p>
          <a href={getLoginUrl()} className="text-xs underline">
            로그인
          </a>
        </div>
      </div>
    );
  }

  const models = (providerModels as Record<string, string[]>)[selectedProvider] ?? [];

  const handleSave = () => {
    if (!apiKey.trim()) return toast.error("API Key를 입력해주세요.");
    if (!selectedModel) return toast.error("모델을 선택해주세요.");
    saveMutation.mutate({ providerName: selectedProvider, apiKey: apiKey.trim(), selectedModel, setAsDefault });
  };

  const providerInfo = PROVIDER_INFO[selectedProvider];

  return (
    <div className="min-h-screen bg-[var(--paper)]">
      <PageHeader title="AI CONNECTION" />

      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-16">
        {/* 페이지 설명 */}
        <div className="mb-10">
          <p className="q-eyebrow mb-2">AI CONNECTION</p>
          <h1 className="q-page-title mb-3">AI Provider 연결</h1>
          <p className="text-[15px] text-[var(--ink-soft)] max-w-2xl leading-relaxed">
            개인 AI Provider API Key를 등록하면 QLoop의 모든 학습 기능에서 해당 모델이 사용됩니다.
            API Key를 등록하지 않으면 QLoop 기본 AI가 사용됩니다.
          </p>
          <div className="mt-3 flex items-center gap-2 text-xs text-[var(--subtle)]">
            <Shield size={12} />
            <span>API Key는 암호화되어 안전하게 저장됩니다.</span>
          </div>

          {/* 시스템 AI 상태 배너 */}
          {systemAi && (
            <div className={`mt-5 border rounded-xl p-4 flex items-center gap-3 ${systemAi.active ? "border-[var(--success)]/25 bg-[var(--success-light)]" : "border-[var(--line)] bg-card"}`}>
              <Server size={16} className={systemAi.active ? "text-[var(--success)]" : "text-[var(--faint)]"} />
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold">QLOOP 시스템 AI</span>
                  {systemAi.active ? (
                    <span className="flex items-center gap-1 text-xs font-bold text-[var(--success)]">
                      <CheckCircle size={10} /> 활성
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 text-xs font-bold text-[var(--danger)]">
                      <XCircle size={10} /> 미설정
                    </span>
                  )}
                </div>
                <p className="text-xs text-[var(--subtle)] mt-0.5">
                  {systemAi.active
                    ? `OpenAI · ${systemAi.model} · 운영자 키 (${systemAi.apiKeyMasked}) — 개인 Connection 미설정 시 자동 사용`
                    : "운영자 API Key가 설정되지 않았습니다. 개인 Connection을 등록해야 AI 기능을 사용할 수 있습니다."}
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-12 gap-10">
          {/* Left: 등록 폼 */}
          <div className="col-span-5">
            <div className="border border-[var(--line)] rounded-xl p-6 bg-card shadow-sm">
              <div className="text-xs font-semibold text-[var(--subtle)] tracking-wider mb-6 flex items-center gap-2">
                <Plus size={12} />
                새 AI 연결 등록
              </div>

              {/* Provider 선택 */}
              <div className="mb-5">
                <Label className="text-xs font-semibold mb-2 block">AI PROVIDER</Label>
                <div className="grid grid-cols-3 gap-2">
                  {(["openai", "gemini", "claude"] as const).map((p) => (
                    <button
                      key={p}
                      onClick={() => {
                        setSelectedProvider(p);
                        setSelectedModel("");
                      }}
                      className={`border p-2 text-xs font-semibold rounded-lg transition-all ${
                        selectedProvider === p
                          ? "border-[var(--navy)] bg-[var(--navy)] text-white"
                          : "border-[var(--line)] hover:border-[var(--line-strong)] text-[var(--ink-soft)]"
                      }`}
                    >
                      {PROVIDER_INFO[p].name.split(" ")[0]}
                    </button>
                  ))}
                </div>
                <p className={`mt-2 text-xs ${providerInfo.color}`}>{providerInfo.description}</p>
              </div>

              {/* 모델 선택 */}
              <div className="mb-5">
                <Label className="text-xs font-semibold mb-2 block">MODEL</Label>
                <Select value={selectedModel} onValueChange={setSelectedModel}>
                  <SelectTrigger className="border border-[var(--line)] rounded-lg text-xs h-9">
                    <SelectValue placeholder="모델 선택" />
                  </SelectTrigger>
                  <SelectContent>
                    {models.map((m) => (
                      <SelectItem key={m} value={m} className="text-xs">
                        {m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* API Key 입력 */}
              <div className="mb-5">
                <Label className="text-xs font-semibold mb-2 block">API KEY</Label>
                <div className="relative">
                  <Input
                    type={showKey ? "text" : "password"}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={providerInfo.keyHint}
                    className="border border-[var(--line)] rounded-lg text-xs h-9 pr-9 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey(!showKey)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--faint)] hover:text-[var(--ink)]"
                  >
                    {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
              </div>

              {/* 기본 Provider 설정 */}
              <div className="mb-6">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={setAsDefault}
                    onChange={(e) => setSetAsDefault(e.target.checked)}
                    className="w-3 h-3"
                  />
                  <span className="text-xs font-bold">기본 AI Provider로 설정</span>
                </label>
                <p className="text-xs text-[var(--subtle)] mt-1 ml-5">
                  기본 Provider가 모든 학습 기능에 우선 적용됩니다.
                </p>
              </div>

              <Button
                onClick={handleSave}
                disabled={saveMutation.isPending}
                className="w-full bg-[var(--navy)] text-white rounded-lg text-xs font-semibold h-9 hover:bg-[var(--navy-dark)]"
              >
                {saveMutation.isPending ? (
                  <Loader2 size={14} className="animate-spin mr-2" />
                ) : (
                  <Zap size={14} className="mr-2" />
                )}
                저장
              </Button>
            </div>
          </div>

          {/* Right: 등록된 Connection 목록 */}
          <div className="col-span-7">
            <div className="text-xs font-semibold mb-4 flex items-center gap-2">
              <Cpu size={12} />
              REGISTERED CONNECTIONS
            </div>

            {connections.length === 0 ? (
              <div className="border border-dashed border-[var(--line)] rounded-xl p-10 text-center bg-card">
                <Cpu size={24} className="mx-auto mb-3 text-[var(--faint)]" />
                <p className="text-xs text-[var(--faint)] font-bold">등록된 AI Connection이 없습니다</p>
                <p className="text-xs text-[var(--faint)] mt-1">
                  좌측 폼에서 API Key를 등록하면 QLoop 기본 AI 대신 사용됩니다.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {connections.map((conn) => {
                  const info = PROVIDER_INFO[conn.providerName] ?? PROVIDER_INFO.openai;
                  return (
                    <div
                      key={conn.id}
                      className={`border p-4 rounded-xl bg-card ${conn.isDefault ? "border-[var(--navy)]" : "border-[var(--line)]"}`}
                    >
                      <div className="flex items-start justify-between">
                        <div className="flex-1">
                          <div className="flex items-center gap-2 mb-1">
                            <span className={`text-xs font-bold ${info.color}`}>{info.name}</span>
                            {conn.isDefault && (
                              <span className="text-xs font-semibold bg-[var(--navy)] text-white px-2 py-0.5 rounded-md">
                                DEFAULT
                              </span>
                            )}
                            {conn.connectionStatus === "connected" && (
                              <span className="flex items-center gap-1 text-xs text-[var(--success)] font-bold">
                                <CheckCircle size={10} /> 연결됨
                              </span>
                            )}
                            {conn.connectionStatus === "failed" && (
                              <span className="flex items-center gap-1 text-xs text-[var(--navy)] font-bold">
                                <XCircle size={10} /> 오류
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[var(--subtle)] font-mono">{conn.apiKeyMasked}</p>
                          <p className="text-xs text-[var(--subtle)] mt-1">
                            모델: <span className="font-bold">{conn.selectedModel}</span>
                          </p>
                        </div>
                        <div className="flex items-center gap-1 ml-3">
                          {/* 테스트 */}
                          <button
                            onClick={() => testMutation.mutate({ connectionId: conn.id })}
                            disabled={testMutation.isPending}
                            className="text-xs font-medium border border-[var(--line)] rounded-md px-2 py-1 hover:border-[var(--line-strong)] hover:bg-[var(--wash-2)] transition-colors text-[var(--ink-soft)]"
                            title="연결 테스트"
                          >
                            {testMutation.isPending ? (
                              <Loader2 size={10} className="animate-spin" />
                            ) : (
                              "TEST"
                            )}
                          </button>
                          {/* 기본 설정 */}
                          {!conn.isDefault && (
                            <button
                              onClick={() => setDefaultMutation.mutate({ connectionId: conn.id })}
                              disabled={setDefaultMutation.isPending}
                              className="text-xs font-medium border border-[var(--line)] rounded-md px-2 py-1 hover:border-[var(--line-strong)] hover:bg-[var(--wash-2)] transition-colors text-[var(--ink-soft)]"
                              title="기본 Provider로 설정"
                            >
                              <Star size={10} />
                            </button>
                          )}
                          {/* 삭제 */}
                          <button
                            onClick={() => setDeleteTarget(conn.id)}
                            className="text-xs font-medium border border-[var(--danger)]/25 rounded-md px-2 py-1 hover:border-[var(--navy)] hover:bg-[var(--danger-light)] text-[var(--danger)] transition-colors"
                            title="삭제"
                          >
                            <Trash2 size={10} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* 안내 */}
            <div className="mt-6 border border-[var(--line)] rounded-xl p-4 bg-card">
              <p className="text-xs font-bold mb-2">AI Provider 우선순위</p>
              <ol className="text-xs text-[var(--subtle)] space-y-1 list-decimal list-inside">
                <li>기본(DEFAULT)으로 설정된 개인 AI Provider</li>
                <li>등록된 다른 AI Provider (연결 상태 정상인 것)</li>
                <li>QLoop 기본 AI (API Key 미등록 시 자동 사용)</li>
              </ol>
            </div>
          </div>
        </div>
      </main>

      {/* 삭제 확인 AlertDialog */}
      <AlertDialog open={deleteTarget !== null} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>AI Connection 삭제</AlertDialogTitle>
            <AlertDialogDescription>
              이 AI Connection을 삭제하시겠습니까? 삭제 후에는 해당 Provider를 사용할 수 없습니다.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteTarget !== null && deleteMutation.mutate({ connectionId: deleteTarget })}
              className="bg-[var(--danger)] hover:bg-[#8A2F23] text-white"
            >
              삭제
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
