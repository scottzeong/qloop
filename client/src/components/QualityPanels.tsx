import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { RubricLevel } from "@shared/objectives";
import { JUDGMENTS, JUDGMENT_LABELS, REVIEW_TARGET, compareJudgment, type Judgment, type ReviewSnapshot, type Verdict } from "@shared/gradingReview";

const LEVEL_LABELS: Record<RubricLevel, string> = { L1: "기초 이해", L2: "심화 추론", L3: "응용" };
const LEVELS: RubricLevel[] = ["L1", "L2", "L3"];
const FAIL_REASONS: Record<string, string> = {
  no_source: "근거로 삼을 원문이 부족해 학습목표를 만들지 못했습니다.",
  quality: "만든 학습목표가 품질 점검을 통과하지 못했습니다.",
  ai_error: "AI 연결 오류로 학습목표를 만들지 못했습니다.",
};
const VERDICT: Record<Verdict, { label: string; badge: string }> = {
  same: { label: "일치", badge: "pm-badge-green" },
  lenient: { label: "AI가 후함", badge: "pm-badge-amber" },
  strict: { label: "AI가 박함", badge: "pm-badge-red" },
  rubric: { label: "기준 문제", badge: "pm-badge-indigo" },
};

// ── 학습목표·채점 기준 ─────────────────────────────────────────────────────
export function ObjectiveBrowser() {
  const { data, isLoading, error } = trpc.quality.objectives.useQuery();
  const [picked, setPicked] = useState<string | null>(null);
  if (isLoading) return <p className="text-sm text-[var(--subtle)]">불러오는 중...</p>;
  if (error) return <p className="text-sm text-[var(--danger)]">불러오지 못했습니다. {error.message}</p>;
  const owners = data?.owners ?? [];
  if (owners.length === 0) return <div className="pm-card q-empty">아직 만들어진 학습목표가 없습니다. 자료의 학습 구조를 확정하고 학습을 시작하면 여기에 나타납니다.</div>;
  const keyOf = (o: (typeof owners)[number]) => `${o.type}:${o.id}`;
  const owner = owners.find((o) => keyOf(o) === picked) ?? owners[0];
  const theta = data!.theta;

  return (
    <div className="space-y-6">
      <div className="text-sm text-[var(--subtle)] leading-relaxed">
        <p>튜터가 질문을 만들고 답변을 판정할 때 쓰는 기준입니다. 학습자에게는 보이지 않습니다.</p>
        <p>
          단계별 기준을 {LEVELS.map((l) => `${LEVEL_LABELS[l]} ${Math.round(theta[l] * 100)}%`).join(", ")} 이상 충족하면 통과합니다. ‘필수’ 기준은 반드시 충족해야 합니다.
        </p>
      </div>
      <label className="block max-w-xl">
        <span className="pm-label mb-1 block">자료</span>
        <select className="pm-input text-sm" value={keyOf(owner)} onChange={(e) => setPicked(e.target.value)}>
          {owners.map((o) => (
            <option key={keyOf(o)} value={keyOf(o)}>
              {o.type === "group" ? "[그룹] " : ""}
              {o.title}
            </option>
          ))}
        </select>
      </label>
      {owner.units.map((unit) => (
        <section key={unit.unitId} className="pm-card p-6">
          <h2 className="text-lg font-semibold mb-4">{unit.title}</h2>
          {unit.failed && <p className="text-sm text-[var(--danger)]">{FAIL_REASONS[unit.failed]}</p>}
          <div className="divide-y divide-[var(--line)]">
            {unit.objectives.map((o) => (
              <article key={o.id} className="py-5 first:pt-0 last:pb-0">
                <div className="flex items-center gap-2 mb-1">
                  <h3 className="text-base font-semibold">{o.title}</h3>
                  <span className={`pm-badge ${o.importance === "core" ? "pm-badge-indigo" : "pm-badge-gray"}`}>{o.importance === "core" ? "핵심" : "보조"}</span>
                </div>
                <p className="text-sm text-[var(--ink-soft)] mb-4">{o.statement}</p>
                <div className="grid gap-5 lg:grid-cols-3">
                  {LEVELS.map((level) => (
                    <div key={level}>
                      <p className="text-sm font-semibold text-[var(--navy)] mb-2">{LEVEL_LABELS[level]}</p>
                      <ul className="space-y-2 text-sm text-[var(--ink-soft)]">
                        {o.rubric[level].map((c) => (
                          <li key={c.id}>
                            {c.critical && <strong className="text-[var(--danger)] font-semibold">필수 </strong>}
                            {c.text}
                          </li>
                        ))}
                        {o.rubric[level].length === 0 && <li className="text-[var(--subtle)]">기준 없음</li>}
                      </ul>
                    </div>
                  ))}
                </div>
                <NoteList title="예상 오개념" items={o.misconceptions} />
                <NoteList title="연결해 볼 개념" items={o.connections} />
              </article>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function NoteList({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="mt-4">
      <p className="text-sm font-semibold mb-1">{title}</p>
      <ul className="list-disc pl-5 text-sm text-[var(--ink-soft)] space-y-1">
        {items.map((t) => <li key={t}>{t}</li>)}
      </ul>
    </div>
  );
}

// ── 채점 점검 ──────────────────────────────────────────────────────────────
export function GradingReview() {
  const utils = trpc.useUtils();
  const { data: status, isLoading, error } = trpc.quality.reviewStatus.useQuery();
  const [skipped, setSkipped] = useState<number[]>([]);
  const [result, setResult] = useState<{ snapshot: ReviewSnapshot; judgments: Record<string, Judgment> } | null>(null);
  const remove = trpc.quality.removeReview.useMutation({
    onSuccess: () => utils.quality.reviewStatus.invalidate(),
    onError: (e) => toast.error(e.message),
  });
  if (isLoading) return <p className="text-sm text-[var(--subtle)]">불러오는 중...</p>;
  if (error || !status) return <p className="text-sm text-[var(--danger)]">불러오지 못했습니다. {error?.message}</p>;

  const queue = [...status.pending.filter((id) => !skipped.includes(id)), ...skipped.filter((id) => status.pending.includes(id))];
  const { stats } = status;
  return (
    <div className="space-y-6">
      <p className="text-sm text-[var(--subtle)] leading-relaxed max-w-3xl">
        지난 답변을 직접 판정해 AI 채점과 얼마나 일치하는지 확인합니다. 판정이 끌려가지 않도록 AI의 결과는 저장한 뒤에 보여 줍니다. {REVIEW_TARGET}개 이상 판정해야 일치율을 믿고 볼 수 있습니다.
      </p>

      <section className="pm-card p-6">
        <div className="flex flex-wrap gap-x-10 gap-y-4">
          <Figure label="판정한 답변" value={`${status.reviewed}개`} />
          <Figure label="남은 답변" value={`${status.pending.length}개`} />
          <Figure label="기준별 일치율" value={stats.agreement === null ? "—" : `${stats.agreement}%`} />
          <Figure label="AI가 후함" value={`${stats.lenient}건`} />
          <Figure label="AI가 박함" value={`${stats.strict}건`} />
          <Figure label="기준 문제" value={`${stats.rubric}건`} />
        </div>
        {stats.total > 0 && (
          <p className="text-sm text-[var(--subtle)] mt-4">
            {status.byLevel.filter((l) => l.total > 0).map((l) => `${LEVEL_LABELS[l.level]} ${l.agreement}% (${l.total}건)`).join(" · ")}
            {status.reviewed < REVIEW_TARGET && ` · 아직 ${REVIEW_TARGET - status.reviewed}개가 더 필요해 참고용입니다.`}
          </p>
        )}
      </section>

      {result ? (
        <section className="pm-card p-6">
          <h2 className="text-lg font-semibold mb-4">판정 비교</h2>
          <Comparison {...result} />
          <button className="rounded-lg bg-[var(--navy)] text-white px-4 py-2.5 text-sm font-semibold hover:bg-[var(--navy-dark)] disabled:opacity-40 transition-colors mt-5" onClick={() => setResult(null)}>
            {queue.length > 0 ? "다음 답변" : "닫기"}
          </button>
        </section>
      ) : queue.length > 0 ? (
        <JudgeForm
          key={queue[0]}
          evaluationId={queue[0]}
          canSkip={queue.length > 1}
          onSkip={() => setSkipped((s) => [...s.filter((id) => id !== queue[0]), queue[0]])}
          onSaved={(r) => {
            setResult(r);
            utils.quality.reviewStatus.invalidate();
          }}
        />
      ) : (
        <div className="pm-card q-empty">판정할 답변이 없습니다. 학습을 더 진행하면 새 답변이 여기에 나타납니다.</div>
      )}

      {status.reviews.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold mb-3">판정한 답변</h2>
          <div className="space-y-2.5">
            {status.reviews.map((r) => (
              <ReviewedItem key={r.id} review={r} removing={remove.isPending} onRemove={() => remove.mutate({ id: r.id })} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-2xl font-bold">{value}</p>
      <p className="text-sm text-[var(--subtle)]">{label}</p>
    </div>
  );
}

function JudgeForm({ evaluationId, canSkip, onSkip, onSaved }: {
  evaluationId: number;
  canSkip: boolean;
  onSkip: () => void;
  onSaved: (r: { snapshot: ReviewSnapshot; judgments: Record<string, Judgment> }) => void;
}) {
  const { data: s, error } = trpc.quality.sample.useQuery({ evaluationId });
  const [judgments, setJudgments] = useState<Record<string, Judgment>>({});
  const [note, setNote] = useState("");
  const [showSource, setShowSource] = useState(false);
  const save = trpc.quality.saveReview.useMutation({ onSuccess: onSaved, onError: (e) => toast.error(e.message) });
  const skip = canSkip && <button className="text-sm font-semibold text-[var(--subtle)] hover:text-[var(--ink)] disabled:opacity-50" onClick={onSkip}>나중에 하기</button>;
  if (error) return <div className="pm-card p-6 text-sm text-[var(--danger)]">{error.message} {skip}</div>;
  if (!s) return <div className="pm-card p-6 text-sm text-[var(--subtle)]">답변을 불러오는 중...</div>;
  const complete = s.checkpoints.every((c) => judgments[c.id]);

  return (
    <section className="pm-card p-6 grid gap-8 xl:grid-cols-2">
      <div className="space-y-5 min-w-0">
        <div>
          <p className="text-sm text-[var(--subtle)]">{s.unitTitle} · {LEVEL_LABELS[s.level]}</p>
          <h2 className="text-lg font-semibold">{s.objectiveTitle}</h2>
          <p className="text-sm text-[var(--ink-soft)] mt-1">{s.statement}</p>
        </div>
        {s.earlier.length > 0 && (
          <Block title="앞선 답변 (같은 목표와 단계, 함께 인정합니다)">
            {s.earlier.map((e, i) => (
              <div key={i} className="mb-3 last:mb-0">
                <p className="text-[var(--subtle)] whitespace-pre-wrap">{e.question}</p>
                <p className="whitespace-pre-wrap">{e.answer}</p>
              </div>
            ))}
          </Block>
        )}
        <Block title="질문">
          {s.hint && <p className="whitespace-pre-wrap text-[var(--subtle)] mb-2">함께 준 힌트: {s.hint}</p>}
          <p className="whitespace-pre-wrap">{s.question}</p>
        </Block>
        <div className="rounded-xl bg-[var(--navy-light)] p-4">
          <p className="text-sm font-semibold mb-1">답변</p>
          <p className="text-base whitespace-pre-wrap">{s.answer}</p>
        </div>
        <div>
          <button className="text-sm font-semibold text-[var(--navy)] inline-flex items-center gap-1" aria-expanded={showSource} onClick={() => setShowSource(!showSource)}>
            근거 원문 {showSource ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
          {showSource && <p className="mt-2 text-sm text-[var(--ink-soft)] whitespace-pre-wrap max-h-80 overflow-y-auto">{s.sourceText || "원문을 찾을 수 없습니다."}</p>}
        </div>
      </div>

      <div className="space-y-5 min-w-0">
        <p className="text-sm text-[var(--subtle)]">답변이 각 기준을 얼마나 보여 주는지 고르세요. 용어를 몰라도 뜻이 드러나면 충족입니다.</p>
        {s.checkpoints.map((c) => (
          <fieldset key={c.id}>
            <legend className="text-base mb-2">
              {c.critical && <strong className="text-[var(--danger)] font-semibold">필수 </strong>}
              {c.text}
            </legend>
            <div className="flex flex-wrap gap-2">
              {JUDGMENTS.map((j) => (
                <label key={j} className={`cursor-pointer rounded-lg border px-3 py-2 text-sm font-semibold focus-within:ring-2 focus-within:ring-[var(--navy)]/40 ${judgments[c.id] === j ? "border-[var(--navy)] bg-[var(--navy)] text-white" : "border-[var(--line-strong)] text-[var(--ink-soft)] hover:border-[var(--navy)]"}`}>
                  <input type="radio" className="sr-only" name={`${evaluationId}-${c.id}`} checked={judgments[c.id] === j} onChange={() => setJudgments({ ...judgments, [c.id]: j })} />
                  {JUDGMENT_LABELS[j]}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <label className="block">
          <span className="text-sm font-semibold mb-1 block">메모 (선택)</span>
          <textarea className="pm-input text-sm h-20 resize-y" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="그렇게 판정한 이유나 기준의 문제점" />
        </label>
        <div className="flex items-center gap-3">
          <button className="rounded-lg bg-[var(--navy)] text-white px-4 py-2.5 text-sm font-semibold hover:bg-[var(--navy-dark)] disabled:opacity-40 transition-colors" disabled={!complete || save.isPending} onClick={() => save.mutate({ evaluationId, judgments, note })}>
            {save.isPending ? "저장 중..." : "저장하고 AI 판정 보기"}
          </button>
          {skip}
        </div>
      </div>
    </section>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="text-sm">
      <p className="font-semibold mb-1">{title}</p>
      {children}
    </div>
  );
}

function Comparison({ snapshot, judgments }: { snapshot: ReviewSnapshot; judgments: Record<string, Judgment> }) {
  return (
    <ul className="divide-y divide-[var(--line)]">
      {snapshot.checkpoints.map((c) => {
        const v = VERDICT[compareJudgment(snapshot.ai[c.id], judgments[c.id])];
        return (
          <li key={c.id} className="py-3 first:pt-0 text-sm">
            <p className="mb-1">{c.text}</p>
            <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[var(--ink-soft)]">
              <span className={`pm-badge ${v.badge}`}>{v.label}</span>
              <span>내 판정: {JUDGMENT_LABELS[judgments[c.id]]}</span>
              <span>AI 판정: {JUDGMENT_LABELS[snapshot.ai[c.id]]}</span>
            </p>
          </li>
        );
      })}
    </ul>
  );
}

function ReviewedItem({ review, removing, onRemove }: {
  review: { note: string | null; snapshot: ReviewSnapshot; judgments: Record<string, Judgment> };
  removing: boolean;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { snapshot, judgments } = review;
  const verdicts = snapshot.checkpoints.map((c) => compareJudgment(snapshot.ai[c.id], judgments[c.id]));
  const differing = Array.from(new Set(verdicts.filter((v) => v !== "same")));
  return (
    <article className="pm-card">
      <button className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="min-w-0">
          <span className="block text-sm font-semibold truncate">{snapshot.answer}</span>
          <span className="block text-sm text-[var(--subtle)] truncate">{snapshot.objectiveTitle} · {LEVEL_LABELS[snapshot.level]}</span>
        </span>
        <span className="flex items-center gap-2 flex-shrink-0">
          {(differing.length > 0 ? differing : (["same"] as Verdict[])).map((v) => <span key={v} className={`pm-badge ${VERDICT[v].badge}`}>{VERDICT[v].label}</span>)}
          {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </span>
      </button>
      {open && (
        <div className="px-5 pb-5 space-y-4 border-t border-[var(--line)] pt-4">
          <Block title="질문"><p className="whitespace-pre-wrap">{snapshot.question}</p></Block>
          <Block title="답변"><p className="whitespace-pre-wrap">{snapshot.answer}</p></Block>
          <Comparison snapshot={snapshot} judgments={judgments} />
          {review.note && <Block title="메모"><p className="whitespace-pre-wrap">{review.note}</p></Block>}
          <button className="text-sm font-semibold text-[var(--subtle)] hover:text-[var(--ink)] disabled:opacity-50" disabled={removing} onClick={onRemove}>이 판정을 지우고 다시 하기</button>
        </div>
      )}
    </article>
  );
}
