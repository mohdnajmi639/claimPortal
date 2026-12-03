-- ============================================================================
-- MY Intern Claims Application - Sample Seed Data
-- Run this AFTER schema.sql in Supabase Dashboard -> SQL Editor
-- ============================================================================

-- 1. Inter-Department Charge Codes
INSERT INTO public.charge_codes (code, department, description) VALUES
    ('CC-IT-001', 'IT Infrastructure', 'End-User Computing & Laptop Deployment'),
    ('CC-SVC-102', 'Managed Services', 'Service Desk & Field Support'),
    ('CC-FIN-201', 'Finance & Admin', 'Corporate Administration & Billing'),
    ('CC-HR-301', 'Human Resources', 'Internship & Talent Operations'),
    ('CC-OPS-401', 'Operations', 'Data Center & Tower Operations')
ON CONFLICT (code) DO NOTHING;

-- 2. Sample Intern & Approver Profiles
INSERT INTO public.interns (
    id, staff_id, full_name, ic_number, company, gdd, pl_code,
    immediate_superior, approval_manager, basic_salary,
    start_period, end_period, bank_name, bank_account_number, role, is_former
) VALUES
    (
        '11111111-1111-4111-8111-111111111111',
        'T5644',
        'Muhammad Najmi Bin Ismady',
        '030514-10-1234',
        'CTCMY',
        'TOWER-WP-FSKVDELL',
        'PL98DE1SVS',
        'Lina Fadhilah Binti Umadi',
        'Low Keng Hooi',
        1200.00,
        '2026-09-02',
        '2027-02-12',
        'Maybank Islamic Berhad',
        '162843246646',
        'intern',
        FALSE
    ),
    (
        '22222222-2222-4222-8222-222222222222',
        'M1024',
        'Lina Fadhilah Binti Umadi',
        '880101-10-5678',
        'CTCMY',
        'TOWER-WP-FSKVDELL',
        'PL98DE1SVS',
        'Low Keng Hooi',
        'Low Keng Hooi',
        6500.00,
        '2020-01-01',
        '2030-12-31',
        'Maybank Berhad',
        '114012345678',
        'approver',
        FALSE
    ),
    (
        '33333333-3333-4333-8333-333333333333',
        'M0512',
        'Low Keng Hooi',
        '800505-14-9999',
        'CTCMY',
        'TOWER-WP-FSKVDELL',
        'PL98DE1SVS',
        'Finance Director',
        'Finance Director',
        9500.00,
        '2018-01-01',
        '2030-12-31',
        'CIMB Bank Berhad',
        '701234567890',
        'admin',
        FALSE
    )
ON CONFLICT (staff_id) DO NOTHING;

-- 3. Sample Claims for Muhammad Najmi Bin Ismady
INSERT INTO public.claims (
    id, claim_number, intern_id, claim_month, claim_year, status,
    date_applied, submission_date,
    reimbursement_total, daily_total, overtime_total, mileage_total, traveling_total, standby_total, total_amount,
    verified_by, approved_by
) VALUES
    (
        'aaaa1111-1111-4111-8111-111111111111',
        '01691',
        '11111111-1111-4111-8111-111111111111',
        9, 2026, 'Approved',
        '2026-09-02', '2026-09-30',
        38.00, 1160.00, 56.55, 0.00, 0.00, 0.00, 1254.55,
        'Lina Fadhilah Binti Umadi', 'Low Keng Hooi'
    ),
    (
        'aaaa2222-2222-4222-8222-222222222222',
        '01822',
        '11111111-1111-4111-8111-111111111111',
        10, 2026, 'Approved',
        '2026-10-08', '2026-10-31',
        46.60, 1200.00, 0.00, 0.00, 0.00, 0.00, 1246.60,
        'Lina Fadhilah Binti Umadi', 'Low Keng Hooi'
    ),
    (
        'aaaa3333-3333-4333-8333-333333333333',
        '01895',
        '11111111-1111-4111-8111-111111111111',
        8, 2026, 'Pending for Submission',
        '2026-11-10', NULL,
        0.00, 0.00, 0.00, 0.00, 0.00, 0.00, 0.00,
        NULL, NULL
    )
ON CONFLICT (claim_number) DO NOTHING;

-- 4. Line Items for Claim 01691 (Sep 2026 - RM 1,254.55)
INSERT INTO public.claim_reimbursements (
    id, claim_id, claim_date, reimbursement_type, inter_dept_charge_code, project_code,
    description, hp_operator, amount, gst_amount, total_amount, supp_doc_name
) VALUES (
    'bbbb1111-1111-4111-8111-111111111111',
    'aaaa1111-1111-4111-8111-111111111111',
    '2026-09-02', 'Handphone charges', '', '',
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
