-- CreateTable
CREATE TABLE "ContentDraft" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "brandId" TEXT,
    "campaignId" TEXT,
    "createdById" TEXT NOT NULL,
    "createCommandId" VARCHAR(128) NOT NULL,
    "createRequestHash" VARCHAR(64) NOT NULL,
    "content" TEXT NOT NULL,
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContentDraft_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ContentDraft_organizationId_updatedAt_idx" ON "ContentDraft"("organizationId", "updatedAt");

-- CreateIndex
CREATE INDEX "ContentDraft_brandId_idx" ON "ContentDraft"("brandId");

-- CreateIndex
CREATE INDEX "ContentDraft_campaignId_idx" ON "ContentDraft"("campaignId");

-- CreateIndex
CREATE UNIQUE INDEX "ContentDraft_organizationId_createCommandId_key" ON "ContentDraft"("organizationId", "createCommandId");

-- AddForeignKey
ALTER TABLE "ContentDraft" ADD CONSTRAINT "ContentDraft_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentDraft" ADD CONSTRAINT "ContentDraft_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "AIBrandProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentDraft" ADD CONSTRAINT "ContentDraft_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

