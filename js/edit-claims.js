/**
 * Claims Amendment / Cancellation Page Logic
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

    async function loadActiveClaims(year) {
        const tbody = document.getElementById("edClaimsBody");
        const { data, error } = await sb
            .from("claims")
            .select("*")
            .eq("intern_id", currentUser.id)
            .eq("claim_year", Number(year))
            .not("status", "in", '("Rejected","Cancelled")')
            .order("claim_month", { ascending: true });

        if (error) {
            tbody.innerHTML = `<tr><td colspan="6" class="empty-row">Error loading claims: ${escapeHtml(error.message)}</td></tr>`;
            return;
        }

        if (!data || data.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" class="empty-row">- No record found -</td></tr>`;
            return;
        }

        tbody.innerHTML = data
            .map((c, idx) => {
                const canEdit = c.status === "New" || c.status === "Pending for Submission";
                const actionHtml = canEdit
                    ? `
                        <a href="apply-claims.html?claimId=${encodeURIComponent(c.id)}" title="Edit Claim" style="margin-left: 6px;">&#9998;</a>
                        <button type="button" class="icon-btn" title="Cancel Claim" data-cancel-id="${c.id}" data-claim-no="${escapeHtml(c.claim_number)}" style="margin-left: 4px; color: #dc2626;">&#128465;</button>
                    `
                    : "";

                const idDisplay = canEdit
                    ? `${escapeHtml(c.claim_number)}${actionHtml}`
                    : `<a href="profile-details.html?id=${encodeURIComponent(c.id)}">${escapeHtml(c.claim_number)}</a>`;

                return `
                    <tr>
                        <td>${idx + 1}.</td>
                        <td>${idDisplay}</td>
                        <td>${getMonthName(c.claim_month)}</td>
                        <td>${formatCurrency(c.total_amount)}</td>
                        <td>${formatDateMY(c.date_applied)}</td>
                        <td><span class="${getStatusClass(c.status)}">${escapeHtml(c.status)}</span></td>
                    </tr>`;
            })
            .join("");

        tbody.querySelectorAll("[data-cancel-id]").forEach((btn) => {
            btn.addEventListener("click", async () => {
                const claimId = btn.dataset.cancelId;
                const claimNo = btn.dataset.claimNo;
                if (!confirm(`Cancel claim ${claimNo}? This will mark the draft claim as Cancelled.`)) return;

                const { error: updErr } = await sb
                    .from("claims")
                    .update({ status: "Cancelled", updated_at: new Date().toISOString() })
                    .eq("id", claimId)
                    .eq("intern_id", currentUser.id);

                if (updErr) {
                    showToast(updErr.message, "error");
                    return;
                }
                showToast(`Claim ${claimNo} cancelled.`, "info");
                await loadActiveClaims(document.getElementById("edYear").value);
            });
        });
    }

    async function loadRejectedClaims(year) {
        const tbody = document.getElementById("edRejectedBody");
        const { data, error } = await sb
            .from("claims")
            .select("*")
            .eq("intern_id", currentUser.id)
            .eq("claim_year", Number(year))
            .in("status", ["Rejected", "Cancelled"])
            .order("claim_month", { ascending: true });

        if (error) {
            tbody.innerHTML = `<tr><td colspan="6" class="empty-row">Error loading rejected claims.</td></tr>`;
            return;
        }

        if (!data || data.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" class="empty-row">- No record found -</td></tr>`;
            return;
        }

        tbody.innerHTML = data
            .map(
                (c, idx) => `
            <tr>
                <td>${idx + 1}.</td>
                <td><a href="profile-details.html?id=${encodeURIComponent(c.id)}">${escapeHtml(c.claim_number)}</a></td>
                <td>${getMonthName(c.claim_month)}</td>
                <td>${formatCurrency(c.total_amount)}</td>
                <td>${formatDateMY(c.date_applied)}</td>
                <td>
                    <span class="${getStatusClass(c.status)}">${escapeHtml(c.status)}</span>
                    ${c.rejection_reason ? `<div style="font-size: 11px; color: #6b7280;">Reason: ${escapeHtml(c.rejection_reason)}</div>` : ""}
                </td>
            </tr>`
            )
            .join("");
    }

    document.addEventListener("DOMContentLoaded", async () => {
        currentUser = window.AppAuth.requireAuth();
        if (!currentUser) return;
        window.AppAuth.renderHeaderUser();

        sb = await window.AppSupabase.getClient();
        if (!sb) {
            window.location.href = "index.html";
            return;
        }

        document.getElementById("edName").textContent = currentUser.full_name;
        document.getElementById("edCompany").textContent = currentUser.company || "CTCMY";
        document.getElementById("edGdd").textContent = currentUser.gdd || "-";
        document.getElementById("edSuperior").textContent = currentUser.immediate_superior || "-";
        document.getElementById("edManager").textContent = currentUser.approval_manager || "-";

        const currentYear = new Date().getFullYear();
        const edYear = document.getElementById("edYear");
        const edRejectedYear = document.getElementById("edRejectedYear");
        populateYearSelect(edYear, currentYear);
        populateYearSelect(edRejectedYear, currentYear);

        edYear.addEventListener("change", () => loadActiveClaims(edYear.value));
        edRejectedYear.addEventListener("change", () => loadRejectedClaims(edRejectedYear.value));

        await Promise.all([loadActiveClaims(edYear.value), loadRejectedClaims(edRejectedYear.value)]);
    });
})();
