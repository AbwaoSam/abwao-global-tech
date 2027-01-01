-- Deletion certificates are permanent governance evidence.
-- Application runtime access is limited to reading and issuing certificates.

REVOKE ALL PRIVILEGES
ON TABLE "OrganizationDeletionCertificate"
FROM agte_app;

GRANT SELECT, INSERT
ON TABLE "OrganizationDeletionCertificate"
TO agte_app;


-- Prevent modification or deletion of issued certificates.

CREATE OR REPLACE FUNCTION public.prevent_deletion_certificate_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION
        'Organization deletion certificates are immutable';
END;
$$;


CREATE TRIGGER organization_deletion_certificate_immutable
BEFORE UPDATE OR DELETE
ON "OrganizationDeletionCertificate"
FOR EACH ROW
EXECUTE FUNCTION public.prevent_deletion_certificate_mutation();


-- Prevent bulk removal through TRUNCATE.

CREATE TRIGGER organization_deletion_certificate_no_truncate
BEFORE TRUNCATE
ON "OrganizationDeletionCertificate"
FOR EACH STATEMENT
EXECUTE FUNCTION public.prevent_deletion_certificate_mutation();