/**
 * 세 가지 학습 방식 (2026-12-27 확정).
 * - Core: 자료 한 개로 학습
 * - Curated: 올린 자료를 학습그룹으로 묶어 학습
 * - Open: 자료 한 개와 그 내용에 관한 인터넷 검색 결과를 함께 학습
 * 그룹으로 시작한 학습은 언제나 Curated다. 자료 한 개로 시작하면 Core와 Open 중에서 고른다.
 */
export type QloopModel = "core" | "curated" | "open";

export const QLOOP_MODELS: Record<QloopModel, { label: string; description: string }> = {
  core: { label: "Core QLoop", description: "이 자료 하나만으로 학습합니다" },
  curated: { label: "Curated QLoop", description: "그룹으로 묶은 자료를 함께 학습합니다" },
  open: { label: "Open QLoop", description: "이 자료와 관련 인터넷 검색 결과를 함께 학습합니다" },
};

type SessionLike = { groupId?: number | null; openQloopMode?: number | null };

/** 저장된 세션의 학습 방식. 예전 정의로 저장된 값(자료 한 개 + 2)은 Core로 읽는다 */
export function qloopModelOf(session: SessionLike): QloopModel {
  if (session.groupId) return "curated";
  return session.openQloopMode === 1 ? "open" : "core";
}

/** learningSessions.openQloopMode에 저장하는 값 */
export function modeValueOf(model: QloopModel): 0 | 1 | 2 {
  return model === "open" ? 1 : model === "curated" ? 2 : 0;
}

/** 화면에서 고른 방식을 실제 학습 범위에 맞춘다 */
export function resolveQloopModel(requested: QloopModel, groupId?: number | null): QloopModel {
  return qloopModelOf({ groupId, openQloopMode: modeValueOf(requested) });
}
