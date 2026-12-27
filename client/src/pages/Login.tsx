import { useState } from "react";
import Wordmark from "@/components/Wordmark";
import { useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { useEffect } from "react";
import { SIGNUP_CLOSED_MSG, SIGNUP_OPEN } from "@shared/const";

type Mode = "login" | "register";

export default function Login() {
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  const { isAuthenticated, loading } = useAuth();

  useEffect(() => {
    if (!loading && isAuthenticated) navigate("/dashboard");
  }, [loading, isAuthenticated, navigate]);

  const loginMutation = trpc.auth.login.useMutation({
    onSuccess: async () => {
      await utils.auth.me.invalidate();
      navigate("/dashboard");
    },
    onError: (e) => setError(e.message),
  });

  const registerMutation = trpc.auth.register.useMutation({
    onSuccess: async () => {
      await utils.auth.me.invalidate();
      navigate("/dashboard");
    },
    onError: (e) => setError(e.message),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (mode === "login") {
      loginMutation.mutate({ email, password });
    } else {
      registerMutation.mutate({ email, password, name });
    }
  };

  const isPending = loginMutation.isPending || registerMutation.isPending;

  return (
    <div className="min-h-screen q-paper flex flex-col">
      <header className="border-b border-[var(--line)]">
        <div className="max-w-[1440px] mx-auto px-6 h-16 flex items-center">
          <a href="/" className="rounded-md">
            <Wordmark />
          </a>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-[25rem]">
          <div className="bg-card border border-[var(--line)] rounded-2xl p-8 sm:p-9 shadow-[0_24px_60px_-30px_rgba(20,28,45,0.35)]">
            <div className="mb-7">
              <h1 className="text-xl font-semibold text-[var(--ink)] mb-1.5">
                {mode === "login" ? "다시 오신 것을 환영합니다" : "계정 만들기"}
              </h1>
              <p className="text-sm text-[var(--subtle)]">
                {mode === "login"
                  ? "이메일과 비밀번호로 로그인하세요"
                  : "무료로 시작하세요"}
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === "register" && (
                <div>
                  <label className="block text-xs font-semibold text-[var(--ink-soft)] mb-1.5">
                    이름
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    className="pm-input py-3"
                    placeholder="홍길동"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[var(--ink-soft)] mb-1.5">
                  이메일
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="pm-input py-3"
                  placeholder="you@example.com"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--ink-soft)] mb-1.5">
                  비밀번호
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={mode === "register" ? 8 : 1}
                  className="pm-input py-3"
                  placeholder={mode === "register" ? "최소 8자" : "비밀번호"}
                />
              </div>

              {error && (
                <div className="bg-[var(--danger-light)] border border-[var(--danger)]/25 rounded-lg px-3 py-2">
                  <p className="text-[var(--danger)] text-xs font-medium">{error}</p>
                </div>
              )}

              <button
                type="submit"
                disabled={isPending}
                className="w-full bg-[var(--navy)] text-white py-3 rounded-lg text-sm font-semibold hover:bg-[var(--navy-dark)] transition-colors disabled:opacity-50 disabled:cursor-not-allowed mt-3"
              >
                {isPending
                  ? "처리 중..."
                  : mode === "login"
                  ? "로그인"
                  : "가입하기"}
              </button>
            </form>

            <div className="mt-6 pt-5 border-t border-[var(--line)] text-center">
              {SIGNUP_OPEN ? (
                <button
                  type="button"
                  onClick={() => {
                    setMode(mode === "login" ? "register" : "login");
                    setError("");
                  }}
                  className="text-xs text-[var(--subtle)] hover:text-[var(--ink)] transition-colors"
                >
                  {mode === "login"
                    ? "계정이 없으신가요? 회원가입"
                    : "이미 계정이 있으신가요? 로그인"}
                </button>
              ) : (
                <p className="text-xs text-[var(--subtle)]">{SIGNUP_CLOSED_MSG}</p>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
