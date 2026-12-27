import {
  int,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  varchar,
  json,
  float,
  boolean,
  tinyint,
  bigint,
  index,
  primaryKey,
  uniqueIndex,
} from "drizzle-orm/mysql-core";

export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  passwordHash: text("passwordHash"),
  loginMethod: varchar("loginMethod", { length: 64 }),
  // admin: 전체 관리자, instructor: 교수자, user: 일반 학습자
  role: mysqlEnum("role", ["user", "admin", "instructor", "superadmin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

// 문서 그룹 (여러 파일을 묶어 함께 학습)
export const documentGroups = mysqlTable("documentGroups", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  name: varchar("name", { length: 512 }).notNull(),
  description: text("description"),
  analysisStatus: mysqlEnum("analysisStatus", ["pending", "analyzing", "done", "error"])
    .default("pending")
    .notNull(),
   structure: json("structure"),
  // 통합 분석 후 선택된 학습 구조 (tree/conceptMap/learningPath)
  selectedStructure: mysqlEnum("selectedStructure", ["tree", "conceptMap", "learningPath"]),
  // 구조 고정 여부 (1=고정, 0=미고정)
  structureLocked: tinyint("structureLocked").default(0).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type DocumentGroup = typeof documentGroups.$inferSelect;
export type InsertDocumentGroup = typeof documentGroups.$inferInsert;

// 업로드된 문서 (PDF / DOC / DOCX / PPT / PPTX)
export const documents = mysqlTable("documents", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  groupId: int("groupId"),
  title: varchar("title", { length: 512 }).notNull(),
  fileType: mysqlEnum("fileType", ["pdf", "doc", "docx", "ppt", "pptx", "text"]).default("pdf").notNull(),
  storageKey: varchar("storageKey", { length: 512 }).notNull(),
  storageUrl: varchar("storageUrl", { length: 1024 }).notNull(),
  fileSize: int("fileSize"),
  pageCount: int("pageCount"),
  analysisStatus: mysqlEnum("analysisStatus", ["pending", "analyzing", "done", "error"])
    .default("pending")
    .notNull(),
  structure: json("structure"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  // Open QLoop 모드 활성화 여부
  openQloopEnabled: int("openQloopEnabled").default(0).notNull(),
  // 선택된 학습 구조 (tree/conceptMap/learningPath) - 한번 선택하면 고정
  selectedStructure: mysqlEnum("selectedStructure", ["tree", "conceptMap", "learningPath"]),
  // 구조 선택 후 잠금 여부 (재분석 시 초기화)
  structureLocked: int("structureLocked").default(0).notNull(),
  // 분석 단계 상세 상태 (실시간 진행 표시용)
  analysisStep: mysqlEnum("analysisStep", ["uploading", "extracting", "structuring", "done", "error"]),
  // 자료 원문 언어 (자동 감지, 예: "ko", "en", "ja", "zh", "fr", "de", "es")
  sourceLanguage: varchar("sourceLanguage", { length: 10 }).default("ko").notNull(),
  // 학습 언어 (사용자 선택, AI Tutor가 이 언어로 문답)
  learningLanguage: varchar("learningLanguage", { length: 10 }).default("ko").notNull(),
  // 분석 오류 메시지 (실패 원인 저장)
  analysisError: text("analysisError"),
  // ─── CONTEXTA 자료 분석 (6단계 심층 분석) ───────────────────────────────────
  contextaStatus: mysqlEnum("contextaStatus", ["pending", "analyzing", "done", "error", "skipped"]),
  contextaStep: mysqlEnum("contextaStep", ["content", "structure", "logic", "concept", "understanding", "critical", "done", "error"]),
  contextaAnalysis: json("contextaAnalysis"),
});
export type Document = typeof documents.$inferSelect;
export type InsertDocument = typeof documents.$inferInsert;

// 학습 세션
export const learningSessions = mysqlTable("learningSessions", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  documentId: int("documentId").notNull(),
  groupId: int("groupId"),
  startTopicId: varchar("startTopicId", { length: 128 }),
  startTopicTitle: varchar("startTopicTitle", { length: 512 }),
  status: mysqlEnum("status", ["active", "completed", "paused"]).default("active").notNull(),
  completedTopics: json("completedTopics").$type<string[]>(),
  currentTopicId: varchar("currentTopicId", { length: 128 }),
  totalQuestions: int("totalQuestions").default(0),
  answeredQuestions: int("answeredQuestions").default(0),
  summary: text("summary"),
  reportSent: int("reportSent").default(0),
  // 연결된 학습 모듈 ID
  moduleId: int("moduleId"),
  // Open QLoop 모드 (학습 세션 시작 시 문서의 설정을 복사)
  openQloopMode: int("openQloopMode").default(0).notNull(),
  // 평가 활성화 여부 (학습 시작 시 선택)
  evaluationEnabled: int("evaluationEnabled").default(0).notNull(),
  // 연결된 평가 정책 ID
  evaluationPolicyId: int("evaluationPolicyId"),
  // 선택된 학습 구조 (문서에서 복사)
  selectedStructure: mysqlEnum("selectedStructure", ["tree", "conceptMap", "learningPath"]),
  // 학습 시 포함할 Knowledge Library 자료 ID 목록 (JSON 배열)
  libraryContextIds: json("libraryContextIds").$type<number[]>(),
  // 숙달 모드 (설계서 2c): 0 = 기존 흐름, 1 = 학습목표 기준 숙달 학습
  masteryMode: int("masteryMode").default(0).notNull(),
  // 숙달 모드의 학습 단위 ID
  masteryUnitId: varchar("masteryUnitId", { length: 191 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  completedAt: timestamp("completedAt"),
});
export type LearningSession = typeof learningSessions.$inferSelect;
export type InsertLearningSession = typeof learningSessions.$inferInsert;

// 세션 내 메시지 (Q&A 히스토리)
export const sessionMessages = mysqlTable("sessionMessages", {
  id: int("id").autoincrement().primaryKey(),
  sessionId: int("sessionId").notNull(),
  role: mysqlEnum("role", ["ai", "user"]).notNull(),
  messageType: mysqlEnum("messageType", [
    "question",
    "answer",
    "feedback",
    "user_question",
    "ai_answer",
    "system",
  ]).notNull(),
  content: text("content").notNull(),
  topicId: varchar("topicId", { length: 128 }),
  topicTitle: varchar("topicTitle", { length: 512 }),
  questionIndex: int("questionIndex"),
  // 연결된 Socratic 질문 ID (questions 테이블)
  socraticQuestionId: int("socraticQuestionId"),
  // 질문유형 (학습 중 화면 표시용)
  questionTypeName: varchar("questionTypeName", { length: 64 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type SessionMessage = typeof sessionMessages.$inferSelect;
export type InsertSessionMessage = typeof sessionMessages.$inferInsert;

// ============================================================
// Socratic Question Type & Evaluation Model
// ============================================================

// 질문유형 (12개 기본 + 관리자 추가 가능)
export const questionTypes = mysqlTable("questionTypes", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 64 }).notNull().unique(),
  displayName: varchar("displayName", { length: 128 }).notNull(),
  description: text("description"),
  purpose: text("purpose"),
  generationGoal: text("generationGoal"),
  promptInstruction: text("promptInstruction"),
  selectionRuleJson: json("selectionRuleJson"),
  difficultyRuleJson: json("difficultyRuleJson"),
  sourceGroundingRequired: tinyint("sourceGroundingRequired").default(1).notNull(),
  allowedSourceTypesJson: json("allowedSourceTypesJson"),
  sampleQuestionsJson: json("sampleQuestionsJson"),
  defaultEnabled: tinyint("defaultEnabled").default(1).notNull(),
  sortOrder: int("sortOrder").default(0).notNull(),
  isSystemDefault: tinyint("isSystemDefault").default(1).notNull(),
  createdBy: int("createdBy"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type QuestionType = typeof questionTypes.$inferSelect;
export type InsertQuestionType = typeof questionTypes.$inferInsert;

// 평가 요소 (6개 기본)
export const evaluationDimensions = mysqlTable("evaluationDimensions", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 64 }).notNull().unique(),
  displayName: varchar("displayName", { length: 128 }).notNull(),
  description: text("description"),
  scaleMin: int("scaleMin").default(0).notNull(),
  scaleMax: int("scaleMax").default(5).notNull(),
  rubricsJson: json("rubricsJson"),
  enabled: tinyint("enabled").default(1).notNull(),
  isSystemDefault: tinyint("isSystemDefault").default(1).notNull(),
  createdBy: int("createdBy"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type EvaluationDimension = typeof evaluationDimensions.$inferSelect;
export type InsertEvaluationDimension = typeof evaluationDimensions.$inferInsert;

// 질문유형별 평가요소 가중치 매트릭스
export const questionTypeDimensionWeights = mysqlTable("questionTypeDimensionWeights", {
  id: int("id").autoincrement().primaryKey(),
  questionTypeId: int("questionTypeId").notNull(),
  evaluationDimensionId: int("evaluationDimensionId").notNull(),
  weight: int("weight").default(0).notNull(), // 0~100, 합계 100
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type QuestionTypeDimensionWeight = typeof questionTypeDimensionWeights.$inferSelect;

// 코스별 Socratic 평가 정책
export const socraticEvaluationPolicies = mysqlTable("socraticEvaluationPolicies", {
  id: int("id").autoincrement().primaryKey(),
  // courseId: document 또는 documentGroup의 ID (courseType으로 구분)
  courseId: int("courseId"),
  courseType: mysqlEnum("courseType", ["document", "group", "global"]).default("global").notNull(),
  name: varchar("name", { length: 256 }).notNull(),
  description: text("description"),
  mode: mysqlEnum("mode", ["socratic", "exam_prep", "project", "critical_thinking", "custom"])
    .default("socratic")
    .notNull(),
  enabledQuestionTypeIdsJson: json("enabledQuestionTypeIdsJson").$type<number[]>(),
  enabledDimensionIdsJson: json("enabledDimensionIdsJson").$type<number[]>(),
  questionSequenceJson: json("questionSequenceJson"),
  questionFrequencyJson: json("questionFrequencyJson"),
  constraintsJson: json("constraintsJson"),
  moduleCompletionRulesJson: json("moduleCompletionRulesJson"),
  moduleScoreFormulaJson: json("moduleScoreFormulaJson"),
  isDefault: tinyint("isDefault").default(0).notNull(),
  createdBy: int("createdBy"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type SocraticEvaluationPolicy = typeof socraticEvaluationPolicies.$inferSelect;

// AI가 실제 생성한 질문 기록
export const questions = mysqlTable("questions", {
  id: int("id").autoincrement().primaryKey(),
  sessionId: int("sessionId").notNull(),
  learnerId: int("learnerId").notNull(),
  questionTypeId: int("questionTypeId").notNull(),
  questionText: text("questionText").notNull(),
  intent: text("intent"),
  expectedKeyPointsJson: json("expectedKeyPointsJson"),
  sourceReferenceIdsJson: json("sourceReferenceIdsJson"),
  difficultyLevel: varchar("difficultyLevel", { length: 32 }),
  generationPromptSnapshotJson: json("generationPromptSnapshotJson"),
  policySnapshotJson: json("policySnapshotJson"),
  // 숙달 모드 질문 (설계서 2c): 학습목표 행 ID(통합 질문은 null), 수준, 계획 종류, 대상 체크포인트
  objectiveId: varchar("objectiveId", { length: 32 }),
  cognitiveLevel: varchar("cognitiveLevel", { length: 4 }),
  planMode: varchar("planMode", { length: 16 }),
  targetCheckpointIdsJson: json("targetCheckpointIdsJson"),
  // 튜터가 판단해 질문과 함께 준 힌트 (0/NULL = 힌트 없음, 1 방향 힌트, 2 단계 힌트)
  hintLevel: tinyint("hintLevel"),
  hintText: text("hintText"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type Question = typeof questions.$inferSelect;
export type InsertQuestion = typeof questions.$inferInsert;

// 답변 평가 결과 (내부 분석용)
export const questionEvaluations = mysqlTable("questionEvaluations", {
  id: int("id").autoincrement().primaryKey(),
  learnerId: int("learnerId").notNull(),
  sessionId: int("sessionId").notNull(),
  questionId: int("questionId").notNull(),
  questionTypeId: int("questionTypeId").notNull(),
  responseText: text("responseText").notNull(),
  dimensionScoresJson: json("dimensionScoresJson"), // { accuracy: 3, reasoning: 4, ... }
  weightedScore: float("weightedScore"), // 0~100
  level: varchar("level", { length: 32 }), // Fragmented/Emerging/Developing/Proficient/Advanced
  strengthsJson: json("strengthsJson"),
  weaknessesJson: json("weaknessesJson"),
  detectedGapsJson: json("detectedGapsJson"),
  misconceptionsJson: json("misconceptionsJson"),
  recommendedNextQuestionTypeId: int("recommendedNextQuestionTypeId"),
  recommendedFollowupQuestion: text("recommendedFollowupQuestion"),
  evaluationComment: text("evaluationComment"),
  confidence: float("confidence"),
  // 평가 당시 스냅샷 (정책 변경 후에도 과거 결과 불변)
  questionTypeSnapshotJson: json("questionTypeSnapshotJson"),
  dimensionsSnapshotJson: json("dimensionsSnapshotJson"),
  weightsSnapshotJson: json("weightsSnapshotJson"),
  policySnapshotJson: json("policySnapshotJson"),
  // 숙달 모드 판정 (설계서 2c): 서버 규칙의 결과
  objectiveId: varchar("objectiveId", { length: 32 }),
  cognitiveLevel: varchar("cognitiveLevel", { length: 4 }),
  outcome: varchar("outcome", { length: 16 }), // passed | failed | gap | inconclusive | skipped
  coverage: float("coverage"),
  passed: tinyint("passed"),
  checkpointResultsJson: json("checkpointResultsJson"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type QuestionEvaluation = typeof questionEvaluations.$inferSelect;

// 학습 모듈 (학습자가 선택한 학습 단위)
export const learningModules = mysqlTable("learningModules", {
  id: int("id").autoincrement().primaryKey(),
  sourceId: int("sourceId").notNull(), // documentId 또는 groupId
  sourceType: mysqlEnum("sourceType", ["document", "group"]).default("document").notNull(),
  title: varchar("title", { length: 512 }).notNull(),
  description: text("description"),
  topicIdsJson: json("topicIdsJson"),
  conceptIdsJson: json("conceptIdsJson"),
  moduleType: varchar("moduleType", { length: 64 }).default("topic"),
  difficultyLevel: varchar("difficultyLevel", { length: 32 }),
  createdBy: int("createdBy"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type LearningModule = typeof learningModules.$inferSelect;

// 모듈 단위 평가 (학습자에게 보여주는 종합 피드백)
export const moduleEvaluations = mysqlTable("moduleEvaluations", {
  id: int("id").autoincrement().primaryKey(),
  learnerId: int("learnerId").notNull(),
  sessionId: int("sessionId").notNull(),
  moduleTitle: varchar("moduleTitle", { length: 512 }),
  sessionIdsJson: json("sessionIdsJson"),
  questionEvaluationIdsJson: json("questionEvaluationIdsJson"),
  questionTypeScoresJson: json("questionTypeScoresJson"),
  dimensionScoresJson: json("dimensionScoresJson"),
  moduleScore: float("moduleScore"),
  moduleLevel: varchar("moduleLevel", { length: 32 }),
  strengthsJson: json("strengthsJson"),
  weaknessesJson: json("weaknessesJson"),
  detectedGapsJson: json("detectedGapsJson"),
  misconceptionsJson: json("misconceptionsJson"),
  recommendedNextModulesJson: json("recommendedNextModulesJson"),
  recommendedNextQuestionTypesJson: json("recommendedNextQuestionTypesJson"),
  // 학습자용 친화적 피드백 (JSON)
  learnerFeedbackJson: json("learnerFeedbackJson"),
  // 교수자용 분석 요약
  teacherAnalysisSummary: text("teacherAnalysisSummary"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type ModuleEvaluation = typeof moduleEvaluations.$inferSelect;

// 학습자 Socratic 프로파일 (장기 누적)
export const learnerSocraticProfiles = mysqlTable("learnerSocraticProfiles", {
  id: int("id").autoincrement().primaryKey(),
  learnerId: int("learnerId").notNull().unique(),
  questionTypeScoresJson: json("questionTypeScoresJson"),
  dimensionScoresJson: json("dimensionScoresJson"),
  // 4대 사고영역
  conceptualUnderstandingScore: float("conceptualUnderstandingScore").default(0),
  criticalReasoningScore: float("criticalReasoningScore").default(0),
  perspectiveValueScore: float("perspectiveValueScore").default(0),
  reflectiveApplicationScore: float("reflectiveApplicationScore").default(0),
  // SLCI (Socratic Learning Competency Index)
  slciScore: float("slciScore").default(0),
  slciLevel: varchar("slciLevel", { length: 32 }).default("Fragmented"),
  dominantStrengthsJson: json("dominantStrengthsJson"),
  recurringWeaknessesJson: json("recurringWeaknessesJson"),
  totalSessionsCompleted: int("totalSessionsCompleted").default(0),
  totalQuestionsAnswered: int("totalQuestionsAnswered").default(0),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type LearnerSocraticProfile = typeof learnerSocraticProfiles.$inferSelect;

// Knowledge Library - 독립 파일 업로드 방식의 공유 자료
export const knowledgeLibrary = mysqlTable("knowledgeLibrary", {
  id: int("id").autoincrement().primaryKey(),
  // 독립 파일 업로드 방식: storageKey/storageUrl 직접 저장
  storageKey: varchar("storageKey", { length: 512 }),
  storageUrl: varchar("storageUrl", { length: 1024 }),
  fileType: mysqlEnum("fileType", ["pdf", "doc", "docx", "ppt", "pptx"]),
  fileSize: int("fileSize"),
  // 추출된 텍스트 내용 (AI 질문 생성 컨텍스트용)
  extractedText: text("extractedText"),
  // 기존 호환성: documentId는 nullable로 유지 (기존 데이터 보존)
  documentId: int("documentId"),
  addedBy: int("addedBy").notNull(),
  title: varchar("title", { length: 512 }).notNull(),
  description: text("description"),
  tags: varchar("tags", { length: 512 }),
  isPublic: int("isPublic").default(1).notNull(),
  downloadCount: int("downloadCount").default(0).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type KnowledgeLibraryItem = typeof knowledgeLibrary.$inferSelect;
export type InsertKnowledgeLibraryItem = typeof knowledgeLibrary.$inferInsert;

// ─── AI Connections ────────────────────────────────────────────────────────────
// 사용자별 AI Provider API Key 및 설정 저장 (API Key는 AES-256-GCM으로 암호화)
export const aiConnections = mysqlTable("aiConnections", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  providerName: mysqlEnum("providerName", ["openai", "gemini", "claude"]).notNull(),
  // AES-256-GCM 암호화된 API Key (hex 인코딩: iv:authTag:ciphertext)
  apiKeyEncrypted: text("apiKeyEncrypted").notNull(),
  // 마스킹된 키 미리보기 (예: sk-****abcd)
  apiKeyMasked: varchar("apiKeyMasked", { length: 32 }).notNull(),
  selectedModel: varchar("selectedModel", { length: 128 }).notNull(),
  isDefault: int("isDefault").default(0).notNull(), // 1 = 기본 Provider
  connectionStatus: mysqlEnum("connectionStatus", ["connected", "failed", "untested"]).default("untested").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type AiConnection = typeof aiConnections.$inferSelect;
export type InsertAiConnection = typeof aiConnections.$inferInsert;

// ─── 문서 분석 단계 실행 (설계서 3.8 / 1a) ─────────────────────────────────────
// documents 테이블은 건드리지 않고 별도 테이블로 둔다.
// (시작 시 마이그레이션이 실패해도 기존 문서 조회가 깨지지 않도록)

// 분석에 반영된 원문 청크 (학습목표·질문 근거용)
export const documentChunks = mysqlTable(
  "documentChunks",
  {
    id: int("id").autoincrement().primaryKey(),
    documentId: int("documentId").notNull(),
    idx: int("idx").notNull(),
    text: text("text").notNull(),
    charStart: int("charStart").notNull(),
    charEnd: int("charEnd").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (t) => ({ documentIdx: index("documentChunks_documentId_idx").on(t.documentId, t.idx) })
);
export type DocumentChunk = typeof documentChunks.$inferSelect;

// 문서별 분석 작업 상태 (단계, 부분 결과, 리스, 시도 횟수)
export const documentAnalysisJobs = mysqlTable("documentAnalysisJobs", {
  documentId: int("documentId").primaryKey(),
  phase: varchar("phase", { length: 32 }).notNull(),
  partsJson: json("partsJson"),
  metaJson: json("metaJson"),
  attempts: int("attempts").default(0).notNull(),
  leaseUntil: bigint("leaseUntil", { mode: "number" }),
  lastError: text("lastError"),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type DocumentAnalysisJob = typeof documentAnalysisJobs.$inferSelect;

// ─── 학습목표(LO)·루브릭 (설계서 3.1 / 1c) ─────────────────────────────────────
// 확정된 학습 구조의 학습 단위(unitId = 세션 시작 topicId)마다 자동 품질 게이트를 통과한 학습목표를 저장한다.
export const learningObjectives = mysqlTable(
  "learningObjectives",
  {
    id: int("id").autoincrement().primaryKey(),
    ownerType: varchar("ownerType", { length: 16 }).notNull(), // document | group
    ownerId: int("ownerId").notNull(),
    version: int("version").notNull(),
    unitId: varchar("unitId", { length: 191 }).notNull(),
    unitTitle: varchar("unitTitle", { length: 512 }),
    position: int("position").notNull(),
    objectiveKey: varchar("objectiveKey", { length: 32 }).notNull(), // lo1, lo2 …
    title: varchar("title", { length: 512 }).notNull(),
    statement: text("statement").notNull(),
    importance: varchar("importance", { length: 16 }).notNull(), // core | supporting
    sourcesJson: json("sourcesJson"), // [{ documentId, chunkIdx[] }]
    rubricJson: json("rubricJson").notNull(), // { L1: [{id,text,critical}], L2: [...], L3: [...] }
    tutorNotesJson: json("tutorNotesJson"), // { misconceptions: string[], connections: string[] } — 튜터 전용 (2026-12-11)
    status: varchar("status", { length: 16 }).default("approved").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (t) => ({ ownerIdx: index("learningObjectives_owner_idx").on(t.ownerType, t.ownerId, t.version, t.unitId) })
);
export type LearningObjective = typeof learningObjectives.$inferSelect;

// 학습목표 생성 작업 상태 (단위별 진행, 리스, 시도 횟수)
export const learningObjectiveJobs = mysqlTable(
  "learningObjectiveJobs",
  {
    ownerType: varchar("ownerType", { length: 16 }).notNull(),
    ownerId: int("ownerId").notNull(),
    version: int("version").default(1).notNull(),
    phase: varchar("phase", { length: 16 }).notNull(), // generating | done | cancelled | error
    unitsJson: json("unitsJson"),
    attempts: int("attempts").default(0).notNull(),
    leaseUntil: bigint("leaseUntil", { mode: "number" }),
    lastError: text("lastError"),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.ownerType, t.ownerId] }) })
);
export type LearningObjectiveJob = typeof learningObjectiveJobs.$inferSelect;

// 학습자별 숙달 상태 (설계서 2b) — 학습 단위당 1행. 학습목표 행 ID 목록이 바뀌면(재생성) 새로 시작한다
export const learnerMasteryStates = mysqlTable(
  "learnerMasteryStates",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    ownerType: varchar("ownerType", { length: 16 }).notNull(), // document | group
    ownerId: int("ownerId").notNull(),
    unitId: varchar("unitId", { length: 191 }).notNull(),
    version: int("version").notNull(),
    objectiveIdsJson: json("objectiveIdsJson").notNull(), // 이 상태가 기준으로 삼은 learningObjectives.id 목록
    statesJson: json("statesJson").notNull(), // { [objectiveRowId]: ObjectiveState }
    synthesisJson: json("synthesisJson"),
    topicStatus: varchar("topicStatus", { length: 24 }).default("in_progress").notNull(),
    resetCount: int("resetCount").default(0).notNull(),
    masteredAt: timestamp("masteredAt"),
    reviewJson: json("reviewJson"), // 간격 복습 일정과 진행 중인 복습 (server/mastery/review.ts의 ReviewState)
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (t) => ({ unitKey: uniqueIndex("learnerMasteryStates_unit_uq").on(t.userId, t.ownerType, t.ownerId, t.unitId) })
);
export type LearnerMasteryState = typeof learnerMasteryStates.$inferSelect;

/** Open QLoop: 단원별로 찾아 둔 인터넷 자료 (문단과 출처) */
export const unitWebNotes = mysqlTable("unitWebNotes", {
  id: int("id").autoincrement().primaryKey(),
  ownerType: varchar("ownerType", { length: 16 }).notNull(),
  ownerId: int("ownerId").notNull(),
  unitId: varchar("unitId", { length: 191 }).notNull(),
  notesJson: json("notesJson").notNull(),
  searchedAt: bigint("searchedAt", { mode: "number" }).notNull(),
});

/** 채점 점검: 관리자가 직접 판정한 결과. 자료를 지워도 비교할 수 있게 질문·답변·기준·AI 판정을 함께 남긴다 */
export const gradingReviews = mysqlTable(
  "gradingReviews",
  {
    id: int("id").autoincrement().primaryKey(),
    reviewerId: int("reviewerId").notNull(),
    evaluationId: int("evaluationId").notNull(),
    judgmentsJson: json("judgmentsJson").notNull(),
    note: text("note"),
    snapshotJson: json("snapshotJson").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (t) => ({ reviewKey: uniqueIndex("gradingReviews_review_uq").on(t.reviewerId, t.evaluationId) })
);
