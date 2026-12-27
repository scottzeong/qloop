import { Check, Minus } from "lucide-react";

export type LevelView = { level: "L1" | "L2" | "L3"; status: string; assisted: boolean };
export const LEVEL_LABELS: Record<LevelView["level"], string> = { L1: "기초 이해", L2: "심화 추론", L3: "응용" };

type Tone = "self" | "assisted" | "current" | "gap" | "todo";

function toneOf(l: LevelView, current: boolean): { tone: Tone; text: string } {
  if (l.status === "passed") return l.assisted ? { tone: "assisted", text: "힌트 도움 통과" } : { tone: "self", text: "스스로 통과" };
  if (current) return { tone: "current", text: "진행 중" };
  if (l.status === "gap" || l.status === "skipped") return { tone: "gap", text: "아직 기준 미달" };
  return { tone: "todo", text: "학습 전" };
}

const TEXT: Record<Tone, string> = {
  self: "text-[var(--success)]",
  assisted: "text-[var(--warning)]",
  current: "text-[var(--navy)]",
  gap: "text-[var(--ink-soft)]",
  todo: "text-[var(--subtle)]",
};
const BOX: Record<Tone, string> = {
  self: "bg-[var(--success-light)]/50 border-[var(--success)]/25",
  assisted: "bg-[var(--warning-light)]/60 border-[var(--warning)]/25",
  current: "bg-[var(--surface)] border-[var(--navy)] ring-1 ring-[var(--navy)]",
  gap: "bg-[var(--wash)] border-[var(--line-strong)]",
  todo: "bg-[var(--wash-2)] border-[var(--line)]",
};
const DOT: Record<Tone, string> = {
  self: "bg-[var(--success)] text-white",
  assisted: "bg-[var(--warning)] text-white",
  current: "border-2 border-[var(--navy)] text-[var(--navy)]",
  gap: "border-2 border-[var(--line-strong)] text-[var(--subtle)]",
  todo: "border-2 border-[var(--line-strong)] text-[var(--subtle)]",
};
const BAR: Record<Tone, string> = {
  self: "bg-[var(--success)]",
  assisted: "bg-[var(--warning)]",
  current: "bg-[var(--navy-tint)]",
  gap: "bg-[var(--line-strong)]",
  todo: "bg-[var(--line)]",
};

/** 숙달 단계 목록. 상태는 색과 글자로 함께 나타낸다 */
export function LevelSteps({ levels, currentLevel, direction = "column" }: { levels: LevelView[]; currentLevel: string | null; direction?: "row" | "column" }) {
  return (
    <ol className={direction === "row" ? "grid sm:grid-cols-3 gap-4" : "space-y-3"}>
      {levels.map((l, i) => {
        const { tone, text } = toneOf(l, currentLevel === l.level);
        return (
          <li key={l.level} className={`flex items-start gap-3 px-4 py-3.5 rounded-xl border ${BOX[tone]}`} aria-current={tone === "current" ? "step" : undefined}>
            <span className={`flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-micro font-bold ${DOT[tone]}`}>
              {tone === "self" || tone === "assisted" ? <Check size={14} strokeWidth={3} /> : tone === "gap" ? <Minus size={14} strokeWidth={3} /> : i + 1}
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-[var(--ink)]">{LEVEL_LABELS[l.level]}</span>
              <span className={`block text-xs font-semibold ${TEXT[tone]}`}>{text}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** 목표 목록에서 쓰는 한 줄짜리 진도 칸 */
export function LevelBar({ levels, currentLevel }: { levels: LevelView[]; currentLevel: string | null }) {
  const states = levels.map((l) => ({ l, ...toneOf(l, currentLevel === l.level) }));
  return (
    <div role="img" aria-label={states.map((s) => `${LEVEL_LABELS[s.l.level]} ${s.text}`).join(", ")} className="flex gap-1.5">
      {states.map((s) => (
        <span key={s.l.level} title={`${LEVEL_LABELS[s.l.level]} · ${s.text}`} className={`flex-1 h-2 rounded-full ${BAR[s.tone]}`} />
      ))}
    </div>
  );
}
