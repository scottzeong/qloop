import { z } from "zod";
import { router, protectedProcedure } from "../_core/trpc";
import { TRPCError } from "@trpc/server";
import { createDocument, getDb, getDocumentGroupById } from "../db";
import { isAdminRole } from "../../shared/roles";
import {
  knowledgeLibrary,
  documents,
} from "../../drizzle/schema";
import { eq, and, desc, like, or, inArray } from "drizzle-orm";
import { storagePut, storageGetSignedUrl, storageDelete } from "../storage";
import { DOCX_MIME, UPLOAD_FILE_TYPE, UPLOAD_TYPE_MESSAGE, isUploadMime } from "../../shared/uploadLimits";
import { checkUpload } from "../documentText";

/** 원문 앞부분만 저장한다 (목록에서 내용을 확인하는 용도) */
const PREVIEW_CHARS = 2000;

// ─── Knowledge Library Router ─────────────────────────────────────────────────

export const libraryRouter = router({
  // 공개 Library 목록 조회 (학습자/관리자 공통)
  listLibrary: protectedProcedure
    .input(
      z.object({
        search: z.string().optional(),
        tag: z.string().optional(),
      })
    )
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB 연결 실패" });
      const conditions = [eq(knowledgeLibrary.isPublic, 1)];

      if (input.search) {
        conditions.push(
          or(
            like(knowledgeLibrary.title, `%${input.search}%`),
            like(knowledgeLibrary.description ?? "", `%${input.search}%`)
          ) as any
        );
      }
      if (input.tag) {
        conditions.push(like(knowledgeLibrary.tags ?? "", `%${input.tag}%`));
      }

      const items = await db
        .select({
          id: knowledgeLibrary.id,
          title: knowledgeLibrary.title,
          description: knowledgeLibrary.description,
          tags: knowledgeLibrary.tags,
          downloadCount: knowledgeLibrary.downloadCount,
          createdAt: knowledgeLibrary.createdAt,
          fileType: knowledgeLibrary.fileType,
          fileSize: knowledgeLibrary.fileSize,
          // 기존 호환성
          documentId: knowledgeLibrary.documentId,
        })
        .from(knowledgeLibrary)
        .where(and(...conditions))
        .orderBy(desc(knowledgeLibrary.createdAt));

      return { items };
    }),

  // Library 자료를 내 문서로 가져오기 (복사본 생성 — documentId 있는 구형 항목만 지원)
  importFromLibrary: protectedProcedure
    .input(z.object({ libraryItemId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB 연결 실패" });

      const [item] = await db
        .select()
        .from(knowledgeLibrary)
        .where(and(eq(knowledgeLibrary.id, input.libraryItemId), eq(knowledgeLibrary.isPublic, 1)))
        .limit(1);

      if (!item) throw new TRPCError({ code: "NOT_FOUND", message: "Library 항목을 찾을 수 없습니다." });

      // 독립 파일 업로드 방식 항목: documents 복사 대신 다운로드 카운트만 증가
      if (!item.documentId) {
        await db
          .update(knowledgeLibrary)
          .set({ downloadCount: (item.downloadCount ?? 0) + 1 })
          .where(eq(knowledgeLibrary.id, item.id));
        return { success: true, newDocumentId: null, message: "Library 자료를 학습 컨텍스트로 사용할 수 있습니다." };
      }

      const [originalDoc] = await db
        .select()
        .from(documents)
        .where(eq(documents.id, item.documentId as number))
        .limit(1);

      if (!originalDoc) throw new TRPCError({ code: "NOT_FOUND", message: "원본 문서를 찾을 수 없습니다." });

      const [result] = await db.insert(documents).values({
        userId: ctx.user.id,
        title: `[Library] ${originalDoc.title}`,
        fileType: originalDoc.fileType,
        storageKey: originalDoc.storageKey,
        storageUrl: originalDoc.storageUrl,
        fileSize: originalDoc.fileSize,
        pageCount: originalDoc.pageCount,
        analysisStatus: originalDoc.analysisStatus,
        structure: originalDoc.structure,
        openQloopEnabled: originalDoc.openQloopEnabled,
      });

      await db
        .update(knowledgeLibrary)
        .set({ downloadCount: (item.downloadCount ?? 0) + 1 })
        .where(eq(knowledgeLibrary.id, item.id));

      return { success: true, newDocumentId: (result as any).insertId };
    }),

  // ─── 독립 파일 업로드 (관리자 + 학습자 공통) ──────────────────────────────────
  // 관리자: isPublic=true로 전체 공개 가능
  // 학습자: isPublic=false로 본인만 사용 가능 (학습 컨텍스트용)
  uploadFile: protectedProcedure
    .input(
      z.object({
        fileName: z.string(),
        fileData: z.string(), // base64
        fileSize: z.number(),
        mimeType: z.string(),
        title: z.string().optional(),
        description: z.string().optional(),
        tags: z.string().optional(),
        isPublic: z.boolean().default(false),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB 연결 실패" });
      if (!isUploadMime(input.mimeType)) throw new TRPCError({ code: "BAD_REQUEST", message: UPLOAD_TYPE_MESSAGE });
      const buffer = Buffer.from(input.fileData, "base64");
      const { text } = await checkUpload(buffer, input.mimeType);

      const safeFileName = input.fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
      // 전체 공개는 관리자만 할 수 있다
      const isPublic = input.isPublic && isAdminRole(ctx.user.role);
      const prefix = isPublic ? "library/public" : `library/user/${ctx.user.id}`;
      const { key, url } = await storagePut(`${prefix}/${Date.now()}-${safeFileName}`, buffer, input.mimeType);
      const fileType = UPLOAD_FILE_TYPE[input.mimeType];
      const titleWithoutExt = input.title || input.fileName.replace(/\.(pdf|docx)$/i, "");
      const extractedText = text.slice(0, PREVIEW_CHARS);

      // 3. knowledgeLibrary 레코드 직접 생성 (documents 테이블 불필요)
      const [result] = await db.insert(knowledgeLibrary).values({
        storageKey: key,
        storageUrl: url,
        fileType,
        fileSize: input.fileSize,
        extractedText,
        documentId: null,
        addedBy: ctx.user.id,
        title: titleWithoutExt,
        description: input.description ?? null,
        tags: input.tags ?? null,
        isPublic: isPublic ? 1 : 0,
      });

      return {
        success: true,
        libraryItemId: (result as any).insertId,
        hasContext: !!extractedText,
      };
    }),

  // 관리자: Library에 기존 문서 추가 (구형 방식, 호환성 유지)
  addToLibrary: protectedProcedure
    .input(
      z.object({
        documentId: z.number(),
        description: z.string().optional(),
        tags: z.string().optional(),
        isPublic: z.boolean().default(true),
      })
    )
    .mutation(async ({ ctx, input }) => {
      if (!isAdminRole(ctx.user.role)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "관리자만 Library에 추가할 수 있습니다." });
      }
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB 연결 실패" });

      const [doc] = await db.select().from(documents).where(eq(documents.id, input.documentId)).limit(1);
      if (!doc) throw new TRPCError({ code: "NOT_FOUND", message: "문서를 찾을 수 없습니다." });

      const [existing] = await db
        .select()
        .from(knowledgeLibrary)
        .where(eq(knowledgeLibrary.documentId, input.documentId))
        .limit(1);

      if (existing) throw new TRPCError({ code: "CONFLICT", message: "이미 Library에 등록된 문서입니다." });

      await db.insert(knowledgeLibrary).values({
        documentId: input.documentId,
        addedBy: ctx.user.id,
        title: doc.title,
        description: input.description ?? null,
        tags: input.tags ?? null,
        isPublic: input.isPublic ? 1 : 0,
      });

      return { success: true };
    }),

  // 관리자: Library 목록 조회 (비공개 포함)
  listLibraryAdmin: protectedProcedure.query(async ({ ctx }) => {
    if (!isAdminRole(ctx.user.role)) throw new TRPCError({ code: "FORBIDDEN", message: "관리자 권한이 필요합니다." });
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB 연결 실패" });

    const items = await db
      .select({
        id: knowledgeLibrary.id,
        title: knowledgeLibrary.title,
        description: knowledgeLibrary.description,
        tags: knowledgeLibrary.tags,
        isPublic: knowledgeLibrary.isPublic,
        downloadCount: knowledgeLibrary.downloadCount,
        createdAt: knowledgeLibrary.createdAt,
        fileType: knowledgeLibrary.fileType,
        fileSize: knowledgeLibrary.fileSize,
        documentId: knowledgeLibrary.documentId,
        storageKey: knowledgeLibrary.storageKey,
        hasContext: knowledgeLibrary.extractedText,
      })
      .from(knowledgeLibrary)
      .orderBy(desc(knowledgeLibrary.createdAt));

    return {
      items: items.map(item => ({
        ...item,
        hasContext: !!item.hasContext,
      })),
    };
  }),

  // 학습자: 본인이 업로드한 Library 자료 목록 (isPublic=0, addedBy=me)
  listMyLibrary: protectedProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB 연결 실패" });

    const items = await db
      .select({
        id: knowledgeLibrary.id,
        title: knowledgeLibrary.title,
        description: knowledgeLibrary.description,
        tags: knowledgeLibrary.tags,
        fileType: knowledgeLibrary.fileType,
        fileSize: knowledgeLibrary.fileSize,
        createdAt: knowledgeLibrary.createdAt,
        isPublic: knowledgeLibrary.isPublic,
        extractedText: knowledgeLibrary.extractedText,
      })
      .from(knowledgeLibrary)
      .where(eq(knowledgeLibrary.addedBy, ctx.user.id))
      .orderBy(desc(knowledgeLibrary.createdAt));

    return { items };
  }),

  // 내 공통자료의 원본 파일을 학습자료로 가져온다 (개별 학습 또는 학습그룹에 추가). 구조 분석은 화면이 이어서 요청한다
  addToMaterials: protectedProcedure
    .input(z.object({ libraryItemId: z.number(), groupId: z.number().optional() }))
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB 연결 실패" });
      const [item] = await db
        .select()
        .from(knowledgeLibrary)
        .where(and(eq(knowledgeLibrary.id, input.libraryItemId), eq(knowledgeLibrary.addedBy, ctx.user.id)))
        .limit(1);
      if (!item?.storageUrl) throw new TRPCError({ code: "NOT_FOUND", message: "원본 파일이 있는 공통자료를 찾을 수 없습니다." });
      if (input.groupId) {
        const group = await getDocumentGroupById(input.groupId);
        if (!group || group.userId !== ctx.user.id) throw new TRPCError({ code: "NOT_FOUND", message: "그룹을 찾을 수 없습니다." });
      }
      const mimeType = item.fileType === "pdf" ? "application/pdf" : item.fileType === "docx" ? DOCX_MIME : "";
      const res = await fetch(await storageGetSignedUrl(item.storageUrl.replace(/^\/r2-storage\//, "")));
      if (!res.ok) throw new TRPCError({ code: "NOT_FOUND", message: "원본 파일을 불러오지 못했습니다. 파일을 다시 등록해 주세요." });
      const buffer = Buffer.from(await res.arrayBuffer());
      const { pages } = await checkUpload(buffer, mimeType);
      // 한쪽을 지워도 다른 쪽이 남도록 파일을 따로 저장한다
      const { key, url } = await storagePut(`documents/${ctx.user.id}/${Date.now()}-library.${item.fileType}`, buffer, mimeType);
      const documentId = await createDocument({
        userId: ctx.user.id,
        groupId: input.groupId ?? null,
        title: item.title,
        fileType: item.fileType === "docx" ? "docx" : "pdf",
        storageKey: key,
        storageUrl: url,
        fileSize: buffer.length,
        pageCount: pages,
        analysisStatus: "pending",
        analysisStep: "uploading",
      });
      return { documentId };
    }),

  // 관리자: Library에서 제거
  removeFromLibrary: protectedProcedure
    .input(z.object({ libraryItemId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      if (!isAdminRole(ctx.user.role)) throw new TRPCError({ code: "FORBIDDEN", message: "관리자 권한이 필요합니다." });
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB 연결 실패" });
      const [item] = await db
        .select({ storageKey: knowledgeLibrary.storageKey })
        .from(knowledgeLibrary)
        .where(eq(knowledgeLibrary.id, input.libraryItemId))
        .limit(1);
      await db.delete(knowledgeLibrary).where(eq(knowledgeLibrary.id, input.libraryItemId));
      // R2 파일 삭제 (존재하는 경우)
      if (item?.storageKey) {
        try { await storageDelete(item.storageKey); } catch (e) { console.warn("[R2] Library 파일 삭제 실패:", e); }
      }
      return { success: true };
    }),

  // 학습자: 본인 Library 자료 삭제
  deleteMyLibraryItem: protectedProcedure
    .input(z.object({ libraryItemId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB 연결 실패" });
      const [item] = await db
        .select({ addedBy: knowledgeLibrary.addedBy, storageKey: knowledgeLibrary.storageKey })
        .from(knowledgeLibrary)
        .where(eq(knowledgeLibrary.id, input.libraryItemId))
        .limit(1);
      if (!item || item.addedBy !== ctx.user.id) {
        throw new TRPCError({ code: "FORBIDDEN", message: "삭제 권한이 없습니다." });
      }
      await db.delete(knowledgeLibrary).where(eq(knowledgeLibrary.id, input.libraryItemId));
      // R2 파일 삭제 (존재하는 경우)
      if (item.storageKey) {
        try { await storageDelete(item.storageKey); } catch (e) { console.warn("[R2] Library 파일 삭제 실패:", e); }
      }
      return { success: true };
    }),

  // 관리자: Library 항목 공개/비공개 토글
  toggleLibraryVisibility: protectedProcedure
    .input(z.object({ libraryItemId: z.number(), isPublic: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      if (!isAdminRole(ctx.user.role)) throw new TRPCError({ code: "FORBIDDEN", message: "관리자 권한이 필요합니다." });
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "DB 연결 실패" });
      await db
        .update(knowledgeLibrary)
        .set({ isPublic: input.isPublic ? 1 : 0 })
        .where(eq(knowledgeLibrary.id, input.libraryItemId));
      return { success: true };
    }),
});
