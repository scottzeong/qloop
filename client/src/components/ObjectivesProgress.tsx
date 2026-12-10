import { CheckCircle2 } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { useObjectivesDriver } from "@/hooks/useAnalysisDriver";

/**
 * 학습 기준(학습목표·루브릭) 상태 안내 (설계서 1c).
 * 2026-12-10 결정: 학습 기준은 각 학습 단위를 처음 학습할 때 그 단위만 만든다.
 * 이 화면에서 새 단위의 생성을 시작하지는 않지만, 이미 요청된 단위가 남아 있으면 이어서 마무리한다
 * (학습 화면을 일찍 떠나 서버 백그라운드 시간 안에 끝나지 못한 경우).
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
  const { data: status, refetch } = trpc.objectives.status.useQuery({ ownerType, ownerId }, { enabled: locked && !!ownerId });
  const s = status as null | undefined | { phase: string; approved: number; pending: number; fallback: number };
  useObjectivesDriver(ownerType, ownerId, locked && !!s && s.pending > 0, () => {
    refetch();
  });
  if (!locked || status === undefined) return null;

  const approved = s?.approved ?? 0;
  const pending = s?.pending ?? 0;
  const fallback = s?.fallback ?? 0;

  return (
    <div className="flex items-center gap-1.5 text-xs text-[var(--subtle)]">
      <CheckCircle2 size={13} className={approved > 0 ? "text-[var(--success)] flex-shrink-0" : "text-[var(--line-strong)] flex-shrink-0"} />
      <span>
        학습 기준(학습목표·평가 기준)은 각 단위를 처음 학습할 때 준비됩니다
        {approved > 0 ? ` · 준비된 단위 ${approved}개` : ""}
        {pending > 0 ? ` · 준비 중 ${pending}개` : ""}
        {fallback > 0 ? ` · 기본 방식 ${fallback}개` : ""}
      </span>
    </div>
  );
}
