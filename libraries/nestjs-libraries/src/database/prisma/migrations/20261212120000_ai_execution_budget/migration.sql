-- CreateEnum
CREATE TYPE "AIExecutionOperation" AS ENUM ('TEXT', 'IMAGE');

-- CreateEnum
CREATE TYPE "AIExecutionStatus" AS ENUM ('RESERVED', 'DISPATCHING', 'UNKNOWN', 'SETTLED', 'NOT_EXECUTED');

-- CreateTable
CREATE TABLE "AIExecution" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "commandId" VARCHAR(128) NOT NULL,
    "requestHash" VARCHAR(64) NOT NULL,
    "operation" "AIExecutionOperation" NOT NULL,
    "task" VARCHAR(32) NOT NULL,
    "provider" TEXT NOT NULL,
    "providerVersion" TEXT NOT NULL,
    "providerConfigId" TEXT NOT NULL,
    "providerConfigAt" TIMESTAMP(3) NOT NULL,
    "modelConfigId" TEXT,
    "modelConfigAt" TIMESTAMP(3),
    "requestedModel" TEXT NOT NULL,
    "actualModel" TEXT,
    "promptVersion" TEXT NOT NULL,
    "quoteUsd" DECIMAL(24,12) NOT NULL,
    "costUsd" DECIMAL(24,12),
    "providerRequestId" TEXT,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "status" "AIExecutionStatus" NOT NULL DEFAULT 'RESERVED',
    "fenceToken" UUID NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "dispatchedAt" TIMESTAMP(3),
    "settledAt" TIMESTAMP(3),
    "outcomeCode" VARCHAR(64),
    "result" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AIExecution_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AIExecution_organizationId_status_expiresAt_idx" ON "AIExecution"("organizationId", "status", "expiresAt");

-- CreateIndex
CREATE INDEX "AIExecution_organizationId_provider_status_idx" ON "AIExecution"("organizationId", "provider", "status");

-- CreateIndex
CREATE UNIQUE INDEX "AIExecution_organizationId_commandId_key" ON "AIExecution"("organizationId", "commandId");

-- CreateIndex
CREATE UNIQUE INDEX "AIExecution_organizationId_provider_providerRequestId_key" ON "AIExecution"("organizationId", "provider", "providerRequestId");

-- AddForeignKey
ALTER TABLE "AIExecution" ADD CONSTRAINT "AIExecution_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

