/**
 * My Claims Profile Page Logic
 */
(function () {
    const {
        escapeHtml,
        formatCurrency,
        getMonthName,
        getStatusClass,
        populateYearSelect
    } = window.AppUtils;

    let sb = null;
    let currentUser = null;

    async function loadProfileClaims(year) {
        const tbody = document.getElementById("prClaimsBody");
        const { data, error } = await sb
            .from("claims")
            .select("*")
            .eq("intern_id", currentUser.id)
            .eq("claim_year", Number(year))
            .neq("status", "Cancelled")
            .order("claim_month", { ascending: true });

        if (error) {
            tbody.innerHTML = `<tr><td colspan="5" class="empty-row">Failed to load profile claims.</td></tr>`;
            return;
        }

        if (!data || data.length === 0) {
            tbody.innerHTML = `<tr><td colspan="5" class="empty-row">- No claims found for ${escapeHtml(year)} -</td></tr>`;
            document.getElementById("prApprovedTotal").textContent = "RM 0.00";
            return;
        }

        let approvedSum = 0;
        tbody.innerHTML = data
            .map((c, idx) => {
                if (c.status === "Approved") {
                    approvedSum += Number(c.total_amount || 0);
                }
                return `
                    <tr>
                        <td>${idx + 1}</td>
                        <td><a href="profile-details.html?id=${encodeURIComponent(c.id)}">${escapeHtml(c.claim_number)}</a></td>
                        <td>${getMonthName(c.claim_month)}</td>
                        <td>${formatCurrency(c.total_amount)}</td>
                        <td><span class="${getStatusClass(c.status)}">${escapeHtml(c.status)}</span></td>
                    </tr>`;
            })
            .join("");

        document.getElementById("prApprovedTotal").textContent = `RM ${formatCurrency(approvedSum)}`;
    }

    document.addEventListener("DOMContentLoaded", async () => {
        currentUser = window.AppAuth.requireIntern();
        if (!currentUser) return;
        window.AppAuth.renderHeaderUser();

        sb = await window.AppSupabase.getClient();
        if (!sb) {
            window.location.href = "index.html";
            return;
        }

        document.getElementById("prName").textContent = currentUser.full_name;
        document.getElementById("prCompany").textContent = "";
        const prDeptEl = document.getElementById("prDepartment");
        if (prDeptEl) prDeptEl.textContent = currentUser.department_name || "-";
        document.getElementById("prManager").textContent = currentUser.approval_manager || "-";

        const yearSel = document.getElementById("prYear");
        populateYearSelect(yearSel, new Date().getFullYear());
        yearSel.addEventListener("change", () => loadProfileClaims(yearSel.value));

        await loadProfileClaims(yearSel.value);
    });
})();
