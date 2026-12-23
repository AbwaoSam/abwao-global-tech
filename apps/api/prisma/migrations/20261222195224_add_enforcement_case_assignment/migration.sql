-- Add the assignment column as nullable first.
ALTER TABLE "OrganizationEnforcementCase"
ADD COLUMN "assignedOwnerEmployeeId" TEXT;

-- Existing cases retain their original initiator as the initial owner.
UPDATE "OrganizationEnforcementCase"
SET "assignedOwnerEmployeeId" = "initiatedByEmployeeId"
WHERE "assignedOwnerEmployeeId" IS NULL;

-- Require an owner for every enforcement case.
ALTER TABLE "OrganizationEnforcementCase"
ALTER COLUMN "assignedOwnerEmployeeId" SET NOT NULL;

-- Preserve the existing employee-number default reconciliation.
ALTER TABLE "PlatformEmployee"
ALTER COLUMN "employeeNumber" SET DEFAULT (
  'AGTE-EMP-'::text ||
  CASE
    WHEN length(nextval('public.platform_employee_number_seq'::regclass)::text) < 6
    THEN lpad(currval('public.platform_employee_number_seq'::regclass)::text, 6, '0'::text)
    ELSE currval('public.platform_employee_number_seq'::regclass)::text
  END
);

-- Add the assignment lookup index and employee foreign key.
CREATE INDEX "OrganizationEnforcementCase_assignedOwnerEmployeeId_idx"
ON "OrganizationEnforcementCase"("assignedOwnerEmployeeId");

ALTER TABLE "OrganizationEnforcementCase"
ADD CONSTRAINT "OrganizationEnforcementCase_assignedOwnerEmployeeId_fkey"
FOREIGN KEY ("assignedOwnerEmployeeId")
REFERENCES "PlatformEmployee"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

-- Allow assignment changes without granting unrestricted case updates.
GRANT UPDATE ("assignedOwnerEmployeeId")
ON TABLE "OrganizationEnforcementCase"
TO agte_app;
