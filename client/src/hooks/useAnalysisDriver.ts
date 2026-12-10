import { useEffect, useRef } from "react";
import { trpc } from "@/lib/trpc";

/** busy(다른 탭/요청이 처리 중)·네트워크 오류 시 다시 시도하기 전 대기 시간 */
const RETRY_DELAY_MS = 3000;
/** 연속 오류가 이 횟수를 넘으면 멈춘다 (약 1.5분). 새로고침하면 이어서 재개된다 */
const MAX_CONSECUTIVE_ERRORS = 30;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 문서 구조 분석을 끝날 때까지 단계별로 이어서 실행한다 (설계서 3.8 / 1a).
 *
 * 서버는 분석을 30초 제한 안에 끝나는 작은 단계로 나눠 두었고(document.analyzeStep),
 * 이 훅이 active인 동안 단계를 반복 호출한다.
 *  - "analyzing": 바로 다음 단계 호출
 *  - "busy"     : 다른 탭이나 요청이 처리 중 → 잠시 후 다시 시도
 *  - "done" / "error" / "none": 멈춤 ("none"은 단계 작업이 없는 예전 방식 분석)
 * 화면을 닫으면 멈추지만, 진행 상태는 서버에 남아 다시 열면 이어서 분석한다.
 */
export function useAnalysisDriver(
  documentId: number | null | undefined,
  active: boolean,
  onProgress?: () => void
) {
  const stepMutation = trpc.document.analyzeStep.useMutation();
  const mutateRef = useRef(stepMutation.mutateAsync);
  mutateRef.current = stepMutation.mutateAsync;
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;

  useEffect(() => {
    if (!active || !documentId) return;
    let cancelled = false;

    (async () => {
      let consecutiveErrors = 0;
      while (!cancelled) {
        let status: string;
        try {
          const result = (await mutateRef.current({ documentId })) as { status: string };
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
  }, [documentId, active]);
}
