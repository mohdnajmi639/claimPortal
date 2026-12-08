-- ============================================================================
-- MyInternClaim - Supabase PostgreSQL Schema
-- Roles: intern, manager (Approval Manager), finance (Finance Staff)
-- Approval Flow:
--   Intern submits -> Pending for Approval
--   -> Approval Manager approves -> Verified/Viewed
--   -> Finance Staff approves -> Approved
-- ============================================================================

-- 1. Sequence for 5-digit Claims IDs (e.g., 01900, 01901)
CREATE SEQUENCE IF NOT EXISTS public.claim_id_seq START WITH 1900 INCREMENT BY 1;

-- 2. Interns & Staff Table
CREATE TABLE IF NOT EXISTS public.interns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    staff_id TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    ic_number TEXT NOT NULL UNIQUE,
    company TEXT NOT NULL DEFAULT 'CTCMY',
    department_name TEXT NOT NULL DEFAULT 'Information Technology',
    approval_manager TEXT NOT NULL DEFAULT '',
    basic_salary NUMERIC(10, 2) NOT NULL DEFAULT 1200.00,
    start_period DATE,
    end_period DATE,
    bank_name TEXT NOT NULL DEFAULT '',
    bank_account_number TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT 'intern',
    is_former BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Idempotent migration if upgrading from earlier schema
ALTER TABLE public.interns DROP COLUMN IF EXISTS immediate_superior;
ALTER TABLE public.interns ADD COLUMN IF NOT EXISTS department_name TEXT NOT NULL DEFAULT 'Information Technology';
ALTER TABLE public.interns DROP COLUMN IF EXISTS gdd;
ALTER TABLE public.interns DROP COLUMN IF EXISTS pl_code;
ALTER TABLE public.interns DROP CONSTRAINT IF EXISTS interns_role_check;
ALTER TABLE public.interns ADD CONSTRAINT interns_role_check
    CHECK (role IN ('intern', 'manager', 'finance', 'approver', 'admin'));

-- Drop Inter-Dept Charge Codes lookup table if upgrading
DROP TABLE IF EXISTS public.charge_codes CASCADE;

-- 4. Master Claims Header Table
CREATE TABLE IF NOT EXISTS public.claims (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    claim_number TEXT NOT NULL UNIQUE DEFAULT LPAD(nextval('public.claim_id_seq')::TEXT, 5, '0'),
    intern_id UUID NOT NULL REFERENCES public.interns(id) ON DELETE CASCADE,
    claim_month INTEGER NOT NULL CHECK (claim_month BETWEEN 1 AND 12),
    claim_year INTEGER NOT NULL CHECK (claim_year BETWEEN 2020 AND 2100),
    status TEXT NOT NULL DEFAULT 'Pending for Submission',
    date_applied DATE NOT NULL DEFAULT CURRENT_DATE,
    submission_date DATE,
    reimbursement_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    daily_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    overtime_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    mileage_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    verified_by TEXT,
    verified_at TIMESTAMPTZ,
    approved_by TEXT,
    approved_at TIMESTAMPTZ,
    finance_approved_by TEXT,
    finance_approved_at TIMESTAMPTZ,
    rejection_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Idempotent migration for two-stage Manager -> Finance approval & removed categories
ALTER TABLE public.claims DROP COLUMN IF EXISTS traveling_total;
ALTER TABLE public.claims DROP COLUMN IF EXISTS standby_total;
ALTER TABLE public.claims ADD COLUMN IF NOT EXISTS finance_approved_by TEXT;
ALTER TABLE public.claims ADD COLUMN IF NOT EXISTS finance_approved_at TIMESTAMPTZ;
ALTER TABLE public.claims DROP CONSTRAINT IF EXISTS claims_status_check;

-- Rename old "Manager Approved" / "Verified/ Viewed" statuses to "Verified/Viewed"
UPDATE public.claims
SET status = 'Verified/Viewed', updated_at = NOW()
WHERE status IN ('Manager Approved', 'Verified/ Viewed');

ALTER TABLE public.claims ADD CONSTRAINT claims_status_check
    CHECK (status IN (
        'New',
        'Pending for Submission',
        'Pending for Approval',
        'Verified/Viewed',
        'Approved',
        'Rejected',
        'Cancelled'
    ));

-- Prevent duplicate active claims for the same intern + month + year
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_claim_month
    ON public.claims (intern_id, claim_month, claim_year)
    WHERE status NOT IN ('Rejected', 'Cancelled');

CREATE INDEX IF NOT EXISTS idx_claims_intern_year ON public.claims (intern_id, claim_year);
CREATE INDEX IF NOT EXISTS idx_claims_status ON public.claims (status);

-- 5. Reimbursement Claims Line Items (Handphone charges & Medical Fees only)
CREATE TABLE IF NOT EXISTS public.claim_reimbursements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    claim_id UUID NOT NULL REFERENCES public.claims(id) ON DELETE CASCADE,
    claim_date DATE NOT NULL,
    reimbursement_type TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    hp_operator TEXT DEFAULT '',
    cust_company_name TEXT DEFAULT '',
    supplier_gst_id TEXT DEFAULT '',
    tax_invoice_ctc_name TEXT DEFAULT '',
    amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    gst_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    total_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    supp_doc_name TEXT DEFAULT '',
    supp_doc_path TEXT DEFAULT '',
    supp_doc_url TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.claim_reimbursements DROP COLUMN IF EXISTS inter_dept_charge_code;
ALTER TABLE public.claim_reimbursements DROP COLUMN IF EXISTS project_code;
ALTER TABLE public.claim_reimbursements DROP CONSTRAINT IF EXISTS claim_reimbursements_reimbursement_type_check;
ALTER TABLE public.claim_reimbursements ADD CONSTRAINT claim_reimbursements_reimbursement_type_check
    CHECK (reimbursement_type IN ('Handphone charges', 'Medical Fees'));

-- 6. Daily Claims Line Items
CREATE TABLE IF NOT EXISTS public.claim_daily (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    claim_id UUID NOT NULL REFERENCES public.claims(id) ON DELETE CASCADE,
    claim_date DATE NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    request_by TEXT DEFAULT '',
    time_from TEXT NOT NULL DEFAULT '9:00 am',
    time_to TEXT NOT NULL DEFAULT '6:00 pm',
    day_type TEXT NOT NULL DEFAULT 'Daily Entitled',
    basic_allowance NUMERIC(10, 2) NOT NULL DEFAULT 1200.00,
    entitled_days NUMERIC(5, 2) NOT NULL DEFAULT 0,
    total_month_days INTEGER NOT NULL DEFAULT 30,
    no_of_hrs NUMERIC(6, 2) NOT NULL DEFAULT 0.00,
    hourly_wage NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    ot_allowance_per_hr NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    supp_doc_name TEXT DEFAULT '',
    supp_doc_path TEXT DEFAULT '',
    supp_doc_url TEXT DEFAULT '',
    timesheet_entries JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.claim_daily DROP COLUMN IF EXISTS inter_dept_charge_code;
ALTER TABLE public.claim_daily DROP COLUMN IF EXISTS project_code;
ALTER TABLE public.claim_daily ADD COLUMN IF NOT EXISTS timesheet_entries JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 7. Overtime Claims Line Items (Employment Act 1955)
CREATE TABLE IF NOT EXISTS public.claim_overtime (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    claim_id UUID NOT NULL REFERENCES public.claims(id) ON DELETE CASCADE,
    claim_date DATE NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    request_by TEXT NOT NULL DEFAULT '',
    time_from TEXT NOT NULL,
    time_to TEXT NOT NULL,
    day_type TEXT NOT NULL DEFAULT 'Normal Day'
        CHECK (day_type IN ('Normal Day', 'Off Day', 'Rest Day', 'Public Holiday')),
    rest_time_hrs NUMERIC(4, 2) NOT NULL DEFAULT 0.00,
    no_of_hrs NUMERIC(6, 2) NOT NULL DEFAULT 0.00,
    basic_salary_used NUMERIC(10, 2) NOT NULL DEFAULT 1200.00,
    hourly_wage NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    ot_allowance_per_hr NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    supp_doc_name TEXT DEFAULT '',
    supp_doc_path TEXT DEFAULT '',
    supp_doc_url TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.claim_overtime DROP COLUMN IF EXISTS inter_dept_charge_code;
ALTER TABLE public.claim_overtime DROP COLUMN IF EXISTS project_code;

-- 8. Mileage / Transportation Claims Line Items
CREATE TABLE IF NOT EXISTS public.claim_mileage (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    claim_id UUID NOT NULL REFERENCES public.claims(id) ON DELETE CASCADE,
    claim_date DATE NOT NULL,
    vehicle_type TEXT NOT NULL DEFAULT 'Car RM0.80'
        CHECK (vehicle_type IN ('Car RM0.80', 'Motorcycle RM0.50', 'Public Transport')),
    route_from TEXT NOT NULL DEFAULT '',
    route_to TEXT NOT NULL DEFAULT '',
    purpose TEXT NOT NULL DEFAULT '',
    mileage_km NUMERIC(8, 2) NOT NULL DEFAULT 0.00,
    rate_per_km NUMERIC(6, 2) NOT NULL DEFAULT 0.80,
    mileage_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    parking_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    toll_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    public_transport_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    total_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    supp_doc_name TEXT DEFAULT '',
    supp_doc_path TEXT DEFAULT '',
    supp_doc_url TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.claim_mileage DROP COLUMN IF EXISTS inter_dept_charge_code;
ALTER TABLE public.claim_mileage DROP COLUMN IF EXISTS project_code;

-- Drop removed claim tables if upgrading from earlier schema
DROP TABLE IF EXISTS public.claim_traveling CASCADE;
DROP TABLE IF EXISTS public.claim_standby CASCADE;

-- ============================================================================
-- Helper Functions & Triggers
-- ============================================================================

CREATE OR REPLACE FUNCTION public.recalculate_claim_totals(p_claim_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_reimb NUMERIC(12, 2);
    v_daily NUMERIC(12, 2);
    v_ot NUMERIC(12, 2);
    v_mileage NUMERIC(12, 2);
BEGIN
    SELECT COALESCE(SUM(total_amount), 0) INTO v_reimb FROM public.claim_reimbursements WHERE claim_id = p_claim_id;
    SELECT COALESCE(SUM(amount), 0) INTO v_daily FROM public.claim_daily WHERE claim_id = p_claim_id;
    SELECT COALESCE(SUM(amount), 0) INTO v_ot FROM public.claim_overtime WHERE claim_id = p_claim_id;
    SELECT COALESCE(SUM(total_amount), 0) INTO v_mileage FROM public.claim_mileage WHERE claim_id = p_claim_id;

    UPDATE public.claims
    SET
        reimbursement_total = v_reimb,
        daily_total = v_daily,
        overtime_total = v_ot,
        mileage_total = v_mileage,
        total_amount = v_reimb + v_daily + v_ot + v_mileage,
        updated_at = NOW()
    WHERE id = p_claim_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_recalculate_claim()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        PERFORM public.recalculate_claim_totals(OLD.claim_id);
        RETURN OLD;
    ELSE
        PERFORM public.recalculate_claim_totals(NEW.claim_id);
        RETURN NEW;
    END IF;
END;
$$;

DROP TRIGGER IF EXISTS trg_reimb_totals ON public.claim_reimbursements;
CREATE TRIGGER trg_reimb_totals AFTER INSERT OR UPDATE OR DELETE ON public.claim_reimbursements FOR EACH ROW EXECUTE FUNCTION public.trg_recalculate_claim();

DROP TRIGGER IF EXISTS trg_daily_totals ON public.claim_daily;
CREATE TRIGGER trg_daily_totals AFTER INSERT OR UPDATE OR DELETE ON public.claim_daily FOR EACH ROW EXECUTE FUNCTION public.trg_recalculate_claim();

DROP TRIGGER IF EXISTS trg_ot_totals ON public.claim_overtime;
CREATE TRIGGER trg_ot_totals AFTER INSERT OR UPDATE OR DELETE ON public.claim_overtime FOR EACH ROW EXECUTE FUNCTION public.trg_recalculate_claim();

DROP TRIGGER IF EXISTS trg_mileage_totals ON public.claim_mileage;
CREATE TRIGGER trg_mileage_totals AFTER INSERT OR UPDATE OR DELETE ON public.claim_mileage FOR EACH ROW EXECUTE FUNCTION public.trg_recalculate_claim();

-- ============================================================================
-- Authentication, Registration & Intern Management RPCs (SECURITY DEFINER)
-- ============================================================================

DROP FUNCTION IF EXISTS public.login_intern(TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.login_intern(p_name TEXT, p_ic_number TEXT)
RETURNS TABLE (
    id UUID,
    staff_id TEXT,
    full_name TEXT,
    company TEXT,
    department_name TEXT,
    approval_manager TEXT,
    basic_salary NUMERIC,
    start_period DATE,
    end_period DATE,
    bank_name TEXT,
    bank_account_number TEXT,
    role TEXT,
    is_former BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_clean_name TEXT := LOWER(TRIM(REGEXP_REPLACE(COALESCE(p_name, ''), '\s+', ' ', 'g')));
    v_clean_ic TEXT := UPPER(REGEXP_REPLACE(COALESCE(p_ic_number, ''), '[^0-9A-Za-z]', '', 'g'));
BEGIN
    RETURN QUERY
    SELECT
        i.id,
        i.staff_id,
        i.full_name,
        i.company,
        i.department_name,
        i.approval_manager,
        i.basic_salary,
        i.start_period,
        i.end_period,
        i.bank_name,
        i.bank_account_number,
        i.role,
        i.is_former
    FROM public.interns i
    WHERE LOWER(TRIM(REGEXP_REPLACE(i.full_name, '\s+', ' ', 'g'))) = v_clean_name
      AND UPPER(REGEXP_REPLACE(i.ic_number, '[^0-9A-Za-z]', '', 'g')) = v_clean_ic
    LIMIT 1;
END;
$$;

-- Drop old signatures safely
DROP FUNCTION IF EXISTS public.register_intern(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, DATE, DATE, TEXT, TEXT, BOOLEAN);
DROP FUNCTION IF EXISTS public.register_intern(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, DATE, DATE, TEXT, TEXT, BOOLEAN);
DROP FUNCTION IF EXISTS public.register_intern(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, DATE, DATE, TEXT, TEXT, BOOLEAN);
CREATE OR REPLACE FUNCTION public.register_intern(
    p_full_name TEXT,
    p_ic_number TEXT,
    p_staff_id TEXT DEFAULT NULL,
    p_company TEXT DEFAULT 'CTCMY',
    p_department_name TEXT DEFAULT 'Information Technology',
    p_approval_manager TEXT DEFAULT 'Ahmad Faizal Bin Hassan',
    p_basic_salary NUMERIC DEFAULT 1200.00,
    p_start_period DATE DEFAULT CURRENT_DATE,
    p_end_period DATE DEFAULT (CURRENT_DATE + INTERVAL '6 months')::DATE,
    p_bank_name TEXT DEFAULT '',
    p_bank_account_number TEXT DEFAULT '',
    p_is_former BOOLEAN DEFAULT FALSE
)
RETURNS TABLE (
    id UUID,
    staff_id TEXT,
    full_name TEXT,
    company TEXT,
    department_name TEXT,
    approval_manager TEXT,
    basic_salary NUMERIC,
    start_period DATE,
    end_period DATE,
    bank_name TEXT,
    bank_account_number TEXT,
    role TEXT,
    is_former BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_generated_staff_id TEXT;
    v_new_id UUID;
BEGIN
    IF TRIM(COALESCE(p_full_name, '')) = '' OR TRIM(COALESCE(p_ic_number, '')) = '' THEN
        RAISE EXCEPTION 'Full Name and IC Number are required.';
    END IF;

    v_generated_staff_id := COALESCE(
        NULLIF(TRIM(p_staff_id), ''),
        'T' || LPAD((FLOOR(RANDOM() * 9000 + 1000))::INT::TEXT, 4, '0')
    );

    INSERT INTO public.interns (
        staff_id, full_name, ic_number, company, department_name,
        approval_manager, basic_salary,
        start_period, end_period, bank_name, bank_account_number,
        role, is_former
    )
    VALUES (
        v_generated_staff_id,
        TRIM(p_full_name),
        TRIM(p_ic_number),
        COALESCE(NULLIF(TRIM(p_company), ''), 'CTCMY'),
        COALESCE(NULLIF(TRIM(p_department_name), ''), 'Information Technology'),
        COALESCE(NULLIF(TRIM(p_approval_manager), ''), 'Ahmad Faizal Bin Hassan'),
        COALESCE(p_basic_salary, 1200.00),
        p_start_period,
        p_end_period,
        COALESCE(TRIM(p_bank_name), ''),
        COALESCE(TRIM(p_bank_account_number), ''),
        'intern',
        COALESCE(p_is_former, FALSE)
    )
    RETURNING interns.id INTO v_new_id;

    RETURN QUERY
    SELECT
        i.id, i.staff_id, i.full_name, i.company, i.department_name,
        i.approval_manager, i.basic_salary,
        i.start_period, i.end_period, i.bank_name, i.bank_account_number,
        i.role, i.is_former
    FROM public.interns i
    WHERE i.id = v_new_id;
END;
$$;

-- Staff RPC to create or update an intern profile without exposing raw IC numbers on SELECT
DROP FUNCTION IF EXISTS public.staff_upsert_intern(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, DATE, DATE, TEXT, TEXT, BOOLEAN);
DROP FUNCTION IF EXISTS public.staff_upsert_intern(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, DATE, DATE, TEXT, TEXT, BOOLEAN);
CREATE OR REPLACE FUNCTION public.staff_upsert_intern(
    p_id UUID DEFAULT NULL,
    p_staff_id TEXT DEFAULT NULL,
    p_full_name TEXT DEFAULT NULL,
    p_ic_number TEXT DEFAULT NULL,
    p_company TEXT DEFAULT 'CTCMY',
    p_department_name TEXT DEFAULT 'Information Technology',
    p_approval_manager TEXT DEFAULT 'Ahmad Faizal Bin Hassan',
    p_basic_salary NUMERIC DEFAULT 1200.00,
    p_start_period DATE DEFAULT NULL,
    p_end_period DATE DEFAULT NULL,
    p_bank_name TEXT DEFAULT '',
    p_bank_account_number TEXT DEFAULT '',
    p_is_former BOOLEAN DEFAULT FALSE
)
RETURNS TABLE (
    id UUID,
    staff_id TEXT,
    full_name TEXT,
    company TEXT,
    department_name TEXT,
    approval_manager TEXT,
    basic_salary NUMERIC,
    start_period DATE,
    end_period DATE,
    bank_name TEXT,
    bank_account_number TEXT,
    role TEXT,
    is_former BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_target_id UUID;
BEGIN
    IF p_id IS NULL THEN
        IF TRIM(COALESCE(p_full_name, '')) = '' OR TRIM(COALESCE(p_ic_number, '')) = '' THEN
            RAISE EXCEPTION 'Full Name and IC Number are required when adding a new intern.';
        END IF;

        INSERT INTO public.interns (
            staff_id, full_name, ic_number, company, department_name,
            approval_manager, basic_salary, start_period, end_period,
            bank_name, bank_account_number, role, is_former
        )
        VALUES (
            COALESCE(NULLIF(TRIM(p_staff_id), ''), 'T' || LPAD((FLOOR(RANDOM() * 9000 + 1000))::INT::TEXT, 4, '0')),
            TRIM(p_full_name),
            TRIM(p_ic_number),
            COALESCE(NULLIF(TRIM(p_company), ''), 'CTCMY'),
            COALESCE(NULLIF(TRIM(p_department_name), ''), 'Information Technology'),
            COALESCE(NULLIF(TRIM(p_approval_manager), ''), 'Ahmad Faizal Bin Hassan'),
            COALESCE(p_basic_salary, 1200.00),
            p_start_period,
            p_end_period,
            COALESCE(TRIM(p_bank_name), ''),
            COALESCE(TRIM(p_bank_account_number), ''),
            'intern',
            COALESCE(p_is_former, FALSE)
        )
        RETURNING interns.id INTO v_target_id;
    ELSE
        UPDATE public.interns
        SET
            staff_id = COALESCE(NULLIF(TRIM(p_staff_id), ''), interns.staff_id),
            full_name = COALESCE(NULLIF(TRIM(p_full_name), ''), interns.full_name),
            ic_number = COALESCE(NULLIF(TRIM(p_ic_number), ''), interns.ic_number),
            company = COALESCE(NULLIF(TRIM(p_company), ''), interns.company),
            department_name = COALESCE(TRIM(p_department_name), interns.department_name),
            approval_manager = COALESCE(TRIM(p_approval_manager), interns.approval_manager),
            basic_salary = COALESCE(p_basic_salary, interns.basic_salary),
            start_period = p_start_period,
            end_period = p_end_period,
            bank_name = COALESCE(TRIM(p_bank_name), ''),
            bank_account_number = COALESCE(TRIM(p_bank_account_number), ''),
            is_former = COALESCE(p_is_former, interns.is_former),
            updated_at = NOW()
        WHERE interns.id = p_id
          AND interns.role = 'intern'
        RETURNING interns.id INTO v_target_id;

        IF v_target_id IS NULL THEN
            RAISE EXCEPTION 'Intern profile not found.';
        END IF;
    END IF;

    RETURN QUERY
    SELECT
        i.id, i.staff_id, i.full_name, i.company, i.department_name,
        i.approval_manager, i.basic_salary, i.start_period, i.end_period,
        i.bank_name, i.bank_account_number, i.role, i.is_former
    FROM public.interns i
    WHERE i.id = v_target_id;
END;
$$;

-- Finance RPC to create or update an Approval Manager profile without exposing raw IC numbers on SELECT
DROP FUNCTION IF EXISTS public.staff_upsert_manager(UUID, TEXT, TEXT, TEXT, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.staff_upsert_manager(
    p_id UUID DEFAULT NULL,
    p_staff_id TEXT DEFAULT NULL,
    p_full_name TEXT DEFAULT NULL,
    p_ic_number TEXT DEFAULT NULL,
    p_company TEXT DEFAULT 'CTCMY',
    p_department_name TEXT DEFAULT 'Information Technology'
)
RETURNS TABLE (
    id UUID,
    staff_id TEXT,
    full_name TEXT,
    company TEXT,
    department_name TEXT,
    approval_manager TEXT,
    role TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_target_id UUID;
BEGIN
    IF p_id IS NULL THEN
        IF TRIM(COALESCE(p_full_name, '')) = '' OR TRIM(COALESCE(p_ic_number, '')) = '' THEN
            RAISE EXCEPTION 'Full Name and IC Number are required when adding a new manager.';
        END IF;

        INSERT INTO public.interns (
            staff_id, full_name, ic_number, company, department_name,
            approval_manager, basic_salary, start_period, end_period,
            bank_name, bank_account_number, role, is_former
        )
        VALUES (
            COALESCE(NULLIF(TRIM(p_staff_id), ''), 'M' || LPAD((FLOOR(RANDOM() * 9000 + 1000))::INT::TEXT, 4, '0')),
            TRIM(p_full_name),
            TRIM(p_ic_number),
            COALESCE(NULLIF(TRIM(p_company), ''), 'CTCMY'),
            COALESCE(NULLIF(TRIM(p_department_name), ''), 'Information Technology'),
            'Finance Director',
            0.00,
            NULL,
            NULL,
            '',
            '',
            'manager',
            FALSE
        )
        RETURNING interns.id INTO v_target_id;
    ELSE
        UPDATE public.interns
        SET
            staff_id = COALESCE(NULLIF(TRIM(p_staff_id), ''), interns.staff_id),
            full_name = COALESCE(NULLIF(TRIM(p_full_name), ''), interns.full_name),
            ic_number = COALESCE(NULLIF(TRIM(p_ic_number), ''), interns.ic_number),
            company = COALESCE(NULLIF(TRIM(p_company), ''), interns.company),
            department_name = COALESCE(TRIM(p_department_name), interns.department_name),
            updated_at = NOW()
        WHERE interns.id = p_id
          AND interns.role IN ('manager', 'approver')
        RETURNING interns.id INTO v_target_id;

        IF v_target_id IS NULL THEN
            RAISE EXCEPTION 'Manager profile not found.';
        END IF;
    END IF;

    RETURN QUERY
    SELECT
        i.id, i.staff_id, i.full_name, i.company, i.department_name,
        i.approval_manager, i.role
    FROM public.interns i
    WHERE i.id = v_target_id;
END;
$$;

-- ============================================================================
-- Row Level Security (RLS) & Explicit Privileges
-- ============================================================================

ALTER TABLE public.interns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.claim_reimbursements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.claim_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.claim_overtime ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.claim_mileage ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA public TO anon, authenticated;

-- Protect raw IC numbers from direct SELECT
REVOKE ALL ON public.interns FROM anon, authenticated;
GRANT SELECT (
    id, staff_id, full_name, company, department_name,
    approval_manager, basic_salary,
    start_period, end_period, bank_name, bank_account_number,
    role, is_former, created_at, updated_at
) ON public.interns TO anon, authenticated;
GRANT UPDATE (bank_name, bank_account_number, updated_at) ON public.interns TO anon, authenticated;
GRANT DELETE ON public.interns TO anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.claims TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.claim_reimbursements TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.claim_daily TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.claim_overtime TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.claim_mileage TO anon, authenticated;

DROP POLICY IF EXISTS "Allow read interns non-sensitive" ON public.interns;
CREATE POLICY "Allow read interns non-sensitive" ON public.interns FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Allow update own bank info" ON public.interns;
CREATE POLICY "Allow update own bank info" ON public.interns FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow delete intern profile" ON public.interns;
CREATE POLICY "Allow delete intern profile" ON public.interns FOR DELETE TO anon, authenticated USING (role IN ('intern', 'manager', 'approver'));

DROP POLICY IF EXISTS "Allow all claims" ON public.claims;
CREATE POLICY "Allow all claims" ON public.claims FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow all reimbursements" ON public.claim_reimbursements;
CREATE POLICY "Allow all reimbursements" ON public.claim_reimbursements FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow all daily" ON public.claim_daily;
CREATE POLICY "Allow all daily" ON public.claim_daily FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow all overtime" ON public.claim_overtime;
CREATE POLICY "Allow all overtime" ON public.claim_overtime FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow all mileage" ON public.claim_mileage;
CREATE POLICY "Allow all mileage" ON public.claim_mileage FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

GRANT USAGE, SELECT ON SEQUENCE public.claim_id_seq TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.login_intern(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_intern(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, DATE, DATE, TEXT, TEXT, BOOLEAN) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.staff_upsert_intern(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, DATE, DATE, TEXT, TEXT, BOOLEAN) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.staff_upsert_manager(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recalculate_claim_totals(UUID) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- Supabase Storage Bucket for Supporting Documents (Receipts / Timesheets)
-- ============================================================================
INSERT INTO storage.buckets (id, name, public)
VALUES ('claim-documents', 'claim-documents', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public read claim documents" ON storage.objects;
CREATE POLICY "Public read claim documents"
ON storage.objects FOR SELECT TO anon, authenticated
USING (bucket_id = 'claim-documents');

DROP POLICY IF EXISTS "Allow upload claim documents" ON storage.objects;
CREATE POLICY "Allow upload claim documents"
ON storage.objects FOR INSERT TO anon, authenticated
WITH CHECK (bucket_id = 'claim-documents');

DROP POLICY IF EXISTS "Allow delete claim documents" ON storage.objects;
CREATE POLICY "Allow delete claim documents"
ON storage.objects FOR DELETE TO anon, authenticated
USING (bucket_id = 'claim-documents');

NOTIFY pgrst, 'reload schema';
