-- Allow the runtime role to record ownership-transfer cancellation details.
-- Existing migrations already grant UPDATE on status, confirmationPhraseHash,
-- confirmationExpiresAt, and updatedAt.

GRANT UPDATE (
    "cancelledAt",
    "cancelledByUserId",
    "cancellationReason"
)
ON TABLE "OrganizationDeletionRequest"
TO agte_app;
