import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";

const updates: Array<Record<string, unknown>> = [];

vi.mock("./db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./db")>()),
  getDb: async () => ({
    update: () => ({
      set: (data: Record<string, unknown>) => ({
        where: async () => {
          updates.push(data);
        },
      }),
    }),
  }),
}));

import { appRouter } from "./routers";

type Role = "user" | "instructor" | "admin" | "superadmin";
const callerFor = (role: Role) =>
  appRouter.createCaller({ user: { id: 1, openId: "sample", role }, req: { headers: {} }, res: {} } as unknown as TrpcContext);

/** 관리자 설정을 저장하는 요청들 */
const saves: Record<string, (role: Role) => Promise<unknown>> = {
  "질문 유형": (role) => callerFor(role).socratic.updateQuestionType({ id: 1, displayName: "정의 질문", promptInstruction: "사례로 시작" }),
  "평가 요소": (role) => callerFor(role).socratic.updateEvaluationDimension({ id: 1, displayName: "명확성" }),
  "가중치": (role) => callerFor(role).socratic.updateWeights({ questionTypeId: 1, weights: [{ evaluationDimensionId: 1, weight: 100 }] }),
};

describe("관리자 설정 저장 권한", () => {
  beforeEach(() => {
    updates.length = 0;
  });

  for (const [name, save] of Object.entries(saves)) {
    it.each(["admin", "superadmin"] as const)(`${name}: %s는 저장할 수 있다`, async (role) => {
      await save(role);
      expect(updates).toHaveLength(1);
    });

    it(`${name}: 일반 사용자는 저장할 수 없다`, async () => {
      await expect(save("user")).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(updates).toHaveLength(0);
    });
  }

  it("수정한 내용이 그대로 저장된다", async () => {
    await saves["질문 유형"]("superadmin");
    expect(updates[0]).toEqual({ displayName: "정의 질문", promptInstruction: "사례로 시작" });
  });
});

describe("학습 품질 점검 권한", () => {
  it.each(["user", "instructor"] as const)("%s는 학습목표·채점 기준과 채점 점검을 볼 수 없다", async (role) => {
    const { quality } = callerFor(role);
    for (const call of [() => quality.objectives(), () => quality.reviewStatus(), () => quality.sample({ evaluationId: 1 }), () => quality.saveReview({ evaluationId: 1, judgments: {} }), () => quality.removeReview({ id: 1 })]) {
      await expect(call()).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
  });
});

describe("가입과 관리자 권한 제한", () => {
  beforeEach(() => {
    updates.length = 0;
  });

  it("신규 가입을 받지 않는 동안에는 직접 요청해도 거부한다", async () => {
    const guest = appRouter.createCaller({ user: null, req: { headers: {} }, res: {} } as unknown as TrpcContext);
    await expect(guest.auth.register({ email: "new@example.com", password: "sample-pass", name: "새 사용자" })).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "지금은 신규 가입을 받지 않습니다.",
    });
  });

  it.each(["admin", "superadmin"])("슈퍼관리자도 다른 사람에게 %s 권한을 줄 수 없다", async (role) => {
    await expect(callerFor("superadmin").auth.updateUserRole({ openId: "other", role: role as "user" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(updates).toHaveLength(0);
  });

  it("교수자 역할은 줄 수 있다", async () => {
    await callerFor("superadmin").auth.updateUserRole({ openId: "other", role: "instructor" });
    expect(updates).toEqual([{ role: "instructor" }]);
  });
});
