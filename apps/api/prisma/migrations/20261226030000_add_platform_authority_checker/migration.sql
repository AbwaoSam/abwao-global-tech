DO $migration$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_roles
        WHERE rolname = 'agte_platform_authority_checker'
    ) THEN
        CREATE ROLE agte_platform_authority_checker;
    END IF;
END
$migration$;

ALTER ROLE agte_platform_authority_checker
    NOLOGIN
    NOSUPERUSER
    NOCREATEDB
    NOCREATEROLE
    NOINHERIT
    NOREPLICATION
    NOBYPASSRLS;

GRANT USAGE ON SCHEMA public TO agte_platform_authority_checker;

GRANT SELECT ("id", "userId", "status")
ON TABLE public."PlatformEmployee"
TO agte_platform_authority_checker;

GRANT SELECT ("id", "isActive")
ON TABLE public."User"
TO agte_platform_authority_checker;

GRANT SELECT ("employeeId", "status", "platformRoleId")
ON TABLE public."PlatformAppointment"
TO agte_platform_authority_checker;

GRANT SELECT ("id", "code")
ON TABLE public."PlatformRole"
TO agte_platform_authority_checker;

CREATE OR REPLACE FUNCTION public.get_platform_authority(p_user_id TEXT)
RETURNS TABLE (
    employee_id TEXT,
    user_id TEXT,
    roles TEXT[]
)
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
SET row_security = off
AS $function$
    SELECT
        pe."id"::TEXT AS employee_id,
        pe."userId"::TEXT AS user_id,
        COALESCE(
            array_agg(DISTINCT pr."code") FILTER (
                WHERE pr."code" IS NOT NULL
            ),
            ARRAY[]::TEXT[]
        ) AS roles
    FROM public."PlatformEmployee" AS pe
    INNER JOIN public."User" AS u
        ON u."id" = pe."userId"
    LEFT JOIN public."PlatformAppointment" AS pa
        ON pa."employeeId" = pe."id"
       AND pa."status"::TEXT = 'ACTIVE'
    LEFT JOIN public."PlatformRole" AS pr
        ON pr."id" = pa."platformRoleId"
    WHERE pe."userId" = p_user_id
      AND pe."status"::TEXT = 'ACTIVE'
      AND u."isActive" = TRUE
    GROUP BY pe."id", pe."userId";
$function$;

GRANT CREATE ON SCHEMA public TO agte_platform_authority_checker;

ALTER FUNCTION public.get_platform_authority(TEXT)
    OWNER TO agte_platform_authority_checker;

REVOKE CREATE ON SCHEMA public FROM agte_platform_authority_checker;

REVOKE ALL ON FUNCTION public.get_platform_authority(TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.get_platform_authority(TEXT) TO agte_app;
