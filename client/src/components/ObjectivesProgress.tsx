import { CheckCircle2 } from "lucide-react";
import { trpc } from "@/lib/trpc";

/**
 * 학습 기준(학습목표·루브릭) 상태 안내 (설계서 1c).
 * 2026-12-10 결정: 학습 기준은 각 학습 단위를 처음 학습할 때 그 단위만 만든다.
 * 이 화면에서는 생성을 시작하지 않고 준비된 단위 수만 보여준다.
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
  const { data: status } = trpc.objectives.status.useQuery({ ownerType, ownerId }, { enabled: locked && !!ownerId });
  if (!locked || status === undefined) return null;

  const s = status as null | { approved: number; pending: number };
  const approved = s?.approved ?? 0;
  const pending = s?.pending ?? 0;

  return (
    <div className="flex items-center gap-1.5 text-xs text-[#737373]">
      <CheckCircle2 size={13} className={approved > 0 ? "text-green-600 flex-shrink-0" : "text-[#D4D4D2] flex-shrink-0"} />
      <span>
        학습 기준(학습목표·평가 기준)은 각 단위를 처음 학습할 때 준비됩니다
        {approved > 0 ? ` · 준비된 단위 ${approved}개` : ""}
        {pending > 0 ? ` · 준비 중 ${pending}개` : ""}
      </span>
    </div>
  );
}
