/** 올린 파일에서 글과 쪽수를 읽고, 받을 수 있는 자료인지 확인한다 */
import { TRPCError } from "@trpc/server";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL, UPLOAD_TYPE_MESSAGE, isUploadMime, lengthIssue, type UploadMime } from "../shared/uploadLimits";

export async function readPdf(buffer: Buffer): Promise<{ text: string; pages: number } | null> {
  const PDFParser = (await import("pdf2json")).default;
  return new Promise((resolve) => {
    const parser = new PDFParser(null, true);
    parser.on("pdfParser_dataReady", (pdfData: unknown) => {
      try {
        const pages = (pdfData as { Pages?: Array<{ Texts?: Array<{ R?: Array<{ T?: string }> }> }> }).Pages || [];
        const text = pages
          .map((page) => (page.Texts || []).map((t) => (t.R || []).map((r) => decodeURIComponent(r.T || "")).join("")).join(" "))
          .join("\n")
          .trim();
        resolve({ text, pages: pages.length });
      } catch {
        resolve(null);
      }
    });
    parser.on("pdfParser_dataError", (err: unknown) => {
      console.error("[readPdf] pdf2json 에러:", err);
      resolve(null);
    });
    // pdf2json은 Buffer의 시작 위치를 무시하고 바탕 메모리 전체를 읽는다. 작은 Buffer는 Node의 공용 메모리를 나눠 쓰므로
    // 그대로 넘기면 앞서 다룬 다른 파일이 읽힐 수 있다. 이 파일만 담은 메모리로 복사해 넘긴다
    parser.parseBuffer(Buffer.from(new Uint8Array(buffer).buffer));
  });
}

export async function readDocx(buffer: Buffer): Promise<string> {
  const mammoth = (await import("mammoth")).default;
  return (await mammoth.extractRawText({ buffer })).value;
}

const MAGIC: Record<UploadMime, number[]> = {
  "application/pdf": [0x25, 0x50, 0x44, 0x46],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [0x50, 0x4b, 0x03, 0x04],
};

const reject = (message: string) => new TRPCError({ code: "BAD_REQUEST", message });

/** 형식·크기·분량을 확인한다. 받을 수 없으면 이유를 담아 던진다. pages는 PDF만 */
export async function checkUpload(buffer: Buffer, mimeType: string): Promise<{ text: string; pages: number | null }> {
  if (!isUploadMime(mimeType)) throw reject(UPLOAD_TYPE_MESSAGE);
  if (buffer.length > MAX_UPLOAD_BYTES) throw reject(`파일 크기가 너무 큽니다. 최대 ${MAX_UPLOAD_LABEL}까지 업로드할 수 있습니다.`);
  if (!MAGIC[mimeType].every((byte, i) => buffer[i] === byte)) throw reject("파일 내용이 선언된 형식과 일치하지 않습니다.");
  let read: { text: string; pages: number | null } | null;
  try {
    read = mimeType === "application/pdf" ? await readPdf(buffer) : { text: await readDocx(buffer), pages: null };
  } catch (e) {
    console.warn("[checkUpload] 파일 읽기 실패:", e);
    read = null;
  }
  if (!read) throw reject("파일을 읽지 못했습니다. 암호가 걸려 있거나 손상되지 않았는지 확인해 주세요.");
  // 분량을 먼저 본다: 긴 스캔 파일에도 길이 안내가 더 도움이 된다
  const issue = lengthIssue(read.text, read.pages);
  if (issue) throw reject(issue);
  if (read.text.trim().length < 50) {
    throw reject("파일에서 글을 찾지 못했습니다. 스캔한 이미지로 된 파일은 지원하지 않습니다. 글을 선택할 수 있는 파일을 올려 주세요.");
  }
  return read;
}
