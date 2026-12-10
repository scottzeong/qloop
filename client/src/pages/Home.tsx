import { useAuth } from "@/_core/hooks/useAuth";
import { getLoginUrl } from "@/const";
import { useLocation } from "wouter";
import { useEffect } from "react";
import { ArrowRight, Upload, Layers, MessageSquare, BarChart2 } from "lucide-react";
import Wordmark from "@/components/Wordmark";

export default function Home() {
  const { user, loading, isAuthenticated } = useAuth();
  const [, navigate] = useLocation();

  useEffect(() => {
    if (!loading && isAuthenticated) {
      navigate("/dashboard");
    }
  }, [loading, isAuthenticated, navigate]);

  return (
    <div className="min-h-screen q-paper flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-50 bg-[var(--paper)]/90 backdrop-blur-md border-b border-[var(--line)]">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <Wordmark />
          {!loading && !isAuthenticated && (
            <a
              href={getLoginUrl()}
              className="text-sm font-medium text-[var(--ink-soft)] hover:text-[var(--ink)] px-4 py-2 rounded-lg border border-[var(--line-strong)] bg-[var(--surface)] hover:border-[var(--faint)] transition-colors"
            >
              로그인
            </a>
          )}
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="max-w-6xl mx-auto px-6 pt-20 pb-16 lg:pt-28 lg:pb-24 grid lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-7">
            <p className="q-eyebrow mb-6 flex items-center gap-2">
              <span className="w-6 h-px bg-[var(--navy)]" />
              질문으로 완성하는 학습
            </p>
            <h1 className="text-[2.6rem] sm:text-[3.4rem] leading-[1.18] font-semibold tracking-[-0.035em] text-[var(--ink)] mb-7">
              읽고 끝나는 공부가 아니라,
              <br />
              <span className="text-[var(--navy)]">스스로 설명할 수 있을 때까지.</span>
            </h1>
            <p className="text-[17px] text-[var(--ink-soft)] max-w-xl leading-[1.8] mb-10">
              자료를 올리면 Qloop가 핵심 개념과 학습 목표를 정리하고, 기초 이해에서 응용까지 단계별로 질문합니다.
              답을 알려주는 대신, 당신이 답에 닿도록 묻습니다.
            </p>
            <div className="flex flex-wrap items-center gap-4">
              <a
                href={getLoginUrl()}
                className="inline-flex items-center gap-2 bg-[var(--ink)] text-[#FFFDF8] px-6 py-3.5 rounded-lg font-semibold text-[15px] hover:bg-[var(--ink-2)] transition-colors shadow-[0_8px_24px_-12px_rgba(29,27,23,0.6)]"
              >
                지금 시작하기
                <ArrowRight size={16} />
              </a>
              <span className="text-sm text-[var(--subtle)]">PDF · Word · PowerPoint · 텍스트</span>
            </div>
          </div>

          {/* 대화 견본 */}
          <div className="lg:col-span-5">
            <figure className="relative bg-[var(--surface)] border border-[var(--line)] rounded-2xl p-7 shadow-[0_30px_60px_-30px_rgba(60,45,20,0.35)]">
              <div className="absolute -top-3 left-7 px-2.5 py-0.5 rounded-full bg-[var(--navy)] text-[11px] font-medium text-white">한계적 사고 · 심화 추론</div>
              <p className="q-serif text-[17px] leading-[1.75] text-[var(--ink)] mt-2">
                “왜 사람들은 <em className="not-italic text-[var(--navy)]">평균</em>이 아니라 <em className="not-italic text-[var(--navy)]">한계</em>를 기준으로 판단해야 할까요?”
              </p>
              <div className="mt-5 pl-4 border-l-2 border-[var(--line-strong)] text-sm text-[var(--ink-soft)] leading-relaxed">
                이미 낸 비용은 되돌릴 수 없으니까, 지금 하나 더 했을 때의 이득과 비용만 비교해야 해요…
              </div>
              <figcaption className="mt-6 flex items-center justify-between text-xs text-[var(--subtle)]">
                <span>학습 목표 4개 중 2개 통과</span>
                <span className="flex gap-1">
                  {[1, 1, 0, 0].map((v, k) => (
                    <span key={k} className={`w-6 h-1.5 rounded-full ${v ? "bg-[var(--navy)]" : "bg-[var(--line)]"}`} />
                  ))}
                </span>
              </figcaption>
            </figure>
          </div>
        </section>

        {/* 프로세스 */}
        <section className="border-t border-[var(--line)] bg-[var(--paper-deep)]/50">
          <div className="max-w-6xl mx-auto px-6 py-20">
            <div className="flex items-end justify-between mb-12 gap-6">
              <h2 className="text-2xl sm:text-[1.75rem] font-semibold text-[var(--ink)]">공부는 이렇게 이어집니다</h2>
              <p className="hidden md:block text-sm text-[var(--subtle)] max-w-xs text-right">한 단원을 끝낼 때마다 무엇을 이해했고 무엇이 남았는지 분명히 알려 드립니다.</p>
            </div>
            <ol className="grid sm:grid-cols-2 lg:grid-cols-4 gap-px bg-[var(--line)] border border-[var(--line)] rounded-2xl overflow-hidden">
              {[
                { icon: <Upload size={18} />, title: "자료 올리기", desc: "교재, 강의노트, 발표자료를 올리거나 글을 붙여 넣습니다." },
                { icon: <Layers size={18} />, title: "구조 살피기", desc: "장과 주제로 정리된 목차에서 공부할 주제를 고릅니다." },
                { icon: <MessageSquare size={18} />, title: "문답으로 익히기", desc: "기초 이해 → 심화 추론 → 응용 순서로 질문에 답합니다." },
                { icon: <BarChart2 size={18} />, title: "이해 확인하기", desc: "목표별 통과 여부와 다시 볼 부분을 정리해 드립니다." },
              ].map((p, idx) => (
                <li key={p.title} className="bg-[var(--surface)] p-7">
                  <div className="flex items-center justify-between mb-6">
                    <span className="w-10 h-10 rounded-full border border-[var(--line-strong)] flex items-center justify-center text-[var(--navy)]">{p.icon}</span>
                    <span className="q-serif text-3xl text-[var(--line-strong)]">{idx + 1}</span>
                  </div>
                  <h3 className="text-[17px] font-semibold text-[var(--ink)] mb-2">{p.title}</h3>
                  <p className="text-sm text-[var(--subtle)] leading-relaxed">{p.desc}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>
      </main>

      <footer className="border-t border-[var(--line)]">
        <div className="max-w-6xl mx-auto px-6 py-8 flex items-center justify-between">
          <Wordmark size="sm" />
          <span className="text-xs text-[var(--faint)]">© {new Date().getFullYear()} Qloop</span>
        </div>
      </footer>
    </div>
  );
}
