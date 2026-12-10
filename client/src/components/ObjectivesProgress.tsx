import { CheckCircle2, AlertCircle, RotateCcw } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { useObjectivesDriver } from "@/hooks/useAnalysisDriver";

/**
 * 학습 기준(학습목표·루브릭) 생성 진행 표시 (설계서 1c).
 * 구조가 확정된 동안 생성을 끝까지 이어서 진행하고(예전 문서는 처음 열 때 생성 시작),
 * 진행률 / 완료 / 오류를 한 줄로 보여준다.
 */
export default function ObjectivesProgress({
  ownerType,
  ownerId,
  locked,
}: {
  ownerType: "document" | "group";
  ownerId: number;
  locked: boolean;
}) {
  const { data: status, refetch } = trpc.objectives.status.useQuery(
    { ownerType, ownerId },
    { enabled: locked && !!ownerId }
  );
  const restart = trpc.objectives.restart.useMutation({ onSuccess: () => refetch() });

  // 작업이 없거나(예전 문서) 생성 중이면 단계를 이어서 실행
  const needsDrive = locked && (status === null || (status as any)?.phase === "generating");
  useObjectivesDriver(ownerType, ownerId, needsDrive, () => {
    refetch();
  });

  if (!locked || status === undefined) return null;
  const s = status as null | {
    phase: string;
    total: number;
    approved: number;
    fallback: number;
    pending: number;
    lastError: string | null;
  };

  if (s === null || s.phase === "generating") {
    const done = s ? s.approved + s.fallback : 0;
    const total = s?.total ?? 0;
    return (
      <div className="flex items-center gap-2 text-xs text-[#737373]">
        <div className="w-3 h-3 border-2 border-[#5B5BD6] border-t-transparent rounded-full animate-spin flex-shrink-0" />
        <span>
          학습 기준(학습목표·평가 기준) 만드는 중{total > 0 ? ` · ${done}/${total} 단위` : ""}
        </span>
      </div>
    );
  }

  if (s.phase === "done") {
    return (
      <div className="flex items-center gap-1.5 text-xs text-[#737373]">
        <CheckCircle2 size={13} className="text-green-600 flex-shrink-0" />
        <span>
          학습 기준 준비 완료 · {s.total}개 단위
          {s.fallback > 0 ? ` (${s.fallback}개 단위는 근거가 부족해 기본 방식으로 학습)` : ""}
        </span>
      </div>
    );
  }

  if (s.phase === "error") {
    return (
      <div className="flex items-center gap-2 text-xs text-red-600">
        <AlertCircle size={13} className="flex-shrink-0" />
        <span className="truncate">학습 기준을 만들지 못했습니다{s.lastError ? `: ${s.lastError}` : ""}</span>
        <button
          onClick={() => restart.mutate({ ownerType, ownerId })}
          disabled={restart.isPending}
          className="flex items-center gap-1 px-2 py-0.5 rounded-md border border-red-200 hover:bg-red-50 flex-shrink-0 disabled:opacity-50"
        >
          <RotateCcw size={11} /> 다시 생성
        </button>
      </div>
    );
  }

  return null; // cancelled: 구조가 바뀌어 더 이상 유효하지 않은 작업
}
