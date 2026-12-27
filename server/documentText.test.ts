import { describe, expect, it, vi } from "vitest";
import { DOCX_MIME } from "../shared/uploadLimits";

const mammoth = vi.hoisted(() => ({ value: "" }));
vi.mock("mammoth", () => ({ default: { extractRawText: async () => ({ value: mammoth.value }) } }));

import { checkUpload, readPdf } from "./documentText";
import { makePdf } from "./testPdf";

const docx = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(200)]);

describe("올린 파일 확인", () => {
  it("PDF의 글과 실제 쪽수를 읽는다", async () => {
    const r = await checkUpload(makePdf(8), "application/pdf");
    expect(r.pages).toBe(8);
    expect(r.text).toContain("Scarcity");
  });
  it("10장을 넘는 PDF와 글이 없는 PDF는 이유를 알리고 거절한다", async () => {
    await expect(checkUpload(makePdf(11), "application/pdf")).rejects.toThrow("11장");
    await expect(checkUpload(makePdf(2, " "), "application/pdf")).rejects.toThrow("글을 찾지 못했습니다");
  });
  it("작은 파일을 잇달아 읽어도 앞 파일의 내용이 섞이지 않는다", async () => {
    for (const n of [3, 5, 1, 8, 2]) expect((await readPdf(makePdf(n)))?.pages).toBe(n);
  });
  it("DOCX는 글자 수로 분량을 확인한다", async () => {
    mammoth.value = "가".repeat(1400 * 8);
    await expect(checkUpload(docx, DOCX_MIME)).resolves.toMatchObject({ pages: null });
    mammoth.value = "가".repeat(1400 * 12);
    await expect(checkUpload(docx, DOCX_MIME)).rejects.toThrow("약 12장");
  });
  it("다른 형식과 형식을 속인 파일은 거절한다", async () => {
    await expect(checkUpload(docx, "application/msword")).rejects.toThrow("PDF와 DOCX");
    await expect(checkUpload(docx, "application/pdf")).rejects.toThrow("일치하지 않습니다");
  });
});
