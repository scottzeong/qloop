import type { ReactNode } from "react";
import { ArrowLeft, Menu } from "lucide-react";
import { useLocation } from "wouter";
import Wordmark from "./Wordmark";
import { useAppShell } from "./AppShell";

interface PageHeaderProps {
  title?: string;
  /** 상위 화면이 있는 세부 화면(자료·그룹·세션)만 지정한다. 지정하면 넓은 화면에서도 위쪽 띠가 보인다 */
  backTo?: string;
  backLabel?: string;
  /** 이 화면에서만 쓰는 동작 버튼. 화면 이동 메뉴는 왼쪽 메뉴바(AppShell)에 둔다 */
  actions?: ReactNode;
}

/** 화면 위쪽 띠: 현재 위치와 동작 버튼. 좁은 화면에서는 메뉴 여는 버튼도 여기에 있다 */
export default function PageHeader({ title, backTo, backLabel = "뒤로", actions }: PageHeaderProps) {
  const [, navigate] = useLocation();
  const { openMenu } = useAppShell();

  return (
    <header
      className={`sticky top-0 z-40 bg-[var(--surface)] border-b border-[var(--line)] ${backTo ? "" : "lg:hidden"}`}
    >
      <div className="min-h-16 px-4 sm:px-6 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="flex items-center gap-3 min-w-0 max-w-full">
          <button
            type="button"
            onClick={openMenu}
            aria-label="메뉴 열기"
            className="lg:hidden flex items-center justify-center w-11 h-11 -ml-2 rounded-lg text-[var(--ink-soft)] hover:bg-[var(--wash)]"
          >
            <Menu size={20} />
          </button>
          {backTo ? (
            <>
              <button
                type="button"
                onClick={() => navigate(backTo)}
                aria-label={`${backLabel}(으)로 돌아가기`}
                className="flex-shrink-0 flex items-center justify-center w-10 h-10 rounded-[10px] border border-[var(--line)] text-[var(--ink-soft)] hover:bg-[var(--wash-2)] hover:border-[var(--line-strong)] transition-colors"
              >
                <ArrowLeft size={18} />
              </button>
              <nav aria-label="현재 위치" className="flex items-center gap-2 min-w-0 text-label">
                <button
                  type="button"
                  onClick={() => navigate(backTo)}
                  className="hidden sm:block flex-shrink-0 max-w-[16rem] truncate font-medium text-[var(--subtle)] hover:text-[var(--ink)] transition-colors"
                >
                  {backLabel}
                </button>
                <span aria-hidden="true" className="hidden sm:block text-[var(--faint)]">/</span>
                <span className="font-semibold text-[var(--ink)] truncate max-w-[28rem]">{title}</span>
              </nav>
            </>
          ) : (
            <Wordmark />
          )}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}
