import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Streamdown } from "streamdown";
import { trpc } from "@/lib/trpc";
import { LEVEL_LABELS, LevelBar, LevelSteps, type LevelView } from "./MasteryLevels";

type Objective = { id: string; title: string; levels: LevelView[]; passed: boolean };

/** 지금 다루는 학습 목표와 숙달 단계, 이 단원의 다른 목표 */
export function SessionProgressPanel({
  topicTitle,
  objectives,
  current,
  progress,
  progressLabel,
}: {
  topicTitle: string;
  objectives: Objective[];
  current: { objectiveId: string; level: string } | null;
  progress: number;
  progressLabel: string;
}) {
  // 남은 칸이 없으면(통합 질문·완료) 마지막 목표를 보여 준다
  const focus = objectives.find((o) => o.id === current?.objectiveId) ?? objectives[objectives.length - 1];
  const others = objectives.filter((o) => o !== focus);
  return (
    <>
      <div>
        <p className="q-eyebrow text-[var(--navy)] mb-2">{focus ? "학습 목표" : "학습 단원"}</p>
        <h2 className="text-lg font-semibold">{focus?.title ?? topicTitle}</h2>
      </div>
      <div>
        <div className="flex items-center justify-between text-label font-semibold mb-2">
          <span>단원 진도</span>
          <span className="tabular-nums text-[var(--navy)]">{progressLabel}</span>
        </div>
        <div className="h-2 rounded-full bg-[var(--line)] overflow-hidden" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="단원 진도">
          <div className="h-full rounded-full bg-[var(--navy)] transition-all duration-500" style={{ width: `${progress}%` }} />
        </div>
      </div>
      {focus && (
        <div>
          <p className="text-label font-semibold mb-3">숙달 단계</p>
          <LevelSteps levels={focus.levels} currentLevel={current?.objectiveId === focus.id ? current.level : null} />
        </div>
      )}
      {others.length > 0 && (
        <div className="border-t border-[var(--line)] pt-6">
          <p className="text-label font-semibold mb-3">이 단원의 다른 목표</p>
          <ul className="space-y-4">
            {others.map((o) => (
              <li key={o.id}>
                <p className="text-sm text-[var(--ink-soft)] mb-2">{o.title}</p>
                <LevelBar levels={o.levels} currentLevel={null} />
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-[var(--subtle)]">칸은 {Object.values(LEVEL_LABELS).join(" → ")} 순서입니다.</p>
        </div>
      )}
    </>
  );
}

/** 튜터가 근거로 인정한 내 말, 관련 원문, 이번 세션 기록. 채점 기준은 정답을 드러내므로 보여 주지 않는다 */
export function SessionNotesPanel({
  sessionId,
  isOpen,
  isMastery,
  quotes,
  questions,
  answers,
  assisted,
  summary,
}: {
  sessionId: number;
  /** Open QLoop: 함께 쓰는 인터넷 자료를 보여 준다 */
  isOpen: boolean;
  isMastery: boolean;
  quotes: Array<{ text: string; status: "met" | "partial" }>;
  questions: number;
  answers: number;
  assisted: number | null;
  summary: string | null;
}) {
  const [showSource, setShowSource] = useState(false);
  const { data: source, isLoading } = trpc.session.unitSource.useQuery({ sessionId }, { enabled: isMastery && showSource, staleTime: Infinity });
  const { data: web } = trpc.session.webNotes.useQuery({ sessionId }, { enabled: isMastery && isOpen });
  const stats: Array<[string, number]> = [["질문", questions], ["답변", answers]];
  if (assisted !== null) stats.push(["힌트 도움", assisted]);

  return (
    <div className="space-y-7">
      {summary && (
        <section>
          <h2 className="text-lg font-semibold mb-3">학습 요약</h2>
          <div className="text-sm text-[var(--ink-soft)] [&_p]:mb-3">
            <Streamdown>{summary}</Streamdown>
          </div>
        </section>
      )}
      {isMastery && (
        <section>
          <h2 className="text-lg font-semibold mb-1">지금까지 확인된 생각</h2>
          <p className="text-sm text-[var(--ink-soft)] mb-4">
            {quotes.length > 0 ? "이 목표에서 튜터가 근거로 인정한 내 말입니다." : "답변에서 이해가 드러난 부분을 이곳에 모아 둡니다."}
          </p>
          {quotes.length > 0 && (
            <ul className="space-y-3">
              {quotes.map((q) => (
                <li key={q.text} className="flex items-start gap-2.5 text-sm">
                  <span
                    className={`flex-shrink-0 mt-1 px-2 text-micro font-semibold rounded-full ${
                      q.status === "met" ? "bg-[var(--success-light)] text-[var(--success)]" : "bg-[var(--wash)] text-[var(--ink-soft)]"
                    }`}
                  >
                    {q.status === "met" ? "확인" : "탐구 중"}
                  </span>
                  <span className="min-w-0 text-[var(--ink)]">“{q.text}”</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {isMastery && (
        <section className="border-t border-[var(--line)] pt-6">
          <button type="button" onClick={() => setShowSource((v) => !v)} aria-expanded={showSource} className="w-full flex items-center justify-between gap-3 min-h-10 text-left">
            <span className="text-base font-semibold">관련 원문</span>
            <span className="flex items-center gap-1 text-label font-semibold text-[var(--navy)]">
              {showSource ? "접기" : "펼쳐 보기"}
              <ChevronDown size={16} className={`transition-transform ${showSource ? "rotate-180" : ""}`} />
            </span>
          </button>
          {showSource ? (
            <div className="mt-3 max-h-[420px] overflow-y-auto px-4 py-4 rounded-xl bg-[var(--wash-2)] border border-[var(--line)] text-sm text-[var(--ink-soft)] whitespace-pre-wrap">
              {isLoading ? "원문을 불러오는 중입니다." : source?.text || "이 단원과 연결된 원문을 찾지 못했습니다."}
            </div>
          ) : (
            <p className="text-xs text-[var(--subtle)]">먼저 스스로 떠올려 본 뒤 확인하면 더 오래 기억됩니다.</p>
          )}
        </section>
      )}
      {isMastery && isOpen && web && (
        <section className="border-t border-[var(--line)] pt-6">
          <h2 className="text-base font-semibold mb-1">인터넷 자료</h2>
          <p className="text-xs text-[var(--subtle)] mb-3">
            {web.notes.length > 0 ? "튜터가 질문의 사례를 만들 때 참고합니다. 채점은 올린 자료를 기준으로 합니다." : "관련 자료를 찾지 못해 올린 자료만으로 학습합니다."}
          </p>
          <ul className="space-y-4">
            {web.notes.map((n) => (
              <li key={n.text} className="text-sm text-[var(--ink-soft)]">
                <p>{n.text}</p>
                <p className="mt-1 flex flex-wrap gap-x-3">
                  {n.sources.map((s) => (
                    <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-[var(--navy)] underline underline-offset-2 break-all">
                      {s.title}
                    </a>
                  ))}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className={isMastery || summary ? "border-t border-[var(--line)] pt-6" : ""}>
        <h2 className="text-base font-semibold mb-3">이번 세션</h2>
        <dl className="grid grid-cols-3 gap-3">
          {stats.map(([label, value]) => (
            <div key={label} className="flex flex-col-reverse">
              <dt className="text-xs text-[var(--subtle)]">{label}</dt>
              <dd className="text-xl font-bold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
