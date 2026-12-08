/**
 * Main Index Page Logic
 */
(function () {
    const {
        escapeHtml,
        getDaysInMonth,
        populateMonthSelect,
        populateYearSelect
    } = window.AppUtils;

    function openModal(id) {
        const el = document.getElementById(id);
        if (el) el.classList.add("open");
    }

    function closeModal(id) {
        const el = document.getElementById(id);
        if (el) el.classList.remove("open");
    }

    function generateTimesheetRows() {
        const month = Number(document.getElementById("tsMonth").value);
        const year = Number(document.getElementById("tsYear").value);
        const days = getDaysInMonth(month, year);
        const tbody = document.getElementById("timesheetBody");
        const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

        let html = "";
        for (let d = 1; d <= days; d++) {
            const dt = new Date(year, month - 1, d);
            const dayName = dayNames[dt.getDay()];
            const isWeekend = dt.getDay() === 0 || dt.getDay() === 6;
            const dateStr = `${String(d).padStart(2, "0")}/${String(month).padStart(2, "0")}/${year}`;
            const placeholder = dt.getDay() === 6 ? "Off Day (Saturday)" : dt.getDay() === 0 ? "Rest Day (Sunday)" : "Enter daily tasks completed...";
            html += `
                <tr>
                    <td>${dateStr}</td>
                    <td>${dayName}</td>
                    <td>
                        <select class="ts-status">
                            <option value="" selected>[Select Status]</option>
                            <option value="Work Day">Work Day</option>
                            <option value="Off Day (Saturday)">Off Day (Saturday)</option>
                            <option value="Rest Day (Sunday)">Rest Day (Sunday)</option>
                            <option value="Public Holiday">Public Holiday</option>
                            <option value="Take Leave">Take Leave</option>
                            <option value="Medical Leave">Medical Leave</option>
                        </select>
                    </td>
                    <td>
                        <input type="text" class="ts-desc" style="width: 100%;" placeholder="${placeholder}">
                    </td>
                </tr>
            `;
        }
        tbody.innerHTML = html;
    }

    function exportTimesheetCsv(user) {
        const rows = document.querySelectorAll("#timesheetBody tr");
        const lines = [
            `"Intern Name","${user.full_name.replace(/"/g, '""')}"`,
            `"Staff ID","${user.staff_id}"`,
            `"Approval Manager","${user.approval_manager || ""}"`,
            "",
            `"Date","Day","Status","Daily Job Description"`
        ];

        rows.forEach((tr) => {
            const date = tr.children[0].textContent.trim();
            const day = tr.children[1].textContent.trim();
            const status = tr.querySelector(".ts-status").value;
            const desc = tr.querySelector(".ts-desc").value.replace(/"/g, '""');
            lines.push(`"${date}","${day}","${status}","${desc}"`);
        });

        const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `intern-timesheet-${user.staff_id}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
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
                    <li><strong>Step 2 — Review Documents &amp; Timesheet:</strong> Click <strong>View</strong> to inspect itemized amounts and attached receipts, or <strong>Timesheet</strong> to review the intern's daily attendance record.</li>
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
                    <li><strong>Step 2 — Verify Details &amp; Timesheet:</strong> Click <strong>View</strong> to check reimbursement receipts, overtime, and mileage figures, and click <strong>Timesheet</strong> to verify daily job descriptions and entitled days.</li>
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

        const linkTimesheet = document.getElementById("linkTimesheet");
        if (linkTimesheet) {
            linkTimesheet.addEventListener("click", (e) => {
                e.preventDefault();
                const now = new Date();
                populateMonthSelect(document.getElementById("tsMonth"), now.getMonth() + 1);
                populateYearSelect(document.getElementById("tsYear"), now.getFullYear());
                generateTimesheetRows();
                openModal("timesheetModal");
            });
        }

        document.getElementById("tsMonth").addEventListener("change", generateTimesheetRows);
        document.getElementById("tsYear").addEventListener("change", generateTimesheetRows);
        document.getElementById("btnGenerateTimesheet").addEventListener("click", generateTimesheetRows);
        document.getElementById("btnExportTimesheetCsv").addEventListener("click", () => exportTimesheetCsv(activeUser));

        document.querySelectorAll("[data-close-modal]").forEach((btn) => {
            btn.addEventListener("click", () => closeModal(btn.getAttribute("data-close-modal")));
        });
    });
})();
