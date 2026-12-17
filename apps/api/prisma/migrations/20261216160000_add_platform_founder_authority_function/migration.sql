CREATE OR REPLACE FUNCTION public.is_platform_founder(employee_id TEXT)
RETURNS BOOLEAN
LANGUAGE SQL
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public."PlatformConfiguration"
        WHERE "founderEmployeeId" = employee_id
    );
$$;

REVOKE ALL ON FUNCTION public.is_platform_founder(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_platform_founder(TEXT) TO agte_app;
