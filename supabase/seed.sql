-- ============================================================================
-- MyInternClaim - Sample Seed Data
-- Run this AFTER schema.sql in Supabase Dashboard -> SQL Editor
-- ============================================================================

-- 1. Sample Intern, Approval Manager & Finance Staff Accounts
INSERT INTO public.interns (
    id, staff_id, full_name, ic_number, company, department_name,
    approval_manager, basic_salary,
    start_period, end_period, bank_name, bank_account_number, role, is_former
) VALUES
    (
        '11111111-1111-4111-8111-111111111111',
        'T5644',
        'Muhammad Najmi Bin Ismady',
        '030514-10-1234',
        'CTCMY',
        'Information Technology',
        'Ahmad Faizal Bin Hassan',
        1200.00,
        '2026-09-02',
        '2027-02-12',
        'Maybank Islamic Berhad',
        '162843246646',
        'intern',
        FALSE
    ),
    (
        '33333333-3333-4333-8333-333333333333',
        'M0512',
        'Ahmad Faizal Bin Hassan',
        '800505-14-9999',
        'CTCMY',
        'Information Technology',
        'Finance Director',
        0.00,
        NULL,
        NULL,
        '',
        '',
        'manager',
        FALSE
    ),
    (
        '44444444-4444-4444-8444-444444444444',
        'F0201',
        'Nurul Ain Binti Rahman',
        '900312-10-4321',
        'CTCMY',
        'Finance',
        'Finance Director',
        0.00,
        NULL,
        NULL,
        '',
        '',
        'finance',
        FALSE
    )
ON CONFLICT (staff_id) DO UPDATE SET
    full_name = EXCLUDED.full_name,
    ic_number = EXCLUDED.ic_number,
    department_name = EXCLUDED.department_name,
    role = EXCLUDED.role,
    approval_manager = EXCLUDED.approval_manager;

-- 2. Sample Claims for Muhammad Najmi Bin Ismady
INSERT INTO public.claims (
    id, claim_number, intern_id, claim_month, claim_year, status,
    date_applied, submission_date,
    reimbursement_total, daily_total, overtime_total, mileage_total, total_amount,
    approved_by, finance_approved_by
) VALUES
    (
        'aaaa1111-1111-4111-8111-111111111111',
        '01691',
        '11111111-1111-4111-8111-111111111111',
        9, 2026, 'Approved',
        '2026-09-02', '2026-09-30',
        38.00, 1160.00, 56.55, 0.00, 1254.55,
        'Ahmad Faizal Bin Hassan', 'Nurul Ain Binti Rahman'
    ),
    (
        'aaaa2222-2222-4222-8222-222222222222',
        '01822',
        '11111111-1111-4111-8111-111111111111',
        10, 2026, 'Approved',
        '2026-10-08', '2026-10-31',
        46.60, 1200.00, 0.00, 0.00, 1246.60,
        'Ahmad Faizal Bin Hassan', 'Nurul Ain Binti Rahman'
    ),
    (
        'aaaa3333-3333-4333-8333-333333333333',
        '01895',
        '11111111-1111-4111-8111-111111111111',
        8, 2026, 'Pending for Submission',
        '2026-11-10', NULL,
        0.00, 0.00, 0.00, 0.00, 0.00,
        NULL, NULL
    )
ON CONFLICT (claim_number) DO NOTHING;

-- 3. Line Items for Claim 01691 (Sep 2026 - RM 1,254.55)
INSERT INTO public.claim_reimbursements (
    id, claim_id, claim_date, reimbursement_type,
    description, hp_operator, amount, gst_amount, total_amount, supp_doc_name
) VALUES (
    'bbbb1111-1111-4111-8111-111111111111',
    'aaaa1111-1111-4111-8111-111111111111',
    '2026-09-02', 'Handphone charges',
    'Phone Bill (UMobile) (U-Mobile)', 'U-Mobile', 38.00, 0.00, 38.00, 'umobile-sep-2026.pdf'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO public.claim_daily (
    id, claim_id, claim_date, description, request_by,
    time_from, time_to, day_type,
    basic_allowance, entitled_days, total_month_days, amount, supp_doc_name
) VALUES (
    'cccc1111-1111-4111-8111-111111111111',
    'aaaa1111-1111-4111-8111-111111111111',
    '2026-09-15', '29 days', 'T5644',
    '9:00 am', '6:00 pm', 'Daily Entitled',
    1200.00, 29, 30, 1160.00, 'timesheet-sep-2026.pdf'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO public.claim_overtime (
    id, claim_id, claim_date, description, request_by,
    time_from, time_to, day_type, rest_time_hrs, no_of_hrs,
    basic_salary_used, hourly_wage, ot_allowance_per_hr, amount, supp_doc_name
) VALUES
    (
        'dddd1111-1111-4111-8111-111111111111',
        'aaaa1111-1111-4111-8111-111111111111',
        '2026-09-24', 'Remove company sticker from the disposal laptop', 'Azhad Bin Amin',
        '5:30 pm', '8:30 pm', 'Normal Day', 0.00, 3.00,
        1200.00, 5.80, 8.70, 26.10, 'ot-approval-2409.pdf'
    ),
    (
        'dddd2222-2222-4222-8222-222222222222',
        'aaaa1111-1111-4111-8111-111111111111',
        '2026-09-25', 'Check the disposal laptop condition and scan each of their serial number', 'Azhad Bin Amin',
        '5:30 pm', '9:00 pm', 'Normal Day', 0.00, 3.50,
        1200.00, 5.80, 8.70, 30.45, 'ot-approval-2509.pdf'
    )
ON CONFLICT (id) DO NOTHING;

-- 5. Line Items for Claim 01822 (Oct 2026 - RM 1,246.60)
INSERT INTO public.claim_reimbursements (
    id, claim_id, claim_date, reimbursement_type, description, hp_operator,
    amount, gst_amount, total_amount, supp_doc_name
) VALUES (
    'bbbb2222-2222-4222-8222-222222222222',
    'aaaa2222-2222-4222-8222-222222222222',
    '2026-10-05', 'Handphone charges', 'Phone Bill (U-Mobile)', 'U-Mobile',
    46.60, 0.00, 46.60, 'umobile-oct-2026.pdf'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO public.claim_daily (
    id, claim_id, claim_date, description, request_by,
    time_from, time_to, day_type,
    basic_allowance, entitled_days, total_month_days, amount, supp_doc_name
) VALUES (
    'cccc2222-2222-4222-8222-222222222222',
    'aaaa2222-2222-4222-8222-222222222222',
    '2026-10-15', '31 days', 'T5644',
    '9:00 am', '6:00 pm', 'Daily Entitled',
    1200.00, 31, 31, 1200.00, 'timesheet-oct-2026.pdf'
) ON CONFLICT (id) DO NOTHING;
