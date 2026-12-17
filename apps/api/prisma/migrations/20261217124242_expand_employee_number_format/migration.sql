-- AlterTable
ALTER TABLE "PlatformEmployee" ALTER COLUMN "employeeNumber" SET DEFAULT ('AGTE-EMP-'::text || CASE WHEN length(nextval('public.platform_employee_number_seq'::regclass)::text) < 6 THEN lpad(currval('public.platform_employee_number_seq'::regclass)::text, 6, '0'::text) ELSE currval('public.platform_employee_number_seq'::regclass)::text END);
