CREATE TABLE "ResearchInsight" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "brandId" TEXT,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'OBSERVATION',
    "evidenceItemIds" JSONB NOT NULL,
    "evidenceSnapshot" JSONB,
    "createdById" TEXT,
    "verifiedById" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "verificationNote" TEXT,
    "aiExecutionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResearchInsight_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ResearchInsight_organizationId_kind_idx" ON "ResearchInsight"("organizationId", "kind");
CREATE INDEX "ResearchInsight_organizationId_createdAt_idx" ON "ResearchInsight"("organizationId", "createdAt");

ALTER TABLE "ResearchInsight" ADD CONSTRAINT "ResearchInsight_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
