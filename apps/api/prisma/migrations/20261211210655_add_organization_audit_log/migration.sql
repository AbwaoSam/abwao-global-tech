-- DropForeignKey
ALTER TABLE "MembershipHistory" DROP CONSTRAINT "MembershipHistory_organizationId_fkey";

-- CreateTable
CREATE TABLE "OrganizationAuditLog" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "actorUserId" TEXT,
    "actorNameSnapshot" TEXT,
    "subjectUserId" TEXT,
    "subjectFirstNameSnapshot" TEXT,
    "subjectLastNameSnapshot" TEXT,
    "eventType" TEXT NOT NULL,
    "previousRole" "MembershipRole",
    "newRole" "MembershipRole",
    "details" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrganizationAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrganizationAuditLog_organizationId_createdAt_idx" ON "OrganizationAuditLog"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "OrganizationAuditLog_organizationId_subjectUserId_createdAt_idx" ON "OrganizationAuditLog"("organizationId", "subjectUserId", "createdAt");

-- CreateIndex
CREATE INDEX "OrganizationAuditLog_actorUserId_createdAt_idx" ON "OrganizationAuditLog"("actorUserId", "createdAt");

-- CreateIndex
CREATE INDEX "OrganizationAuditLog_eventType_createdAt_idx" ON "OrganizationAuditLog"("eventType", "createdAt");
