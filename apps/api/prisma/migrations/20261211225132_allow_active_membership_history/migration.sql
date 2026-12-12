-- AlterTable
ALTER TABLE "MembershipHistory" ALTER COLUMN "roleAtEnd" DROP NOT NULL,
ALTER COLUMN "endedAt" DROP NOT NULL,
ALTER COLUMN "departureType" DROP NOT NULL,
ALTER COLUMN "retentionExpiresAt" DROP NOT NULL;
-- Ensure active membership periods have no termination data,
-- and completed periods have all termination data.
ALTER TABLE "MembershipHistory"
ADD CONSTRAINT "MembershipHistory_termination_fields_consistency_check"
CHECK (
  (
    "endedAt" IS NULL
    AND "roleAtEnd" IS NULL
    AND "departureType" IS NULL
    AND "retentionExpiresAt" IS NULL
    AND "endedByUserId" IS NULL
    AND "endedByNameSnapshot" IS NULL
    AND "departureReason" IS NULL
  )
  OR
  (
    "endedAt" IS NOT NULL
    AND "roleAtEnd" IS NOT NULL
    AND "departureType" IS NOT NULL
    AND "retentionExpiresAt" IS NOT NULL
  )
);