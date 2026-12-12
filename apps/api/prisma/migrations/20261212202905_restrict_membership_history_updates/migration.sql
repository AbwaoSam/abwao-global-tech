GRANT UPDATE (
  "roleAtEnd",
  "endedAt",
  "departureType",
  "retentionExpiresAt",
  "endedByUserId",
  "endedByNameSnapshot",
  "departureReason"
)
ON TABLE public."MembershipHistory"
TO agte_app;
