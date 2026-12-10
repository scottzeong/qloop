import { useAuth } from "@/_core/hooks/useAuth";
import { useLocation } from "wouter";
import {
  ArrowLeft,
  BarChart2,
  Library,
  Cpu,
  Brain,
  Settings,
  LogOut,
  KeyRound,
  X,
  Eye,
  EyeOff,
  User,
} from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import Wordmark from "./Wordmark";

interface PageHeaderProps {
  title?: string;
  backTo?: string;
  backLabel?: string;
  actions?: ReactNode;
  sticky?: boolean;
}

function ChangePasswordModal({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNext, setShowNext] = useState(false);

  const changePw = trpc.auth.changePassword.useMutation({
    onSuccess: () => {
      toast.success("비밀번호가 변경되었습니다.");
      onClose();
    },
    onError: (e) => toast.error(e.message),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (next !== confirm) {
      toast.error("새 비밀번호가 일치하지 않습니다.");
      return;
    }
    if (next.length < 8) {
      toast.error("새 비밀번호는 최소 8자 이상이어야 합니다.");
      return;
    }
    changePw.mutate({ currentPassword: current, newPassword: next });
  };

  return (
    <div className="fixed inset-0 bg-[#1D1B17]/35 backdrop-blur-[2px] z-[200] flex items-center justify-center p-4">
      <div className="bg-card border border-[var(--line)] rounded-2xl shadow-[0_24px_60px_-20px_rgba(40,30,10,0.35)] w-full max-w-sm overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b border-[var(--wash)]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: "var(--pm-indigo-light)" }}>
              <KeyRound size={15} style={{ color: "var(--pm-indigo)" }} />
            </div>
            <h2 className="text-base font-semibold text-[var(--ink)]">비밀번호 변경</h2>
          </div>
          <button onClick={onClose} className="text-[var(--faint)] hover:text-[var(--ink)] transition-colors p-1 rounded-md hover:bg-[var(--wash-2)]">
            <X size={16} />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-6 flex flex-col gap-4">
          {/* Current Password */}
          <div className="flex flex-col gap-1.5">
            <label className="pm-label">현재 비밀번호</label>
            <div className="relative">
              <input
                type={showCurrent ? "text" : "password"}
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
                className="pm-input pr-9 w-full"
                placeholder="현재 비밀번호 입력"
                required
                autoFocus
              />
              <button
                type="button"
                onClick={() => setShowCurrent((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--faint)] hover:text-[var(--ink-soft)]"
              >
                {showCurrent ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </div>

          {/* New Password */}
          <div className="flex flex-col gap-1.5">
            <label className="pm-label">새 비밀번호</label>
            <div className="relative">
              <input
                type={showNext ? "text" : "password"}
                value={next}
                onChange={(e) => setNext(e.target.value)}
                className="pm-input pr-9 w-full"
                placeholder="8자 이상 입력"
                required
              />
              <button
                type="button"
                onClick={() => setShowNext((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--faint)] hover:text-[var(--ink-soft)]"
              >
                {showNext ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </div>

          {/* Confirm Password */}
          <div className="flex flex-col gap-1.5">
            <label className="pm-label">새 비밀번호 확인</label>
            <input
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className="pm-input w-full"
              placeholder="동일한 비밀번호 재입력"
              required
            />
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2.5 rounded-xl border border-[var(--line)] text-sm font-medium text-[var(--ink-soft)] hover:bg-[var(--wash-2)] transition-colors"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={changePw.isPending}
              className="flex-1 px-4 py-2.5 rounded-xl text-sm font-semibold text-white transition-colors disabled:opacity-60"
              style={{ backgroundColor: "var(--pm-indigo)" }}
            >
              {changePw.isPending ? "변경 중…" : "변경"}
            </button>
          </div>
   
        </form>
      </div>
    </div>
  );
}

export default function PageHeader({
  title,
  backTo = "/dashboard",
  backLabel = "대시보드",
  actions,
  sticky = true,
}: PageHeaderProps) {
  const { user, logout } = useAuth();
  const [, navigate] = useLocation();
  const [location] = useLocation();
  const [showPwModal, setShowPwModal] = useState(false);

  const navItems = [
    { path: "/history", icon: <BarChart2 size={14} />, label: "히스토리" },
    { path: "/library", icon: <Library size={14} />, label: "라이브러리" },
    { path: "/ai-connection", icon: <Cpu size={14} />, label: "AI 연결" },
    { path: "/profile/socratic", icon: <Brain size={14} />, label: "프로파일" },
    { path: "/my", icon: <User size={14} />, label: "MY" },
  ];

  const adminNavItem = {
    path: "/admin/socratic",
    icon: <Settings size={14} />,
    label: "시스템 설정",
  };

  const isActive = (path: string) =>
    location === path || location.startsWith(path + "/");

  const isDashboard = location === "/dashboard";
  const isAdminOrAbove =
    user?.role === "admin" || user?.role === "superadmin";
  // 대시보드만 nav 탭 표시; 나머지 모든 페이지는 breadcrumb 모드
  const isSubPage = !isDashboard;

  return (
    <>
      <header
        className={`bg-[var(--surface)]/95 backdrop-blur-md border-b border-[var(--line)] shadow-[0_1px_0_rgba(40,30,10,0.02),0_4px_16px_-12px_rgba(40,30,10,0.18)] z-50 ${
          sticky ? "sticky top-0" : ""
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              className="flex items-center flex-shrink-0 rounded-md"
              onClick={() => navigate("/dashboard")}
              title="대시보드"
            >
              <Wordmark />
            </button>

            {isSubPage && (
              <button
                onClick={() => navigate(backTo)}
                aria-label={backLabel}
                className="sm:hidden flex items-center justify-center w-8 h-8 rounded-md text-[var(--subtle)] hover:bg-[var(--wash)] hover:text-[var(--ink)] transition-colors"
              >
                <ArrowLeft size={16} />
              </button>
            )}
            {isSubPage && title && (
              <nav aria-label="현재 위치" className="hidden sm:flex items-center gap-2 min-w-0 pl-3 ml-1 border-l border-[var(--line)]">
                <button
                  onClick={() => navigate(backTo)}
                  className="flex items-center gap-1 text-[13px] text-[var(--subtle)] hover:text-[var(--ink)] transition-colors flex-shrink-0"
                >
                  <ArrowLeft size={13} />
                  {backLabel}
                </button>
                <span className="text-[var(--line-strong)]">/</span>
                <span className="q-serif text-[15px] font-semibold text-[var(--ink)] truncate max-w-[22rem]">{title}</span>
              </nav>
            )}
          </div>

          <div className="flex items-center gap-1 flex-shrink-0">
            {/* 대시보드: 전체 메뉴 */}
            {!isSubPage && (
              <nav className="hidden md:flex items-center gap-0.5">
                {[...navItems, ...(isAdminOrAbove ? [adminNavItem] : [])].map((item) => (
                  <button
                    key={item.path}
                    onClick={() => navigate(item.path)}
                    className={`flex items-center gap-1.5 px-3 h-9 rounded-lg text-[13px] font-medium transition-colors ${
                      isActive(item.path) ? "bg-[var(--navy-light)] text-[var(--navy)]" : "text-[var(--subtle)] hover:text-[var(--ink)] hover:bg-[var(--wash)]"
                    }`}
                  >
                    {item.icon}
                    {item.label}
                  </button>
                ))}
              </nav>
            )}

            {/* 세부 페이지: 페이지별 동작 */}
            {actions && <div className="flex items-center gap-1.5">{actions}</div>}

            <div className="flex items-center gap-1 pl-2 ml-1">
              <span className="hidden sm:flex items-center gap-2 pl-1 pr-3 py-1 mr-1 rounded-full border border-[var(--line)] bg-[var(--paper)]">
                <span className="w-6 h-6 rounded-full bg-[var(--navy)] text-white text-[11px] font-semibold flex items-center justify-center">
                  {(user?.name ?? "?").slice(0, 1)}
                </span>
                <span className="text-[13px] font-medium text-[var(--ink-soft)] max-w-[8rem] truncate">{user?.name}</span>
              </span>
              <button
                onClick={() => setShowPwModal(true)}
                title="비밀번호 변경"
                className="p-2 rounded-md text-[var(--faint)] hover:text-[var(--ink)] hover:bg-[var(--wash)] transition-colors"
              >
                <KeyRound size={14} />
              </button>
              <button
                onClick={async () => {
                  await logout();
                  window.location.href = "https://www.qloop.kr";
                }}
                title="로그아웃"
                className="flex items-center gap-1.5 px-2 py-1.5 rounded-md text-[13px] text-[var(--subtle)] hover:text-[var(--ink)] hover:bg-[var(--wash)] transition-colors"
              >
                <LogOut size={14} />
                <span className="hidden lg:inline">로그아웃</span>
              </button>
            </div>
          </div>
        </div>
        {/* 모바일: 대시보드 메뉴를 가로 스크롤 줄로 */}
        {!isSubPage && (
          <nav className="md:hidden border-t border-[var(--line)] overflow-x-auto [scrollbar-width:none]">
            <div className="flex items-center gap-1 px-3 h-11 w-max">
              {[...navItems, ...(isAdminOrAbove ? [adminNavItem] : [])].map((item) => (
                <button
                  key={item.path}
                  onClick={() => navigate(item.path)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[13px] whitespace-nowrap transition-colors ${
                    isActive(item.path) ? "bg-[var(--navy-light)] text-[var(--navy)] font-medium" : "text-[var(--subtle)] hover:text-[var(--ink)]"
                  }`}
                >
                  {item.icon}
                  {item.label}
                </button>
              ))}
            </div>
          </nav>
        )}
      </header>

      {showPwModal && <ChangePasswordModal onClose={() => setShowPwModal(false)} />}
    </>
  );
}
