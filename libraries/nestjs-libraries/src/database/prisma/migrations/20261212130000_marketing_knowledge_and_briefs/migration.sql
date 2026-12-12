-- AlterTable
ALTER TABLE "ContentDraft" ADD COLUMN     "briefId" TEXT;

-- CreateTable
CREATE TABLE "ContentBrief" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "commandId" VARCHAR(128) NOT NULL,
    "commandHash" VARCHAR(64) NOT NULL,
    "title" TEXT NOT NULL,
    "objective" TEXT NOT NULL,
    "instructions" TEXT NOT NULL,
    "brandId" TEXT,
    "campaignId" TEXT,
    "evidence" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContentBrief_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BrandKnowledgeEntry" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "commandId" VARCHAR(128) NOT NULL,
    "requestHash" VARCHAR(64) NOT NULL,
    "createdBy" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'fact',
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'unverified',
    "validFrom" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "updatedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "BrandKnowledgeEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BrandKnowledgeRevision" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "actorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BrandKnowledgeRevision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ContentBrief_organizationId_createdAt_idx" ON "ContentBrief"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "ContentBrief_brandId_idx" ON "ContentBrief"("brandId");

-- CreateIndex
CREATE INDEX "ContentBrief_campaignId_idx" ON "ContentBrief"("campaignId");

-- CreateIndex
CREATE UNIQUE INDEX "ContentBrief_organizationId_commandId_key" ON "ContentBrief"("organizationId", "commandId");

-- CreateIndex
CREATE INDEX "BrandKnowledgeEntry_organizationId_brandId_deletedAt_idx" ON "BrandKnowledgeEntry"("organizationId", "brandId", "deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "BrandKnowledgeEntry_organizationId_commandId_key" ON "BrandKnowledgeEntry"("organizationId", "commandId");

-- CreateIndex
CREATE INDEX "BrandKnowledgeRevision_organizationId_createdAt_idx" ON "BrandKnowledgeRevision"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "BrandKnowledgeRevision_entryId_revision_key" ON "BrandKnowledgeRevision"("entryId", "revision");

-- CreateIndex
CREATE INDEX "ContentDraft_briefId_idx" ON "ContentDraft"("briefId");

-- AddForeignKey
ALTER TABLE "ContentDraft" ADD CONSTRAINT "ContentDraft_briefId_fkey" FOREIGN KEY ("briefId") REFERENCES "ContentBrief"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentBrief" ADD CONSTRAINT "ContentBrief_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentBrief" ADD CONSTRAINT "ContentBrief_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "AIBrandProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentBrief" ADD CONSTRAINT "ContentBrief_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrandKnowledgeEntry" ADD CONSTRAINT "BrandKnowledgeEntry_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrandKnowledgeEntry" ADD CONSTRAINT "BrandKnowledgeEntry_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "AIBrandProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrandKnowledgeRevision" ADD CONSTRAINT "BrandKnowledgeRevision_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "BrandKnowledgeEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;
