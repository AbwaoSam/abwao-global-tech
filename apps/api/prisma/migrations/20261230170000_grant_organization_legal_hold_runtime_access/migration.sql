-- Organization legal holds: controlled placement and release lifecycle.
REVOKE ALL PRIVILEGES ON TABLE "OrganizationLegalHold" FROM agte_app;

GRANT SELECT, INSERT
ON TABLE "OrganizationLegalHold"
TO agte_app;

GRANT UPDATE (
    "status",
    "releasedByEmployeeId",
    "releasedAt",
    "releaseReason",
    "updatedAt"
)
ON TABLE "OrganizationLegalHold"
TO agte_app;

-- Legal-hold governance events: strictly append-only.
REVOKE ALL PRIVILEGES ON TABLE "OrganizationLegalHoldEvent" FROM agte_app;

GRANT SELECT, INSERT
ON TABLE "OrganizationLegalHoldEvent"
TO agte_app;

-- Allow the application to use legal-hold enum types.
GRANT USAGE ON TYPE "OrganizationLegalHoldStatus" TO agte_app;
GRANT USAGE ON TYPE "OrganizationLegalHoldEventType" TO agte_app;