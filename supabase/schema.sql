-- ============================================================================
-- MY Intern Claims Application - Supabase PostgreSQL Schema
-- Compatible with Supabase (PostgreSQL 15+) & Vercel static/serverless frontend
-- Run this script once in your Supabase Dashboard -> SQL Editor
-- ============================================================================

-- 1. Sequence for 5-digit Claims IDs (e.g., 01900, 01901)
CREATE SEQUENCE IF NOT EXISTS public.claim_id_seq START WITH 1900 INCREMENT BY 1;

-- 2. Interns / Users Table
CREATE TABLE IF NOT EXISTS public.interns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    staff_id TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    ic_number TEXT NOT NULL UNIQUE,
    company TEXT NOT NULL DEFAULT 'CTCMY',
    gdd TEXT NOT NULL DEFAULT '',
    pl_code TEXT NOT NULL DEFAULT '',
    immediate_superior TEXT NOT NULL DEFAULT '',
    approval_manager TEXT NOT NULL DEFAULT '',
    basic_salary NUMERIC(10, 2) NOT NULL DEFAULT 1200.00,
    start_period DATE,
    end_period DATE,
    bank_name TEXT NOT NULL DEFAULT '',
    bank_account_number TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT 'intern' CHECK (role IN ('intern', 'approver', 'admin')),
    is_former BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Inter-Department Charge Codes Lookup Table
CREATE TABLE IF NOT EXISTS public.charge_codes (
    code TEXT PRIMARY KEY,
    department TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

-- 4. Master Claims Header Table
CREATE TABLE IF NOT EXISTS public.claims (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    claim_number TEXT NOT NULL UNIQUE DEFAULT LPAD(nextval('public.claim_id_seq')::TEXT, 5, '0'),
    intern_id UUID NOT NULL REFERENCES public.interns(id) ON DELETE CASCADE,
    claim_month INTEGER NOT NULL CHECK (claim_month BETWEEN 1 AND 12),
    claim_year INTEGER NOT NULL CHECK (claim_year BETWEEN 2020 AND 2100),
    status TEXT NOT NULL DEFAULT 'Pending for Submission'
        CHECK (status IN (
            'New',
            'Pending for Submission',
            'Pending for Approval',
            'Verified/ Viewed',
            'Approved',
            'Rejected',
            'Cancelled'
        )),
    date_applied DATE NOT NULL DEFAULT CURRENT_DATE,
    submission_date DATE,
    reimbursement_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    daily_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    overtime_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    mileage_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    traveling_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    standby_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    verified_by TEXT,
    verified_at TIMESTAMPTZ,
    approved_by TEXT,
    approved_at TIMESTAMPTZ,
    rejection_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Prevent duplicate active claims for the same intern + month + year
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_claim_month
    ON public.claims (intern_id, claim_month, claim_year)
    WHERE status NOT IN ('Rejected', 'Cancelled');

CREATE INDEX IF NOT EXISTS idx_claims_intern_year ON public.claims (intern_id, claim_year);
CREATE INDEX IF NOT EXISTS idx_claims_status ON public.claims (status);

-- 5. Reimbursement Claims Line Items
CREATE TABLE IF NOT EXISTS public.claim_reimbursements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    claim_id UUID NOT NULL REFERENCES public.claims(id) ON DELETE CASCADE,
    claim_date DATE NOT NULL,
    reimbursement_type TEXT NOT NULL CHECK (
        reimbursement_type IN (
            'Accommodation',
            'Daily Allowance',
            'Handphone charges',
            'Medical Fees',
            'Office Stationery and Consumables',
            'Postage'
        )
    ),
    inter_dept_charge_code TEXT DEFAULT '',
    project_code TEXT DEFAULT '',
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

-- 6. Daily Claims Line Items
CREATE TABLE IF NOT EXISTS public.claim_daily (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    claim_id UUID NOT NULL REFERENCES public.claims(id) ON DELETE CASCADE,
    claim_date DATE NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    request_by TEXT DEFAULT '',
    inter_dept_charge_code TEXT DEFAULT '',
    project_code TEXT DEFAULT '',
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
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Overtime Claims Line Items (Employment Act 1955)
CREATE TABLE IF NOT EXISTS public.claim_overtime (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    claim_id UUID NOT NULL REFERENCES public.claims(id) ON DELETE CASCADE,
    claim_date DATE NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    request_by TEXT NOT NULL DEFAULT '',
    inter_dept_charge_code TEXT DEFAULT '',
    project_code TEXT DEFAULT '',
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

-- 8. Mileage / Transportation Claims Line Items
CREATE TABLE IF NOT EXISTS public.claim_mileage (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    claim_id UUID NOT NULL REFERENCES public.claims(id) ON DELETE CASCADE,
    claim_date DATE NOT NULL,
    vehicle_type TEXT NOT NULL DEFAULT 'Car RM0.80'
        CHECK (vehicle_type IN ('Car RM0.80', 'Motorcycle RM0.50', 'Public Transport')),
    inter_dept_charge_code TEXT DEFAULT '',
    project_code TEXT DEFAULT '',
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

-- 9. Traveling Claims Line Items
CREATE TABLE IF NOT EXISTS public.claim_traveling (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    claim_id UUID NOT NULL REFERENCES public.claims(id) ON DELETE CASCADE,
    claim_date DATE NOT NULL,
    destination TEXT NOT NULL DEFAULT '',
    inter_dept_charge_code TEXT DEFAULT '',
    project_code TEXT DEFAULT '',
    purpose TEXT NOT NULL DEFAULT '',
    transport_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    accommodation_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    meal_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    other_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    total_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    supp_doc_name TEXT DEFAULT '',
    supp_doc_path TEXT DEFAULT '',
    supp_doc_url TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Standby Allowance Line Items
CREATE TABLE IF NOT EXISTS public.claim_standby (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    claim_id UUID NOT NULL REFERENCES public.claims(id) ON DELETE CASCADE,
    claim_date DATE NOT NULL,
    inter_dept_charge_code TEXT DEFAULT '',
    project_code TEXT DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    time_from TEXT NOT NULL DEFAULT '',
    time_to TEXT NOT NULL DEFAULT '',
    day_type TEXT NOT NULL DEFAULT 'Normal Day'
        CHECK (day_type IN ('Normal Day', 'Off Day', 'Rest Day', 'Public Holiday')),
    no_of_hrs NUMERIC(6, 2) NOT NULL DEFAULT 0.00,
    amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    supp_doc_name TEXT DEFAULT '',
    supp_doc_path TEXT DEFAULT '',
    supp_doc_url TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- Helper Functions & Triggers
-- ============================================================================

-- Recalculate claim subtotals and grand total
CREATE OR REPLACE FUNCTION public.recalculate_claim_totals(p_claim_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_reimb NUMERIC(12, 2);
    v_daily NUMERIC(12, 2);
    v_ot NUMERIC(12, 2);
    v_mileage NUMERIC(12, 2);
    v_travel NUMERIC(12, 2);
    v_standby NUMERIC(12, 2);
BEGIN
    SELECT COALESCE(SUM(total_amount), 0) INTO v_reimb FROM public.claim_reimbursements WHERE claim_id = p_claim_id;
    SELECT COALESCE(SUM(amount), 0) INTO v_daily FROM public.claim_daily WHERE claim_id = p_claim_id;
    SELECT COALESCE(SUM(amount), 0) INTO v_ot FROM public.claim_overtime WHERE claim_id = p_claim_id;
    SELECT COALESCE(SUM(total_amount), 0) INTO v_mileage FROM public.claim_mileage WHERE claim_id = p_claim_id;
    SELECT COALESCE(SUM(total_amount), 0) INTO v_travel FROM public.claim_traveling WHERE claim_id = p_claim_id;
    SELECT COALESCE(SUM(amount), 0) INTO v_standby FROM public.claim_standby WHERE claim_id = p_claim_id;

    UPDATE public.claims
    SET
        reimbursement_total = v_reimb,
        daily_total = v_daily,
        overtime_total = v_ot,
        mileage_total = v_mileage,
        traveling_total = v_travel,
        standby_total = v_standby,
        total_amount = v_reimb + v_daily + v_ot + v_mileage + v_travel + v_standby,
        updated_at = NOW()
    WHERE id = p_claim_id;
END;
$$;

-- Trigger wrapper to recalculate on any line-item change
CREATE OR REPLACE FUNCTION public.trg_recalculate_claim()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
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

DROP TRIGGER IF EXISTS trg_travel_totals ON public.claim_traveling;
CREATE TRIGGER trg_travel_totals AFTER INSERT OR UPDATE OR DELETE ON public.claim_traveling FOR EACH ROW EXECUTE FUNCTION public.trg_recalculate_claim();

DROP TRIGGER IF EXISTS trg_standby_totals ON public.claim_standby;
CREATE TRIGGER trg_standby_totals AFTER INSERT OR UPDATE OR DELETE ON public.claim_standby FOR EACH ROW EXECUTE FUNCTION public.trg_recalculate_claim();

-- ============================================================================
-- Authentication & Registration RPCs (SECURITY DEFINER)
-- ============================================================================

-- Normalize IC Number (strip dashes and spaces) for forgiving login matching
CREATE OR REPLACE FUNCTION public.login_intern(p_name TEXT, p_ic_number TEXT)
RETURNS TABLE (
    id UUID,
    staff_id TEXT,
    full_name TEXT,
    company TEXT,
    gdd TEXT,
    pl_code TEXT,
    immediate_superior TEXT,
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
    v_clean_ic TEXT := REGEXP_REPLACE(COALESCE(p_ic_number, ''), '[^0-9A-Za-z]', '', 'g');
BEGIN
    RETURN QUERY
    SELECT
        i.id,
        i.staff_id,
        i.full_name,
        i.company,
        i.gdd,
        i.pl_code,
        i.immediate_superior,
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
      AND REGEXP_REPLACE(i.ic_number, '[^0-9A-Za-z]', '', 'g') = v_clean_ic
    LIMIT 1;
END;
$$;

-- Register a new intern or former intern from the Web Claim Application modal
CREATE OR REPLACE FUNCTION public.register_intern(
    p_full_name TEXT,
    p_ic_number TEXT,
    p_staff_id TEXT DEFAULT NULL,
    p_company TEXT DEFAULT 'CTCMY',
    p_gdd TEXT DEFAULT 'TOWER-WP-FSKVDELL',
    p_pl_code TEXT DEFAULT 'PL98DE1SVS',
    p_immediate_superior TEXT DEFAULT 'Lina Fadhilah Binti Umadi',
    p_approval_manager TEXT DEFAULT 'Low Keng Hooi',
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
    gdd TEXT,
    pl_code TEXT,
    immediate_superior TEXT,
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
        staff_id, full_name, ic_number, company, gdd, pl_code,
        immediate_superior, approval_manager, basic_salary,
        start_period, end_period, bank_name, bank_account_number,
        role, is_former
    )
    VALUES (
        v_generated_staff_id,
        TRIM(p_full_name),
        TRIM(p_ic_number),
        COALESCE(NULLIF(TRIM(p_company), ''), 'CTCMY'),
        COALESCE(NULLIF(TRIM(p_gdd), ''), 'TOWER-WP-FSKVDELL'),
        COALESCE(NULLIF(TRIM(p_pl_code), ''), 'PL98DE1SVS'),
        COALESCE(NULLIF(TRIM(p_immediate_superior), ''), 'Lina Fadhilah Binti Umadi'),
        COALESCE(NULLIF(TRIM(p_approval_manager), ''), 'Low Keng Hooi'),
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
        i.id, i.staff_id, i.full_name, i.company, i.gdd, i.pl_code,
        i.immediate_superior, i.approval_manager, i.basic_salary,
        i.start_period, i.end_period, i.bank_name, i.bank_account_number,
        i.role, i.is_former
    FROM public.interns i
    WHERE i.id = v_new_id;
END;
$$;

-- ============================================================================
-- Row Level Security (RLS)
-- Note: Because authentication uses Name + IC via RPC (custom session),
-- policies permit anon & authenticated access on claim tables while protecting
-- raw IC numbers in interns via column-level grants and login_intern RPC.
-- ============================================================================

ALTER TABLE public.interns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.charge_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.claim_reimbursements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.claim_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.claim_overtime ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.claim_mileage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.claim_traveling ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.claim_standby ENABLE ROW LEVEL SECURITY;

-- Restrict direct SELECT on interns.ic_number from anon role
REVOKE ALL ON public.interns FROM anon;
GRANT SELECT (
    id, staff_id, full_name, company, gdd, pl_code,
    immediate_superior, approval_manager, basic_salary,
    start_period, end_period, bank_name, bank_account_number,
    role, is_former, created_at, updated_at
) ON public.interns TO anon, authenticated;
GRANT UPDATE (bank_name, bank_account_number, updated_at) ON public.interns TO anon, authenticated;

DROP POLICY IF EXISTS "Allow read interns non-sensitive" ON public.interns;
CREATE POLICY "Allow read interns non-sensitive" ON public.interns FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Allow update own bank info" ON public.interns;
CREATE POLICY "Allow update own bank info" ON public.interns FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow read charge codes" ON public.charge_codes;
CREATE POLICY "Allow read charge codes" ON public.charge_codes FOR SELECT TO anon, authenticated USING (true);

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

DROP POLICY IF EXISTS "Allow all traveling" ON public.claim_traveling;
CREATE POLICY "Allow all traveling" ON public.claim_traveling FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow all standby" ON public.claim_standby;
CREATE POLICY "Allow all standby" ON public.claim_standby FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

GRANT USAGE, SELECT ON SEQUENCE public.claim_id_seq TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.login_intern(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_intern(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, DATE, DATE, TEXT, TEXT, BOOLEAN) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recalculate_claim_totals(UUID) TO anon, authenticated;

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
