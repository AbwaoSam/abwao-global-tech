-- Allow the runtime role to update only the fields required
-- for organization deletion confirmation and grace-period activation.

GRANT UPDATE (
    "confirmationPhraseHash",
    "confirmationExpiresAt",
    "confirmationUsedAt",
    "status",
    "confirmedAt",
    "scheduledDeletionAt",
    "updatedAt"
)
ON TABLE "OrganizationDeletionRequest"
TO agte_app;
