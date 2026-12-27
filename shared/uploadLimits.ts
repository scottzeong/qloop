/**
 * 업로드 기준: PDF·DOCX, A4 8장 정도 (2026-12-27).
 *
 * 크기: 파일은 base64로 JSON 요청에 담겨 서버 함수로 전송된다. Vercel 함수의 요청 본문 기본 한도는
 * 4.5MB이고 base64는 원본보다 약 33% 커지므로, 원본 기준 3MB를 안전한 상한으로 둔다.
 */
export const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
export const MAX_UPLOAD_LABEL = "3MB";

export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const UPLOAD_MIME_TYPES = ["application/pdf", DOCX_MIME] as const;
export type UploadMime = (typeof UPLOAD_MIME_TYPES)[number];
export const UPLOAD_FILE_TYPE: Record<UploadMime, "pdf" | "docx"> = { "application/pdf": "pdf", [DOCX_MIME]: "docx" };
export const UPLOAD_ACCEPT = ".pdf,.docx";
export const UPLOAD_TYPE_MESSAGE = "PDF와 DOCX 파일만 올릴 수 있습니다.";

export function isUploadMime(mime: string): mime is UploadMime {
  return (UPLOAD_MIME_TYPES as readonly string[]).includes(mime);
}

/** 안내하는 분량과 실제로 막는 분량. 표지·참고문헌처럼 조금 넘치는 경우는 받아 준다 */
export const GUIDE_PAGES = 8;
export const MAX_PAGES = 10;
export const UPLOAD_GUIDE = `PDF · DOCX, A4 ${GUIDE_PAGES}장 정도, 최대 ${MAX_UPLOAD_LABEL}`;
/** 공백을 뺀 글자 수 상한. 구조 분석이 읽는 앞 25,000자(공백 포함)를 넘지 않게 한다 */
export const MAX_TEXT_CHARS = 20_000;
/** A4 한 장의 공백 제외 글자 수 (한글 본문 기준. 영문은 두 글자를 한 글자로 센다) */
const CHARS_PER_PAGE = 1400;

export function countTextChars(text: string): number {
  return text.replace(/\s/g, "").length;
}

/** 글자 수로 추정한 A4 장수. DOCX와 붙여넣은 글에는 쪽 정보가 없다 */
export function estimatePages(text: string): number {
  const compact = text.replace(/\s/g, "");
  const wide = (compact.match(/[\u1100-\u11ff\u3040-\u30ff\u3130-\u318f\u3400-\u9fff\uac00-\ud7af]/g) ?? []).length;
  return Math.ceil((wide + (compact.length - wide) / 2) / CHARS_PER_PAGE);
}

/** 분량이 넘으면 안내 문구, 괜찮으면 null. pages는 PDF의 실제 쪽수 (없으면 글자 수로 추정) */
export function lengthIssue(text: string, pages?: number | null): string | null {
  const actual = pages ?? estimatePages(text);
  if (actual <= MAX_PAGES && countTextChars(text) <= MAX_TEXT_CHARS) return null;
  const size = actual > MAX_PAGES ? `${pages ? "" : "약 "}${actual}장` : `${countTextChars(text).toLocaleString("ko-KR")}자(공백 제외)`;
  return `자료가 너무 깁니다 (${size}). 한 자료는 A4 ${GUIDE_PAGES}장 정도까지 올릴 수 있습니다. 나누어 올린 뒤 학습그룹으로 묶으면 함께 학습할 수 있습니다.`;
}

/** 파일 종류에 맞는 크기 줄이기 안내 문구 */
export function uploadTooLargeMessage(fileName: string, sizeBytes: number, mimeType = ""): string {
  const mb = (sizeBytes / 1024 / 1024).toFixed(1);
  const hint =
    mimeType.includes("word") || fileName.toLowerCase().endsWith(".docx")
      ? "Word 파일은 [그림 압축]으로 이미지를 줄이거나 문서를 나눠서 올려 주세요."
      : "PDF는 이미지 압축(PDF 최적화)을 하거나 파일을 나눠서 올려 주세요. 텍스트만 있다면 내용을 복사해 '텍스트 입력'으로 올리는 방법도 있습니다.";
  return `파일 크기 초과 (${mb}MB / 최대 ${MAX_UPLOAD_LABEL}). ${hint}`;
}
