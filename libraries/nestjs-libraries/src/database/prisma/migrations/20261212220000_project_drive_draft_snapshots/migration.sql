CREATE TYPE "ContentDraftSnapshotKind" AS ENUM ('SAVED', 'SUBMITTED', 'APPROVED', 'PUBLISHED');
CREATE TYPE "ContentDraftSnapshotStatus" AS ENUM ('PENDING', 'PROJECTING', 'FAILED', 'READY', 'SUPERSEDED');

CREATE TABLE "ContentDraftDriveSnapshot" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "draftId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "kind" "ContentDraftSnapshotKind" NOT NULL,
    "status" "ContentDraftSnapshotStatus" NOT NULL DEFAULT 'PENDING',
    "sha256" VARCHAR(64) NOT NULL,
    "actorId" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimId" UUID,
    "claimUntil" TIMESTAMP(3),
    "failureCode" VARCHAR(64),
    "storageConfigId" TEXT,
    "rootId" TEXT,
    "fileId" TEXT,
    "fileVersion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ContentDraftDriveSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ContentDraftDriveSnapshot_draftId_revision_kind_key"
    ON "ContentDraftDriveSnapshot"("draftId", "revision", "kind");
CREATE INDEX "ContentDraftDriveSnapshot_status_nextAttemptAt_idx"
    ON "ContentDraftDriveSnapshot"("status", "nextAttemptAt");
CREATE INDEX "ContentDraftDriveSnapshot_status_claimUntil_idx"
    ON "ContentDraftDriveSnapshot"("status", "claimUntil");
CREATE INDEX "ContentDraftDriveSnapshot_organizationId_draftId_idx"
    ON "ContentDraftDriveSnapshot"("organizationId", "draftId");
ALTER TABLE "ContentDraftDriveSnapshot" ADD CONSTRAINT "ContentDraftDriveSnapshot_draftId_revision_fkey"
    FOREIGN KEY ("draftId", "revision") REFERENCES "ContentDraftRevision"("draftId", "revision") ON DELETE CASCADE ON UPDATE CASCADE;
