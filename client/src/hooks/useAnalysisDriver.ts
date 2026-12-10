import { useEffect, useRef } from "react";
import { trpc } from "@/lib/trpc";

/** busy(다른 탭/요청이 처리 중)·네트워크 오류 시 다시 시도하기 전 대기 시간 */
const RETRY_DELAY_MS = 3000;
/** 연속 오류가 이 횟수를 넘으면 멈춘다 (약 1.5분). 새로고침하면 이어서 재개된다 */
const MAX_CONSECUTIVE_ERRORS = 30;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 서버의 단계 실행 엔드포인트를 완료될 때까지 반복 호출한다.
 *  - "analyzing": 바로 다음 단계 호출
 *  - "busy"     : 다른 탭·요청(또는 서버 백그라운드)이 처리 중 → 잠시 후 다시 시도
 *  - "done" / "error" / "none": 멈춤
 * 화면을 닫으면 멈추지만, 진행 상태는 서버에 남고 서버도 스스로 이어서 진행한다.
 */
function useStepLoop(
  runStep: () => Promise<unknown>,
  key: number | null | undefined,
  active: boolean,
  onProgress?: () => void
) {
  const runRef = useRef(runStep);
  runRef.current = runStep;
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;

  useEffect(() => {
    if (!active || !key) return;
    let cancelled = false;

    (async () => {
      let consecutiveErrors = 0;
      while (!cancelled) {
        let status: string;
        try {
          const result = (await runRef.current()) as { status?: string } | undefined;
          status = result?.status ?? "none";
          consecutiveErrors = 0;
        } catch {
          // 시간 초과(504)·네트워크 오류: 서버 리스가 풀릴 때까지 기다렸다 재시도
          consecutiveErrors += 1;
          if (consecutiveErrors > MAX_CONSECUTIVE_ERRORS) break;
          await sleep(RETRY_DELAY_MS);
          continue;
        }
        if (cancelled) break;
        onProgressRef.current?.();
        if (status === "analyzing") continue;
        if (status === "busy") {
          await sleep(RETRY_DELAY_MS);
          continue;
        }
        break;
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [key, active]);
}

/** 문서 구조 분석을 완료될 때까지 이어서 실행한다 (설계서 3.8 / 1a) */
export function useAnalysisDriver(
  documentId: number | null | undefined,
  active: boolean,
  onProgress?: () => void
) {
  const step = trpc.document.analyzeStep.useMutation();
  useStepLoop(() => step.mutateAsync({ documentId: documentId as number }), documentId, active, onProgress);
}

/** 그룹 통합 분석(문서별 분석 → 구조 병합)을 완료될 때까지 이어서 실행한다 (설계서 3.8.4 / 1b) */
export function useGroupAnalysisDriver(
  groupId: number | null | undefined,
  active: boolean,
  onProgress?: () => void
) {
  const step = trpc.group.analyzeStep.useMutation();
  useStepLoop(() => step.mutateAsync({ groupId: groupId as number }), groupId, active, onProgress);
}

/** 학습목표(LO)·루브릭 생성을 완료될 때까지 이어서 실행한다 (설계서 1c) */
export function useObjectivesDriver(
  ownerType: "document" | "group",
  ownerId: number | null | undefined,
  active: boolean,
  onProgress?: () => void
) {
  const step = trpc.objectives.step.useMutation();
  useStepLoop(() => step.mutateAsync({ ownerType, ownerId: ownerId as number }), ownerId, active, onProgress);
}
