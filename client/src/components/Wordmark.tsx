/**
 * Qloop 글자 로고 — 명조 글자 + 남색 고리(질문이 돌아오는 고리)
 * tone="dark"는 어두운 바탕용
 */
export default function Wordmark({
  size = "md",
  tone = "light",
  className = "",
}: {
  size?: "sm" | "md" | "lg";
  tone?: "light" | "dark";
  className?: string;
}) {
  const text = size === "lg" ? "text-[1.9rem]" : size === "sm" ? "text-[1.15rem]" : "text-[1.4rem]";
  const ring = size === "lg" ? 15 : size === "sm" ? 10 : 12;
  const ink = tone === "dark" ? "#FFFDF8" : "var(--ink)";
  const accent = tone === "dark" ? "#C8D2E1" : "var(--navy)";
  return (
    <span className={`inline-flex items-center gap-1.5 select-none ${className}`} aria-label="Qloop">
      <svg width={ring} height={ring} viewBox="0 0 16 16" aria-hidden="true" className="flex-shrink-0 translate-y-[1px]">
        <circle cx="8" cy="8" r="5.6" fill="none" stroke={accent} strokeWidth="2.2" />
        <path d="M10.6 10.6 L14.2 14.2" stroke={accent} strokeWidth="2.2" strokeLinecap="round" />
      </svg>
      <span className={`q-serif font-semibold leading-none tracking-[-0.03em] ${text}`} style={{ color: ink }}>
        Qloop
      </span>
    </span>
  );
}
