import { isAdminRole } from "@shared/roles";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useLocation, useSearch } from "wouter";
import {
  BarChart2,
  ChevronDown,
  Cpu,
  FileText,
  KeyRound,
  LayoutDashboard,
  Library,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  User,
  X,
} from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import ChangePasswordModal from "./ChangePasswordModal";
import Wordmark from "./Wordmark";

/** 세부 메뉴 한 줄. depth 1은 다른 세부 메뉴 아래에 한 단계 더 들여 쓴다 */
export type SubItem = { label: string; href: string; active: boolean; depth?: 0 | 1; disabled?: boolean };
/** 특정 자료처럼 화면에 들어가야 생기는 메뉴 묶음 (예: 현재 자료 → 학습 구조, 심층 분석) */
export type ContextSection = { title: string; items: SubItem[] };

type NavItem = {
  label: string;
  href: string;
  icon: typeof FileText;
  active: boolean;
  children?: SubItem[];
};

const ShellContext = createContext<{ openMenu: () => void; setSection: (s: ContextSection | null) => void }>({
  openMenu: () => {},
  setSection: () => {},
});

export const useAppShell = () => useContext(ShellContext);

/** 화면이 보이는 동안 왼쪽 메뉴에 이 화면의 세부 메뉴를 보여 준다 */
export function useSidebarSection(section: ContextSection | null) {
  const { setSection } = useAppShell();
  const key = JSON.stringify(section);
  useEffect(() => {
    setSection(section);
    return () => setSection(null);
    // 내용이 같으면 다시 등록하지 않는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, setSection]);
}

function buildNav(path: string, query: URLSearchParams, role: string | undefined): { main: NavItem[]; settings: NavItem[] } {
  const under = (p: string) => path === p || path.startsWith(`${p}/`);
  const sub = (base: string, param: string, fallback: string, items: Array<[string, string]>): SubItem[] =>
    items.map(([value, label]) => ({
      label,
      href: value === fallback ? base : `${base}?${param}=${value}`,
      active: path === base && (query.get(param) ?? fallback) === value,
    }));

  const main: NavItem[] = [
    { label: "학습 현황", href: "/dashboard", icon: LayoutDashboard, active: under("/dashboard") },
    {
      label: "내 학습자료",
      href: "/materials",
      icon: FileText,
      active: under("/materials") || under("/documents") || under("/groups"),
      children: sub("/materials", "view", "all", [
        ["all", "전체 자료"],
        ["groups", "학습그룹"],
        ["upload", "자료 등록"],
      ]),
    },
    {
      label: "학습 기록",
      href: "/history",
      icon: BarChart2,
      active: under("/history"),
      children: sub("/history", "status", "all", [
        ["all", "전체 세션"],
        ["open", "진행 중"],
        ["completed", "완료"],
      ]),
    },
    { label: "라이브러리", href: "/library", icon: Library, active: under("/library") },
    {
      label: "학습자 프로파일",
      href: "/profile/socratic",
      icon: User,
      active: under("/profile") || under("/my"),
      children: [
        { label: "평가 프로파일", href: "/profile/socratic", active: under("/profile") },
        { label: "학습 성취", href: "/my", active: under("/my") },
      ],
    },
  ];
  const settings: NavItem[] = [{ label: "AI 연결", href: "/ai-connection", icon: Cpu, active: under("/ai-connection") }];
  if (isAdminRole(role)) {
    const tabs: Array<[string, string]> = [
      ["question_types", "질문 유형"],
      ["dimensions", "평가 요소"],
      ["weights", "가중치 매트릭스"],
      ["objectives", "학습목표와 채점 기준"],
      ["grading", "채점 점검"],
    ];
    if (role === "superadmin") tabs.push(["users", "사용자 관리"]);
    settings.push({
      label: "시스템 설정",
      href: "/admin/socratic",
      icon: Settings,
      active: under("/admin"),
      children: sub("/admin/socratic", "tab", "question_types", tabs),
    });
  }
  return { main, settings };
}

const COLLAPSE_KEY = "qloop.sidebar.collapsed";

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === "1";
  } catch {
    return false;
  }
}

export default function AppShell({ children }: { children: ReactNode }) {
  const { user, isAuthenticated, logout } = useAuth();
  const [path, navigate] = useLocation();
  const search = useSearch();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [section, setSection] = useState<ContextSection | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [collapsedPref, setCollapsedPref] = useState(readCollapsed);
  // 학습 세션에서는 대화에 집중하도록 메뉴를 접어 둔다 (펼치면 그 세션 화면에서만 유지)
  const inSession = path.startsWith("/sessions/");
  const [sessionExpanded, setSessionExpanded] = useState(false);
  const collapsed = inSession ? !sessionExpanded : collapsedPref;

  useEffect(() => {
    setMobileOpen(false);
  }, [path, search]);
  useEffect(() => {
    if (!inSession) setSessionExpanded(false);
  }, [inSession]);
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMobileOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen]);

  const toggleCollapsed = () => {
    if (inSession) {
      setSessionExpanded((v) => !v);
      return;
    }
    setCollapsedPref((v) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, v ? "0" : "1");
      } catch {
        // 저장할 수 없어도 이번 화면에서는 동작한다
      }
      return !v;
    });
  };

  const openMenu = useCallback(() => setMobileOpen(true), []);
  const ctx = useMemo(() => ({ openMenu, setSection }), [openMenu]);
  const nav = useMemo(() => buildNav(path, new URLSearchParams(search), user?.role), [path, search, user?.role]);

  // 로그인 안내 화면은 각 화면이 직접 보여 준다
  if (!isAuthenticated) return <ShellContext.Provider value={ctx}>{children}</ShellContext.Provider>;

  const handleLogout = async () => {
    await logout();
    window.location.href = "https://www.qloop.kr";
  };

  /** rail: 넓은 화면에서 접힌 상태 (아이콘만) */
  const renderMenu = (rail: boolean) => (
    <div className="flex flex-col h-full">
      <div className={`flex items-center h-16 flex-shrink-0 ${rail ? "justify-center" : "justify-between pl-6 pr-3"}`}>
        {!rail && (
          <button type="button" onClick={() => navigate("/dashboard")} aria-label="학습 현황으로 이동" className="rounded-md">
            <Wordmark />
          </button>
        )}
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-label={rail ? "메뉴 펼치기" : "메뉴 접기"}
          title={rail ? "메뉴 펼치기" : "메뉴 접기"}
          className="hidden lg:flex items-center justify-center w-10 h-10 rounded-lg text-[var(--faint)] hover:text-[var(--ink)] hover:bg-[var(--wash)] transition-colors"
        >
          {rail ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="메뉴 닫기"
          className="lg:hidden flex items-center justify-center w-11 h-11 rounded-lg text-[var(--faint)] hover:bg-[var(--wash)]"
        >
          <X size={18} />
        </button>
      </div>

      <nav aria-label="주 메뉴" className={`flex-1 overflow-y-auto pb-4 ${rail ? "px-3" : "px-4"}`}>
        <ul className="space-y-1 pt-2">
          {nav.main.map((item) => (
            <NavRow key={item.href} item={item} rail={rail} onNavigate={navigate} section={item.label === "내 학습자료" ? section : null} />
          ))}
        </ul>
        <div className="mt-5 pt-5 border-t border-[var(--line)]">
          {!rail && <p className="px-3 mb-1.5 text-micro font-semibold text-[var(--subtle)]">설정</p>}
          <ul className="space-y-1">
            {nav.settings.map((item) => (
              <NavRow key={item.href} item={item} rail={rail} onNavigate={navigate} section={null} />
            ))}
          </ul>
        </div>
      </nav>

      <div className={`flex-shrink-0 border-t border-[var(--line)] py-3 ${rail ? "px-3" : "px-4"}`}>
        {!rail && (
          <div className="flex items-center gap-3 px-3 py-2">
            <span className="flex-shrink-0 w-8 h-8 rounded-full bg-[var(--navy)] text-white text-xs font-semibold flex items-center justify-center">
              {(user?.name ?? "?").slice(0, 1)}
            </span>
            <span className="text-sm font-semibold text-[var(--ink)] truncate">{user?.name}</span>
          </div>
        )}
        {[
          { label: "비밀번호 변경", icon: KeyRound, onClick: () => setShowPassword(true) },
          { label: "로그아웃", icon: LogOut, onClick: handleLogout },
        ].map(({ label, icon: Icon, onClick }) => (
          <button
            key={label}
            type="button"
            onClick={onClick}
            title={rail ? label : undefined}
            aria-label={rail ? label : undefined}
            className={`w-full flex items-center gap-3 h-10 rounded-[10px] text-label font-medium text-[var(--ink-soft)] hover:bg-[var(--wash)] hover:text-[var(--ink)] transition-colors ${
              rail ? "justify-center" : "px-3"
            }`}
          >
            <Icon size={18} className="flex-shrink-0" />
            {!rail && label}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <ShellContext.Provider value={ctx}>
      <div className="min-h-[100dvh] bg-[var(--paper)] lg:flex">
        <aside
          className={`hidden lg:block sticky top-0 h-[100dvh] flex-shrink-0 bg-[var(--surface)] border-r border-[var(--line)] ${
            collapsed ? "w-[72px]" : "w-[264px]"
          }`}
        >
          {renderMenu(collapsed)}
        </aside>

        {mobileOpen && (
          <div className="lg:hidden fixed inset-0 z-[60]">
            <div className="absolute inset-0 bg-[#15181E]/40" onClick={() => setMobileOpen(false)} />
            <div role="dialog" aria-modal="true" aria-label="메뉴" className="absolute inset-y-0 left-0 w-[min(300px,86vw)] bg-[var(--surface)] shadow-[var(--shadow-pop)]">
              {renderMenu(false)}
            </div>
          </div>
        )}

        <div className="flex-1 min-w-0">{children}</div>
      </div>
      {showPassword && <ChangePasswordModal onClose={() => setShowPassword(false)} />}
    </ShellContext.Provider>
  );
}

function NavRow({
  item,
  rail,
  onNavigate,
  section,
}: {
  item: NavItem;
  rail: boolean;
  onNavigate: (href: string) => void;
  section: ContextSection | null;
}) {
  // 지금 있는 메뉴는 펼쳐 두고, 다른 메뉴도 화살표로 미리 펼쳐 볼 수 있다
  const [open, setOpen] = useState(item.active);
  useEffect(() => {
    setOpen(item.active);
  }, [item.active]);
  const Icon = item.icon;
  const hasChildren = !!item.children?.length;

  return (
    <li>
      <div
        className={`flex items-center rounded-[10px] transition-colors ${
          item.active ? "bg-[var(--navy-light)] text-[var(--navy)]" : "text-[var(--ink-soft)] hover:bg-[var(--wash)] hover:text-[var(--ink)]"
        }`}
      >
        <button
          type="button"
          onClick={() => onNavigate(item.href)}
          aria-current={item.active && !hasChildren ? "page" : undefined}
          title={rail ? item.label : undefined}
          aria-label={rail ? item.label : undefined}
          className={`flex-1 min-w-0 flex items-center gap-3 h-11 text-sm ${item.active ? "font-semibold" : "font-medium"} ${rail ? "justify-center" : "pl-3"}`}
        >
          <Icon size={20} strokeWidth={1.8} className="flex-shrink-0" />
          {!rail && <span className="truncate">{item.label}</span>}
        </button>
        {hasChildren && !rail && (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-label={`${item.label} 세부 메뉴 ${open ? "접기" : "펼치기"}`}
            className="flex items-center justify-center w-10 h-11 rounded-[10px]"
          >
            <ChevronDown size={16} className={`transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
        )}
      </div>
      {!rail && open && hasChildren && <SubList items={item.children!} onNavigate={onNavigate} />}
      {!rail && open && section && (
        <div className="mt-2 mb-1 ml-[22px] pl-3">
          <p className="px-3 py-1 text-micro font-semibold text-[var(--subtle)] truncate" title={section.title}>
            {section.title}
          </p>
          <SubList items={section.items} onNavigate={onNavigate} flush />
        </div>
      )}
    </li>
  );
}

function SubList({ items, onNavigate, flush = false }: { items: SubItem[]; onNavigate: (href: string) => void; flush?: boolean }) {
  return (
    <ul className={flush ? "" : "mt-1 mb-1 ml-[22px] pl-3 border-l border-[var(--line)]"}>
      {items.map((c) => (
        <li key={c.href + c.label}>
          <button
            type="button"
            onClick={() => onNavigate(c.href)}
            disabled={c.disabled}
            aria-current={c.active ? "page" : undefined}
            className={`w-full text-left h-9 pr-3 rounded-lg text-label truncate transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${c.depth ? "pl-6" : "pl-3"} ${
              c.active ? "font-semibold text-[var(--navy)] bg-[var(--wash)]" : "font-medium text-[var(--subtle)] hover:text-[var(--ink)] hover:bg-[var(--wash)]"
            }`}
          >
            {c.label}
          </button>
        </li>
      ))}
    </ul>
  );
}
