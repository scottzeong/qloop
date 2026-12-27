import { MEMBER_LOGIN_OPEN } from "./const";

/** 권한 기준. 역할은 superadmin > admin > instructor > user 순이며, 위 역할은 아래 역할이 하는 일을 모두 할 수 있다. */
export function isAdminRole(role?: string | null): boolean {
  return role === "admin" || role === "superadmin";
}

export function isInstructorRole(role?: string | null): boolean {
  return role === "instructor" || isAdminRole(role);
}

/** 지금 서비스를 쓸 수 있는 역할인지. 정비 기간에는 관리자만 쓸 수 있다. */
export function canUseService(role?: string | null, memberLoginOpen = MEMBER_LOGIN_OPEN): boolean {
  return memberLoginOpen || isAdminRole(role);
}
