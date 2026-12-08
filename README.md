# MyInternClaim (Internship Allowance & Claim Management System)

A full-featured Internship Allowance and Claim Management System built with **HTML, CSS, Vanilla JavaScript**, **Supabase** (PostgreSQL + Storage + RPC), and **Vercel**-ready deployment.

## Features

- **MyInternClaim Login (`index.html`)**: Name + IC Number verification via Supabase RPC, plus browser/Vercel Supabase setup support.
- **Main Index (`main.html`)**:
  - Common Functions for Interns: Apply Claims, Edit Claims/Cancellation, My Claims Profile.
  - Common Functions for Staff (Approval Manager / Finance Staff): Claims Approval/Verify/View and Manage Interns & Profiles (no personal claim options for staff).
  - Guides: Interactive **Internship Claim User Guide** and **Intern Timesheet - Daily Job Description** CSV generator.
- **Apply Claims (`apply-claims.html`)**:
  - **Step 1**: Bank Name / Bank Account verification, Month & Year selection, duplicate claim protection.
  - **Step 2 Multi-Tab Workspace**:
    1. **Reimbursement Claims** (Handphone charges with HP Operator toggle, Medical Fees, receipt upload).
    2. **Daily Claims** (`Basic Allowance / Days in Month × Entitled Days` + timesheet upload).
    3. **Overtime Claims** (Malaysia **Employment Act 1955** Non-shift Employee calculation: `ORP = Salary / 26`, `HRP = ORP / 8`, excludes rest time, supports Normal Day, Off Day, Rest Day, Public Holiday).
    4. **Mileage Claims** (`Car RM0.80/km`, `Motorcycle RM0.50/km`, `Public Transport`, Parking, Toll, receipt validation).
    5. **To Approve/Print**: Claims Summary, 3-month overdue validation, and **Send for Approval/Print**.
- **Claims Amendment / Cancellation (`edit-claims.html`)**: Edit or cancel `Pending for Submission` / `New` drafts; view Rejected/Cancelled claims.
- **My Claims Profile (`profile.html`) & Printable Details (`profile-details.html`)**: Yearly overview, approved total, itemized breakdown, supporting document links, and printable claim form with Intern, Approval Manager, and Finance Staff signature blocks.
- **Claims Approval/Verify/View (`approval.html`) & Intern Management (`interns.html`)**: Two-stage approval flow (Approval Manager → Finance Staff; both can retract their own approval) and intern profile management.

---

## 1. Supabase Setup

1. Create a new project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** in your Supabase Dashboard.
3. Copy and run the contents of [`supabase/schema.sql`](supabase/schema.sql).
   - This creates all tables, the 5-digit `claim_id_seq`, automatic subtotal/total triggers, `login_intern` / `register_intern` RPCs, RLS policies, and the `claim-documents` Storage bucket.
4. *(Optional)* Copy and run [`supabase/seed.sql`](supabase/seed.sql) to load sample intern/approver accounts and claims (`01691`, `01822`, `01895`).
5. Go to **Project Settings → API** and copy your:
   - **Project URL** (`SUPABASE_URL`)
   - **anon public key** (`SUPABASE_ANON_KEY`)

---

## 2. Deploy to Vercel

1. Push this repository to GitHub / GitLab / Bitbucket (or deploy with `vercel` CLI).
2. Import the project in **Vercel**:
   - **Framework Preset**: `Other` (no build step needed).
   - **Build Command**: *(leave empty)*
   - **Output Directory**: `.` *(default)*
3. In Vercel **Project Settings → Environment Variables**, add:
   - `SUPABASE_URL` = your Supabase Project URL
   - `SUPABASE_ANON_KEY` = your Supabase `anon` public key
4. Deploy! The `/api/config` serverless function (`api/config.js`) automatically serves your public Supabase URL and Anon Key to the frontend without hardcoding them in Git.

---

## 3. Running Locally

- **Option A (Node 18+)**: copy `.env.example` to `.env`, fill in `SUPABASE_URL` and `SUPABASE_ANON_KEY`, then:
  ```bash
  npm start        # http://localhost:3000 (static files + /api/config)
  ```
- **Option B (no Node)**: `python3 -m http.server 3000`, then either fill in `js/config.js` or click **Configure** on the login page to enter your URL & anon key (saved in browser localStorage).
- **Option C**: `vercel dev` (reads `.env` / Vercel env vars).

> Only use the **anon / publishable** key. Secret / `service_role` keys are rejected (browser and `/api/config`) with "Forbidden use of secret API key in browser".

---

## Demo Accounts (after running `supabase/seed.sql`)

- **Intern** (can apply, edit, and view own claims):
  - Name: `Muhammad Najmi Bin Ismady`
  - IC Number: `030514-10-1234`
- **Approval Manager** (can manage interns and verify/approve claims to `Verified/Viewed`):
  - Name: `Ahmad Faizal Bin Hassan`
  - IC Number: `800505-14-9999`
- **Finance Staff** (can manage interns and give final approval `Approved` after Manager approval):
  - Name: `Nurul Ain Binti Rahman`
  - IC Number: `900312-10-4321`
