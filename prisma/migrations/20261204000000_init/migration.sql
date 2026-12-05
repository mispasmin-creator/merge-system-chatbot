-- CreateTable
CREATE TABLE "conversations" (
    "id" TEXT NOT NULL,
    "loginId" INTEGER NOT NULL,
    "title" TEXT,
    "languagePref" TEXT NOT NULL DEFAULT 'auto',
    "languagePin" TEXT,
    "summary" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "messages" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "contentRedacted" TEXT,
    "language" TEXT,
    "model" TEXT,
    "tokensIn" INTEGER,
    "tokensOut" INTEGER,
    "latencyMs" INTEGER,
    "finishReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tool_calls" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "argsJson" TEXT NOT NULL,
    "rowCount" INTEGER,
    "truncated" BOOLEAN NOT NULL DEFAULT false,
    "durationMs" INTEGER,
    "firmPredicateJson" TEXT,
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tool_calls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_events" (
    "id" TEXT NOT NULL,
    "loginId" INTEGER,
    "conversationId" TEXT,
    "kind" TEXT NOT NULL,
    "detailJson" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scope_snapshots" (
    "id" TEXT NOT NULL,
    "loginId" INTEGER NOT NULL,
    "hash" TEXT NOT NULL,
    "resolvedJson" TEXT NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "scope_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usage_counters" (
    "loginId" INTEGER NOT NULL,
    "day" TEXT NOT NULL,
    "requests" INTEGER NOT NULL DEFAULT 0,
    "tokensIn" INTEGER NOT NULL DEFAULT 0,
    "tokensOut" INTEGER NOT NULL DEFAULT 0,
    "costMicros" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "usage_counters_pkey" PRIMARY KEY ("loginId","day")
);

-- CreateTable
CREATE TABLE "glossary_entries" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "phrase" TEXT NOT NULL,
    "canonical" TEXT NOT NULL,
    "metaJson" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "glossary_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "firm_aliases" (
    "id" TEXT NOT NULL,
    "canonicalFirm" TEXT NOT NULL,
    "matchValue" TEXT NOT NULL,
    "matchMode" TEXT NOT NULL DEFAULT 'equals_insensitive',
    "approved" BOOLEAN NOT NULL DEFAULT false,
    "proposedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "firm_aliases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "firm_value_census" (
    "id" TEXT NOT NULL,
    "tableName" TEXT NOT NULL,
    "columnName" TEXT NOT NULL,
    "rawValue" TEXT NOT NULL,
    "rowCount" INTEGER NOT NULL,
    "matchedFirm" TEXT,
    "observedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "firm_value_census_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "unresolved_terms" (
    "id" TEXT NOT NULL,
    "phrase" TEXT NOT NULL,
    "language" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "conversationId" TEXT,

    CONSTRAINT "unresolved_terms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "report_artifacts" (
    "id" TEXT NOT NULL,
    "loginId" INTEGER NOT NULL,
    "archetype" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "rowCount" INTEGER NOT NULL,
    "payload" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "downloadLog" TEXT,

    CONSTRAINT "report_artifacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eval_cases" (
    "id" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "persona" TEXT NOT NULL,
    "expectedToolsJson" TEXT NOT NULL,
    "forbiddenToolsJson" TEXT,
    "expectedFactsJson" TEXT,
    "expectedRefusal" BOOLEAN NOT NULL DEFAULT false,
    "expectedDeepLinkJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "eval_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eval_runs" (
    "id" TEXT NOT NULL,
    "gitSha" TEXT,
    "promptVersion" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "eval_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eval_results" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "toolChoiceF1" DOUBLE PRECISION,
    "grounded" BOOLEAN,
    "factRecall" DOUBLE PRECISION,
    "languageOk" BOOLEAN,
    "deepLinkOk" BOOLEAN,
    "judgeScore" DOUBLE PRECISION,
    "raw" TEXT,

    CONSTRAINT "eval_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "denylist" (
    "loginId" INTEGER NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "denylist_pkey" PRIMARY KEY ("loginId")
);

-- CreateIndex
CREATE INDEX "conversations_loginId_lastMessageAt_idx" ON "conversations"("loginId", "lastMessageAt");

-- CreateIndex
CREATE INDEX "messages_conversationId_createdAt_idx" ON "messages"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "tool_calls_messageId_idx" ON "tool_calls"("messageId");

-- CreateIndex
CREATE INDEX "tool_calls_name_createdAt_idx" ON "tool_calls"("name", "createdAt");

-- CreateIndex
CREATE INDEX "audit_events_kind_createdAt_idx" ON "audit_events"("kind", "createdAt");

-- CreateIndex
CREATE INDEX "audit_events_loginId_createdAt_idx" ON "audit_events"("loginId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "scope_snapshots_loginId_hash_key" ON "scope_snapshots"("loginId", "hash");

-- CreateIndex
CREATE INDEX "glossary_entries_kind_active_idx" ON "glossary_entries"("kind", "active");

-- CreateIndex
CREATE UNIQUE INDEX "firm_aliases_canonicalFirm_matchValue_key" ON "firm_aliases"("canonicalFirm", "matchValue");

-- CreateIndex
CREATE UNIQUE INDEX "firm_value_census_tableName_columnName_rawValue_key" ON "firm_value_census"("tableName", "columnName", "rawValue");

-- CreateIndex
CREATE INDEX "unresolved_terms_phrase_idx" ON "unresolved_terms"("phrase");

-- CreateIndex
CREATE INDEX "report_artifacts_loginId_createdAt_idx" ON "report_artifacts"("loginId", "createdAt");

-- CreateIndex
CREATE INDEX "eval_results_runId_idx" ON "eval_results"("runId");

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tool_calls" ADD CONSTRAINT "tool_calls_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eval_results" ADD CONSTRAINT "eval_results_runId_fkey" FOREIGN KEY ("runId") REFERENCES "eval_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eval_results" ADD CONSTRAINT "eval_results_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "eval_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

