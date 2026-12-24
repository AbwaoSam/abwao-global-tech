-- CreateEnum
CREATE TYPE "OrganizationEmergencyReviewOutcome" AS ENUM ('CONFIRMED', 'LIFTED', 'DISMISSED');

-- AlterTable
ALTER TABLE "OrganizationEnforcementCase" ADD COLUMN     "emergencyReviewDueAt" TIMESTAMP(3),
ADD COLUMN     "emergencyReviewOutcome" "OrganizationEmergencyReviewOutcome",
ADD COLUMN     "emergencyReviewedAt" TIMESTAMP(3),
ADD COLUMN     "emergencyReviewedByEmployeeId" TEXT;

-- AlterTable
ALTER TABLE "PlatformEmployee" ALTER COLUMN "employeeNumber" SET DEFAULT ('AGTE-EMP-'::text || CASE WHEN length(nextval('public.platform_employee_number_seq'::regclass)::text) < 6 THEN lpad(currval('public.platform_employee_number_seq'::regclass)::text, 6, '0'::text) ELSE currval('public.platform_employee_number_seq'::regclass)::text END);

-- CreateIndex
CREATE INDEX "OrganizationEnforcementCase_emergencyReviewDueAt_idx" ON "OrganizationEnforcementCase"("emergencyReviewDueAt");

-- CreateIndex
CREATE INDEX "OrganizationEnforcementCase_emergencyReviewedByEmployeeId_idx" ON "OrganizationEnforcementCase"("emergencyReviewedByEmployeeId");

-- AddForeignKey
ALTER TABLE "OrganizationEnforcementCase" ADD CONSTRAINT "OrganizationEnforcementCase_emergencyReviewedByEmployeeId_fkey" FOREIGN KEY ("emergencyReviewedByEmployeeId") REFERENCES "PlatformEmployee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
