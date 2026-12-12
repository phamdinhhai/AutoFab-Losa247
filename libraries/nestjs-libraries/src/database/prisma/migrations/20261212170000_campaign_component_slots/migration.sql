CREATE TYPE "CampaignComponentRole" AS ENUM ('TEXT', 'IMAGE', 'USER_VIDEO');
CREATE TYPE "CampaignComponentAssignment" AS ENUM ('HUMAN', 'AI');
ALTER TYPE "CampaignEntityType" ADD VALUE 'FACEBOOK_PLAN';

ALTER TABLE "CampaignItem"
    ADD COLUMN "plannedTitle" TEXT,
    ADD COLUMN "planningRevision" INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN "plannedDraftId" TEXT;

CREATE UNIQUE INDEX "CampaignItem_plannedDraftId_key" ON "CampaignItem"("plannedDraftId");
ALTER TABLE "CampaignItem" ADD CONSTRAINT "CampaignItem_plannedDraftId_fkey"
    FOREIGN KEY ("plannedDraftId") REFERENCES "ContentDraft"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "CampaignItemComponentSlot" (
    "campaignItemId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "role" "CampaignComponentRole" NOT NULL,
    "required" BOOLEAN NOT NULL,
    "position" INTEGER NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "dueAt" TIMESTAMP(3),
    "assignment" "CampaignComponentAssignment" NOT NULL,
    "assigneeUserId" TEXT,
    CONSTRAINT "CampaignItemComponentSlot_pkey" PRIMARY KEY ("campaignItemId","id"),
    CONSTRAINT "CampaignItemComponentSlot_campaignItemId_fkey"
        FOREIGN KEY ("campaignItemId") REFERENCES "CampaignItem"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
