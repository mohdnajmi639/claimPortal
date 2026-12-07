/**
 * Claims Approval / Verify / View Page Logic
 * Two-stage approval flow:
 *  1. Approval Manager (role: manager/approver): Pending for Approval -> Verified/ Viewed (can be retracted)
 *  2. Finance Staff (role: finance): Verified/ Viewed -> Approved
 */
(function () {
    const {
        escapeHtml,
        formatCurrency,
        formatDateMY,
        getMonthName,
        getStatusClass,
        showToast,
        populateYearSelect
    } = window.AppUtils;

    let sb = null;
    let currentUser = null;

    async function loadApprovalClaims() {
        const year = Number(document.getElementById("apYear").value);
        const statusFilter = document.getElementById("apStatusFilter").value;
        const tbody = document.getElementById("apClaimsBody");

        let query = sb
            .from("claims")
            .select("*, interns(full_name, staff_id, approval_manager)")
            .eq("claim_year", year)
            .neq("status", "New")
            .neq("status", "Pending for Submission")
            .neq("status", "Cancelled")
            .order("submission_date", { ascending: false });

        if (statusFilter !== "ALL") {
            query = query.eq("status", statusFilter);
        }

        const { data, error } = await query;
        if (error) {
            tbody.innerHTML = `<tr><td colspan="9" class="empty-row">Error: ${escapeHtml(error.message)}</td></tr>`;
            return;
        }

        if (!data || data.length === 0) {
            tbody.innerHTML = `<tr><td colspan="9" class="empty-row">- No matching claims found -</td></tr>`;
            return;
        }

        const isManager = window.AppAuth.isManagerRole(currentUser);
        const isFinance = window.AppAuth.isFinanceRole(currentUser);

        tbody.innerHTML = data
            .map((c, idx) => {
                const internLabel = c.interns
                    ? `${escapeHtml(c.interns.full_name)} (${escapeHtml(c.interns.staff_id)})`
                    : "-";

                const mgrInfo = c.approved_by ? `Mgr: ${escapeHtml(c.approved_by)}` : `Mgr: ${escapeHtml(c.interns?.approval_manager || "-")}`;
                const finInfo = c.finance_approved_by ? `<br>Fin: ${escapeHtml(c.finance_approved_by)}` : "";

                let actionButtons = `<a href="profile-details.html?id=${encodeURIComponent(c.id)}" class="btn btn-outline btn-xs">View</a>`;
                actionButtons += ` <button type="button" class="btn btn-outline btn-xs" data-ts-claim-id="${c.id}" data-ts-label="${escapeHtml(c.claim_number)} - ${escapeHtml(c.interns?.full_name || "")} (${getMonthName(c.claim_month)} ${c.claim_year})">Timesheet</button>`;

                if (isManager && c.status === "Pending for Approval") {
                    actionButtons += ` <button type="button" class="btn btn-primary btn-xs" style="background:#0284c7;" data-mgr-approve-id="${c.id}">Manager Approve</button>`;
                    actionButtons += ` <button type="button" class="btn btn-danger btn-xs" data-reject-id="${c.id}">Reject</button>`;
                } else if (isManager && c.status === "Verified/ Viewed") {
                    actionButtons += ` <button type="button" class="btn btn-secondary btn-xs" data-mgr-retract-id="${c.id}" data-claim-no="${escapeHtml(c.claim_number)}">Retract Approval</button>`;
                }

                if (isFinance) {
                    if (c.status === "Verified/ Viewed") {
                        actionButtons += ` <button type="button" class="btn btn-primary btn-xs" style="background:#16a34a;" data-fin-approve-id="${c.id}">Finance Approve</button>`;
                        actionButtons += ` <button type="button" class="btn btn-danger btn-xs" data-reject-id="${c.id}">Reject</button>`;
                    } else if (c.status === "Pending for Approval") {
                        actionButtons += ` <span style="font-size:11px;color:#6b7280;margin-left:4px;">Awaiting Manager</span>`;
                    }
                }

                return `
                    <tr>
                        <td>${idx + 1}.</td>
                        <td><a href="profile-details.html?id=${encodeURIComponent(c.id)}">${escapeHtml(c.claim_number)}</a></td>
                        <td>${internLabel}</td>
                        <td>${getMonthName(c.claim_month)} ${c.claim_year}</td>
                        <td>${formatDateMY(c.submission_date || c.date_applied)}</td>
                        <td class="text-right">${formatCurrency(c.total_amount)}</td>
                        <td style="font-size: 11px;">${mgrInfo}${finInfo}</td>
                        <td><span class="${getStatusClass(c.status)}">${escapeHtml(c.status)}</span></td>
                        <td style="white-space: nowrap;">${actionButtons}</td>
                    </tr>`;
            })
            .join("");

        tbody.querySelectorAll("[data-ts-claim-id]").forEach((btn) => {
            btn.addEventListener("click", () => openTimesheetModal(btn.dataset.tsClaimId, btn.dataset.tsLabel));
        });
        tbody.querySelectorAll("[data-mgr-approve-id]").forEach((btn) => {
            btn.addEventListener("click", () => updateClaimStatus(btn.dataset.mgrApproveId, "Verified/ Viewed"));
        });
        tbody.querySelectorAll("[data-mgr-retract-id]").forEach((btn) => {
            btn.addEventListener("click", () => retractManagerApproval(btn.dataset.mgrRetractId, btn.dataset.claimNo));
        });
        tbody.querySelectorAll("[data-fin-approve-id]").forEach((btn) => {
            btn.addEventListener("click", () => updateClaimStatus(btn.dataset.finApproveId, "Approved"));
        });
        tbody.querySelectorAll("[data-reject-id]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const reason = prompt("Enter reason for rejecting this claim:");
                if (reason === null) return;
                updateClaimStatus(btn.dataset.rejectId, "Rejected", reason.trim() || "Rejected by staff");
            });
        });
    }

    async function openTimesheetModal(claimId, label) {
        const modal = document.getElementById("approvalTimesheetModal");
        const titleEl = document.getElementById("apTimesheetModalTitle");
        const sumEl = document.getElementById("apTimesheetSummary");
        const bodyEl = document.getElementById("apTimesheetModalBody");

        titleEl.textContent = `Intern Timesheet (${label})`;
        sumEl.textContent = "Loading timesheet...";
        bodyEl.innerHTML = "";
        modal.classList.add("open");

        const { data, error } = await sb
            .from("claim_daily")
            .select("entitled_days, total_month_days, amount, timesheet_entries")
            .eq("claim_id", claimId)
            .order("created_at");

        if (error) {
            sumEl.textContent = `Error loading timesheet: ${error.message}`;
            return;
        }

        const dailyRow = data && data[0];
        const entries = dailyRow && Array.isArray(dailyRow.timesheet_entries) ? dailyRow.timesheet_entries : [];
        const hasAny = entries.some((e) => e && (e.status || e.description));

        if (!dailyRow || !hasAny) {
            sumEl.textContent = dailyRow
                ? `Daily Claim Entitled Days: ${dailyRow.entitled_days} / ${dailyRow.total_month_days} (RM ${formatCurrency(dailyRow.amount)})`
                : "No Daily Claim / Timesheet submitted for this claim.";
            bodyEl.innerHTML = `<tr><td colspan="4" class="empty-row">- No timesheet entries recorded -</td></tr>`;
            return;
        }

        const entitledSet = new Set(["Work Day", "Off Day (Saturday)", "Rest Day (Sunday)", "Public Holiday"]);
        let entitledCount = 0;
        let leaveCount = 0;
        entries.forEach((e) => {
            if (!e.status) return;
            if (entitledSet.has(e.status)) entitledCount += 1;
            else leaveCount += 1;
        });

        sumEl.innerHTML = `
            <strong>Claimed Days:</strong> ${dailyRow.entitled_days} / ${dailyRow.total_month_days} (RM ${formatCurrency(dailyRow.amount)})
            &nbsp;|&nbsp; <strong>Timesheet Entitled:</strong> ${entitledCount}
            &nbsp;|&nbsp; <strong>Leave:</strong> ${leaveCount}
        `;

        bodyEl.innerHTML = entries
            .map((e) => `
                <tr>
                    <td>${escapeHtml(e.displayDate || formatDateMY(e.isoDate))}</td>
                    <td>${escapeHtml(e.dayName || "-")}</td>
                    <td>${escapeHtml(e.status || "-")}</td>
                    <td>${escapeHtml(e.description || "-")}</td>
                </tr>`)
            .join("");
    }

    async function retractManagerApproval(claimId, claimNo) {
        if (!confirm(`Retract Manager Approval for claim ${claimNo} and return it to "Pending for Approval"?`)) {
            return;
        }
        const { data, error } = await sb
            .from("claims")
            .update({
                status: "Pending for Approval",
                approved_by: null,
                approved_at: null,
                updated_at: new Date().toISOString()
            })
            .eq("id", claimId)
            .eq("status", "Verified/ Viewed")
            .select("id");

        if (error) {
            showToast(error.message, "error");
            return;
        }
        if (!data || data.length === 0) {
            showToast("Cannot retract: claim is no longer in 'Verified/ Viewed' status (it may already be finalized by Finance).", "warning");
            await loadApprovalClaims();
            return;
        }
        showToast(`Manager approval retracted for claim ${claimNo}.`, "info");
        await loadApprovalClaims();
    }

    async function updateClaimStatus(claimId, newStatus, reason = null) {
        const updatePayload = {
            status: newStatus,
            updated_at: new Date().toISOString()
        };

        if (newStatus === "Verified/ Viewed") {
            updatePayload.verified_by = currentUser.full_name;
            updatePayload.verified_at = new Date().toISOString();
            updatePayload.approved_by = currentUser.full_name;
            updatePayload.approved_at = new Date().toISOString();
        } else if (newStatus === "Approved") {
            updatePayload.finance_approved_by = currentUser.full_name;
            updatePayload.finance_approved_at = new Date().toISOString();
        } else if (newStatus === "Rejected") {
            updatePayload.rejection_reason = reason;
        }

        const { error } = await sb.from("claims").update(updatePayload).eq("id", claimId);
        if (error) {
            showToast(error.message, "error");
            return;
        }
        showToast(`Claim updated to "${newStatus}".`, "success");
        await loadApprovalClaims();
    }

    document.addEventListener("DOMContentLoaded", async () => {
        currentUser = window.AppAuth.requireStaff();
        if (!currentUser) return;

        window.AppAuth.renderHeaderUser();
        sb = await window.AppSupabase.getClient();
        if (!sb) {
            window.location.href = "index.html";
            return;
        }

        document.getElementById("apName").textContent = currentUser.full_name;
        document.getElementById("apRole").textContent = window.AppAuth.getRoleLabel(currentUser.role);
        document.getElementById("apCompany").textContent = currentUser.company || "CTCMY";

        const statusFilter = document.getElementById("apStatusFilter");
        if (currentUser.role === "finance") {
            statusFilter.value = "Verified/ Viewed";
            document.getElementById("apWorkflowHint").innerHTML =
                "Finance Staff Queue: You can review all claims and give final <strong>Finance Approval</strong> on claims already marked <strong>Verified/ Viewed</strong> by the Approval Manager.";
        } else {
            statusFilter.value = "Pending for Approval";
            document.getElementById("apWorkflowHint").innerHTML =
                "Approval Manager Queue: Verify/approve submitted intern claims (<strong>Verified/ Viewed</strong>) so Finance Staff can perform final approval. You can also retract <strong>Verified/ Viewed</strong> claims before Finance approval.";
        }

        const yearSel = document.getElementById("apYear");
        populateYearSelect(yearSel, new Date().getFullYear());

        yearSel.addEventListener("change", loadApprovalClaims);
        statusFilter.addEventListener("change", loadApprovalClaims);

        document.querySelectorAll("[data-close-modal]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const el = document.getElementById(btn.getAttribute("data-close-modal"));
                if (el) el.classList.remove("open");
            });
        });

        await loadApprovalClaims();
    });
})();
