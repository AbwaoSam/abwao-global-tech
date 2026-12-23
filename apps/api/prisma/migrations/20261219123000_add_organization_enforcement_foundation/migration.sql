-- CreateEnum
CREATE TYPE "OrganizationEnforcementCaseType" AS ENUM ('DISCIPLINARY_ABUSE', 'DISCIPLINARY_COMPLIANCE', 'EMERGENCY_SECURITY');

-- CreateEnum
CREATE TYPE "OrganizationEnforcementCaseStatus" AS ENUM ('PENDING_APPROVAL', 'ACTIVE', 'LIFTED', 'DISMISSED', 'TERMINATION_REVIEW', 'TERMINATED');

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "suspendedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "OrganizationEnforcementCase" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "caseType" "OrganizationEnforcementCaseType" NOT NULL,
    "status" "OrganizationEnforcementCaseStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "reason" TEXT NOT NULL,
    "evidenceRefs" JSONB,
    "initiatedByEmployeeId" TEXT NOT NULL,
    "approvedByEmployeeId" TEXT,
    "initiatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "nextReviewAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrganizationEnforcementCase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrganizationEnforcementEvent" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "actorEmployeeId" TEXT,
    "actorNameSnapshot" TEXT,
    "actorEmployeeNumberSnapshot" TEXT,
    "authorityRoleSnapshot" TEXT,
    "details" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrganizationEnforcementEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrganizationEnforcementCase_organizationId_status_idx" ON "OrganizationEnforcementCase"("organizationId", "status");

-- CreateIndex
CREATE INDEX "OrganizationEnforcementCase_status_nextReviewAt_idx" ON "OrganizationEnforcementCase"("status", "nextReviewAt");

-- CreateIndex
CREATE INDEX "OrganizationEnforcementCase_initiatedByEmployeeId_idx" ON "OrganizationEnforcementCase"("initiatedByEmployeeId");

-- CreateIndex
CREATE INDEX "OrganizationEnforcementCase_approvedByEmployeeId_idx" ON "OrganizationEnforcementCase"("approvedByEmployeeId");

-- CreateIndex
CREATE INDEX "OrganizationEnforcementEvent_caseId_createdAt_idx" ON "OrganizationEnforcementEvent"("caseId", "createdAt");

-- CreateIndex
CREATE INDEX "OrganizationEnforcementEvent_actorEmployeeId_createdAt_idx" ON "OrganizationEnforcementEvent"("actorEmployeeId", "createdAt");

-- CreateIndex
CREATE INDEX "OrganizationEnforcementEvent_eventType_createdAt_idx" ON "OrganizationEnforcementEvent"("eventType", "createdAt");

-- AddForeignKey
ALTER TABLE "OrganizationEnforcementCase" ADD CONSTRAINT "OrganizationEnforcementCase_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationEnforcementCase" ADD CONSTRAINT "OrganizationEnforcementCase_initiatedByEmployeeId_fkey" FOREIGN KEY ("initiatedByEmployeeId") REFERENCES "PlatformEmployee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationEnforcementCase" ADD CONSTRAINT "OrganizationEnforcementCase_approvedByEmployeeId_fkey" FOREIGN KEY ("approvedByEmployeeId") REFERENCES "PlatformEmployee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationEnforcementEvent" ADD CONSTRAINT "OrganizationEnforcementEvent_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "OrganizationEnforcementCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationEnforcementEvent" ADD CONSTRAINT "OrganizationEnforcementEvent_actorEmployeeId_fkey" FOREIGN KEY ("actorEmployeeId") REFERENCES "PlatformEmployee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Enforcement cases: controlled lifecycle updates only
REVOKE ALL PRIVILEGES ON TABLE "OrganizationEnforcementCase" FROM agte_app;

GRANT SELECT, INSERT ON TABLE "OrganizationEnforcementCase" TO agte_app;

GRANT UPDATE (
    "status",
    "approvedByEmployeeId",
    "approvedAt",
    "startedAt",
    "endsAt",
    "nextReviewAt",
    "updatedAt"
)
ON TABLE "OrganizationEnforcementCase"
TO agte_app;

-- Enforcement events: strictly append-only for the application role
REVOKE ALL PRIVILEGES ON TABLE "OrganizationEnforcementEvent" FROM agte_app;

GRANT SELECT, INSERT ON TABLE "OrganizationEnforcementEvent" TO agte_app;

-- Allow the application to use enforcement enum types
GRANT USAGE ON TYPE "OrganizationEnforcementCaseType" TO agte_app;
GRANT USAGE ON TYPE "OrganizationEnforcementCaseStatus" TO agte_app;
