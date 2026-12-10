/**
 * QLoop 로고 — 기존 로고 이미지(/logo.png)를 그대로 사용
 */
export default function Wordmark({
  size = "md",
  className = "",
}: {
  size?: "sm" | "md" | "lg";
  tone?: "light" | "dark";
  className?: string;
}) {
  const height = size === "lg" ? "h-8" : size === "sm" ? "h-5" : "h-7";
  return <img src="/logo.png" alt="QLoop" className={`${height} w-auto select-none ${className}`} draggable={false} />;
}
