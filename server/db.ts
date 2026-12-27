import { eq, desc, and, isNull, sql, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import {
  InsertUser,
  users,
  documents,
  documentGroups,
  documentChunks,
  documentAnalysisJobs,
  learningObjectives,
  learningObjectiveJobs,
  learnerMasteryStates,
  unitWebNotes,
  learningSessions,
  questions,
  sessionMessages,
  InsertDocument,
  InsertDocumentGroup,
  InsertLearningSession,
  InsertSessionMessage,
} from "../drizzle/schema";
import { ENV } from "./_core/env";

let _db: ReturnType<typeof drizzle> | null = null;

export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

// ─── Startup Migrations ───────────────────────────────────────────────────────
// 스키마와 DB가 불일치할 때 자동으로 컬럼을 추가
export async function runStartupMigrations() {
  const db = await getDb();
  if (!db) return;

  // 새 테이블 (이미 있으면 아무것도 하지 않음)
  const creates = [
    `CREATE TABLE IF NOT EXISTS \`documentChunks\` (
      \`id\` int NOT NULL AUTO_INCREMENT,
      \`documentId\` int NOT NULL,
      \`idx\` int NOT NULL,
      \`text\` text NOT NULL,
      \`charStart\` int NOT NULL,
      \`charEnd\` int NOT NULL,
      \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`documentChunks_documentId_idx\` (\`documentId\`, \`idx\`)
    )`,
    `CREATE TABLE IF NOT EXISTS \`documentAnalysisJobs\` (
      \`documentId\` int NOT NULL,
      \`phase\` varchar(32) NOT NULL,
      \`partsJson\` json NULL,
      \`metaJson\` json NULL,
      \`attempts\` int NOT NULL DEFAULT 0,
      \`leaseUntil\` bigint NULL,
      \`lastError\` text NULL,
      \`updatedAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`documentId\`)
    )`,
    `CREATE TABLE IF NOT EXISTS \`learningObjectives\` (
      \`id\` int NOT NULL AUTO_INCREMENT,
      \`ownerType\` varchar(16) NOT NULL,
      \`ownerId\` int NOT NULL,
      \`version\` int NOT NULL,
      \`unitId\` varchar(191) NOT NULL,
      \`unitTitle\` varchar(512) NULL,
      \`position\` int NOT NULL,
      \`objectiveKey\` varchar(32) NOT NULL,
      \`title\` varchar(512) NOT NULL,
      \`statement\` text NOT NULL,
      \`importance\` varchar(16) NOT NULL,
      \`sourcesJson\` json NULL,
      \`rubricJson\` json NOT NULL,
      \`status\` varchar(16) NOT NULL DEFAULT 'approved',
      \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`learningObjectives_owner_idx\` (\`ownerType\`, \`ownerId\`, \`version\`, \`unitId\`)
    )`,
    `CREATE TABLE IF NOT EXISTS \`learningObjectiveJobs\` (
      \`ownerType\` varchar(16) NOT NULL,
      \`ownerId\` int NOT NULL,
      \`version\` int NOT NULL DEFAULT 1,
      \`phase\` varchar(16) NOT NULL,
      \`unitsJson\` json NULL,
      \`attempts\` int NOT NULL DEFAULT 0,
      \`leaseUntil\` bigint NULL,
      \`lastError\` text NULL,
      \`updatedAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`ownerType\`, \`ownerId\`)
    )`,
    `CREATE TABLE IF NOT EXISTS \`learnerMasteryStates\` (
      \`id\` int NOT NULL AUTO_INCREMENT,
      \`userId\` int NOT NULL,
      \`ownerType\` varchar(16) NOT NULL,
      \`ownerId\` int NOT NULL,
      \`unitId\` varchar(191) NOT NULL,
      \`version\` int NOT NULL,
      \`objectiveIdsJson\` json NOT NULL,
      \`statesJson\` json NOT NULL,
      \`synthesisJson\` json NULL,
      \`topicStatus\` varchar(24) NOT NULL DEFAULT 'in_progress',
      \`resetCount\` int NOT NULL DEFAULT 0,
      \`masteredAt\` timestamp NULL,
      \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updatedAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`learnerMasteryStates_unit_uq\` (\`userId\`, \`ownerType\`, \`ownerId\`, \`unitId\`)
    )`,
    `CREATE TABLE IF NOT EXISTS \`unitWebNotes\` (
      \`id\` int NOT NULL AUTO_INCREMENT,
      \`ownerType\` varchar(16) NOT NULL,
      \`ownerId\` int NOT NULL,
      \`unitId\` varchar(191) NOT NULL,
      \`notesJson\` json NOT NULL,
      \`searchedAt\` bigint NOT NULL,
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`unitWebNotes_unit_uq\` (\`ownerType\`, \`ownerId\`, \`unitId\`)
    )`,
    `CREATE TABLE IF NOT EXISTS \`gradingReviews\` (
      \`id\` int NOT NULL AUTO_INCREMENT,
      \`reviewerId\` int NOT NULL,
      \`evaluationId\` int NOT NULL,
      \`judgmentsJson\` json NOT NULL,
      \`note\` text,
      \`snapshotJson\` json NOT NULL,
      \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`gradingReviews_review_uq\` (\`reviewerId\`, \`evaluationId\`)
    )`,
  ];
  for (const query of creates) {
    try {
      await db.execute(sql.raw(query));
    } catch (e: any) {
      console.error("[Migration] CREATE FAILED:", e?.message, "| cause:", e?.cause?.message);
    }
  }

  const alters = [
    // 숙달 모드 (설계서 2c)
    `ALTER TABLE \`learningSessions\` ADD COLUMN \`masteryMode\` int NOT NULL DEFAULT 0`,
    `ALTER TABLE \`learningSessions\` ADD COLUMN \`masteryUnitId\` varchar(191) NULL`,
    `ALTER TABLE \`questions\` ADD COLUMN \`objectiveId\` varchar(32) NULL`,
    `ALTER TABLE \`questions\` ADD COLUMN \`cognitiveLevel\` varchar(4) NULL`,
    `ALTER TABLE \`questions\` ADD COLUMN \`planMode\` varchar(16) NULL`,
    `ALTER TABLE \`questions\` ADD COLUMN \`targetCheckpointIdsJson\` json NULL`,
    // 튜터 힌트 (2026-12-11)
    `ALTER TABLE \`questions\` ADD COLUMN \`hintLevel\` tinyint NULL`,
    `ALTER TABLE \`questions\` ADD COLUMN \`hintText\` text NULL`,
    // 학습목표 튜터 노트: 예상 오개념·핵심 연결 (2026-12-11)
    `ALTER TABLE \`learningObjectives\` ADD COLUMN \`tutorNotesJson\` json NULL`,
    `ALTER TABLE \`questionEvaluations\` ADD COLUMN \`objectiveId\` varchar(32) NULL`,
    `ALTER TABLE \`questionEvaluations\` ADD COLUMN \`cognitiveLevel\` varchar(4) NULL`,
    `ALTER TABLE \`questionEvaluations\` ADD COLUMN \`outcome\` varchar(16) NULL`,
    `ALTER TABLE \`questionEvaluations\` ADD COLUMN \`coverage\` float NULL`,
    `ALTER TABLE \`questionEvaluations\` ADD COLUMN \`passed\` tinyint NULL`,
    `ALTER TABLE \`questionEvaluations\` ADD COLUMN \`checkpointResultsJson\` json NULL`,
    // 간격 복습 일정 (설계서 3.12)
    `ALTER TABLE \`learnerMasteryStates\` ADD COLUMN \`reviewJson\` json NULL`,
    `ALTER TABLE \`documents\` ADD COLUMN \`contextaStatus\` ENUM('pending','analyzing','done','error','skipped') NULL AFTER \`analysisError\``,
    `ALTER TABLE \`documents\` ADD COLUMN \`contextaStep\` ENUM('content','structure','logic','concept','understanding','critical','done','error') NULL AFTER \`contextaStatus\``,
    `ALTER TABLE \`documents\` ADD COLUMN \`contextaAnalysis\` JSON NULL AFTER \`contextaStep\``,
  ];

  for (const query of alters) {
    try {
      await db.execute(sql.raw(query));
      console.log("[Migration] OK:", query.slice(23, 70));
    } catch (e: any) {
      if (e?.cause?.errno === 1060 || e?.errno === 1060) {
        // ER_DUP_FIELDNAME — 이미 존재, 무시
      } else {
        console.error("[Migration] FAILED:", e?.message, "| cause:", e?.cause?.message, "| errno:", e?.cause?.errno);
      }
    }
  }
}

let _migrationsOnce: Promise<void> | null = null;
/**
 * 시작 시 마이그레이션을 프로세스당 한 번만 실행한다.
 * 로컬 서버(server/_core/index.ts)뿐 아니라 Vercel 진입점(server-vercel.ts)에서도 호출해
 * 운영 DB에 새 테이블이 자동으로 생기도록 한다.
 */
export function ensureStartupMigrations(): Promise<void> {
  if (!_migrationsOnce) {
    _migrationsOnce = runStartupMigrations().catch((e) => {
      console.error("[Migration] startup migrations failed:", e);
    });
  }
  return _migrationsOnce;
}

// ─── Users ────────────────────────────────────────────────────────────────────

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) throw new Error("User openId is required for upsert");
  const db = await getDb();
  if (!db) return;

  const values: InsertUser = { openId: user.openId };
  const updateSet: Record<string, unknown> = {};
  const textFields = ["name", "email", "loginMethod"] as const;
  type TextField = (typeof textFields)[number];
  const assignNullable = (field: TextField) => {
    const value = user[field];
    if (value === undefined) return;
    const normalized = value ?? null;
    values[field] = normalized;
    updateSet[field] = normalized;
  };
  textFields.forEach(assignNullable);
  if (user.lastSignedIn !== undefined) {
    values.lastSignedIn = user.lastSignedIn;
    updateSet.lastSignedIn = user.lastSignedIn;
  }
  if (user.role !== undefined) {
    values.role = user.role;
    updateSet.role = user.role;
  }
  if (!values.lastSignedIn) values.lastSignedIn = new Date();
  if (Object.keys(updateSet).length === 0) updateSet.lastSignedIn = new Date();
  await db.insert(users).values(values).onDuplicateKeyUpdate({ set: updateSet });
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  return result.length > 0 ? result[0] : undefined;
}

// ─── Document Groups ──────────────────────────────────────────────────────────

export async function createDocumentGroup(data: InsertDocumentGroup) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  const [result] = await db.insert(documentGroups).values(data);
  return result.insertId as number;
}

export async function getDocumentGroupById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(documentGroups).where(eq(documentGroups.id, id)).limit(1);
  return result[0];
}

export async function getDocumentGroupsByUserId(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(documentGroups)
    .where(eq(documentGroups.userId, userId))
    .orderBy(desc(documentGroups.createdAt));
}

export async function updateDocumentGroup(
  id: number,
  data: Partial<{
    name: string;
    description: string;
    analysisStatus: "pending" | "analyzing" | "done" | "error";
    structure: unknown;
    selectedStructure: "tree" | "conceptMap" | "learningPath" | null;
    structureLocked: number;
  }>
) {
  const db = await getDb();
  if (!db) return;
  await db.update(documentGroups).set(data as Record<string, unknown>).where(eq(documentGroups.id, id));
}

/** 세션에 딸린 대화와 질문 삭제 (세션을 지우는 모든 경로에서 사용) */
export async function deleteSessionContents(sessionIds: number[]) {
  const db = await getDb();
  if (!db || sessionIds.length === 0) return;
  await db.delete(sessionMessages).where(inArray(sessionMessages.sessionId, sessionIds));
  await db.delete(questions).where(inArray(questions.sessionId, sessionIds));
}

export async function deleteDocumentGroup(id: number) {
  const db = await getDb();
  if (!db) return;
  // 1) 그룹 소속 문서 목록 조회
  const docs = await db
    .select({ id: documents.id })
    .from(documents)
    .where(eq(documents.groupId, id));
  // 2) 각 문서의 세션 및 메시지 연쇄 삭제
  for (const doc of docs) {
    const sessions = await db
      .select({ id: learningSessions.id })
      .from(learningSessions)
      .where(eq(learningSessions.documentId, doc.id));
    await deleteSessionContents(sessions.map((s) => s.id));
    await db.delete(learningSessions).where(eq(learningSessions.documentId, doc.id));
  }
  // 3) 그룹 세션(그룹으로 시작한 통합 학습 세션) 연쇄 삭제
  const groupSessions = await db
    .select({ id: learningSessions.id })
    .from(learningSessions)
    .where(eq(learningSessions.groupId, id));
  await deleteSessionContents(groupSessions.map((s) => s.id));
  await db.delete(learningSessions).where(eq(learningSessions.groupId, id));
  // 4) 분석 청크·작업 삭제 후 문서 삭제
  await deleteAnalysisArtifacts(docs.map((d) => d.id));
  await deleteGroupAnalysisArtifacts(id);
  await db.delete(documents).where(eq(documents.groupId, id));
  // 5) 그룹 삭제
  await db.delete(documentGroups).where(eq(documentGroups.id, id));
}

// ─── Documents ────────────────────────────────────────────────────────────────

export async function createDocument(data: InsertDocument) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  const [result] = await db.insert(documents).values(data);
  return result.insertId as number;
}

export async function getDocumentById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(documents).where(eq(documents.id, id)).limit(1);
  return result[0];
}

export async function getDocumentsByUserId(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(documents)
    .where(eq(documents.userId, userId))
    .orderBy(desc(documents.createdAt));
}

/** 그룹에 속한 문서 목록 */
export async function getDocumentsByGroupId(groupId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(documents)
    .where(eq(documents.groupId, groupId))
    .orderBy(documents.createdAt);
}

/** 그룹에 속하지 않은 단독 문서 목록 */
export async function getStandaloneDocumentsByUserId(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(documents)
    .where(and(eq(documents.userId, userId), isNull(documents.groupId)))
    .orderBy(desc(documents.createdAt));
}

export async function updateDocumentAnalysis(
  id: number,
  status: "pending" | "analyzing" | "done" | "error",
  structure?: unknown,
  pageCount?: number,
  analysisStep?: "uploading" | "extracting" | "structuring" | "done" | "error",
  analysisError?: string
) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(documents)
    .set({
      analysisStatus: status,
      ...(structure !== undefined ? { structure } : {}),
      ...(pageCount !== undefined ? { pageCount } : {}),
      ...(analysisStep !== undefined ? { analysisStep } : {}),
      ...(analysisError !== undefined ? { analysisError } : {}),
      // 성공 시 이전 오류 메시지 초기화
      ...(status === "done" ? { analysisError: null } : {}),
    })
    .where(eq(documents.id, id));
}

export async function deleteDocument(id: number) {
  const db = await getDb();
  if (!db) return;
  // 1) 해당 문서의 세션 ID 목록 조회
  const sessions = await db
    .select({ id: learningSessions.id })
    .from(learningSessions)
    .where(eq(learningSessions.documentId, id));
  // 2) 각 세션의 메시지·질문 연쇄 삭제
  await deleteSessionContents(sessions.map((s) => s.id));
  // 3) 세션 삭제
  await db.delete(learningSessions).where(eq(learningSessions.documentId, id));
  // 4) 분석 청크·작업 삭제 (마이그레이션 전이라 테이블이 없으면 무시)
  await deleteAnalysisArtifacts([id]);
  // 5) 문서 삭제
  await db.delete(documents).where(eq(documents.id, id));
}

/** 그룹의 통합 분석 작업(키 = -groupId)과 그룹 학습목표를 삭제한다 */
export async function deleteGroupAnalysisArtifacts(groupId: number) {
  const db = await getDb();
  if (!db) return;
  try {
    await db.delete(documentAnalysisJobs).where(eq(documentAnalysisJobs.documentId, -Math.abs(groupId)));
    await db.delete(learningObjectives).where(and(eq(learningObjectives.ownerType, "group"), eq(learningObjectives.ownerId, groupId)));
    await db.delete(learningObjectiveJobs).where(and(eq(learningObjectiveJobs.ownerType, "group"), eq(learningObjectiveJobs.ownerId, groupId)));
    await db.delete(learnerMasteryStates).where(and(eq(learnerMasteryStates.ownerType, "group"), eq(learnerMasteryStates.ownerId, groupId)));
    await db.delete(unitWebNotes).where(and(eq(unitWebNotes.ownerType, "group"), eq(unitWebNotes.ownerId, groupId)));
  } catch (e) {
    console.warn("[DB] 그룹 분석 작업/학습목표 삭제 실패(무시):", e);
  }
}

/** 문서의 분석 청크·분석 작업을 삭제한다 */
export async function deleteAnalysisArtifacts(documentIds: number[]) {
  const db = await getDb();
  if (!db || documentIds.length === 0) return;
  try {
    await db.delete(documentChunks).where(inArray(documentChunks.documentId, documentIds));
    await db.delete(documentAnalysisJobs).where(inArray(documentAnalysisJobs.documentId, documentIds));
    await db
      .delete(learningObjectives)
      .where(and(eq(learningObjectives.ownerType, "document"), inArray(learningObjectives.ownerId, documentIds)));
    await db
      .delete(learningObjectiveJobs)
      .where(and(eq(learningObjectiveJobs.ownerType, "document"), inArray(learningObjectiveJobs.ownerId, documentIds)));
    await db
      .delete(learnerMasteryStates)
      .where(and(eq(learnerMasteryStates.ownerType, "document"), inArray(learnerMasteryStates.ownerId, documentIds)));
    await db.delete(unitWebNotes).where(and(eq(unitWebNotes.ownerType, "document"), inArray(unitWebNotes.ownerId, documentIds)));
  } catch (e) {
    console.warn("[DB] 분석 청크/작업 삭제 실패(무시):", e);
  }
}

// ─── Learning Sessions ────────────────────────────────────────────────────────

export async function createLearningSession(data: InsertLearningSession) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  const [result] = await db.insert(learningSessions).values(data);
  return result.insertId as number;
}

export async function getLearningSessionById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(learningSessions).where(eq(learningSessions.id, id)).limit(1);
  return result[0];
}

export async function getSessionsByUserId(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(learningSessions)
    .where(eq(learningSessions.userId, userId))
    .orderBy(desc(learningSessions.createdAt));
}

export async function getSessionsByGroupId(groupId: number, userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(learningSessions)
    .where(and(eq(learningSessions.groupId, groupId), eq(learningSessions.userId, userId)))
    .orderBy(desc(learningSessions.createdAt));
}
export async function getSessionsByDocumentId(documentId: number, userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(learningSessions)
    .where(and(eq(learningSessions.documentId, documentId), eq(learningSessions.userId, userId)))
    .orderBy(desc(learningSessions.createdAt));
}

/** 여러 문서의 세션을 한 번의 쿼리로 조회 (N+1 방지) */
export async function getSessionsByDocumentIds(documentIds: number[], userId: number) {
  const db = await getDb();
  if (!db || documentIds.length === 0) return [];
  return db
    .select()
    .from(learningSessions)
    .where(and(inArray(learningSessions.documentId, documentIds), eq(learningSessions.userId, userId)))
    .orderBy(desc(learningSessions.createdAt));
}

export async function updateLearningSession(
  id: number,
  data: Partial<{
    status: "active" | "completed" | "paused";
    completedTopics: string[];
    currentTopicId: string;
    totalQuestions: number;
    answeredQuestions: number;
    summary: string;
    reportSent: number;
    completedAt: Date;
    openQloopMode: number;
  }>
) {
  const db = await getDb();
  if (!db) return;
  await db.update(learningSessions).set(data as Record<string, unknown>).where(eq(learningSessions.id, id));
}

// ─── Session Messages ─────────────────────────────────────────────────────────

export async function createSessionMessage(data: InsertSessionMessage) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  const [result] = await db.insert(sessionMessages).values(data);
  return result.insertId as number;
}

export async function getSessionMessages(sessionId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(sessionMessages)
    .where(eq(sessionMessages.sessionId, sessionId))
    .orderBy(sessionMessages.createdAt);
}

// ─── Login Rate Limiter (DB 기반 — Vercel 다중 인스턴스 대응) ──────────────────
// learningSessions 등 별도 테이블 없이 MySQL 세션 변수 방식 대신
// 인메모리 Map + DB 검증 병행 전략: DB 연결 실패 시 인메모리 fallback

const _loginAttempts = new Map<string, { count: number; firstAttempt: number }>();
const LOGIN_MAX_ATTEMPTS_DB = 10;
const LOGIN_WINDOW_DB_MS = 15 * 60 * 1000;
const LOGIN_LOCKOUT_DB_MS = 15 * 60 * 1000;

/**
 * 로그인 시도 횟수 확인 (IP 기준).
 * DB를 사용하지 않고 인메모리 Map을 사용하되, Vercel 재배포 시 자동 초기화됨.
 * 강력한 보호가 필요하면 Redis/KV로 교체 권장.
 */
export function checkLoginRateLimitDb(ip: string): void {
  const now = Date.now();
  const record = _loginAttempts.get(ip);
  if (!record) return;
  if (now - record.firstAttempt > LOGIN_WINDOW_DB_MS) {
    _loginAttempts.delete(ip);
    return;
  }
  if (record.count >= LOGIN_MAX_ATTEMPTS_DB) {
    const remaining = Math.ceil((record.firstAttempt + LOGIN_LOCKOUT_DB_MS - now) / 1000 / 60);
    throw new Error(`로그인 시도 횟수를 초과했습니다. ${remaining}분 후 다시 시도해주세요.`);
  }
}

export function recordLoginFailureDb(ip: string): void {
  const now = Date.now();
  const record = _loginAttempts.get(ip);
  if (!record || now - record.firstAttempt > LOGIN_WINDOW_DB_MS) {
    _loginAttempts.set(ip, { count: 1, firstAttempt: now });
  } else {
    record.count++;
  }
}

export function resetLoginAttemptsDb(ip: string): void {
  _loginAttempts.delete(ip);
}
