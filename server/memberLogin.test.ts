import { afterEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";
import { hashPassword } from "./_core/password";

let account: Record<string, unknown>;

vi.mock("./db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./db")>()),
  getUserByOpenId: async () => account,
  getDb: async () => ({
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [account] }) }) }),
  }),
}));

import { sdk } from "./_core/sdk";
import { appRouter } from "./routers";
import { canUseService } from "../shared/roles";

const PASSWORD = "sample-pass";

async function login(role: string, password = PASSWORD) {
  account = { id: 2, openId: "sample", name: "예시", role, passwordHash: await hashPassword(PASSWORD) };
  vi.spyOn(sdk, "createSessionToken").mockResolvedValue("token");
  const cookie = vi.fn();
  const caller = appRouter.createCaller({
    user: null,
    req: { headers: {}, protocol: "https", socket: {} },
    res: { cookie },
  } as unknown as TrpcContext);
  const result = await caller.auth.login({ email: "sample@example.com", password }).catch((e) => e);
  return { result, cookie };
}

describe("정비 기간의 로그인 제한", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each(["user", "instructor"])("%s는 비밀번호가 맞아도 로그인할 수 없다", async (role) => {
    const { result, cookie } = await login(role);
    expect(result).toMatchObject({ code: "FORBIDDEN", message: "시스템을 정비하고 있어 지금은 로그인할 수 없습니다." });
    expect(cookie).not.toHaveBeenCalled();
  });

  it("비밀번호가 틀리면 계정이 있는지 드러내지 않는다", async () => {
    expect((await login("user", "wrong-pass")).result).toMatchObject({ code: "UNAUTHORIZED" });
  });

  it.each(["admin", "superadmin"])("%s는 로그인할 수 있다", async (role) => {
    const { result, cookie } = await login(role);
    expect(result).toEqual({ success: true });
    expect(cookie).toHaveBeenCalledOnce();
  });

  it("이미 로그인된 일반 사용자는 막고 슈퍼관리자는 유지한다", async () => {
    vi.spyOn(sdk, "verifySession").mockResolvedValue({ openId: "sample", appId: "qloop", name: "" });
    const req = { headers: { cookie: "" } } as never;
    account = { openId: "sample", role: "user" };
    await expect(sdk.authenticateRequest(req)).rejects.toThrow();
    account = { openId: "sample", role: "superadmin" };
    await expect(sdk.authenticateRequest(req)).resolves.toMatchObject({ role: "superadmin" });
  });

  it("다시 열면 일반 사용자도 쓸 수 있다", () => {
    expect(canUseService("user", true)).toBe(true);
    expect(canUseService("user", false)).toBe(false);
  });
});
