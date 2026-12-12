-- CreateEnum
CREATE TYPE "ContentDraftReviewStatus" AS ENUM ('PENDING', 'APPROVED', 'CHANGES_REQUESTED', 'INVALIDATED');

-- AlterTable
ALTER TABLE "ContentDraft" ADD COLUMN     "lastEditedById" TEXT;

-- CreateTable
CREATE TABLE "ContentDraftFileReference" (
    "draftId" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,

    CONSTRAINT "ContentDraftFileReference_pkey" PRIMARY KEY ("draftId","fileId")
);

-- CreateTable
CREATE TABLE "ContentDraftRevision" (
    "draftId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "editedById" TEXT NOT NULL,
    "material" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentDraftRevision_pkey" PRIMARY KEY ("draftId","revision")
);

-- CreateTable
CREATE TABLE "ContentDraftManualTarget" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentDraftManualTarget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentDraftReview" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "draftId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "commandId" VARCHAR(128) NOT NULL,
    "requestHash" VARCHAR(64) NOT NULL,
    "materialHash" VARCHAR(64) NOT NULL,
    "material" JSONB NOT NULL,
    "target" JSONB,
    "status" "ContentDraftReviewStatus" NOT NULL DEFAULT 'PENDING',
    "submittedById" TEXT NOT NULL,
    "decidedById" TEXT,
    "reason" TEXT,
    "decidedAt" TIMESTAMP(3),
    "invalidatedAt" TIMESTAMP(3),
    "receipt" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentDraftReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ContentDraftFileReference_fileId_idx" ON "ContentDraftFileReference"("fileId");

-- CreateIndex
CREATE UNIQUE INDEX "ContentDraftManualTarget_organizationId_url_key" ON "ContentDraftManualTarget"("organizationId", "url");

-- CreateIndex
CREATE INDEX "ContentDraftReview_organizationId_createdAt_idx" ON "ContentDraftReview"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "ContentDraftReview_organizationId_status_createdAt_idx" ON "ContentDraftReview"("organizationId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ContentDraftReview_organizationId_commandId_key" ON "ContentDraftReview"("organizationId", "commandId");

-- CreateIndex
CREATE UNIQUE INDEX "ContentDraftReview_draftId_revision_scopeKey_key" ON "ContentDraftReview"("draftId", "revision", "scopeKey");

-- AddForeignKey
ALTER TABLE "ContentDraftFileReference" ADD CONSTRAINT "ContentDraftFileReference_draftId_fkey" FOREIGN KEY ("draftId") REFERENCES "ContentDraft"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentDraftFileReference" ADD CONSTRAINT "ContentDraftFileReference_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "File"("id") ON DELETE NO ACTION ON UPDATE CASCADE DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "ContentDraftRevision" ADD CONSTRAINT "ContentDraftRevision_draftId_fkey" FOREIGN KEY ("draftId") REFERENCES "ContentDraft"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentDraftManualTarget" ADD CONSTRAINT "ContentDraftManualTarget_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentDraftReview" ADD CONSTRAINT "ContentDraftReview_draftId_fkey" FOREIGN KEY ("draftId") REFERENCES "ContentDraft"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Once a file enters draft history, its original storage path stays readable.
-- The draft transaction acquires the same File row lock before inserting the reference.
CREATE FUNCTION block_content_draft_file_retirement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW."path" IS DISTINCT FROM OLD."path" OR
      (NEW."deletedAt" IS NOT NULL AND NEW."deletedAt" IS DISTINCT FROM OLD."deletedAt"))
     AND EXISTS (SELECT 1 FROM "ContentDraftFileReference" WHERE "fileId" = OLD."id")
  THEN
    RAISE EXCEPTION 'FILE_REFERENCED_BY_DRAFT' USING ERRCODE = '23503';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER protect_content_draft_original
BEFORE UPDATE OF "path", "deletedAt" ON "File"
FOR EACH ROW EXECUTE FUNCTION block_content_draft_file_retirement();
