import { Info, TriangleAlert } from "lucide-react";
import { describeAnalysisCoverage, type CoverageScope } from "@shared/analysisCoverage";

/**
 * 문서/그룹 분석이 자료의 어디까지 반영됐는지 안내한다.
 * - 일부만 분석된 경우: 경고 (뒷부분은 학습 구조와 질문에 반영되지 않음)
 * - 전체 분석: 조용한 한 줄
 * - 이전 방식으로 분석되어 범위 정보가 없는 경우: 안내
 * - compact: 목록용. 일부만 분석된 경우에만 작은 배지를 보여준다
 */
export default function AnalysisCoverageNotice({
  structure,
  scope = "document",
  compact = false,
}: {
  structure: unknown;
  scope?: CoverageScope;
  compact?: boolean;
}) {
  const info = describeAnalysisCoverage(structure, scope);

  if (info.kind === "none") return null;

  if (compact) {
    if (info.kind !== "partial") return null;
    return (
      <span
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[var(--warning-light)] border border-[var(--warning)]/25 text-[10px] font-semibold text-[var(--warning)]"
        title={`${info.title}\n${info.detail}`}
      >
        <TriangleAlert size={10} /> 일부만 분석됨
      </span>
    );
  }

  if (info.kind === "complete") {
    return <p className="text-xs text-[var(--faint)]">{info.title}</p>;
  }

  if (info.kind === "legacy") {
    return (
      <div className="flex items-start gap-2 text-xs text-[var(--subtle)]">
        <Info size={13} className="mt-0.5 flex-shrink-0 text-[var(--faint)]" />
        <div>
          <p className="font-semibold">{info.title}</p>
          <p className="mt-0.5 leading-relaxed text-[var(--faint)]">{info.detail}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-[var(--warning)]/25 bg-[var(--warning-light)] px-4 py-3" role="alert">
      <TriangleAlert size={15} className="mt-0.5 flex-shrink-0 text-[var(--warning)]" />
      <div className="text-xs leading-relaxed text-[var(--warning)]">
        <p className="font-semibold">{info.title}</p>
        <p className="mt-0.5">{info.detail}</p>
      </div>
    </div>
  );
}
