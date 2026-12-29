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
-- Database Firewall, Anti-Brute-Force & Anti-DDoS Rate Limiting (Internal Only)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.security_rate_limits (
    bucket_key TEXT PRIMARY KEY,
    attempt_count INTEGER NOT NULL DEFAULT 1,
    window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    locked_until TIMESTAMPTZ
);

ALTER TABLE public.security_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.security_rate_limits FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_request_ip()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_headers JSONB;
    v_ip TEXT;
BEGIN
    BEGIN
        v_headers := NULLIF(current_setting('request.headers', true), '')::JSONB;
    EXCEPTION WHEN OTHERS THEN
        v_headers := NULL;
    END;

    IF v_headers IS NOT NULL THEN
        v_ip := COALESCE(
            SPLIT_PART(v_headers->>'x-forwarded-for', ',', 1),
            v_headers->>'cf-connecting-ip',
            v_headers->>'x-real-ip'
        );
    END IF;

    RETURN LEFT(COALESCE(NULLIF(TRIM(v_ip), ''), 'local'), 64);
END;
$$;

CREATE OR REPLACE FUNCTION public.record_and_check_write_limit(
    p_bucket TEXT,
    p_max_attempts INTEGER DEFAULT 90,
    p_window_seconds INTEGER DEFAULT 60,
    p_lockout_seconds INTEGER DEFAULT 300
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_locked_until TIMESTAMPTZ;
BEGIN
    -- Periodic cleanup of old rate-limit buckets
    IF RANDOM() < 0.03 THEN
        DELETE FROM public.security_rate_limits
        WHERE window_started_at < NOW() - INTERVAL '2 hours'
          AND (locked_until IS NULL OR locked_until < NOW());
    END IF;

    SELECT s.locked_until INTO v_locked_until
    FROM public.security_rate_limits s
    WHERE s.bucket_key = p_bucket;

    IF v_locked_until IS NOT NULL AND v_locked_until > NOW() THEN
        RAISE EXCEPTION 'Too many requests detected. Temporarily blocked by security firewall. Please wait a few minutes.';
    END IF;

    INSERT INTO public.security_rate_limits (bucket_key, attempt_count, window_started_at, locked_until)
    VALUES (
        p_bucket,
        1,
        NOW(),
        CASE WHEN 1 >= p_max_attempts THEN NOW() + make_interval(secs => p_lockout_seconds) ELSE NULL END
    )
    ON CONFLICT (bucket_key) DO UPDATE
    SET
        attempt_count = CASE
            WHEN public.security_rate_limits.window_started_at < NOW() - make_interval(secs => p_window_seconds) THEN 1
            ELSE public.security_rate_limits.attempt_count + 1
        END,
        window_started_at = CASE
            WHEN public.security_rate_limits.window_started_at < NOW() - make_interval(secs => p_window_seconds) THEN NOW()
            ELSE public.security_rate_limits.window_started_at
        END,
        locked_until = CASE
            WHEN (
                CASE
                    WHEN public.security_rate_limits.window_started_at < NOW() - make_interval(secs => p_window_seconds) THEN 1
                    ELSE public.security_rate_limits.attempt_count + 1
                END
            ) >= p_max_attempts THEN NOW() + make_interval(secs => p_lockout_seconds)
            ELSE NULL
        END;
END;
$$;

REVOKE ALL ON FUNCTION public.get_request_ip() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_and_check_write_limit(TEXT, INTEGER, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- Claim & Line-Item Tamper Protection + Write Flood Firewall Triggers
-- ============================================================================

CREATE OR REPLACE FUNCTION public.trg_protect_claims_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF pg_trigger_depth() = 0 THEN
        PERFORM public.record_and_check_write_limit('db_write:' || public.get_request_ip(), 120, 60, 300);
    END IF;

    IF TG_OP = 'DELETE' THEN
        IF COALESCE(current_setting('app.allow_cascade_delete', true), '') <> '1'
           AND OLD.status NOT IN ('New', 'Pending for Submission') THEN
            RAISE EXCEPTION 'Submitted, verified, or approved claims cannot be deleted.';
        END IF;
        RETURN OLD;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF NEW.intern_id <> OLD.intern_id
           OR NEW.claim_number <> OLD.claim_number
           OR NEW.claim_month <> OLD.claim_month
           OR NEW.claim_year <> OLD.claim_year THEN
            RAISE EXCEPTION 'Immutable claim identity fields cannot be modified.';
        END IF;
    END IF;

    IF NEW.status NOT IN (
        'New',
        'Pending for Submission',
        'Pending for Approval',
        'Verified/Viewed',
        'Approved',
        'Rejected',
        'Cancelled'
    ) THEN
        RAISE EXCEPTION 'Invalid claim status.';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_claims_security_guard ON public.claims;
CREATE TRIGGER trg_claims_security_guard
    BEFORE INSERT OR UPDATE OR DELETE ON public.claims
    FOR EACH ROW EXECUTE FUNCTION public.trg_protect_claims_integrity();

CREATE OR REPLACE FUNCTION public.trg_protect_line_items_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_claim_id UUID;
    v_claim_status TEXT;
BEGIN
    IF pg_trigger_depth() = 0 THEN
        PERFORM public.record_and_check_write_limit('db_write:' || public.get_request_ip(), 120, 60, 300);
    END IF;

    IF TG_OP = 'DELETE' THEN
        IF COALESCE(current_setting('app.allow_cascade_delete', true), '') = '1' THEN
            RETURN OLD;
        END IF;
        v_claim_id := OLD.claim_id;
    ELSE
        v_claim_id := NEW.claim_id;
    END IF;

    SELECT c.status INTO v_claim_status
    FROM public.claims c
    WHERE c.id = v_claim_id;

    IF v_claim_status IS NULL THEN
        IF TG_OP = 'DELETE' THEN
            RETURN OLD;
        END IF;
        RAISE EXCEPTION 'Parent claim record does not exist.';
    END IF;

    IF v_claim_status NOT IN ('New', 'Pending for Submission') THEN
        RAISE EXCEPTION 'Cannot modify claim items after the claim has been submitted for approval.';
    END IF;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reimb_security_guard ON public.claim_reimbursements;
CREATE TRIGGER trg_reimb_security_guard
    BEFORE INSERT OR UPDATE OR DELETE ON public.claim_reimbursements
    FOR EACH ROW EXECUTE FUNCTION public.trg_protect_line_items_integrity();

DROP TRIGGER IF EXISTS trg_daily_security_guard ON public.claim_daily;
CREATE TRIGGER trg_daily_security_guard
    BEFORE INSERT OR UPDATE OR DELETE ON public.claim_daily
    FOR EACH ROW EXECUTE FUNCTION public.trg_protect_line_items_integrity();

DROP TRIGGER IF EXISTS trg_ot_security_guard ON public.claim_overtime;
CREATE TRIGGER trg_ot_security_guard
    BEFORE INSERT OR UPDATE OR DELETE ON public.claim_overtime
    FOR EACH ROW EXECUTE FUNCTION public.trg_protect_line_items_integrity();

DROP TRIGGER IF EXISTS trg_mileage_security_guard ON public.claim_mileage;
CREATE TRIGGER trg_mileage_security_guard
    BEFORE INSERT OR UPDATE OR DELETE ON public.claim_mileage
    FOR EACH ROW EXECUTE FUNCTION public.trg_protect_line_items_integrity();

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
    v_ip TEXT := public.get_request_ip();
    v_ip_bucket TEXT;
    v_fail_bucket TEXT;
    v_locked_until TIMESTAMPTZ;
    v_matched RECORD;
BEGIN
    IF LENGTH(v_clean_name) > 140 OR LENGTH(v_clean_ic) > 24 THEN
        RAISE EXCEPTION 'Invalid login credentials format.';
    END IF;

    v_ip_bucket := 'login_ip:' || v_ip;
    v_fail_bucket := 'login_fail:' || v_ip || ':' || MD5(v_clean_name);

    -- Check existing brute-force lockouts (IP-wide or IP + target name)
    SELECT MAX(s.locked_until) INTO v_locked_until
    FROM public.security_rate_limits s
    WHERE s.bucket_key IN (v_ip_bucket, v_fail_bucket)
      AND s.locked_until > NOW();

    IF v_locked_until IS NOT NULL THEN
        RAISE EXCEPTION 'Too many failed login attempts. Access is temporarily locked for 15 minutes.';
    END IF;

    -- Overall IP login flood limiter (max 25 requests per 5 min -> 15 min lock)
    PERFORM public.record_and_check_write_limit(v_ip_bucket, 25, 300, 900);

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
    INTO v_matched
    FROM public.interns i
    WHERE LOWER(TRIM(REGEXP_REPLACE(i.full_name, '\s+', ' ', 'g'))) = v_clean_name
      AND UPPER(REGEXP_REPLACE(i.ic_number, '[^0-9A-Za-z]', '', 'g')) = v_clean_ic
    LIMIT 1;

    IF v_matched.id IS NULL THEN
        -- Record failed attempt (commits cleanly because 0 rows are returned without raising)
        PERFORM public.record_and_check_write_limit(v_fail_bucket, 6, 300, 900);
        RETURN;
    END IF;

    -- Reset failed-attempt counter on successful authentication
    DELETE FROM public.security_rate_limits WHERE bucket_key = v_fail_bucket;

    RETURN QUERY
    SELECT
        v_matched.id,
        v_matched.staff_id,
        v_matched.full_name,
        v_matched.company,
        v_matched.department_name,
        v_matched.approval_manager,
        v_matched.basic_salary,
        v_matched.start_period,
        v_matched.end_period,
        v_matched.bank_name,
        v_matched.bank_account_number,
        v_matched.role,
        v_matched.is_former;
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
    v_clean_ic TEXT := UPPER(REGEXP_REPLACE(COALESCE(p_ic_number, ''), '[^0-9A-Za-z]', '', 'g'));
BEGIN
    -- Anti-spam registration flood limit (max 5 registrations per 15 min per IP)
    PERFORM public.record_and_check_write_limit('reg_ip:' || public.get_request_ip(), 5, 900, 1800);

    IF TRIM(COALESCE(p_full_name, '')) = '' OR TRIM(COALESCE(p_ic_number, '')) = '' THEN
        RAISE EXCEPTION 'Full Name and IC Number are required.';
    END IF;

    IF LENGTH(TRIM(p_full_name)) > 120 OR LENGTH(v_clean_ic) < 6 OR LENGTH(v_clean_ic) > 20 THEN
        RAISE EXCEPTION 'Please enter a valid Full Name and IC Number.';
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
DROP FUNCTION IF EXISTS public.staff_upsert_intern(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, DATE, DATE, TEXT, TEXT, BOOLEAN, UUID);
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
    p_is_former BOOLEAN DEFAULT FALSE,
    p_actor_id UUID DEFAULT NULL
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
    v_actor_role TEXT;
BEGIN
    PERFORM public.record_and_check_write_limit('staff_write:' || public.get_request_ip(), 40, 60, 300);

    IF p_actor_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: staff authentication required.';
    END IF;

    SELECT i.role INTO v_actor_role
    FROM public.interns i
    WHERE i.id = p_actor_id
      AND i.role IN ('manager', 'approver', 'finance', 'admin');

    IF v_actor_role IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: valid staff permissions required.';
    END IF;

    IF p_id IS NULL THEN
        IF v_actor_role NOT IN ('manager', 'approver', 'admin') THEN
            RAISE EXCEPTION 'Only Approval Managers can register new interns.';
        END IF;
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

-- Finance RPC to create or update an Approval Manager or Finance Staff profile without exposing raw IC numbers on SELECT
DROP FUNCTION IF EXISTS public.staff_upsert_manager(UUID, TEXT, TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.staff_upsert_manager(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.staff_upsert_manager(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID);
CREATE OR REPLACE FUNCTION public.staff_upsert_manager(
    p_id UUID DEFAULT NULL,
    p_staff_id TEXT DEFAULT NULL,
    p_full_name TEXT DEFAULT NULL,
    p_ic_number TEXT DEFAULT NULL,
    p_company TEXT DEFAULT 'CTCMY',
    p_department_name TEXT DEFAULT 'Information Technology',
    p_role TEXT DEFAULT 'manager',
    p_actor_id UUID DEFAULT NULL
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
    v_actor_role TEXT;
    v_role TEXT := CASE WHEN LOWER(TRIM(COALESCE(p_role, ''))) = 'finance' THEN 'finance' ELSE 'manager' END;
    v_prefix TEXT := CASE WHEN v_role = 'finance' THEN 'F' ELSE 'M' END;
    v_default_dept TEXT := CASE WHEN v_role = 'finance' THEN 'Finance' ELSE 'Information Technology' END;
BEGIN
    PERFORM public.record_and_check_write_limit('staff_write:' || public.get_request_ip(), 30, 60, 300);

    IF p_actor_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Finance Staff authentication required.';
    END IF;

    SELECT i.role INTO v_actor_role
    FROM public.interns i
    WHERE i.id = p_actor_id
      AND i.role IN ('finance', 'admin');

    IF v_actor_role IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: only Finance Staff can manage Manager or Finance profiles.';
    END IF;

    IF p_id IS NULL THEN
        IF TRIM(COALESCE(p_full_name, '')) = '' OR TRIM(COALESCE(p_ic_number, '')) = '' THEN
            RAISE EXCEPTION 'Full Name and IC Number are required when adding a new staff profile.';
        END IF;

        INSERT INTO public.interns (
            staff_id, full_name, ic_number, company, department_name,
            approval_manager, basic_salary, start_period, end_period,
            bank_name, bank_account_number, role, is_former
        )
        VALUES (
            COALESCE(NULLIF(TRIM(p_staff_id), ''), v_prefix || LPAD((FLOOR(RANDOM() * 9000 + 1000))::INT::TEXT, 4, '0')),
            TRIM(p_full_name),
            TRIM(p_ic_number),
            COALESCE(NULLIF(TRIM(p_company), ''), 'CTCMY'),
            COALESCE(NULLIF(TRIM(p_department_name), ''), v_default_dept),
            'Finance Director',
            0.00,
            NULL,
            NULL,
            '',
            '',
            v_role,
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
          AND interns.role IN ('manager', 'approver', 'finance')
        RETURNING interns.id INTO v_target_id;

        IF v_target_id IS NULL THEN
            RAISE EXCEPTION 'Staff profile not found.';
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

-- Secure Staff Profile Deletion RPC (replaces open anon DELETE on public.interns)
DROP FUNCTION IF EXISTS public.staff_delete_profile(UUID, UUID);
CREATE OR REPLACE FUNCTION public.staff_delete_profile(
    p_actor_id UUID,
    p_target_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_actor_role TEXT;
    v_target_role TEXT;
BEGIN
    PERFORM public.record_and_check_write_limit('staff_del:' || public.get_request_ip(), 15, 60, 600);

    IF p_actor_id IS NULL OR p_target_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized request.';
    END IF;

    IF p_actor_id = p_target_id THEN
        RAISE EXCEPTION 'You cannot delete your own active account.';
    END IF;

    SELECT i.role INTO v_actor_role
    FROM public.interns i
    WHERE i.id = p_actor_id
      AND i.role IN ('manager', 'approver', 'finance', 'admin');

    IF v_actor_role IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: valid staff credentials required.';
    END IF;

    SELECT i.role INTO v_target_role
    FROM public.interns i
    WHERE i.id = p_target_id;

    IF v_target_role IS NULL THEN
        RETURN FALSE;
    END IF;

    IF v_target_role IN ('manager', 'approver', 'finance', 'admin')
       AND v_actor_role NOT IN ('finance', 'admin') THEN
        RAISE EXCEPTION 'Only Finance Staff can delete Manager or Finance profiles.';
    END IF;

    PERFORM set_config('app.allow_cascade_delete', '1', true);
    DELETE FROM public.interns WHERE id = p_target_id;
    RETURN TRUE;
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

-- Protect raw IC numbers & prevent unauthenticated profile deletion via direct REST calls
REVOKE ALL ON public.interns FROM anon, authenticated;
GRANT SELECT (
    id, staff_id, full_name, company, department_name,
    approval_manager, basic_salary,
    start_period, end_period, bank_name, bank_account_number,
    role, is_former, created_at, updated_at
) ON public.interns TO anon, authenticated;
GRANT UPDATE (bank_name, bank_account_number, updated_at) ON public.interns TO anon, authenticated;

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
GRANT EXECUTE ON FUNCTION public.staff_upsert_intern(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, DATE, DATE, TEXT, TEXT, BOOLEAN, UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.staff_upsert_manager(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.staff_delete_profile(UUID, UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recalculate_claim_totals(UUID) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- Hardened Supabase Storage Bucket for Supporting Documents (Receipts / Leave)
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'claim-documents',
    'claim-documents',
    true,
    10485760,
    ARRAY['application/pdf', 'image/png', 'image/jpeg', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Public read claim documents" ON storage.objects;
CREATE POLICY "Public read claim documents"
ON storage.objects FOR SELECT TO anon, authenticated
USING (bucket_id = 'claim-documents');

DROP POLICY IF EXISTS "Allow upload claim documents" ON storage.objects;
CREATE POLICY "Allow upload claim documents"
ON storage.objects FOR INSERT TO anon, authenticated
WITH CHECK (
    bucket_id = 'claim-documents'
    AND POSITION('..' IN name) = 0
    AND LOWER(storage.extension(name)) IN ('pdf', 'png', 'jpg', 'jpeg', 'webp')
);

-- Prevent unauthenticated outsiders from deleting or overwriting uploaded receipts
DROP POLICY IF EXISTS "Allow delete claim documents" ON storage.objects;

NOTIFY pgrst, 'reload schema';
