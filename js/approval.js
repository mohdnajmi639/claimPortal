/**
 * Claims Approval / Verify / View Page Logic
 * Two-stage approval flow:
 *  1. Approval Manager (role: manager/approver): Pending for Approval -> Verified/ Viewed -> Manager Approved
 *  2. Finance Staff (role: finance): Manager Approved -> Approved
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

                if (isManager && (c.status === "Pending for Approval" || c.status === "Verified/ Viewed")) {
                    if (c.status === "Pending for Approval") {
                        actionButtons += ` <button type="button" class="btn btn-primary btn-xs" data-verify-id="${c.id}">Verify</button>`;
                    }
                    actionButtons += ` <button type="button" class="btn btn-primary btn-xs" style="background:#0284c7;" data-mgr-approve-id="${c.id}">Manager Approve</button>`;
                    actionButtons += ` <button type="button" class="btn btn-danger btn-xs" data-reject-id="${c.id}">Reject</button>`;
                }

                if (isFinance) {
                    if (c.status === "Manager Approved") {
                        actionButtons += ` <button type="button" class="btn btn-primary btn-xs" style="background:#16a34a;" data-fin-approve-id="${c.id}">Finance Approve</button>`;
                        actionButtons += ` <button type="button" class="btn btn-danger btn-xs" data-reject-id="${c.id}">Reject</button>`;
                    } else if (c.status === "Pending for Approval" || c.status === "Verified/ Viewed") {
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

        tbody.querySelectorAll("[data-verify-id]").forEach((btn) => {
            btn.addEventListener("click", () => updateClaimStatus(btn.dataset.verifyId, "Verified/ Viewed"));
        });
        tbody.querySelectorAll("[data-mgr-approve-id]").forEach((btn) => {
            btn.addEventListener("click", () => updateClaimStatus(btn.dataset.mgrApproveId, "Manager Approved"));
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

    async function updateClaimStatus(claimId, newStatus, reason = null) {
        const updatePayload = {
            status: newStatus,
            updated_at: new Date().toISOString()
        };

        if (newStatus === "Verified/ Viewed") {
            updatePayload.verified_by = currentUser.full_name;
            updatePayload.verified_at = new Date().toISOString();
        } else if (newStatus === "Manager Approved") {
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
            statusFilter.value = "Manager Approved";
            document.getElementById("apWorkflowHint").innerHTML =
                "Finance Staff Queue: You can review all claims and give final <strong>Finance Approval</strong> on claims already marked <strong>Manager Approved</strong>.";
        } else {
            statusFilter.value = "Pending for Approval";
            document.getElementById("apWorkflowHint").innerHTML =
                "Approval Manager Queue: Verify/approve submitted intern claims (<strong>Manager Approved</strong>) so Finance Staff can perform final approval.";
        }

        const yearSel = document.getElementById("apYear");
        populateYearSelect(yearSel, new Date().getFullYear());

        yearSel.addEventListener("change", loadApprovalClaims);
        statusFilter.addEventListener("change", loadApprovalClaims);

        await loadApprovalClaims();
    });
})();
