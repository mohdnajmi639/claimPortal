/**
 * Claims Approval / Verify / View Page Logic (Superior / Approval Manager)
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
            .select("*, interns(full_name, staff_id, immediate_superior, approval_manager)")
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
            tbody.innerHTML = `<tr><td colspan="8" class="empty-row">Error: ${escapeHtml(error.message)}</td></tr>`;
            return;
        }

        if (!data || data.length === 0) {
            tbody.innerHTML = `<tr><td colspan="8" class="empty-row">- No matching claims found -</td></tr>`;
            return;
        }

        tbody.innerHTML = data
            .map((c, idx) => {
                const internLabel = c.interns
                    ? `${escapeHtml(c.interns.full_name)} (${escapeHtml(c.interns.staff_id)})`
                    : "-";
                const canVerify = c.status === "Pending for Approval";
                const canApprove = c.status === "Pending for Approval" || c.status === "Verified/ Viewed";

                return `
                    <tr>
                        <td>${idx + 1}.</td>
                        <td><a href="profile-details.html?id=${encodeURIComponent(c.id)}">${escapeHtml(c.claim_number)}</a></td>
                        <td>${internLabel}</td>
                        <td>${getMonthName(c.claim_month)} ${c.claim_year}</td>
                        <td>${formatDateMY(c.submission_date || c.date_applied)}</td>
                        <td class="text-right">${formatCurrency(c.total_amount)}</td>
                        <td><span class="${getStatusClass(c.status)}">${escapeHtml(c.status)}</span></td>
                        <td style="white-space: nowrap;">
                            <a href="profile-details.html?id=${encodeURIComponent(c.id)}" class="btn btn-outline btn-xs">View</a>
                            ${canVerify ? `<button type="button" class="btn btn-primary btn-xs" data-verify-id="${c.id}">Verify</button>` : ""}
                            ${canApprove ? `<button type="button" class="btn btn-primary btn-xs" style="background:#16a34a;" data-approve-id="${c.id}">Approve</button>` : ""}
                            ${canApprove ? `<button type="button" class="btn btn-danger btn-xs" data-reject-id="${c.id}">Reject</button>` : ""}
                        </td>
                    </tr>`;
            })
            .join("");

        tbody.querySelectorAll("[data-verify-id]").forEach((btn) => {
            btn.addEventListener("click", () => updateClaimStatus(btn.dataset.verifyId, "Verified/ Viewed"));
        });
        tbody.querySelectorAll("[data-approve-id]").forEach((btn) => {
            btn.addEventListener("click", () => updateClaimStatus(btn.dataset.approveId, "Approved"));
        });
        tbody.querySelectorAll("[data-reject-id]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const reason = prompt("Enter reason for rejecting this claim:");
                if (reason === null) return;
                updateClaimStatus(btn.dataset.rejectId, "Rejected", reason.trim() || "Rejected by approver");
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
        } else if (newStatus === "Approved") {
            updatePayload.approved_by = currentUser.full_name;
            updatePayload.approved_at = new Date().toISOString();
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
        currentUser = window.AppAuth.requireAuth();
        if (!currentUser) return;

        if (currentUser.role !== "approver" && currentUser.role !== "admin") {
            showToast("Access restricted to Immediate Superior / Approval Manager.", "error");
            window.location.href = "main.html";
            return;
        }

        window.AppAuth.renderHeaderUser();
        sb = await window.AppSupabase.getClient();
        if (!sb) {
            window.location.href = "index.html";
            return;
        }

        document.getElementById("apName").textContent = currentUser.full_name;
        document.getElementById("apRole").textContent = currentUser.role === "admin" ? "Approval Manager" : "Immediate Superior";
        document.getElementById("apCompany").textContent = currentUser.company || "CTCMY";

        const yearSel = document.getElementById("apYear");
        populateYearSelect(yearSel, new Date().getFullYear());

        yearSel.addEventListener("change", loadApprovalClaims);
        document.getElementById("apStatusFilter").addEventListener("change", loadApprovalClaims);

        await loadApprovalClaims();
    });
})();
