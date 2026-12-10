/**
 * 업로드 파일 크기 상한.
 *
 * 파일은 base64로 JSON 요청에 담겨 서버 함수로 전송된다. Vercel 함수의 요청 본문 기본 한도는
 * 4.5MB이고 base64는 원본보다 약 33% 커지므로, 원본 기준 3MB를 안전한 상한으로 둔다.
 * (넘으면 운영에서 413 FUNCTION_PAYLOAD_TOO_LARGE로 실패한다)
 */
export const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
export const MAX_UPLOAD_LABEL = "3MB";

/** 파일 종류에 맞는 크기 줄이기 안내 문구 */
export function uploadTooLargeMessage(fileName: string, sizeBytes: number, mimeType = ""): string {
  const mb = (sizeBytes / 1024 / 1024).toFixed(1);
  const lower = fileName.toLowerCase();
  const hint =
    mimeType.includes("word") || lower.endsWith(".docx") || lower.endsWith(".doc")
      ? "Word 파일은 [그림 압축]으로 이미지를 줄이거나 문서를 나눠서 올려 주세요."
      : mimeType.includes("presentation") || lower.endsWith(".pptx") || lower.endsWith(".ppt")
        ? "PPT 파일은 슬라이드 이미지를 줄이거나(150dpi 이하) 파일을 나눠서 올려 주세요."
        : "PDF는 이미지 압축(PDF 최적화)을 하거나 파일을 나눠서 올려 주세요. 텍스트만 있다면 내용을 복사해 '텍스트 입력'으로 올리는 방법도 있습니다.";
  return `파일 크기 초과 (${mb}MB / 최대 ${MAX_UPLOAD_LABEL}). ${hint}`;
}
