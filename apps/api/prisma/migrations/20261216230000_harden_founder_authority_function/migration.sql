DO $migration$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_roles
        WHERE rolname = 'agte_founder_checker'
    ) THEN
        CREATE ROLE agte_founder_checker;
    END IF;
END
$migration$;

ALTER ROLE agte_founder_checker
    NOLOGIN
    NOSUPERUSER
    NOCREATEDB
    NOCREATEROLE
    NOINHERIT
    NOREPLICATION
    NOBYPASSRLS;

GRANT USAGE ON SCHEMA public TO agte_founder_checker;

GRANT SELECT ("founderEmployeeId")
ON TABLE public."PlatformConfiguration"
TO agte_founder_checker;

-- Temporarily grant CREATE so the function owner can be transferred.
GRANT CREATE ON SCHEMA public TO agte_founder_checker;

ALTER FUNCTION public.is_platform_founder(TEXT)
    OWNER TO agte_founder_checker;

REVOKE CREATE ON SCHEMA public FROM agte_founder_checker;

-- The function uses a fully qualified table name.
ALTER FUNCTION public.is_platform_founder(TEXT)
    SET search_path = pg_catalog;

-- Fail closed if row-level security is enabled in the future.
ALTER FUNCTION public.is_platform_founder(TEXT)
    SET row_security = off;

REVOKE ALL ON FUNCTION public.is_platform_founder(TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.is_platform_founder(TEXT) TO agte_app;