import { SIGNUP_CLOSED_MSG, SIGNUP_OPEN } from "@shared/const";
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
        <div className="max-w-[1440px] mx-auto px-6 h-16 flex items-center justify-between">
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
        <section className="max-w-[1440px] mx-auto px-6 pt-20 pb-16 lg:pt-28 lg:pb-24 grid lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-7">
            <p className="q-eyebrow mb-6 flex items-center gap-2">
              <span className="w-6 h-px bg-[var(--navy)]" />
              Neural Tutoring System
            </p>
            <h1 className="text-3xl lg:text-[3.5rem] lg:leading-[4.25rem] font-semibold tracking-[-0.035em] text-[var(--ink)] mb-7">
              학습자료를 올리면
              <br />
              <span className="text-[var(--navy)]">AI가 질문합니다</span>
            </h1>
            <p className="text-base text-[var(--ink-soft)] max-w-xl mb-10">
              자료를 업로드하면 AI가 구조를 분석합니다. 원하는 형태를 선택하고 문답으로 깊이 있는 학습을 시작하세요.
            </p>
            <div className="flex flex-wrap items-center gap-4">
              <a
                href={getLoginUrl()}
                className="inline-flex items-center gap-2 bg-[var(--navy)] text-white px-6 py-3.5 rounded-lg font-semibold text-sm hover:bg-[var(--navy-dark)] transition-colors"
              >
                {SIGNUP_OPEN ? "무료로 시작하기" : "로그인"}
                <ArrowRight size={16} />
              </a>
              <span className="text-sm text-[var(--subtle)]">{SIGNUP_OPEN ? "신용카드 불필요" : SIGNUP_CLOSED_MSG}</span>
            </div>
          </div>

          {/* 대화 견본 */}
          <div className="lg:col-span-5">
            <figure className="relative bg-[var(--surface)] border border-[var(--line)] rounded-2xl p-7 shadow-[0_30px_60px_-30px_rgba(20,28,45,0.35)]">
              <div className="absolute -top-3 left-7 px-2.5 py-0.5 rounded-full bg-[var(--navy)] text-micro font-medium text-white">Neural Tutor 질문</div>
              <p className="q-serif text-base text-[var(--ink)] mt-2">
                “왜 사람들은 <em className="not-italic text-[var(--navy)]">평균</em>이 아니라 <em className="not-italic text-[var(--navy)]">한계</em>를 기준으로 판단해야 할까요?”
              </p>
              <div className="mt-5 pl-4 border-l-2 border-[var(--line-strong)] text-sm text-[var(--ink-soft)] leading-relaxed">
                이미 낸 비용은 되돌릴 수 없으니까, 지금 하나 더 했을 때의 이득과 비용만 비교해야 해요…
              </div>
              <figcaption className="mt-6 flex items-center justify-between text-xs text-[var(--subtle)]">
                <span>진도</span>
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
          <div className="max-w-[1440px] mx-auto px-6 py-20">
            <div className="flex items-end justify-between mb-12 gap-6">
              <h2 className="text-2xl sm:text-2xl font-semibold text-[var(--ink)]">학습 프로세스</h2>
            </div>
            <ol className="grid sm:grid-cols-2 lg:grid-cols-4 gap-px bg-[var(--line)] border border-[var(--line)] rounded-2xl overflow-hidden">
              {[
                { icon: <Upload size={18} />, title: "자료 업로드", desc: "A4 8장 정도의 PDF·DOCX 학습 자료를 드래그 앤 드롭으로 업로드합니다." },
                { icon: <Layers size={18} />, title: "구조 탐색", desc: "AI가 분석한 계층적 목차를 확인하고 시작 토픽을 선택합니다." },
                { icon: <MessageSquare size={18} />, title: "문답 학습", desc: "AI의 질문에 답하며 토픽을 완전히 이해해 나갑니다." },
                { icon: <BarChart2 size={18} />, title: "진도 리포트", desc: "학습 완료 후 요약과 진도 리포트를 확인합니다." },
              ].map((p, idx) => (
                <li key={p.title} className="bg-[var(--surface)] p-7">
                  <div className="flex items-center justify-between mb-6">
                    <span className="w-10 h-10 rounded-full border border-[var(--line-strong)] flex items-center justify-center text-[var(--navy)]">{p.icon}</span>
                    <span className="q-serif text-3xl text-[var(--faint)]">{idx + 1}</span>
                  </div>
                  <h3 className="text-base font-semibold text-[var(--ink)] mb-2">{p.title}</h3>
                  <p className="text-sm text-[var(--subtle)] leading-relaxed">{p.desc}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>
      </main>

      <footer className="border-t border-[var(--line)]">
        <div className="max-w-[1440px] mx-auto px-6 py-8 flex items-center justify-between">
          <Wordmark size="sm" />
          <span className="text-xs text-[var(--faint)]">Neural Campus</span>
        </div>
      </footer>
    </div>
  );
}
