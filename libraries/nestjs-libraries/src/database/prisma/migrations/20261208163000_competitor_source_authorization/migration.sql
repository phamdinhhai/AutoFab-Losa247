-- Additive migration separating business authorization from authentication/connectivity
-- on CompetitorSource so unauthorized sources remain blocked from automated collection.

ALTER TABLE "CompetitorSource"
  ADD COLUMN IF NOT EXISTS "authorizationStatus" TEXT NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS "authorizationNote" TEXT,
  ADD COLUMN IF NOT EXISTS "authorizedById" TEXT,
  ADD COLUMN IF NOT EXISTS "authorizedAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "CompetitorSource_organizationId_authorizationStatus_idx"
  ON "CompetitorSource"("organizationId", "authorizationStatus");
