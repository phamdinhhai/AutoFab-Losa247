-- Additive, backward-compatible migration for:
-- 1. Organization mandatory post approval policy & Post rejection reason / competitor link
-- 2. CompetitorSource & CompetitorContentItem (unified multi-adapter acquisition + AI scoring)
-- 3. ContentAutomationRule (recurring Inngest content generation)
-- 4. GroupDistributionTarget & PostGroupDistribution (compliant Facebook Group distribution workflow)

ALTER TABLE "Organization"
  ADD COLUMN IF NOT EXISTS "requirePostApproval" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "allowSelfApproval" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "Post"
  ADD COLUMN IF NOT EXISTS "approvalRejectionReason" TEXT,
  ADD COLUMN IF NOT EXISTS "competitorItemId" TEXT;

ALTER TABLE "ApiKey"
  ADD COLUMN IF NOT EXISTS "scope" TEXT NOT NULL DEFAULT 'full';

CREATE TABLE IF NOT EXISTS "CompetitorSource" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "adapterType" TEXT NOT NULL,
  "platform" TEXT NOT NULL DEFAULT 'facebook',
  "sourceUrl" TEXT,
  "externalSourceId" TEXT,
  "encryptedCredentials" TEXT,
  "authStatus" TEXT NOT NULL DEFAULT 'NONE',
  "tokenExpiresAt" TIMESTAMP(3),
  "active" BOOLEAN NOT NULL DEFAULT true,
  "autoSyncEnabled" BOOLEAN NOT NULL DEFAULT false,
  "syncIntervalMinutes" INTEGER NOT NULL DEFAULT 360,
  "lastSyncedAt" TIMESTAMP(3),
  "lastSyncStatus" TEXT,
  "lastSyncError" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "CompetitorSource_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CompetitorContentItem" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "sourceId" TEXT,
  "adapterType" TEXT NOT NULL,
  "platform" TEXT NOT NULL DEFAULT 'facebook',
  "externalId" TEXT,
  "canonicalUrl" TEXT,
  "urlHash" TEXT,
  "contentHash" TEXT NOT NULL,
  "authorName" TEXT,
  "authorUrl" TEXT,
  "title" TEXT,
  "content" TEXT NOT NULL,
  "mediaUrls" JSONB,
  "publishedAt" TIMESTAMP(3),
  "metrics" JSONB,
  "language" TEXT,
  "status" TEXT NOT NULL DEFAULT 'NEW',
  "aiOverallScore" INTEGER,
  "aiRelevanceScore" INTEGER,
  "aiBrandFitScore" INTEGER,
  "aiEngagementScore" INTEGER,
  "aiSummary" TEXT,
  "aiKeyTakeaways" JSONB,
  "aiTopics" JSONB,
  "aiContentAngle" TEXT,
  "aiHookIdea" TEXT,
  "aiRecommendedFormat" TEXT,
  "aiReasoning" TEXT,
  "aiAnalyzedAt" TIMESTAMP(3),
  "generatedPostId" TEXT,
  "rawMetadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "CompetitorContentItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ContentAutomationRule" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "brandId" TEXT,
  "sourceIds" JSONB,
  "integrationIds" JSONB NOT NULL,
  "scheduleCron" TEXT NOT NULL DEFAULT '0 */6 * * *',
  "minScoreThreshold" INTEGER NOT NULL DEFAULT 70,
  "maxDraftsPerRun" INTEGER NOT NULL DEFAULT 2,
  "dailyDraftCap" INTEGER NOT NULL DEFAULT 5,
  "maxItemAgeDays" INTEGER NOT NULL DEFAULT 14,
  "generateMedia" BOOLEAN NOT NULL DEFAULT false,
  "language" TEXT NOT NULL DEFAULT 'vi',
  "tone" TEXT,
  "extraInstructions" TEXT,
  "lastRunAt" TIMESTAMP(3),
  "lastRunStatus" TEXT,
  "lastRunSummary" TEXT,
  "lastRunDraftCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "ContentAutomationRule_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CompetitorExecutionLog" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "entityId" TEXT,
  "entityName" TEXT,
  "status" TEXT NOT NULL,
  "itemsReceived" INTEGER NOT NULL DEFAULT 0,
  "itemsInserted" INTEGER NOT NULL DEFAULT 0,
  "itemsUpdated" INTEGER NOT NULL DEFAULT 0,
  "duplicatesSkipped" INTEGER NOT NULL DEFAULT 0,
  "draftsCreated" INTEGER NOT NULL DEFAULT 0,
  "summary" TEXT,
  "error" TEXT,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),

  CONSTRAINT "CompetitorExecutionLog_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "GroupDistributionTarget" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "groupUrl" TEXT NOT NULL,
  "groupId" TEXT,
  "category" TEXT,
  "notes" TEXT,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "GroupDistributionTarget_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "PostGroupDistribution" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "postId" TEXT NOT NULL,
  "targetId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "customCaption" TEXT,
  "externalPostUrl" TEXT,
  "notes" TEXT,
  "sharedAt" TIMESTAMP(3),
  "sharedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "PostGroupDistribution_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "Post_competitorItemId_idx" ON "Post"("competitorItemId");
CREATE INDEX IF NOT EXISTS "Post_organizationId_approvalStatus_idx" ON "Post"("organizationId", "approvalStatus");

CREATE INDEX IF NOT EXISTS "CompetitorSource_organizationId_active_idx" ON "CompetitorSource"("organizationId", "active");
CREATE INDEX IF NOT EXISTS "CompetitorSource_organizationId_adapterType_idx" ON "CompetitorSource"("organizationId", "adapterType");
CREATE INDEX IF NOT EXISTS "CompetitorSource_organizationId_platform_idx" ON "CompetitorSource"("organizationId", "platform");

CREATE INDEX IF NOT EXISTS "CompetitorContentItem_organizationId_status_idx" ON "CompetitorContentItem"("organizationId", "status");
CREATE INDEX IF NOT EXISTS "CompetitorContentItem_organizationId_aiOverallScore_idx" ON "CompetitorContentItem"("organizationId", "aiOverallScore");
CREATE INDEX IF NOT EXISTS "CompetitorContentItem_organizationId_urlHash_idx" ON "CompetitorContentItem"("organizationId", "urlHash");
CREATE INDEX IF NOT EXISTS "CompetitorContentItem_organizationId_contentHash_idx" ON "CompetitorContentItem"("organizationId", "contentHash");
CREATE INDEX IF NOT EXISTS "CompetitorContentItem_organizationId_sourceId_externalId_idx" ON "CompetitorContentItem"("organizationId", "sourceId", "externalId");
CREATE INDEX IF NOT EXISTS "CompetitorContentItem_organizationId_createdAt_idx" ON "CompetitorContentItem"("organizationId", "createdAt");

CREATE INDEX IF NOT EXISTS "ContentAutomationRule_organizationId_active_idx" ON "ContentAutomationRule"("organizationId", "active");
CREATE INDEX IF NOT EXISTS "CompetitorExecutionLog_organizationId_startedAt_idx" ON "CompetitorExecutionLog"("organizationId", "startedAt");
CREATE INDEX IF NOT EXISTS "CompetitorExecutionLog_organizationId_kind_startedAt_idx" ON "CompetitorExecutionLog"("organizationId", "kind", "startedAt");
CREATE INDEX IF NOT EXISTS "GroupDistributionTarget_organizationId_active_idx" ON "GroupDistributionTarget"("organizationId", "active");

CREATE UNIQUE INDEX IF NOT EXISTS "PostGroupDistribution_postId_targetId_key" ON "PostGroupDistribution"("postId", "targetId");
CREATE INDEX IF NOT EXISTS "PostGroupDistribution_organizationId_status_idx" ON "PostGroupDistribution"("organizationId", "status");
CREATE INDEX IF NOT EXISTS "PostGroupDistribution_organizationId_postId_idx" ON "PostGroupDistribution"("organizationId", "postId");

ALTER TABLE "Post"
  ADD CONSTRAINT "Post_competitorItemId_fkey"
  FOREIGN KEY ("competitorItemId") REFERENCES "CompetitorContentItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "CompetitorSource"
  ADD CONSTRAINT "CompetitorSource_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CompetitorContentItem"
  ADD CONSTRAINT "CompetitorContentItem_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CompetitorContentItem"
  ADD CONSTRAINT "CompetitorContentItem_sourceId_fkey"
  FOREIGN KEY ("sourceId") REFERENCES "CompetitorSource"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ContentAutomationRule"
  ADD CONSTRAINT "ContentAutomationRule_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CompetitorExecutionLog"
  ADD CONSTRAINT "CompetitorExecutionLog_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "GroupDistributionTarget"
  ADD CONSTRAINT "GroupDistributionTarget_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PostGroupDistribution"
  ADD CONSTRAINT "PostGroupDistribution_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PostGroupDistribution"
  ADD CONSTRAINT "PostGroupDistribution_postId_fkey"
  FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PostGroupDistribution"
  ADD CONSTRAINT "PostGroupDistribution_targetId_fkey"
  FOREIGN KEY ("targetId") REFERENCES "GroupDistributionTarget"("id") ON DELETE CASCADE ON UPDATE CASCADE;
