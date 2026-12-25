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
