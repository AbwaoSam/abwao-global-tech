-- AlterTable
ALTER TABLE "OrganizationDeletionRequest" ADD COLUMN     "lastAttemptAt" TIMESTAMP(3),
ADD COLUMN     "lastErrorAt" TIMESTAMP(3),
ADD COLUMN     "lastErrorCode" TEXT,
ADD COLUMN     "lastErrorMessage" TEXT,
ADD COLUMN     "nextAttemptAt" TIMESTAMP(3),
ADD COLUMN     "processingAttempts" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "PlatformEmployee" ALTER COLUMN "employeeNumber" SET DEFAULT ('AGTE-EMP-'::text || CASE WHEN length(nextval('public.platform_employee_number_seq'::regclass)::text) < 6 THEN lpad(currval('public.platform_employee_number_seq'::regclass)::text, 6, '0'::text) ELSE currval('public.platform_employee_number_seq'::regclass)::text END);

-- CreateTable
CREATE TABLE "OrganizationDeletionCertificate" (
    "id" TEXT NOT NULL,
    "deletionRequestId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "certificateNumber" TEXT NOT NULL,
    "organizationNameSnapshot" TEXT NOT NULL,
    "organizationCreatedAt" TIMESTAMP(3) NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL,
    "confirmedAt" TIMESTAMP(3) NOT NULL,
    "scheduledDeletionAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3) NOT NULL,
    "retentionPolicyVersion" TEXT NOT NULL,
    "deletedDataSummary" JSONB NOT NULL,
    "certificateHash" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrganizationDeletionCertificate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationDeletionCertificate_deletionRequestId_key" ON "OrganizationDeletionCertificate"("deletionRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationDeletionCertificate_certificateNumber_key" ON "OrganizationDeletionCertificate"("certificateNumber");

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationDeletionCertificate_certificateHash_key" ON "OrganizationDeletionCertificate"("certificateHash");

-- CreateIndex
CREATE INDEX "OrganizationDeletionCertificate_organizationId_issuedAt_idx" ON "OrganizationDeletionCertificate"("organizationId", "issuedAt");

-- CreateIndex
CREATE INDEX "OrganizationDeletionRequest_status_scheduledDeletionAt_next_idx" ON "OrganizationDeletionRequest"("status", "scheduledDeletionAt", "nextAttemptAt");

-- AddForeignKey
ALTER TABLE "OrganizationDeletionCertificate" ADD CONSTRAINT "OrganizationDeletionCertificate_deletionRequestId_fkey" FOREIGN KEY ("deletionRequestId") REFERENCES "OrganizationDeletionRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationDeletionCertificate" ADD CONSTRAINT "OrganizationDeletionCertificate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
