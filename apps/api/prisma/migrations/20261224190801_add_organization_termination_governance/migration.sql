-- CreateEnum
CREATE TYPE "OrganizationTerminationProposalStatus" AS ENUM ('PENDING_APPROVAL', 'RESPONSE_PERIOD', 'TERMINATED', 'REJECTED');

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "terminatedAt" TIMESTAMP(3);


-- CreateTable
CREATE TABLE "OrganizationTerminationProposal" (
    "id" TEXT NOT NULL,
    "enforcementCaseId" TEXT NOT NULL,
    "initiatedByEmployeeId" TEXT NOT NULL,
    "approvedByEmployeeId" TEXT,
    "executedByEmployeeId" TEXT,
    "status" "OrganizationTerminationProposalStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "reason" TEXT NOT NULL,
    "initiatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedAt" TIMESTAMP(3),
    "responseDeadline" TIMESTAMP(3),
    "executedAt" TIMESTAMP(3),
    "confirmationPhraseHash" TEXT,
    "confirmationExpiresAt" TIMESTAMP(3),
    "confirmationIssuedToEmployeeId" TEXT,
    "confirmationUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrganizationTerminationProposal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationTerminationProposal_enforcementCaseId_key" ON "OrganizationTerminationProposal"("enforcementCaseId");

-- CreateIndex
CREATE INDEX "OrganizationTerminationProposal_status_responseDeadline_idx" ON "OrganizationTerminationProposal"("status", "responseDeadline");

-- AddForeignKey
ALTER TABLE "OrganizationTerminationProposal" ADD CONSTRAINT "OrganizationTerminationProposal_confirmationIssuedToEmploy_fkey" FOREIGN KEY ("confirmationIssuedToEmployeeId") REFERENCES "PlatformEmployee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationTerminationProposal" ADD CONSTRAINT "OrganizationTerminationProposal_enforcementCaseId_fkey" FOREIGN KEY ("enforcementCaseId") REFERENCES "OrganizationEnforcementCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationTerminationProposal" ADD CONSTRAINT "OrganizationTerminationProposal_initiatedByEmployeeId_fkey" FOREIGN KEY ("initiatedByEmployeeId") REFERENCES "PlatformEmployee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationTerminationProposal" ADD CONSTRAINT "OrganizationTerminationProposal_approvedByEmployeeId_fkey" FOREIGN KEY ("approvedByEmployeeId") REFERENCES "PlatformEmployee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationTerminationProposal" ADD CONSTRAINT "OrganizationTerminationProposal_executedByEmployeeId_fkey" FOREIGN KEY ("executedByEmployeeId") REFERENCES "PlatformEmployee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
