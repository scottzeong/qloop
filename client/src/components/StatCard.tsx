import type { ReactNode } from "react";

type Tone = "navy" | "neutral" | "success" | "warning";

const TILE: Record<Tone, string> = {
  navy: "q-tile",
  neutral: "q-tile q-tile-neutral",
  success: "q-tile q-tile-success",
  warning: "q-tile q-tile-warning",
};

/** 이름 + 큰 숫자 + 설명으로 된 지표 카드 */
export default function StatCard({
  icon,
  value,
  label,
  unit,
  tone = "navy",
  note,
}: {
  icon: ReactNode;
  value: ReactNode;
  label: string;
  unit?: string;
  tone?: Tone;
  note?: ReactNode;
}) {
  return (
    <div className="q-stat">
      <span className={TILE[tone]}>{icon}</span>
      <div className="min-w-0">
        <dd className="q-stat-value">
          {value}
          {unit && <span className="ml-0.5 text-sm font-medium text-[var(--subtle)]">{unit}</span>}
        </dd>
        <dt className="q-stat-label">{label}</dt>
        {note && <p className="q-stat-note">{note}</p>}
      </div>
    </div>
  );
}
