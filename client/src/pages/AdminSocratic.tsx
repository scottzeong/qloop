import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { isAdminRole } from "@shared/roles";
import { useSearch } from "wouter";
import { useState } from "react";
import { toast } from "sonner";
import PageHeader from "@/components/PageHeader";
import { GradingReview, ObjectiveBrowser } from "@/components/QualityPanels";
import { Save, ChevronDown, ChevronUp } from "lucide-react";

type Tab = "question_types" | "dimensions" | "weights" | "objectives" | "grading" | "users";
const TAB_LABELS: Record<Tab, string> = {
  question_types: "질문 유형",
  dimensions: "평가 요소",
  weights: "가중치 매트릭스",
  objectives: "학습목표와 채점 기준",
  grading: "채점 점검",
  users: "사용자 관리",
};

// ── Question Type Manager ──────────────────────────────────────────────────
function QuestionTypeManager() {
  const { data: types, refetch } = trpc.socratic.getQuestionTypes.useQuery();
  const updateMutation = trpc.socratic.updateQuestionType.useMutation();
  const [editing, setEditing] = useState<number | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});

  const startEdit = (t: typeof types extends (infer U)[] | undefined ? U : never) => {
    if (!t) return;
    setEditing((t as { id: number }).id);
    setForm({
      displayName: (t as { displayName?: string | null }).displayName ?? "",
      description: (t as { description?: string | null }).description ?? "",
      purpose: (t as { purpose?: string | null }).purpose ?? "",
      promptInstruction: (t as { promptInstruction?: string | null }).promptInstruction ?? "",
    });
  };

  const save = async (id: number) => {
    try {
      await updateMutation.mutateAsync({ id, ...form });
      toast.success("저장되었습니다.");
      setEditing(null);
      refetch();
    } catch (e: unknown) { toast.error(e instanceof Error ? `저장하지 못했습니다. ${e.message}` : "저장하지 못했습니다."); }
  };

  return (
    <div>
      <p className="pm-label mb-5">질문 유형 관리 <span className="text-[var(--ink)] font-bold">{types ? `${types.length}개` : ""}</span></p>
      <div className="space-y-2.5">
        {(types ?? []).map((t) => {
          const isEditing = editing === t.id;
          return (
            <div key={t.id} className="pm-card overflow-hidden">
              <button
                className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-[var(--wash-2)] transition-colors"
                onClick={() => isEditing ? setEditing(null) : startEdit(t)}
              >
                <div className="flex items-center gap-4">
                  <span className="text-xs font-mono text-[var(--faint)] w-24 flex-shrink-0">{t.name}</span>
                  <span className="text-sm font-semibold">{t.displayName ?? t.name}</span>
                  <span className="text-xs text-[var(--subtle)] truncate max-w-xs hidden md:block">{t.description}</span>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <span className="pm-badge pm-badge-gray">Edit</span>
                  {isEditing ? <ChevronUp size={13} className="text-[var(--faint)]" /> : <ChevronDown size={13} className="text-[var(--faint)]" />}
                </div>
              </button>
              {isEditing && (
                <div className="border-t border-[var(--line)] px-5 py-4 bg-[var(--wash-2)] space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="pm-label mb-1 block">표시 이름</label>
                      <input className="pm-input text-sm" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
                    </div>
                    <div>
                      <label className="pm-label mb-1 block">목적</label>
                      <input className="pm-input text-sm" value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })} />
                    </div>
                  </div>
                  <div>
                    <label className="pm-label mb-1 block">설명</label>
                    <textarea className="pm-input text-sm resize-y" style={{ minHeight: "80px" }} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
                  </div>
                  <div>
                    <label className="pm-label mb-1 block">프롬프트 지시문</label>
                    <p className="text-xs text-[var(--faint)] mb-1">AI가 이 질문 유형을 생성할 때 사용하는 지시문입니다.</p>
                    <textarea className="pm-input text-sm resize-y" style={{ minHeight: "120px" }} value={form.promptInstruction} onChange={(e) => setForm({ ...form, promptInstruction: e.target.value })} />
                  </div>
                  <div className="flex justify-end gap-3">
                    <button className="text-xs text-[var(--subtle)] hover:text-[var(--ink)] transition-colors" onClick={() => setEditing(null)}>취소</button>
                    <button
                      className="flex items-center gap-1.5 text-xs font-semibold px-4 py-2 rounded-lg text-white transition-colors hover:opacity-90"
                      style={{ backgroundColor: "var(--pm-indigo)" }}
                      onClick={() => save(t.id)}
                    >
                      <Save size={11} /> 저장
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Evaluation Dimension Manager ──────────────────────────────────────────
function DimensionManager() {
  const { data: dims, refetch } = trpc.socratic.getEvaluationDimensions.useQuery();
  const updateMutation = trpc.socratic.updateEvaluationDimension.useMutation();
  const [editing, setEditing] = useState<number | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});

  const startEdit = (d: NonNullable<typeof dims>[0]) => {
    setEditing(d.id);
    setForm({ displayName: d.displayName ?? "", description: d.description ?? "" });
  };

  const save = async (id: number) => {
    try {
      await updateMutation.mutateAsync({ id, ...form });
      toast.success("저장되었습니다.");
      setEditing(null);
      refetch();
    } catch (e: unknown) { toast.error(e instanceof Error ? `저장하지 못했습니다. ${e.message}` : "저장하지 못했습니다."); }
  };

  return (
    <div>
      <p className="pm-label mb-5">평가 요소 관리 <span className="text-[var(--ink)] font-bold">{dims ? `${dims.length}개` : ""}</span></p>
      <div className="space-y-2.5">
        {(dims ?? []).map((d) => {
          const isEditing = editing === d.id;
          return (
            <div key={d.id} className="pm-card overflow-hidden">
              <div className="px-5 py-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-3 mb-1.5">
                      <span className="text-xs font-mono text-[var(--faint)] w-24 flex-shrink-0">{d.name}</span>
                      <span className="text-sm font-semibold">{d.displayName ?? d.name}</span>
                    </div>
                    <p className="text-xs text-[var(--subtle)] leading-relaxed">{d.description}</p>
                  </div>
                  <button
                    className="flex items-center gap-1.5 pm-badge pm-badge-gray flex-shrink-0 cursor-pointer"
                    onClick={() => isEditing ? setEditing(null) : startEdit(d)}
                  >
                    Edit {isEditing ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                  </button>
                </div>
              </div>
              {isEditing && (
                <div className="border-t border-[var(--line)] px-5 py-4 bg-[var(--wash-2)] space-y-3">
                  <div>
                    <label className="pm-label mb-1 block">표시 이름</label>
                    <input className="pm-input text-sm" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
                  </div>
                  <div>
                    <label className="pm-label mb-1 block">설명</label>
                    <textarea className="pm-input text-sm resize-y" style={{ minHeight: "100px" }} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
                  </div>
                  <div className="flex justify-end gap-3">
                    <button className="text-xs text-[var(--subtle)] hover:text-[var(--ink)] transition-colors" onClick={() => setEditing(null)}>취소</button>
                    <button
                      className="flex items-center gap-1.5 text-xs font-semibold px-4 py-2 rounded-lg text-white hover:opacity-90"
                      style={{ backgroundColor: "var(--pm-indigo)" }}
                      onClick={() => save(d.id)}
                    >
                      <Save size={11} /> 저장
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Weight Matrix Editor ──────────────────────────────────────────────────
function WeightMatrixEditor() {
  const { data: matrix, refetch } = trpc.socratic.getWeightMatrix.useQuery();
  const updateMutation = trpc.socratic.updateWeights.useMutation();
  const [localWeights, setLocalWeights] = useState<Record<string, Record<string, number>>>({});
  const [saving, setSaving] = useState<number | null>(null);

  const getWeight = (typeId: number, dimId: number) => {
    const local = localWeights[typeId]?.[dimId];
    if (local !== undefined) return local;
    return matrix?.weights.find((w) => w.questionTypeId === typeId && w.evaluationDimensionId === dimId)?.weight ?? 0;
  };

  const setWeight = (typeId: number, dimId: number, val: number) => {
    setLocalWeights((prev) => ({ ...prev, [typeId]: { ...(prev[typeId] ?? {}), [dimId]: val } }));
  };

  const saveRow = async (typeId: number) => {
    const dims = matrix?.dims ?? [];
    const weights = dims.map((d) => ({ evaluationDimensionId: d.id, weight: getWeight(typeId, d.id) }));
    const total = weights.reduce((s, w) => s + w.weight, 0);
    if (total !== 100) { toast.error(`가중치 합계가 ${total}입니다. 100이 되어야 합니다.`); return; }
    setSaving(typeId);
    try {
      await updateMutation.mutateAsync({ questionTypeId: typeId, weights });
      toast.success("저장되었습니다.");
      setLocalWeights((prev) => { const n = { ...prev }; delete n[typeId]; return n; });
      refetch();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "저장 실패");
    } finally { setSaving(null); }
  };

  if (!matrix) return <div className="pm-label text-[var(--faint)]">로딩 중...</div>;

  return (
    <div>
      <p className="pm-label mb-1.5">가중치 매트릭스</p>
      <p className="text-xs text-[var(--subtle)] mb-6">질문 유형마다 어떤 평가 요소를 더 중요하게 볼지 정합니다. 저장한 뒤의 답변부터 학습 성취 점수에 반영되며, 단계 통과 여부에는 영향을 주지 않습니다. 행의 합계는 100이어야 합니다.</p>
      <div className="pm-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[var(--line)] bg-[var(--wash-2)]">
                <th className="text-left py-3 px-4 font-semibold text-[var(--ink-soft)] w-36">질문유형</th>
                {matrix.dims.map((d) => (
                  <th key={d.id} className="text-center py-3 px-2 font-semibold text-[var(--ink-soft)] w-20">
                    {d.displayName ?? d.name}
                  </th>
                ))}
                <th className="text-center py-3 px-2 font-semibold text-[var(--ink-soft)] w-16">합계</th>
                <th className="w-16 py-3 px-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--wash)]">
              {matrix.types.map((t) => {
                const total = matrix.dims.reduce((s, d) => s + getWeight(t.id, d.id), 0);
                const isDirty = localWeights[t.id] !== undefined;
                return (
                  <tr key={t.id} className="hover:bg-[var(--wash-2)] transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[var(--ink)]">{t.displayName ?? t.name}</div>
                      <div className="text-[var(--faint)] font-mono text-micro">{t.name}</div>
                    </td>
                    {matrix.dims.map((d) => (
                      <td key={d.id} className="py-2 px-2 text-center">
                        <input
                          type="number" min={0} max={100}
                          className="w-14 text-center border border-[var(--line)] rounded-lg py-1 text-xs focus:outline-none focus:border-[var(--pm-indigo)] bg-card"
                          value={getWeight(t.id, d.id)}
                          onChange={(e) => setWeight(t.id, d.id, Number(e.target.value))}
                        />
                      </td>
                    ))}
                    <td className={`py-2 px-2 text-center font-bold ${total === 100 ? "text-[var(--success)]" : "text-[var(--navy)]"}`}>
                      {total}
                    </td>
                    <td className="py-2 px-2 text-center">
                      {isDirty && (
                        <button
                          className="text-xs px-2.5 py-1 rounded-lg font-semibold text-white disabled:opacity-50 hover:opacity-90"
                          style={{ backgroundColor: "var(--pm-indigo)" }}
                          disabled={saving === t.id}
                          onClick={() => saveRow(t.id)}
                        >
                          {saving === t.id ? "..." : "저장"}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ── User Manager ──────────────────────────────────────────────────────────
const ROLE_LABELS: Record<string, string> = {
  user: "일반 사용자",
  instructor: "교수자",
  admin: "관리자",
  superadmin: "슈퍼관리자",
};

const ROLE_BADGE: Record<string, string> = {
  superadmin: "pm-badge-red",
  admin: "pm-badge-indigo",
  instructor: "pm-badge-amber",
  user: "pm-badge-gray",
};

function UserManager() {
  const { user: me } = useAuth();
  const { data: users, refetch } = trpc.auth.listUsers.useQuery();
  const updateRole = trpc.auth.updateUserRole.useMutation({
    onSuccess: () => { toast.success("역할이 변경되었습니다"); refetch(); },
    onError: (e) => toast.error(e.message),
  });

  return (
    <div>
      <p className="pm-label mb-6">전체 사용자 목록 및 역할 관리 <span className="text-[var(--ink)]">(슈퍼관리자 전용)</span></p>
      <div className="pm-card overflow-hidden">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-[var(--line)] bg-[var(--wash-2)]">
              <th className="text-left py-3 px-5 font-semibold text-[var(--ink-soft)]">이름</th>
              <th className="text-left py-3 px-4 font-semibold text-[var(--ink-soft)]">이메일</th>
              <th className="text-left py-3 px-4 font-semibold text-[var(--ink-soft)]">현재 역할</th>
              <th className="text-left py-3 px-4 font-semibold text-[var(--ink-soft)]">역할 변경</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--wash)]">
            {users?.map((u) => (
              <tr key={u.openId} className="hover:bg-[var(--wash-2)] transition-colors">
                <td className="py-3.5 px-5 font-medium">{u.name || "—"}</td>
                <td className="py-3.5 px-4 text-[var(--subtle)]">{u.email || "—"}</td>
                <td className="py-3.5 px-4">
                  <span className={`pm-badge ${ROLE_BADGE[u.role ?? "user"] ?? "pm-badge-gray"}`}>
                    {ROLE_LABELS[u.role ?? "user"] ?? u.role}
                  </span>
                </td>
                <td className="py-3.5 px-4">
                  {u.openId === me?.openId ? (
                    <span className="text-[var(--faint)]">본인</span>
                  ) : (
                    <select
                      className="border border-[var(--line)] rounded-lg text-xs px-2.5 py-1.5 bg-card focus:outline-none focus:border-[var(--pm-indigo)] cursor-pointer"
                      value={u.role ?? "user"}
                      onChange={(e) => updateRole.mutate({ openId: u.openId, role: e.target.value as "user" | "instructor" })}
                    >
                      <option value="user">일반 사용자</option>
                      <option value="instructor">교수자</option>
                    </select>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── Main Page ──────────────────────────────────────────────────────────────
export default function AdminSocratic() {
  const { user, isAuthenticated } = useAuth();
  const tabParam = new URLSearchParams(useSearch()).get("tab");
  const activeTab: Tab =
    tabParam && tabParam in TAB_LABELS && (tabParam !== "users" || user?.role === "superadmin") ? (tabParam as Tab) : "question_types";

  const isAdminOrAbove = isAdminRole(user?.role);
  if (!isAuthenticated || !isAdminOrAbove) {
    return (
      <div className="min-h-screen bg-[var(--paper)] flex items-center justify-center">
        <p className="pm-label text-[var(--faint)]">관리자 권한이 필요합니다.</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--paper)]">
      <PageHeader />

      <div className="q-page">
        <header className="mb-8">
          <p className="q-eyebrow mb-1.5">시스템 설정</p>
          <h1 className="q-page-title">{TAB_LABELS[activeTab]}</h1>
        </header>

        {/* 세부 메뉴는 왼쪽 메뉴바에서 고른다 */}
        {activeTab === "question_types" && <QuestionTypeManager />}
        {activeTab === "dimensions" && <DimensionManager />}
        {activeTab === "weights" && <WeightMatrixEditor />}
        {activeTab === "objectives" && <ObjectiveBrowser />}
        {activeTab === "grading" && <GradingReview />}
        {activeTab === "users" && <UserManager />}
      </div>
    </div>
  );
}
