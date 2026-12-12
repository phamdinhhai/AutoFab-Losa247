ALTER TABLE "CampaignItem" ADD COLUMN "componentReviewRequired" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CampaignItemComponentSlot" ADD COLUMN "selectedReviewId" TEXT;
ALTER TABLE "ContentDraftReview"
    ADD COLUMN "component" JSONB,
    ADD COLUMN "componentSelectionHash" VARCHAR(64);

CREATE UNIQUE INDEX "CampaignItemComponentSlot_selectedReviewId_key"
    ON "CampaignItemComponentSlot"("selectedReviewId");
ALTER TABLE "CampaignItemComponentSlot" ADD CONSTRAINT "CampaignItemComponentSlot_selectedReviewId_fkey"
    FOREIGN KEY ("selectedReviewId") REFERENCES "ContentDraftReview"("id") ON DELETE SET NULL ON UPDATE CASCADE;

UPDATE "CampaignItem" item SET "componentReviewRequired" = true
WHERE item."entityType" = 'FACEBOOK_PLAN'
AND EXISTS (SELECT 1 FROM "CampaignItemComponentSlot" slot WHERE slot."campaignItemId" = item."id");
