-- CreateEnum
CREATE TYPE "MembershipDepartureType" AS ENUM ('REMOVED', 'VOLUNTARY_LEAVE', 'ACCOUNT_DELETION');

-- CreateTable
CREATE TABLE "MembershipHistory" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT,
    "memberFirstNameSnapshot" TEXT NOT NULL,
    "memberLastNameSnapshot" TEXT NOT NULL,
    "memberEmailSnapshot" TEXT NOT NULL,
    "roleAtStart" "MembershipRole" NOT NULL,
    "roleAtEnd" "MembershipRole" NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3) NOT NULL,
    "departureType" "MembershipDepartureType" NOT NULL,
    "departureReason" TEXT,
    "endedByUserId" TEXT,
    "endedByNameSnapshot" TEXT,
    "retentionExpiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MembershipHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MembershipHistory_organizationId_endedAt_idx" ON "MembershipHistory"("organizationId", "endedAt");

-- CreateIndex
CREATE INDEX "MembershipHistory_userId_idx" ON "MembershipHistory"("userId");

-- CreateIndex
CREATE INDEX "MembershipHistory_retentionExpiresAt_idx" ON "MembershipHistory"("retentionExpiresAt");

-- AddForeignKey
ALTER TABLE "MembershipHistory" ADD CONSTRAINT "MembershipHistory_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MembershipHistory" ADD CONSTRAINT "MembershipHistory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Enforce valid membership history timestamps
ALTER TABLE "MembershipHistory"
ADD CONSTRAINT "MembershipHistory_valid_period_check"
CHECK ("endedAt" >= "startedAt");

-- Enforce the agreed 12-month retention period
ALTER TABLE "MembershipHistory"
ADD CONSTRAINT "MembershipHistory_retention_period_check"
CHECK ("retentionExpiresAt" = "endedAt" + INTERVAL '12 months');