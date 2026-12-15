-- Prevent the application runtime role from accessing platform configuration
REVOKE ALL PRIVILEGES
ON TABLE public."PlatformConfiguration"
FROM agte_app;