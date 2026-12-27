import type { ReactNode } from "react";
import { FileText, Folder, Trash2 } from "lucide-react";
import { useLocation } from "wouter";
import { useAnalysisDriver } from "@/hooks/useAnalysisDriver";
import AnalysisCoverageNotice from "./AnalysisCoverageNotice";

export type MaterialRow = {
  type: "document" | "group";
  id: number;
  title: string;
  meta: string;
  totalUnits: number;
  startedUnits: number;
  masteredUnits: number;
  lastStudied: Date | null;
  analysisStatus: string;
  analysisStep?: string | null;
  structure?: unknown;
  structureLocked: boolean;
};

type DocLike = { id: number; title: string; groupId?: number | null; fileType?: string | null; analysisStatus: string; createdAt: Date | string };
type GroupLike = { id: number; name: string; analysisStatus: string; createdAt: Date | string };
type SessionLike = { documentId: number; groupId?: number | null; updatedAt: Date | string };
type Progress = { ownerType: string; ownerId: number; totalUnits: number; startedUnits: number; masteredUnits: number };

const day = (d: Date | string) => new Date(d).toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric" });

/** 자료와 그룹을 표의 행으로 바꾼다. 최근에 학습한 자료가 먼저, 학습 전 자료는 등록 순서대로 뒤에 온다 */
export function toMaterialRows(docs: DocLike[] = [], groups: GroupLike[] = [], sessions: SessionLike[] = [], owners: Progress[] = []): MaterialRow[] {
  const last = (match: (s: SessionLike) => boolean) => {
    const t = Math.max(0, ...sessions.filter(match).map((s) => new Date(s.updatedAt).getTime()));
    return t > 0 ? new Date(t) : null;
  };
  const progress = (type: string, id: number) =>
    owners.find((o) => o.ownerType === type && o.ownerId === id) ?? { totalUnits: 0, startedUnits: 0, masteredUnits: 0 };
  const rows: Array<MaterialRow & { created: number }> = [
    ...docs
      .filter((d) => !d.groupId)
      .map((d) => {
        const { totalUnits, startedUnits, masteredUnits } = progress("document", d.id);
        const extra = d as DocLike & { analysisStep?: string | null; structure?: unknown; structureLocked?: number };
        return {
          type: "document" as const,
          id: d.id,
          title: d.title,
          meta: `${(d.fileType ?? "pdf") === "text" ? "텍스트" : (d.fileType ?? "pdf").toUpperCase()} · ${day(d.createdAt)} 등록`,
          totalUnits, startedUnits, masteredUnits,
          lastStudied: last((s) => !s.groupId && s.documentId === d.id),
          analysisStatus: d.analysisStatus,
          analysisStep: extra.analysisStep,
          structure: extra.structure,
          structureLocked: extra.structureLocked === 1,
          created: new Date(d.createdAt).getTime(),
        };
      }),
    ...groups.map((g) => {
      const { totalUnits, startedUnits, masteredUnits } = progress("group", g.id);
      const count = docs.filter((d) => d.groupId === g.id).length;
      return {
        type: "group" as const,
        id: g.id,
        title: g.name,
        meta: `그룹 · 문서 ${count}개`,
        totalUnits, startedUnits, masteredUnits,
        lastStudied: last((s) => s.groupId === g.id),
        analysisStatus: g.analysisStatus,
        structureLocked: (g as GroupLike & { structureLocked?: number }).structureLocked === 1,
        created: new Date(g.createdAt).getTime(),
      };
    }),
  ];
  return rows.sort((a, b) => (b.lastStudied?.getTime() ?? 0) - (a.lastStudied?.getTime() ?? 0) || b.created - a.created);
}

export function isInProgress(row: MaterialRow): boolean {
  return row.lastStudied !== null && !(row.totalUnits > 0 && row.masteredUnits === row.totalUnits);
}

function statusOf(row: MaterialRow): { label: string; cls: string } {
  const neutral = "bg-[var(--wash)] text-[var(--ink-soft)]";
  if (row.analysisStatus === "analyzing") return { label: row.analysisStep === "extracting" ? "텍스트 추출 중" : "구조 분석 중", cls: neutral };
  if (row.analysisStatus === "error") return { label: "분석 실패", cls: "bg-[var(--danger-light)] text-[var(--danger)]" };
  if (row.analysisStatus !== "done") return { label: "분석 전", cls: neutral };
  if (!row.structureLocked) return { label: "구조 선택 필요", cls: "bg-[var(--warning-light)] text-[var(--warning)]" };
  if (row.totalUnits > 0 && row.masteredUnits === row.totalUnits) return { label: "완료", cls: "bg-[var(--success-light)] text-[var(--success)]" };
  if (isInProgress(row)) return { label: "진행 중", cls: "bg-[var(--navy-light)] text-[var(--navy)]" };
  return { label: "학습 전", cls: neutral };
}

function relativeDay(d: Date | null): string {
  if (!d) return "—";
  const midnight = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((midnight(new Date()) - midnight(d)) / 86_400_000);
  if (diff <= 0) return "오늘";
  if (diff === 1) return "어제";
  if (diff < 7) return `${diff}일 전`;
  return d.toLocaleDateString("ko-KR", { month: "long", day: "numeric" });
}

/** 화면에 아무것도 그리지 않고, 해당 문서의 구조 분석을 끝까지 이어서 실행한다 */
function AnalysisDriver({ documentId, onProgress }: { documentId: number; onProgress: () => void }) {
  useAnalysisDriver(documentId, true, onProgress);
  return null;
}

export default function MaterialsTable({
  rows,
  onProgress,
  onDelete,
  empty,
}: {
  rows: MaterialRow[];
  onProgress: () => void;
  onDelete?: (row: MaterialRow) => void;
  empty: ReactNode;
}) {
  const [, navigate] = useLocation();
  if (rows.length === 0) return <div className="q-empty">{empty}</div>;
  return (
    <div className="overflow-x-auto">
      <table className="q-table min-w-[720px]">
        <thead>
          <tr>
            <th scope="col">자료</th>
            <th scope="col" className="w-[30%]">통과한 단원</th>
            <th scope="col" className="w-[130px]">최근 학습</th>
            <th scope="col" className="w-[150px]">상태</th>
            {onDelete && <th scope="col" className="w-[72px]"><span className="sr-only">삭제</span></th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const st = statusOf(row);
            const href = row.type === "group" ? `/groups/${row.id}` : `/documents/${row.id}`;
            const pct = (n: number) => (row.totalUnits > 0 ? (n / row.totalUnits) * 100 : 0);
            return (
              <tr key={`${row.type}-${row.id}`} className="cursor-pointer" onClick={() => navigate(href)}>
                <td>
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span className={`q-tile ${row.type === "group" ? "q-tile-neutral" : ""}`}>
                      {row.type === "group" ? <Folder size={17} /> : <FileText size={17} />}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(href);
                          }}
                          className="text-left font-semibold text-[var(--ink)] hover:text-[var(--navy)] transition-colors"
                        >
                          {row.title}
                        </button>
                        {row.type === "document" && row.analysisStatus === "done" && <AnalysisCoverageNotice structure={row.structure as never} compact />}
                      </div>
                      <p className="text-xs text-[var(--subtle)]">{row.meta}</p>
                    </div>
                  </div>
                  {/* 목록 화면에 있어도 분석이 계속 진행되도록 단계 실행 */}
                  {row.type === "document" && row.analysisStatus === "analyzing" && <AnalysisDriver documentId={row.id} onProgress={onProgress} />}
                </td>
                <td>
                  {row.totalUnits > 0 ? (
                    <div className="flex items-center gap-3">
                      <div className="flex-1 h-2 rounded-full bg-[var(--line)] overflow-hidden flex" title={`통과 ${row.masteredUnits} · 학습 중 ${row.startedUnits - row.masteredUnits} · 전체 ${row.totalUnits}`}>
                        <div className="bg-[var(--success)]" style={{ width: `${pct(row.masteredUnits)}%` }} />
                        <div className="bg-[var(--navy-mid)]" style={{ width: `${pct(row.startedUnits - row.masteredUnits)}%` }} />
                      </div>
                      <span className="w-14 text-xs font-semibold tabular-nums text-[var(--ink-soft)]">{row.masteredUnits} / {row.totalUnits}</span>
                    </div>
                  ) : (
                    <span className="text-[var(--subtle)]">—</span>
                  )}
                </td>
                <td className="text-[var(--ink-soft)] whitespace-nowrap">{relativeDay(row.lastStudied)}</td>
                <td>
                  <span className={`inline-block text-xs font-semibold px-2.5 py-1 rounded-full whitespace-nowrap ${st.cls}`}>{st.label}</span>
                </td>
                {onDelete && (
                  <td>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDelete(row);
                      }}
                      aria-label={`${row.title} 삭제`}
                      title="삭제"
                      className="flex items-center justify-center w-9 h-9 rounded-lg text-[var(--faint)] hover:text-[var(--danger)] hover:bg-[var(--danger-light)] transition-colors"
                    >
                      <Trash2 size={16} />
                    </button>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
