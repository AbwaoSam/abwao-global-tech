CREATE UNIQUE INDEX "MembershipHistory_active_org_user_key"
ON "MembershipHistory" ("organizationId", "userId")
WHERE "endedAt" IS NULL
  AND "userId" IS NOT NULL;
