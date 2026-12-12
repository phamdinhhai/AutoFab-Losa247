CREATE TYPE "MultipartUploadProvider" AS ENUM ('LEGACY', 'GOOGLE_DRIVE');

ALTER TABLE "MultipartUpload"
    ADD COLUMN "provider" "MultipartUploadProvider" NOT NULL DEFAULT 'LEGACY',
    ADD COLUMN "actorId" TEXT,
    ADD COLUMN "requestHash" VARCHAR(64),
    ADD COLUMN "storageConfigId" TEXT,
    ADD COLUMN "rootId" TEXT,
    ADD COLUMN "receiptMarker" VARCHAR(64),
    ADD COLUMN "secretSessionCiphertext" TEXT,
    ADD COLUMN "claimId" UUID,
    ADD COLUMN "claimExpiresAt" TIMESTAMP(3),
    ADD COLUMN "nextByte" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "resultFileId" TEXT,
    ADD COLUMN "resultVersion" TEXT;

CREATE INDEX "MultipartUpload_organizationId_provider_state_idx"
    ON "MultipartUpload"("organizationId", "provider", "state");
