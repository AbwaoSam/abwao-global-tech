DROP INDEX "OrganizationTerminationProposal_enforcementCaseId_key";

CREATE UNIQUE INDEX "OrganizationTerminationProposal_one_active_per_case_key"
ON "OrganizationTerminationProposal" ("enforcementCaseId")
WHERE "status" IN ('PENDING_APPROVAL', 'RESPONSE_PERIOD');
