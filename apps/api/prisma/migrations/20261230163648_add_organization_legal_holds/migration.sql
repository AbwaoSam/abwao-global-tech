-- CreateEnum
CREATE TYPE "OrganizationLegalHoldStatus" AS ENUM ('ACTIVE', 'RELEASED');

-- CreateEnum
CREATE TYPE "OrganizationLegalHoldEventType" AS ENUM ('PLACED', 'RELEASED');

-- CreateTable
CREATE TABLE "OrganizationLegalHold" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "status" "OrganizationLegalHoldStatus" NOT NULL DEFAULT 'ACTIVE',
    "matterReference" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "placedByEmployeeId" TEXT NOT NULL,
    "placedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "releasedByEmployeeId" TEXT,
    "releasedAt" TIMESTAMP(3),
    "releaseReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrganizationLegalHold_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrganizationLegalHoldEvent" (
    "id" TEXT NOT NULL,
    "legalHoldId" TEXT NOT NULL,
    "eventType" "OrganizationLegalHoldEventType" NOT NULL,
    "actorEmployeeId" TEXT NOT NULL,
    "actorNameSnapshot" TEXT NOT NULL,
    "actorEmployeeNumberSnapshot" TEXT NOT NULL,
    "authorityRoleSnapshot" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrganizationLegalHoldEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrganizationLegalHold_organizationId_status_idx" ON "OrganizationLegalHold"("organizationId", "status");

-- CreateIndex
CREATE INDEX "OrganizationLegalHold_status_placedAt_idx" ON "OrganizationLegalHold"("status", "placedAt");

-- CreateIndex
CREATE INDEX "OrganizationLegalHold_placedByEmployeeId_idx" ON "OrganizationLegalHold"("placedByEmployeeId");

-- CreateIndex
CREATE INDEX "OrganizationLegalHold_releasedByEmployeeId_idx" ON "OrganizationLegalHold"("releasedByEmployeeId");

-- CreateIndex
CREATE INDEX "OrganizationLegalHoldEvent_legalHoldId_createdAt_idx" ON "OrganizationLegalHoldEvent"("legalHoldId", "createdAt");

-- CreateIndex
CREATE INDEX "OrganizationLegalHoldEvent_actorEmployeeId_createdAt_idx" ON "OrganizationLegalHoldEvent"("actorEmployeeId", "createdAt");

-- CreateIndex
CREATE INDEX "OrganizationLegalHoldEvent_eventType_createdAt_idx" ON "OrganizationLegalHoldEvent"("eventType", "createdAt");

-- AddForeignKey
ALTER TABLE "OrganizationLegalHold" ADD CONSTRAINT "OrganizationLegalHold_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationLegalHold" ADD CONSTRAINT "OrganizationLegalHold_placedByEmployeeId_fkey" FOREIGN KEY ("placedByEmployeeId") REFERENCES "PlatformEmployee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationLegalHold" ADD CONSTRAINT "OrganizationLegalHold_releasedByEmployeeId_fkey" FOREIGN KEY ("releasedByEmployeeId") REFERENCES "PlatformEmployee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationLegalHoldEvent" ADD CONSTRAINT "OrganizationLegalHoldEvent_legalHoldId_fkey" FOREIGN KEY ("legalHoldId") REFERENCES "OrganizationLegalHold"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationLegalHoldEvent" ADD CONSTRAINT "OrganizationLegalHoldEvent_actorEmployeeId_fkey" FOREIGN KEY ("actorEmployeeId") REFERENCES "PlatformEmployee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Enforce valid legal-hold placement details.
ALTER TABLE "OrganizationLegalHold"
ADD CONSTRAINT "OrganizationLegalHold_matterReference_not_empty"
CHECK (length(btrim("matterReference")) > 0);

ALTER TABLE "OrganizationLegalHold"
ADD CONSTRAINT "OrganizationLegalHold_reason_not_empty"
CHECK (length(btrim("reason")) > 0);

-- Enforce consistent release lifecycle metadata.
ALTER TABLE "OrganizationLegalHold"
ADD CONSTRAINT "OrganizationLegalHold_release_state_consistent"
CHECK (
    (
        "status" = 'ACTIVE'
        AND "releasedByEmployeeId" IS NULL
        AND "releasedAt" IS NULL
        AND "releaseReason" IS NULL
    )
    OR
    (
        "status" = 'RELEASED'
        AND "releasedByEmployeeId" IS NOT NULL
        AND "releasedAt" IS NOT NULL
        AND "releaseReason" IS NOT NULL
        AND length(btrim("releaseReason")) > 0
    )
);

-- Prevent an employee from releasing their own legal hold.
ALTER TABLE "OrganizationLegalHold"
ADD CONSTRAINT "OrganizationLegalHold_no_self_release"
CHECK (
    "releasedByEmployeeId" IS NULL
    OR "placedByEmployeeId" <> "releasedByEmployeeId"
);

-- Require non-empty governance event reasons.
ALTER TABLE "OrganizationLegalHoldEvent"
ADD CONSTRAINT "OrganizationLegalHoldEvent_reason_not_empty"
CHECK (length(btrim("reason")) > 0);

-- Allow only the single ACTIVE -> RELEASED lifecycle transition.
CREATE OR REPLACE FUNCTION public.prevent_organization_legal_hold_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF OLD."status" = 'RELEASED' THEN
        RAISE EXCEPTION
            'Released legal holds are immutable'
        USING
            ERRCODE = '23514',
            CONSTRAINT = 'OrganizationLegalHold_released_immutable';
    END IF;

    IF NEW."status" <> 'RELEASED' THEN
        RAISE EXCEPTION
            'The only permitted legal-hold update is ACTIVE to RELEASED'
        USING
            ERRCODE = '23514',
            CONSTRAINT = 'OrganizationLegalHold_invalid_transition';
    END IF;

    IF NEW."id" IS DISTINCT FROM OLD."id"
       OR NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
       OR NEW."matterReference" IS DISTINCT FROM OLD."matterReference"
       OR NEW."reason" IS DISTINCT FROM OLD."reason"
       OR NEW."placedByEmployeeId" IS DISTINCT FROM OLD."placedByEmployeeId"
       OR NEW."placedAt" IS DISTINCT FROM OLD."placedAt"
       OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
        RAISE EXCEPTION
            'Legal-hold identity and placement details cannot be modified'
        USING
            ERRCODE = '23514',
            CONSTRAINT = 'OrganizationLegalHold_placement_immutable';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "OrganizationLegalHold_prevent_mutation"
BEFORE UPDATE ON "OrganizationLegalHold"
FOR EACH ROW
EXECUTE FUNCTION public.prevent_organization_legal_hold_mutation();

-- Legal-hold records must never be deleted or truncated.
CREATE OR REPLACE FUNCTION public.prevent_organization_legal_hold_deletion()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION
        'Organization legal-hold records are permanently retained'
    USING
        ERRCODE = '23514',
        CONSTRAINT = 'OrganizationLegalHold_permanent_retention';

    RETURN NULL;
END;
$$;

CREATE TRIGGER "OrganizationLegalHold_prevent_delete"
BEFORE DELETE ON "OrganizationLegalHold"
FOR EACH ROW
EXECUTE FUNCTION public.prevent_organization_legal_hold_deletion();

CREATE TRIGGER "OrganizationLegalHold_prevent_truncate"
BEFORE TRUNCATE ON "OrganizationLegalHold"
FOR EACH STATEMENT
EXECUTE FUNCTION public.prevent_organization_legal_hold_deletion();

-- Governance events are append-only and cannot be modified or removed.
CREATE OR REPLACE FUNCTION public.prevent_organization_legal_hold_event_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION
        'Organization legal-hold governance events are immutable'
    USING
        ERRCODE = '23514',
        CONSTRAINT = 'OrganizationLegalHoldEvent_immutable';

    RETURN NULL;
END;
$$;

CREATE TRIGGER "OrganizationLegalHoldEvent_prevent_update_delete"
BEFORE UPDATE OR DELETE ON "OrganizationLegalHoldEvent"
FOR EACH ROW
EXECUTE FUNCTION public.prevent_organization_legal_hold_event_mutation();

CREATE TRIGGER "OrganizationLegalHoldEvent_prevent_truncate"
BEFORE TRUNCATE ON "OrganizationLegalHoldEvent"
FOR EACH STATEMENT
EXECUTE FUNCTION public.prevent_organization_legal_hold_event_mutation();