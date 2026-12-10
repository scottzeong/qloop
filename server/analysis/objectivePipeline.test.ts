import { describe, expect, it, vi } from "vitest";
import { ANALYSIS_LEASE_MS } from "./documentPipeline";
import {
  OBJECTIVE_UNITS_PER_STEP,
  runObjectiveStep,
  startObjectiveGeneration,
  type ObjectiveDeps,
  type ObjectiveJob,
  type ObjectiveJobStore,
  type ObjectiveOwner,
  type OwnerSnapshot,
} from "./objectivePipeline";
import type { ObjectiveDraft } from "../../shared/objectives";

const keyOf = (o: ObjectiveOwner) => `${o.type}:${o.id}`;

function memoryStore() {
  const jobs = new Map<string, ObjectiveJob>();
  const saved: Array<{ version: number; unitId: string; objectives: ObjectiveDraft[] }> = [];
  const store: ObjectiveJobStore = {
    async getJob(o) {
      const j = jobs.get(keyOf(o));
      return j ? { ...j, units: { ...j.units } } : null;
    },
    async createJob(o, version, units) {
      jobs.set(keyOf(o), { owner: o, version, phase: "generating", units, attempts: 0, leaseUntil: null, lastError: null });
    },
    async updateJob(o, patch) {
      const j = jobs.get(keyOf(o));
      if (j) jobs.set(keyOf(o), { ...j, ...patch });
    },
    async tryAcquireLease(o, now, leaseMs) {
      const j = jobs.get(keyOf(o));
      if (!j || (j.leaseUntil !== null && j.leaseUntil >= now)) return false;
      jobs.set(keyOf(o), { ...j, leaseUntil: now + leaseMs, attempts: j.attempts + 1 });
      return true;
    },
    async saveObjectives(_o, version, unit, objectives) {
      saved.push({ version, unitId: unit.unitId, objectives });
    },
  };
  return { store, jobs, saved };
}

const OWNER: ObjectiveOwner = { type: "document", id: 9 };

function snapshot(topicCount: number, overrides: Partial<OwnerSnapshot> = {}): OwnerSnapshot {
  return {
    title: "경제학 입문",
    selectedStructure: "tree",
    structureLocked: true,
    language: "ko",
    documentIds: [9],
    structure: {
      chapters: [
        {
          id: "c1",
          title: "장",
          topics: Array.from({ length: topicCount }, (_, i) => ({ id: `t${i + 1}`, title: `주제 ${i + 1}`, sourceChunkIdx: [0] })),
        },
      ],
    },
    ...overrides,
  };
}

/** 게이트를 통과하는 생성 결과 (근거 S1 하나, 짧은 단위라 2~4개) */
const validOutput = {
  objectives: ["가격과 수요", "대체효과"].map((t, i) => ({
    title: t,
    statement: `학습자는 ${t}를 근거와 함께 설명할 수 있다`,
    importance: i === 0 ? "core" : "supporting",
    sources: ["S1"],
    rubric: {
      L1: [{ text: `${t}의 정의를 자기 말로 설명한다`, critical: true }],
      L2: [{ text: `${t}가 성립하는 이유를 근거로 든다`, critical: true }],
      L3: [{ text: `새 상황에 ${t}를 적용해 예측한다`, critical: true }],
    },
  })),
};

function makeDeps(snap: OwnerSnapshot, overrides: Partial<ObjectiveDeps> = {}) {
  const { store, jobs, saved } = memoryStore();
  let clock = 9_000_000;
  const deps: ObjectiveDeps = {
    store,
    loadOwner: async () => snap,
    loadChunks: async () => new Map([[9, [{ idx: 0, text: "가격이 오르면 수요량이 줄어든다. 대체효과와 소득효과로 설명된다." }]]]),
    generate: vi.fn(async () => validOutput),
    review: vi.fn(async () => ({ ok: true, issues: [] })),
    now: () => clock,
    ...overrides,
  };
  return { deps, jobs, saved, advance: (ms: number) => (clock += ms) };
}

async function runAll(deps: ObjectiveDeps, max = 40) {
  let last;
  for (let i = 0; i < max; i++) {
    last = await runObjectiveStep(deps, OWNER);
    if (last.status !== "analyzing" && last.status !== "busy") return last;
  }
  throw new Error("did not finish");
}

describe("objective generation pipeline", () => {
  it("does not start when the structure is not confirmed", async () => {
    const { deps } = makeDeps(snapshot(2, { structureLocked: false }));
    expect(await startObjectiveGeneration(deps, OWNER)).toEqual({ started: false, total: 0 });
    expect(await runObjectiveStep(deps, OWNER)).toEqual({ status: "none" });
  });

  it("generates, passes the gate, reviews, approves and saves each unit", async () => {
    const { deps, saved } = makeDeps(snapshot(2));
    expect(await startObjectiveGeneration(deps, OWNER)).toEqual({ started: true, total: 2 });

    const r1 = await runObjectiveStep(deps, OWNER); // 생성 → drafted
    expect(r1).toMatchObject({ status: "analyzing", total: 2, approved: 0, pending: 2 });
    expect(deps.generate).toHaveBeenCalledTimes(2);
    expect(deps.review).not.toHaveBeenCalled();

    const r2 = await runObjectiveStep(deps, OWNER); // 점검 → approved
    expect(r2).toMatchObject({ status: "done", total: 2, approved: 2, fallback: 0, firstPass: 2 });
    expect(saved.map((s) => s.unitId)).toEqual(["t1", "t2"]);
    expect(saved[0].version).toBe(1);
    expect(saved[0].objectives[0].rubric.L1[0].id).toBe("L1-1");
  });

  it(`processes at most ${OBJECTIVE_UNITS_PER_STEP} units per request`, async () => {
    const { deps } = makeDeps(snapshot(10));
    await startObjectiveGeneration(deps, OWNER);
    await runObjectiveStep(deps, OWNER);
    expect(deps.generate).toHaveBeenCalledTimes(OBJECTIVE_UNITS_PER_STEP);
    const final = await runAll(deps);
    expect(final).toMatchObject({ status: "done", approved: 10 });
  });

  it("regenerates with gate issues as feedback", async () => {
    const generate = vi
      .fn()
      .mockResolvedValueOnce({ objectives: [] })
      .mockResolvedValue(validOutput);
    const { deps } = makeDeps(snapshot(1), { generate });
    await startObjectiveGeneration(deps, OWNER);
    await runObjectiveStep(deps, OWNER); // 게이트 실패
    await runObjectiveStep(deps, OWNER); // 재생성
    expect(generate.mock.calls[1][2].feedback?.join()).toContain("학습목표는");
    const final = await runAll(deps);
    expect(final).toMatchObject({ status: "done", approved: 1, firstPass: 0 });
  });

  it("sends review issues back to regeneration", async () => {
    const review = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, issues: ["L3-1은 원문에 없는 사실을 요구합니다"] })
      .mockResolvedValue({ ok: true, issues: [] });
    const { deps } = makeDeps(snapshot(1), { review });
    await startObjectiveGeneration(deps, OWNER);
    await runObjectiveStep(deps, OWNER); // 생성
    await runObjectiveStep(deps, OWNER); // 점검 실패 → pending
    await runObjectiveStep(deps, OWNER); // 재생성
    expect((deps.generate as any).mock.calls[1][2].feedback).toEqual(["L3-1은 원문에 없는 사실을 요구합니다"]);
    expect(await runAll(deps)).toMatchObject({ status: "done", approved: 1 });
  });

  it("falls back after three failed generations", async () => {
    const { deps, saved } = makeDeps(snapshot(1), { generate: vi.fn(async () => ({ objectives: [] })) });
    await startObjectiveGeneration(deps, OWNER);
    const final = await runAll(deps);
    expect(final).toMatchObject({ status: "done", approved: 0, fallback: 1 });
    expect(deps.generate).toHaveBeenCalledTimes(3);
    expect(saved).toEqual([]);
  });

  it("falls back without calling AI when a unit has no source text", async () => {
    const snap = snapshot(1);
    (snap.structure as any).chapters[0].topics[0].sourceChunkIdx = [];
    (snap.structure as any).chapters[0].topics[0].title = "원문에 없는 제목";
    const { deps } = makeDeps(snap);
    await startObjectiveGeneration(deps, OWNER);
    expect(await runObjectiveStep(deps, OWNER)).toMatchObject({ status: "done", fallback: 1 });
    expect(deps.generate).not.toHaveBeenCalled();
  });

  it("counts AI exceptions and falls back after three", async () => {
    const { deps } = makeDeps(snapshot(1), {
      generate: vi.fn(async () => {
        throw new Error("rate limited");
      }),
    });
    await startObjectiveGeneration(deps, OWNER);
    expect(await runAll(deps)).toMatchObject({ status: "done", fallback: 1 });
  });

  it("cancels when the structure is unlocked or changed", async () => {
    const snap = snapshot(2);
    const { deps } = makeDeps(snap);
    await startObjectiveGeneration(deps, OWNER);
    snap.structureLocked = false;
    expect(await runObjectiveStep(deps, OWNER)).toEqual({ status: "cancelled" });
  });

  it("returns busy while another request holds the lease", async () => {
    const { deps, advance } = makeDeps(snapshot(1));
    await startObjectiveGeneration(deps, OWNER);
    await deps.store.tryAcquireLease(OWNER, deps.now(), ANALYSIS_LEASE_MS);
    expect((await runObjectiveStep(deps, OWNER)).status).toBe("busy");
    advance(ANALYSIS_LEASE_MS + 1);
    expect((await runObjectiveStep(deps, OWNER)).status).toBe("analyzing");
  });

  it("starts a new version when generation is restarted", async () => {
    const { deps, jobs } = makeDeps(snapshot(1));
    await startObjectiveGeneration(deps, OWNER);
    await runAll(deps);
    await startObjectiveGeneration(deps, OWNER);
    expect(jobs.get("document:9")).toMatchObject({ version: 2, phase: "generating" });
  });
});
