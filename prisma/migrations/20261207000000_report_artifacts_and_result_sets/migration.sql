-- AlterTable
ALTER TABLE "report_artifacts"
ADD COLUMN "conversationId" TEXT,
ADD COLUMN "filename" TEXT NOT NULL DEFAULT 'report.pdf',
ADD COLUMN "mimeType" TEXT NOT NULL DEFAULT 'application/pdf',
ADD COLUMN "firmScopeJson" TEXT,
ADD COLUMN "specJson" TEXT,
ADD COLUMN "resultSetRefId" TEXT;

-- CreateTable
CREATE TABLE "conversation_result_sets" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "loginId" INTEGER NOT NULL,
    "toolName" TEXT NOT NULL,
    "rowsJson" TEXT NOT NULL,
    "firmScopeJson" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "conversation_result_sets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "report_artifacts_conversationId_createdAt_idx" ON "report_artifacts"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "conversation_result_sets_conversationId_createdAt_idx" ON "conversation_result_sets"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "conversation_result_sets_loginId_createdAt_idx" ON "conversation_result_sets"("loginId", "createdAt");
