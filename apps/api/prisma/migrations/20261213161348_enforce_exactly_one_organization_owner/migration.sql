BEGIN;

-- Prevent concurrent organization and membership writes
-- while validating and installing the invariant.
LOCK TABLE public."Organization", public."Membership"
IN SHARE ROW EXCLUSIVE MODE;

-- Verify that existing organizations already satisfy the invariant.
-- Abort migration rather than silently installing an incomplete guarantee.
DO $$
DECLARE
    invalid_organization_count BIGINT;
BEGIN
    SELECT COUNT(*)
    INTO invalid_organization_count
    FROM (
        SELECT o."id"
        FROM public."Organization" AS o
        LEFT JOIN public."Membership" AS m
            ON m."organizationId" = o."id"
        GROUP BY o."id"
        HAVING COUNT(m."id") FILTER (WHERE m."role" = 'OWNER') <> 1
    ) AS invalid_organizations;

    IF invalid_organization_count <> 0 THEN
        RAISE EXCEPTION
            'Cannot enforce exactly one OWNER: % organizations are invalid',
            invalid_organization_count;
    END IF;
END;
$$;

-- Enforce at most one OWNER per organization.
CREATE UNIQUE INDEX "Membership_one_owner_per_organization"
ON public."Membership" ("organizationId")
WHERE "role" = 'OWNER';

-- Serialize every membership mutation using the shared AGTE mutex.
-- This runs once before each INSERT, UPDATE, or DELETE statement,
-- before PostgreSQL begins processing its membership rows.
CREATE FUNCTION public.acquire_membership_mutation_lock()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    PERFORM pg_catalog.pg_advisory_xact_lock(741852, 7);
    RETURN NULL;
END;
$$;

CREATE TRIGGER "Membership_mutation_mutex"
BEFORE INSERT OR UPDATE OR DELETE
ON public."Membership"
FOR EACH STATEMENT
EXECUTE FUNCTION public.acquire_membership_mutation_lock();

-- Memberships cannot be reassigned to another organization.
-- Leaving and joining another organization creates a new membership.
CREATE FUNCTION public.prevent_membership_organization_reassignment()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF OLD."organizationId" IS DISTINCT FROM NEW."organizationId" THEN
        RAISE EXCEPTION
            'A membership cannot be reassigned to another organization'
        USING
            ERRCODE = '23514',
            CONSTRAINT = 'Membership_organization_immutable';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "Membership_organization_immutable"
BEFORE UPDATE OF "organizationId"
ON public."Membership"
FOR EACH ROW
EXECUTE FUNCTION public.prevent_membership_organization_reassignment();

-- Validate the final OWNER count for an existing organization.
-- Missing organizations are allowed because their memberships may
-- have been removed through ON DELETE CASCADE.
CREATE FUNCTION public.assert_organization_exactly_one_owner(
    p_organization_id TEXT
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
    owner_count BIGINT;
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM public."Organization"
        WHERE "id" = p_organization_id
    ) THEN
        RETURN;
    END IF;

    SELECT COUNT(*)
    INTO owner_count
    FROM public."Membership"
    WHERE "organizationId" = p_organization_id
      AND "role" = 'OWNER';

    IF owner_count <> 1 THEN
        RAISE EXCEPTION
            'Organization % must have exactly one OWNER membership; found %',
            p_organization_id,
            owner_count
        USING
            ERRCODE = '23514',
            CONSTRAINT = 'Organization_exactly_one_owner';
    END IF;
END;
$$;

-- Validate affected organizations after membership mutations.
-- The constraint trigger is deferred until transaction completion.
CREATE FUNCTION public.check_membership_owner_invariant()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    affected_organization_id TEXT;
BEGIN
    IF TG_OP = 'DELETE' THEN
        affected_organization_id := OLD."organizationId";
    ELSE
        affected_organization_id := NEW."organizationId";
    END IF;

    PERFORM public.assert_organization_exactly_one_owner(
        affected_organization_id
    );

    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "Membership_exactly_one_owner"
AFTER INSERT OR UPDATE OR DELETE
ON public."Membership"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION public.check_membership_owner_invariant();

-- Every newly created organization must have exactly one OWNER
-- when its creation transaction commits.
CREATE FUNCTION public.check_new_organization_owner()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    PERFORM public.assert_organization_exactly_one_owner(NEW."id");
    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "Organization_exactly_one_owner"
AFTER INSERT
ON public."Organization"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION public.check_new_organization_owner();

-- Restrict direct execution of trigger and validation functions.
REVOKE ALL ON FUNCTION public.acquire_membership_mutation_lock()
FROM PUBLIC;

REVOKE ALL ON FUNCTION public.prevent_membership_organization_reassignment()
FROM PUBLIC;

REVOKE ALL ON FUNCTION public.assert_organization_exactly_one_owner(TEXT)
FROM PUBLIC;

REVOKE ALL ON FUNCTION public.check_membership_owner_invariant()
FROM PUBLIC;

REVOKE ALL ON FUNCTION public.check_new_organization_owner()
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.acquire_membership_mutation_lock()
TO agte_app;

GRANT EXECUTE ON FUNCTION public.prevent_membership_organization_reassignment()
TO agte_app;

GRANT EXECUTE ON FUNCTION public.assert_organization_exactly_one_owner(TEXT)
TO agte_app;

GRANT EXECUTE ON FUNCTION public.check_membership_owner_invariant()
TO agte_app;

GRANT EXECUTE ON FUNCTION public.check_new_organization_owner()
TO agte_app;
COMMIT;