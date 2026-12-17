-- Create the employee-number sequence.
CREATE SEQUENCE public.platform_employee_number_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- Allow the application role to generate employee numbers.
GRANT USAGE, SELECT
ON SEQUENCE public.platform_employee_number_seq
TO agte_app;

-- Assign the generated employee-number format.
ALTER TABLE "PlatformEmployee"
ALTER COLUMN "employeeNumber"
SET DEFAULT (
    'AGTE-EMP-'::text ||
    lpad(
        nextval('public.platform_employee_number_seq'::regclass)::text,
        6,
        '0'
    )
);