// Offline/air-gapped DB bootstrap for SQLite.
//
// Normally you would run `npm run db:migrate` (Prisma schema-engine). That
// binary is downloaded from binaries.prisma.sh, which is unavailable in some
// sandboxed environments. This script creates the exact same tables with
// @libsql/client SQL so the app runs anywhere. It is idempotent
// (CREATE TABLE IF NOT EXISTS) and matches prisma/schema.prisma.
//
// Production PostgreSQL: use Prisma migrations instead (see README).
import { createClient } from "@libsql/client";

const url = process.env.DATABASE_URL || "file:./dev.db";
if (url.startsWith("postgres")) {
  console.error("bootstrap-db.mjs supports SQLite/libsql only. For PostgreSQL run: npx prisma migrate dev");
  process.exit(1);
}
const db = createClient({ url: url.startsWith("file:") ? url : `file:${url}` });

const DDL = `
CREATE TABLE IF NOT EXISTS "User" (
  "id" TEXT NOT NULL PRIMARY KEY, "email" TEXT NOT NULL, "name" TEXT,
  "passwordHash" TEXT, "role" TEXT NOT NULL DEFAULT 'USER',
  "githubId" TEXT, "githubLogin" TEXT, "githubTokenEncrypted" TEXT,
  "emailVerifiedAt" DATETIME, "deletedAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "User_email_key" ON "User"("email");
CREATE UNIQUE INDEX IF NOT EXISTS "User_githubId_key" ON "User"("githubId");
CREATE INDEX IF NOT EXISTS "User_createdAt_idx" ON "User"("createdAt");

CREATE TABLE IF NOT EXISTS "UserProfile" (
  "id" TEXT NOT NULL PRIMARY KEY, "userId" TEXT NOT NULL, "avatarUrl" TEXT, "bio" TEXT,
  "timezone" TEXT NOT NULL DEFAULT 'UTC',
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "UserProfile_userId_key" ON "UserProfile"("userId");

CREATE TABLE IF NOT EXISTS "Organization" (
  "id" TEXT NOT NULL PRIMARY KEY, "name" TEXT NOT NULL, "slug" TEXT NOT NULL, "createdBy" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "Organization_slug_key" ON "Organization"("slug");

CREATE TABLE IF NOT EXISTS "OrganizationMember" (
  "id" TEXT NOT NULL PRIMARY KEY, "organizationId" TEXT NOT NULL, "userId" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'MEMBER',
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "OrganizationMember_organizationId_userId_key" ON "OrganizationMember"("organizationId", "userId");
CREATE INDEX IF NOT EXISTS "OrganizationMember_userId_idx" ON "OrganizationMember"("userId");

CREATE TABLE IF NOT EXISTS "Repository" (
  "id" TEXT NOT NULL PRIMARY KEY, "ownerId" TEXT, "githubId" TEXT,
  "owner" TEXT NOT NULL, "name" TEXT NOT NULL, "fullName" TEXT NOT NULL, "url" TEXT NOT NULL,
  "defaultBranch" TEXT NOT NULL DEFAULT 'main', "description" TEXT, "language" TEXT,
  "isPrivate" BOOLEAN NOT NULL DEFAULT false, "source" TEXT NOT NULL DEFAULT 'MANUAL',
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "Repository_owner_name_key" ON "Repository"("owner", "name");
CREATE INDEX IF NOT EXISTS "Repository_ownerId_idx" ON "Repository"("ownerId");

CREATE TABLE IF NOT EXISTS "RepositoryConnection" (
  "id" TEXT NOT NULL PRIMARY KEY, "userId" TEXT NOT NULL, "repositoryId" TEXT NOT NULL,
  "selectedBranch" TEXT NOT NULL DEFAULT 'main', "status" TEXT NOT NULL DEFAULT 'CONNECTED',
  "accessTokenEncrypted" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("repositoryId") REFERENCES "Repository"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "RepositoryConnection_userId_repositoryId_key" ON "RepositoryConnection"("userId", "repositoryId");
CREATE INDEX IF NOT EXISTS "RepositoryConnection_repositoryId_idx" ON "RepositoryConnection"("repositoryId");

CREATE TABLE IF NOT EXISTS "Agent" (
  "id" TEXT NOT NULL PRIMARY KEY, "ownerId" TEXT, "name" TEXT NOT NULL, "kind" TEXT NOT NULL,
  "provider" TEXT NOT NULL DEFAULT 'Custom', "model" TEXT, "baseUrl" TEXT, "command" TEXT,
  "patchText" TEXT, "systemPrompt" TEXT, "configJson" TEXT NOT NULL DEFAULT '{}',
  "isDemo" BOOLEAN NOT NULL DEFAULT false, "isActive" BOOLEAN NOT NULL DEFAULT true,
  "languagesJson" TEXT NOT NULL DEFAULT '[]',
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "Agent_ownerId_idx" ON "Agent"("ownerId");
CREATE INDEX IF NOT EXISTS "Agent_kind_idx" ON "Agent"("kind");

CREATE TABLE IF NOT EXISTS "AgentCredential" (
  "id" TEXT NOT NULL PRIMARY KEY, "agentId" TEXT NOT NULL, "kind" TEXT NOT NULL DEFAULT 'API_KEY',
  "encryptedValue" TEXT NOT NULL, "lastFour" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "AgentCredential_agentId_idx" ON "AgentCredential"("agentId");

CREATE TABLE IF NOT EXISTS "Benchmark" (
  "id" TEXT NOT NULL PRIMARY KEY, "slug" TEXT NOT NULL, "name" TEXT NOT NULL, "description" TEXT NOT NULL,
  "category" TEXT NOT NULL, "difficulty" TEXT NOT NULL DEFAULT 'MEDIUM', "language" TEXT NOT NULL DEFAULT 'TypeScript',
  "visibility" TEXT NOT NULL DEFAULT 'PUBLIC', "ownerId" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "Benchmark_slug_key" ON "Benchmark"("slug");
CREATE INDEX IF NOT EXISTS "Benchmark_category_idx" ON "Benchmark"("category");
CREATE INDEX IF NOT EXISTS "Benchmark_language_idx" ON "Benchmark"("language");

CREATE TABLE IF NOT EXISTS "BenchmarkVersion" (
  "id" TEXT NOT NULL PRIMARY KEY, "benchmarkId" TEXT NOT NULL, "version" TEXT NOT NULL DEFAULT '1.0.0',
  "repoPath" TEXT NOT NULL, "repoUrl" TEXT, "targetBranch" TEXT NOT NULL DEFAULT 'main',
  "startingCommit" TEXT, "taskInstructions" TEXT NOT NULL, "setupInstructions" TEXT NOT NULL DEFAULT '',
  "expectedBehavior" TEXT NOT NULL DEFAULT '', "testCommandJson" TEXT NOT NULL DEFAULT '[]',
  "visibleTestFilesJson" TEXT NOT NULL DEFAULT '[]', "hiddenTestFilesJson" TEXT NOT NULL DEFAULT '[]',
  "regressionTestFilesJson" TEXT NOT NULL DEFAULT '[]', "timeLimitSec" INTEGER NOT NULL DEFAULT 300,
  "resourceLimitsJson" TEXT NOT NULL DEFAULT '{}',
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("benchmarkId") REFERENCES "Benchmark"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "BenchmarkVersion_benchmarkId_version_key" ON "BenchmarkVersion"("benchmarkId", "version");
CREATE INDEX IF NOT EXISTS "BenchmarkVersion_benchmarkId_idx" ON "BenchmarkVersion"("benchmarkId");

CREATE TABLE IF NOT EXISTS "BenchmarkTest" (
  "id" TEXT NOT NULL PRIMARY KEY, "versionId" TEXT NOT NULL, "name" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'VISIBLE', "commandJson" TEXT NOT NULL DEFAULT '[]',
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("versionId") REFERENCES "BenchmarkVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "BenchmarkTest_versionId_idx" ON "BenchmarkTest"("versionId");

CREATE TABLE IF NOT EXISTS "Competition" (
  "id" TEXT NOT NULL PRIMARY KEY, "name" TEXT NOT NULL, "createdById" TEXT, "benchmarkVersionId" TEXT NOT NULL,
  "repositoryId" TEXT, "status" TEXT NOT NULL DEFAULT 'DRAFT', "source" TEXT NOT NULL DEFAULT 'COMMUNITY',
  "scoringVersion" TEXT NOT NULL DEFAULT 'scoring-v1', "runnerMode" TEXT, "error" TEXT,
  "startedAt" DATETIME, "completedAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY ("benchmarkVersionId") REFERENCES "BenchmarkVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("repositoryId") REFERENCES "Repository"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "Competition_status_idx" ON "Competition"("status");
CREATE INDEX IF NOT EXISTS "Competition_createdAt_idx" ON "Competition"("createdAt");

CREATE TABLE IF NOT EXISTS "CompetitionParticipant" (
  "id" TEXT NOT NULL PRIMARY KEY, "competitionId" TEXT NOT NULL, "agentId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING', "failureKind" TEXT, "failureReason" TEXT,
  "durationMs" INTEGER, "tokenUsage" INTEGER, "costUsd" REAL, "patchSummary" TEXT, "patchText" TEXT,
  "changedFilesJson" TEXT NOT NULL DEFAULT '[]', "startedAt" DATETIME, "finishedAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("competitionId") REFERENCES "Competition"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "CompetitionParticipant_competitionId_agentId_key" ON "CompetitionParticipant"("competitionId", "agentId");
CREATE INDEX IF NOT EXISTS "CompetitionParticipant_competitionId_idx" ON "CompetitionParticipant"("competitionId");
CREATE INDEX IF NOT EXISTS "CompetitionParticipant_agentId_idx" ON "CompetitionParticipant"("agentId");

CREATE TABLE IF NOT EXISTS "ExecutionJob" (
  "id" TEXT NOT NULL PRIMARY KEY, "competitionId" TEXT NOT NULL, "participantId" TEXT, "type" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'QUEUED', "attempts" INTEGER NOT NULL DEFAULT 0, "maxAttempts" INTEGER NOT NULL DEFAULT 2,
  "payloadJson" TEXT NOT NULL DEFAULT '{}', "error" TEXT, "lockedAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("competitionId") REFERENCES "Competition"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("participantId") REFERENCES "CompetitionParticipant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "ExecutionJob_status_createdAt_idx" ON "ExecutionJob"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "ExecutionJob_competitionId_idx" ON "ExecutionJob"("competitionId");

CREATE TABLE IF NOT EXISTS "ExecutionEvent" (
  "id" TEXT NOT NULL PRIMARY KEY, "competitionId" TEXT NOT NULL, "participantId" TEXT,
  "type" TEXT NOT NULL, "phase" TEXT, "message" TEXT NOT NULL, "metadataJson" TEXT NOT NULL DEFAULT '{}',
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("competitionId") REFERENCES "Competition"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("participantId") REFERENCES "CompetitionParticipant"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "ExecutionEvent_competitionId_createdAt_idx" ON "ExecutionEvent"("competitionId", "createdAt");

CREATE TABLE IF NOT EXISTS "ExecutionArtifact" (
  "id" TEXT NOT NULL PRIMARY KEY, "participantId" TEXT NOT NULL, "kind" TEXT NOT NULL, "name" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("participantId") REFERENCES "CompetitionParticipant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "ExecutionArtifact_participantId_idx" ON "ExecutionArtifact"("participantId");

CREATE TABLE IF NOT EXISTS "TestResult" (
  "id" TEXT NOT NULL PRIMARY KEY, "participantId" TEXT NOT NULL, "testName" TEXT NOT NULL, "suite" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'VISIBLE', "status" TEXT NOT NULL, "durationMs" INTEGER, "output" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("participantId") REFERENCES "CompetitionParticipant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "TestResult_participantId_idx" ON "TestResult"("participantId");

CREATE TABLE IF NOT EXISTS "EvaluationResult" (
  "id" TEXT NOT NULL PRIMARY KEY, "participantId" TEXT NOT NULL, "totalScore" REAL NOT NULL,
  "correctness" REAL NOT NULL, "regression" REAL NOT NULL, "quality" REAL NOT NULL,
  "efficiency" REAL, "reliability" REAL NOT NULL, "passed" BOOLEAN NOT NULL DEFAULT false,
  "breakdownJson" TEXT NOT NULL DEFAULT '{}', "scoringVersion" TEXT NOT NULL DEFAULT 'scoring-v1',
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("participantId") REFERENCES "CompetitionParticipant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "EvaluationResult_participantId_key" ON "EvaluationResult"("participantId");
CREATE INDEX IF NOT EXISTS "EvaluationResult_createdAt_idx" ON "EvaluationResult"("createdAt");

CREATE TABLE IF NOT EXISTS "LeaderboardSnapshot" (
  "id" TEXT NOT NULL PRIMARY KEY, "agentId" TEXT NOT NULL, "rank" INTEGER NOT NULL,
  "period" TEXT NOT NULL DEFAULT 'ALL', "metricsJson" TEXT NOT NULL DEFAULT '{}',
  "computedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "LeaderboardSnapshot_period_computedAt_idx" ON "LeaderboardSnapshot"("period", "computedAt");

CREATE TABLE IF NOT EXISTS "ApiKey" (
  "id" TEXT NOT NULL PRIMARY KEY, "userId" TEXT NOT NULL, "name" TEXT NOT NULL, "keyHash" TEXT NOT NULL,
  "prefix" TEXT NOT NULL, "lastUsedAt" DATETIME, "expiresAt" DATETIME, "revokedAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "ApiKey_keyHash_key" ON "ApiKey"("keyHash");
CREATE INDEX IF NOT EXISTS "ApiKey_userId_idx" ON "ApiKey"("userId");

CREATE TABLE IF NOT EXISTS "AuditLog" (
  "id" TEXT NOT NULL PRIMARY KEY, "userId" TEXT, "action" TEXT NOT NULL, "entityType" TEXT, "entityId" TEXT,
  "metadataJson" TEXT NOT NULL DEFAULT '{}', "ip" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "AuditLog_userId_createdAt_idx" ON "AuditLog"("userId", "createdAt");
`;

await db.executeMultiple(DDL);
console.log("AgentZero tables bootstrapped in", url);
