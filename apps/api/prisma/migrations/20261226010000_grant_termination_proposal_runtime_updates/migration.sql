-- Termination proposals: controlled lifecycle updates only
REVOKE ALL PRIVILEGES ON TABLE "OrganizationTerminationProposal" FROM agte_app;

GRANT SELECT, INSERT
ON TABLE "OrganizationTerminationProposal"
TO agte_app;

GRANT UPDATE (
    "status",
    "approvedByEmployeeId",
    "approvedAt",
    "responseDeadline",
    "confirmationPhraseHash",
    "confirmationExpiresAt",
    "confirmationIssuedToEmployeeId",
    "confirmationUsedAt",
    "executedByEmployeeId",
    "executedAt",
    "updatedAt"
)
ON TABLE "OrganizationTerminationProposal"
TO agte_app;
