/*
  Warnings:

  - A unique constraint covering the columns `[founderEmployeeId]` on the table `PlatformConfiguration` will be added. If there are existing duplicate values, this will fail.
  - Added the required column `founderEmployeeId` to the `PlatformConfiguration` table without a default value. This is not possible if the table is not empty.

*/
-- CreateEnum
CREATE TYPE "PlatformAppointmentStatus" AS ENUM ('ACTIVE', 'REVOKED');

-- CreateEnum
CREATE TYPE "PlatformAppointmentAction" AS ENUM ('APPOINTED', 'REVOKED');

-- AlterTable
ALTER TABLE "PlatformConfiguration" ADD COLUMN     "founderEmployeeId" TEXT NOT NULL;

-- CreateTable
CREATE TABLE "PlatformRole" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformAppointment" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "platformRoleId" TEXT NOT NULL,
    "appointedByEmployeeId" TEXT NOT NULL,
    "status" "PlatformAppointmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "appointedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformAppointment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformAppointmentHistory" (
    "id" TEXT NOT NULL,
    "appointmentId" TEXT NOT NULL,
    "action" "PlatformAppointmentAction" NOT NULL,
    "actorEmployeeId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformAppointmentHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PlatformRole_code_key" ON "PlatformRole"("code");

-- CreateIndex
CREATE INDEX "PlatformAppointment_employeeId_status_idx" ON "PlatformAppointment"("employeeId", "status");

-- CreateIndex
CREATE INDEX "PlatformAppointment_platformRoleId_status_idx" ON "PlatformAppointment"("platformRoleId", "status");

-- CreateIndex
CREATE INDEX "PlatformAppointmentHistory_appointmentId_createdAt_idx" ON "PlatformAppointmentHistory"("appointmentId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformConfiguration_founderEmployeeId_key" ON "PlatformConfiguration"("founderEmployeeId");

-- AddForeignKey
ALTER TABLE "PlatformConfiguration" ADD CONSTRAINT "PlatformConfiguration_founderEmployeeId_fkey" FOREIGN KEY ("founderEmployeeId") REFERENCES "PlatformEmployee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformAppointment" ADD CONSTRAINT "PlatformAppointment_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "PlatformEmployee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformAppointment" ADD CONSTRAINT "PlatformAppointment_platformRoleId_fkey" FOREIGN KEY ("platformRoleId") REFERENCES "PlatformRole"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformAppointment" ADD CONSTRAINT "PlatformAppointment_appointedByEmployeeId_fkey" FOREIGN KEY ("appointedByEmployeeId") REFERENCES "PlatformEmployee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformAppointmentHistory" ADD CONSTRAINT "PlatformAppointmentHistory_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "PlatformAppointment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformAppointmentHistory" ADD CONSTRAINT "PlatformAppointmentHistory_actorEmployeeId_fkey" FOREIGN KEY ("actorEmployeeId") REFERENCES "PlatformEmployee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Enforce at most one active appointment per employee and role.
CREATE UNIQUE INDEX "PlatformAppointment_one_active_per_employee_role"
ON "PlatformAppointment" ("employeeId", "platformRoleId")
WHERE "status" = 'ACTIVE';

-- Keep appointment status and revocation timestamp consistent.
ALTER TABLE "PlatformAppointment"
ADD CONSTRAINT "PlatformAppointment_status_revokedAt_check"
CHECK (
    ("status" = 'ACTIVE' AND "revokedAt" IS NULL)
    OR
    ("status" = 'REVOKED' AND "revokedAt" IS NOT NULL)
);

-- Seed the approved platform roles.
INSERT INTO "PlatformRole" ("id", "code", "name", "description")
VALUES
    (gen_random_uuid()::text, 'SUPER_ADMIN', 'Super Administrator', 'Platform-wide executive administration.'),
    (gen_random_uuid()::text, 'TRUST_SAFETY_OFFICER', 'Trust and Safety Officer', 'Platform trust, safety, and abuse response.'),
    (gen_random_uuid()::text, 'COMPLIANCE_OFFICER', 'Compliance Officer', 'Platform compliance and regulatory oversight.'),
    (gen_random_uuid()::text, 'PLATFORM_SECURITY_OFFICER', 'Platform Security Officer', 'Platform security oversight and incident response.');

-- Restrict application permissions on platform governance records.
REVOKE ALL ON "PlatformRole" FROM agte_app;
GRANT SELECT ON "PlatformRole" TO agte_app;

REVOKE ALL ON "PlatformAppointment" FROM agte_app;
GRANT SELECT, INSERT ON "PlatformAppointment" TO agte_app;
GRANT UPDATE ("status", "revokedAt", "updatedAt")
ON "PlatformAppointment" TO agte_app;

REVOKE ALL ON "PlatformAppointmentHistory" FROM agte_app;
GRANT SELECT, INSERT ON "PlatformAppointmentHistory" TO agte_app;
