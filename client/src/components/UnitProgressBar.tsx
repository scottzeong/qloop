type Progress = { passed: number; total: number; assisted: number; gaps: number; topicStatus: string };

/** 단원 진도 문구: "8/13칸 통과 (힌트 도움 2칸)" */
export function unitProgressText(p: Progress): string {
  return `${p.passed}/${p.total}칸 통과${p.assisted > 0 ? ` (힌트 도움 ${p.assisted}칸)` : ""}`;
}

/** 단원의 숙달 진도 막대. 힌트 없이 통과한 칸과 힌트 도움을 받은 칸을 나누어 보여 준다 */
export default function UnitProgressBar({ progress }: { progress: Progress }) {
  const { passed, total, assisted } = progress;
  const width = (n: number) => `${total > 0 ? (n / total) * 100 : 0}%`;
  return (
    <div
      role="progressbar"
      aria-valuenow={passed}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuetext={unitProgressText(progress)}
      className="flex w-full h-1.5 bg-[var(--wash)] rounded-full overflow-hidden"
    >
      <div className="h-full bg-[var(--success)]" style={{ width: width(passed - assisted) }} />
      <div className="h-full bg-[var(--warning)]" style={{ width: width(assisted) }} />
    </div>
  );
}
