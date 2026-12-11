/**
 * 튜토리얼 종료 리포트 (2026-12-11).
 * 일반 요약 대신, 튜터가 이번 튜토리얼에서 학습자가 스스로 세운 생각·이해의 발전·연결·다음 과제를
 * 숙달 상태(어느 목표를 어느 수준까지, 힌트 도움 여부, 미달)와 실제 대화에 근거해 정리한다.
 */
import { RUBRIC_LEVELS, type RubricLevel } from "../../shared/objectives";
import { koreanStyleFor } from "./koreanStyle";
import { initialObjectiveState, isAssisted, requiredLevels, type LevelState } from "./rules";
import type { UnitMastery, UnitObjective } from "./store";

const LEVEL_LABEL: Record<RubricLevel, string> = { L1: "기초 이해", L2: "심화 추론", L3: "응용" };

function levelStatusLabel(ls: LevelState): string {
  if (ls.status === "passed") return isAssisted(ls) ? "힌트 도움으로 통과" : "스스로 통과";
  if (ls.status === "gap") return "아직 기준 미달";
  if (ls.status === "skipped") return "평가 불가";
  return "다루지 못함";
}

/** 목표별 수준 상태 요약 (리포트 입력) */
export function masteryStatusLines(objectives: UnitObjective[], mastery: UnitMastery): string[] {
  return objectives.map((o) => {
    const st = mastery.states[o.id] ?? initialObjectiveState();
    const levels = RUBRIC_LEVELS.filter((lv) => requiredLevels(o.importance).includes(lv))
      .map((lv) => `${LEVEL_LABEL[lv]}: ${levelStatusLabel(st.levels[lv])}`)
      .join(" / ");
    const conn = o.notes?.connections.length ? ` (핵심 연결: ${o.notes.connections.join("; ")})` : "";
    return `- ${o.title} — ${levels}${conn}`;
  });
}

export function buildTutorialReportPrompt(opts: {
  unitTitle: string;
  languageName: string;
  objectives: UnitObjective[];
  mastery: UnitMastery;
  conversation: Array<{ role: string; content: string }>;
}): { system: string; user: string } {
  const system = `You are the professor-level tutor who has just finished a one-to-one tutorial (Oxford/Cambridge supervision style) with this learner. Write the end-of-tutorial report for the learner, in ${opts.languageName}, in a warm but intellectually serious voice, speaking directly to the learner (in Korean: 해요체; never "학습자", "귀하").
Use these markdown sections, in this order (Korean headings when writing Korean):
### 이번에 스스로 세운 생각
2-4 bullets: the key ideas the learner worked out IN THEIR OWN WORDS — quote or closely echo their actual formulations from the conversation, in content terms.
### 이해가 깊어진 과정
2-3 sentences: how their understanding moved (basic understanding → reasoning → application), including a turning point where they revised a view, if there was one.
### 연결
1-3 bullets: connections between ideas the learner made, and an important connection not yet made (if any).
### 다음에 붙잡을 지점
1-3 bullets for parts below the standard or passed only with a hint: say WHAT to think through next, as a direction — do not lecture the full answer.
### 생각해 볼 질문
ONE open question that extends the unit's ideas to a new situation, for the learner to think about on their own.
${koreanStyleFor(opts.languageName)}
Rules: base everything ONLY on the status list and the conversation — never invent what the learner said; no scores, no percentages, no generic praise ("잘했어요" alone); at most about 300 words in total.`;
  const convo = opts.conversation
    .map((m) => `[${m.role === "ai" ? "튜터" : "학습자"}]: ${m.content.slice(0, 700)}`)
    .join("\n")
    .slice(-14000);
  const user = `Learning unit: "${opts.unitTitle}"

STATUS BY OBJECTIVE (from the tutor's records):
${masteryStatusLines(opts.objectives, opts.mastery).join("\n")}

TUTORIAL CONVERSATION:
${convo}`;
  return { system, user };
}
