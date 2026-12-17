-- CreateEnum
CREATE TYPE "EmploymentStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'TERMINATED');

-- CreateEnum
CREATE TYPE "EmploymentChangeType" AS ENUM ('HIRED', 'STATUS_CHANGED', 'DEPARTMENT_CHANGED', 'JOB_TITLE_CHANGED');

-- CreateTable
CREATE TABLE "PlatformEmployee" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "employeeNumber" TEXT NOT NULL,
    "firstNameSnapshot" TEXT NOT NULL,
    "lastNameSnapshot" TEXT NOT NULL,
    "emailSnapshot" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "jobTitle" TEXT NOT NULL,
    "status" "EmploymentStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformEmployee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmploymentHistory" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "changeType" "EmploymentChangeType" NOT NULL,
    "employeeNumberSnapshot" TEXT NOT NULL,
    "firstNameSnapshot" TEXT NOT NULL,
    "lastNameSnapshot" TEXT NOT NULL,
    "emailSnapshot" TEXT NOT NULL,
    "previousStatus" "EmploymentStatus",
    "newStatus" "EmploymentStatus" NOT NULL,
    "previousDepartment" TEXT,
    "newDepartment" TEXT NOT NULL,
    "previousJobTitle" TEXT,
    "newJobTitle" TEXT NOT NULL,
    "performedByNameSnapshot" TEXT NOT NULL,
    "performedByEmailSnapshot" TEXT NOT NULL,
    "performedByEmployeeNumberSnapshot" TEXT,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmploymentHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PlatformEmployee_userId_key" ON "PlatformEmployee"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformEmployee_employeeNumber_key" ON "PlatformEmployee"("employeeNumber");

-- AddForeignKey
ALTER TABLE "PlatformEmployee" ADD CONSTRAINT "PlatformEmployee_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmploymentHistory" ADD CONSTRAINT "EmploymentHistory_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "PlatformEmployee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Allow controlled updates to employment details.
GRANT UPDATE (
    "department",
    "jobTitle",
    "status",
    "updatedAt"
)
ON TABLE public."PlatformEmployee"
TO agte_app;
