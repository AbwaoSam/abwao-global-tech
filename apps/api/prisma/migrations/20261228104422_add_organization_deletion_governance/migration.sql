-- CreateEnum
CREATE TYPE "OrganizationDeletionRequestStatus" AS ENUM ('PENDING_CONFIRMATION', 'GRACE_PERIOD', 'CANCELLED', 'COMPLETED');

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "deletedAt" TIMESTAMP(3);

-- Preserve the exactly-one-OWNER invariant for active organizations.
-- Tombstoned organizations are exempt because their operational
-- memberships are removed during permanent deletion.
CREATE OR REPLACE FUNCTION public.assert_organization_exactly_one_owner(
    p_organization_id TEXT
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
    owner_count BIGINT;
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM public."Organization"
        WHERE "id" = p_organization_id
          AND "deletedAt" IS NULL
    ) THEN
        RETURN;
    END IF;

    SELECT COUNT(*)
    INTO owner_count
    FROM public."Membership"
    WHERE "organizationId" = p_organization_id
      AND "role" = 'OWNER';

    IF owner_count <> 1 THEN
        RAISE EXCEPTION
            'Organization % must have exactly one OWNER membership; found %',
            p_organization_id,
            owner_count
        USING
            ERRCODE = '23514',
            CONSTRAINT = 'Organization_exactly_one_owner';
    END IF;
END;
$$;

-- CreateTable
CREATE TABLE "OrganizationDeletionRequest" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "requestedByUserId" TEXT NOT NULL,
    "status" "OrganizationDeletionRequestStatus" NOT NULL DEFAULT 'PENDING_CONFIRMATION',
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedAt" TIMESTAMP(3),
    "scheduledDeletionAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelledByUserId" TEXT,
    "cancellationReason" TEXT,
    "completedAt" TIMESTAMP(3),
    "certificateId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "confirmationPhraseHash" TEXT,
    "confirmationExpiresAt" TIMESTAMP(3),
    "confirmationUsedAt" TIMESTAMP(3),

    CONSTRAINT "OrganizationDeletionRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationDeletionRequest_certificateId_key" ON "OrganizationDeletionRequest"("certificateId");

-- CreateIndex
CREATE INDEX "OrganizationDeletionRequest_organizationId_status_idx" ON "OrganizationDeletionRequest"("organizationId", "status");

-- CreateIndex
CREATE INDEX "OrganizationDeletionRequest_status_scheduledDeletionAt_idx" ON "OrganizationDeletionRequest"("status", "scheduledDeletionAt");

-- CreateIndex
CREATE INDEX "OrganizationDeletionRequest_requestedByUserId_requestedAt_idx" ON "OrganizationDeletionRequest"("requestedByUserId", "requestedAt");

-- AddForeignKey
ALTER TABLE "OrganizationDeletionRequest" ADD CONSTRAINT "OrganizationDeletionRequest_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Prevent multiple active deletion requests for one organization.
CREATE UNIQUE INDEX "OrganizationDeletionRequest_one_active_per_organization_key"
ON "OrganizationDeletionRequest" ("organizationId")
WHERE "status" IN ('PENDING_CONFIRMATION', 'GRACE_PERIOD');
