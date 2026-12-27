/**
 * Main Index Page Logic
 */
(function () {
    function openModal(id) {
        const el = document.getElementById(id);
        if (el) el.classList.add("open");
    }

    function closeModal(id) {
        const el = document.getElementById(id);
        if (el) el.classList.remove("open");
    }

    function applyRoleUserGuide(user) {
        const link = document.getElementById("linkUserGuide");
        const title = document.getElementById("userGuideTitle");
        const body = document.getElementById("userGuideBody");
        if (!link || !title || !body) return;

        if (window.AppAuth.isFinanceRole(user)) {
            link.textContent = "Finance Staff User Guide";
            title.textContent = "Finance Staff User Guide";
            body.innerHTML = `
                <h4 style="margin-top: 0; color: #0369a1;">Finance Claim Verification &amp; Approval Guide</h4>
                <ol style="padding-left: 18px;">
                    <li><strong>Step 1 — Open Claims Queue:</strong> Go to <em>Claims Approval/Verify/View</em>. By default, your queue displays claims marked <strong>Verified/Viewed</strong> by the Approval Manager.</li>
                    <li><strong>Step 2 — Review Documents &amp; Attendance:</strong> Click <strong>View</strong> to inspect itemized amounts and attached receipts, or <strong>Attendance</strong> to review the intern's daily attendance record and check-in/out proof.</li>
                    <li><strong>Step 3 — Final Approve or Reject:</strong> Click <strong>Approve</strong> to finalize the claim (status becomes <strong>Approved</strong>), or click <strong>Reject</strong> with a reason (the intern will need to submit a new claim).</li>
                    <li><strong>Step 4 — Retract Actions (if needed):</strong> You can retract an <strong>Approved</strong> claim back to <strong>Verified/Viewed</strong>, or retract a Finance-stage <strong>Rejected</strong> claim back to <strong>Verified/Viewed</strong> (as long as the intern has not submitted a replacement claim).</li>
                    <li><strong>Step 5 — Manage Approval Managers:</strong> Open <em>Manage Interns &amp; Profiles</em> to add, edit, or remove Approval Manager accounts, and view intern claim histories.</li>
                </ol>
                <p><strong>Important Reminders:</strong></p>
                <ul style="padding-left: 18px;">
                    <li>Claims in <strong>Pending for Approval</strong> must be approved by the Approval Manager before Finance can give final approval.</li>
                    <li>Finance validates figures against the attached supporting documents and official receipts.</li>
                </ul>`;
        } else if (window.AppAuth.isManagerRole(user)) {
            link.textContent = "Approval Manager User Guide";
            title.textContent = "Approval Manager User Guide";
            body.innerHTML = `
                <h4 style="margin-top: 0; color: #0369a1;">Approval Manager Review &amp; Intern Management Guide</h4>
                <ol style="padding-left: 18px;">
                    <li><strong>Step 1 — Open Claims Queue:</strong> Go to <em>Claims Approval/Verify/View</em>. Your queue defaults to submitted intern claims in <strong>Pending for Approval</strong> status.</li>
                    <li><strong>Step 2 — Verify Details &amp; Attendance:</strong> Click <strong>View</strong> to check reimbursement receipts, overtime, and mileage figures, and click <strong>Attendance</strong> to verify daily attendance timestamps, MC proofs, and entitled days.</li>
                    <li><strong>Step 3 — Approve or Reject:</strong> Click <strong>Approve</strong> to mark the claim as <strong>Verified/Viewed</strong> for Finance Staff final approval, or click <strong>Reject</strong> with a reason (the intern will need to submit a new claim).</li>
                    <li><strong>Step 4 — Retract Actions (if needed):</strong> You can retract a <strong>Verified/Viewed</strong> claim back to <strong>Pending for Approval</strong> before Finance approves it, or retract a Manager-stage <strong>Rejected</strong> claim (if no replacement claim exists).</li>
                    <li><strong>Step 5 — Add &amp; Manage Interns:</strong> Open <em>Manage Interns &amp; Profiles</em> to add new interns (you are automatically assigned as their Approval Manager), edit intern details, or review their claim history.</li>
                </ol>
                <p><strong>Important Reminders:</strong></p>
                <ul style="padding-left: 18px;">
                    <li>Once Finance Staff approves a claim (<strong>Approved</strong>), the Approval Manager can no longer retract it.</li>
                    <li>The Approval Manager is responsible for verifying and confirming the accuracy of the intern's claimed amount and attendance.</li>
                </ul>`;
        }
    }

    document.addEventListener("DOMContentLoaded", async () => {
        const user = window.AppAuth.requireAuth();
        if (!user) return;

        window.AppAuth.renderHeaderUser();
        const refreshed = await window.AppAuth.refreshSessionProfile();
        const activeUser = refreshed || user;

        // Staff (Approval Manager / Finance Staff): hide intern-only claim menus & expose management tools
        if (window.AppAuth.isStaffRole(activeUser)) {
            document.querySelectorAll(".intern-only-menu").forEach((el) => el.remove());
            const list = document.getElementById("commonFunctionsList");
            const approvalLi = document.getElementById("approvalMenuItem");
            if (approvalLi) {
                approvalLi.innerHTML = `<a href="approval.html">Claims Approval/Verify/View</a>`;
            }
            if (list) {
                const manageLi = document.createElement("li");
                manageLi.innerHTML = `<a href="interns.html">Manage Interns &amp; Profiles</a>`;
                list.appendChild(manageLi);
            }
            applyRoleUserGuide(activeUser);
        }

        document.getElementById("linkUserGuide").addEventListener("click", (e) => {
            e.preventDefault();
            openModal("userGuideModal");
        });

        document.querySelectorAll("[data-close-modal]").forEach((btn) => {
            btn.addEventListener("click", () => closeModal(btn.getAttribute("data-close-modal")));
        });
    });
})();
