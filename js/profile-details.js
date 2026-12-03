/**
 * My Claims Profile Details & Printable Claim Form Logic
 */
(function () {
    const {
        escapeHtml,
        formatCurrency,
        formatDateMY,
        getMonthName,
        getStatusClass,
        showToast
    } = window.AppUtils;

    function renderDocIconOrLink(url, name) {
        if (url) {
            return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener" title="${escapeHtml(name || "Supporting Document")}">&#128196;</a>`;
        }
        if (name) {
            return `<span title="${escapeHtml(name)}">&#128196;</span>`;
        }
        return "-";
    }

    function renderReimbursementSection(items) {
        const container = document.getElementById("dtReimbContainer");
        if (!items || items.length === 0) {
            container.innerHTML = `<div class="empty-row">- no details -</div>`;
            return;
        }

        const subAmt = items.reduce((s, r) => s + Number(r.amount || 0), 0);
        const subGst = items.reduce((s, r) => s + Number(r.gst_amount || 0), 0);
        const subTot = items.reduce((s, r) => s + Number(r.total_amount || 0), 0);

        container.innerHTML = `
            <div class="table-scroll">
                <table class="data-table detail-table">
                    <thead>
                        <tr>
                            <th>#</th>
                            <th>Date</th>
                            <th>Reimbursement Type</th>
                            <th>Inter-Dept Charge Code</th>
                            <th>Project Code</th>
                            <th>Description</th>
                            <th>Cust &amp; Company Name</th>
                            <th>Supplier GST ID</th>
                            <th>Sup. Doc.</th>
                            <th>Tax Invoice in CTC Name</th>
                            <th class="text-right">Amount (RM)</th>
                            <th class="text-right">GST @ 6% (RM)</th>
                            <th class="text-right">Total inc. GST (RM)</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${items.map((r, i) => `
                            <tr>
                                <td>${i + 1}.</td>
                                <td>${formatDateMY(r.claim_date)}</td>
                                <td>${escapeHtml(r.reimbursement_type)}</td>
                                <td>${escapeHtml(r.inter_dept_charge_code || "-")}</td>
                                <td>${escapeHtml(r.project_code || "-")}</td>
                                <td>${escapeHtml(r.description)}</td>
                                <td>${escapeHtml(r.cust_company_name || "")}</td>
                                <td>${escapeHtml(r.supplier_gst_id || "")}</td>
                                <td class="text-center">${renderDocIconOrLink(r.supp_doc_url, r.supp_doc_name)}</td>
                                <td>${escapeHtml(r.tax_invoice_ctc_name || "")}</td>
                                <td class="text-right">${formatCurrency(r.amount)}</td>
                                <td class="text-right">${formatCurrency(r.gst_amount)}</td>
                                <td class="text-right">${formatCurrency(r.total_amount)}</td>
                            </tr>`).join("")}
                    </tbody>
                    <tfoot>
                        <tr class="subtotal-row">
                            <td colspan="10">Sub Total :</td>
                            <td class="text-right">${formatCurrency(subAmt)}</td>
                            <td class="text-right">${formatCurrency(subGst)}</td>
                            <td class="text-right">${formatCurrency(subTot)}</td>
                        </tr>
                    </tfoot>
                </table>
            </div>`;
    }

    function renderDailySection(items) {
        const container = document.getElementById("dtDailyContainer");
        if (!items || items.length === 0) {
            container.innerHTML = `<div class="empty-row">- no details -</div>`;
            return;
        }
        const subTot = items.reduce((s, r) => s + Number(r.amount || 0), 0);

        container.innerHTML = `
            <div class="table-scroll">
                <table class="data-table detail-table">
                    <thead>
                        <tr>
                            <th>#</th>
                            <th>Date</th>
                            <th>Description</th>
                            <th>Request By</th>
                            <th>Inter-Dept Charge Code</th>
                            <th>Project Code</th>
                            <th>Time From</th>
                            <th>Time To</th>
                            <th>Day Type</th>
                            <th class="text-right">No of Hrs</th>
                            <th class="text-right">Hourly Wage (RM)</th>
                            <th class="text-right">Overtime Allowance RM/Hrs</th>
                            <th class="text-right">Amount (RM)</th>
                            <th>Sup Doc</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${items.map((r, i) => `
                            <tr>
                                <td>${i + 1}</td>
                                <td>${formatDateMY(r.claim_date)}</td>
                                <td>${escapeHtml(r.description)}</td>
                                <td>${escapeHtml(r.request_by || "-")}</td>
                                <td>${escapeHtml(r.inter_dept_charge_code || "-")}</td>
                                <td>${escapeHtml(r.project_code || "-")}</td>
                                <td>${escapeHtml(r.time_from)}</td>
                                <td>${escapeHtml(r.time_to)}</td>
                                <td>${escapeHtml(r.day_type)}</td>
                                <td class="text-right">${Number(r.no_of_hrs || 0).toFixed(2)}</td>
                                <td class="text-right">${formatCurrency(r.hourly_wage)}</td>
                                <td class="text-right">${formatCurrency(r.ot_allowance_per_hr)}</td>
                                <td class="text-right">${formatCurrency(r.amount)}</td>
                                <td class="text-center">${renderDocIconOrLink(r.supp_doc_url, r.supp_doc_name)}</td>
                            </tr>`).join("")}
                    </tbody>
                    <tfoot>
                        <tr class="subtotal-row">
                            <td colspan="9">Sub Total :</td>
                            <td class="text-right">0.00</td>
                            <td colspan="2"></td>
                            <td class="text-right">${formatCurrency(subTot)}</td>
                            <td></td>
                        </tr>
                    </tfoot>
                </table>
            </div>`;
    }

    function renderOvertimeSection(items) {
        const container = document.getElementById("dtOtContainer");
        if (!items || items.length === 0) {
            container.innerHTML = `<div class="empty-row">- no details -</div>`;
            return;
        }
        const subHrs = items.reduce((s, r) => s + Number(r.no_of_hrs || 0), 0);
        const subTot = items.reduce((s, r) => s + Number(r.amount || 0), 0);

        container.innerHTML = `
            <div class="table-scroll">
                <table class="data-table detail-table">
                    <thead>
                        <tr>
                            <th>#</th>
                            <th>Date</th>
                            <th>Description</th>
                            <th>Request By</th>
                            <th>Inter-Dept Charge Code</th>
                            <th>Project Code</th>
                            <th>Time From</th>
                            <th>Time To</th>
                            <th>Day Type</th>
                            <th class="text-right">No of Hrs</th>
                            <th class="text-right">Hourly Wage (RM)</th>
                            <th class="text-right">Overtime Allowance RM/Hrs</th>
                            <th class="text-right">Amount (RM)</th>
                            <th>Sup Doc</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${items.map((r, i) => `
                            <tr>
                                <td>${i + 1}</td>
                                <td>${formatDateMY(r.claim_date)}</td>
                                <td>${escapeHtml(r.description)}</td>
                                <td>${escapeHtml(r.request_by || "-")}</td>
                                <td>${escapeHtml(r.inter_dept_charge_code || "-")}</td>
                                <td>${escapeHtml(r.project_code || "-")}</td>
                                <td>${escapeHtml(r.time_from)}</td>
                                <td>${escapeHtml(r.time_to)}</td>
                                <td>${escapeHtml(r.day_type)}</td>
                                <td class="text-right">${Number(r.no_of_hrs || 0).toFixed(2)}</td>
                                <td class="text-right">${formatCurrency(r.hourly_wage)}</td>
                                <td class="text-right">${formatCurrency(r.ot_allowance_per_hr)}</td>
                                <td class="text-right">${formatCurrency(r.amount)}</td>
                                <td class="text-center">${renderDocIconOrLink(r.supp_doc_url, r.supp_doc_name)}</td>
                            </tr>`).join("")}
                    </tbody>
                    <tfoot>
                        <tr class="subtotal-row">
                            <td colspan="9">Sub Total :</td>
                            <td class="text-right">${subHrs.toFixed(2)}</td>
                            <td colspan="2"></td>
                            <td class="text-right">${formatCurrency(subTot)}</td>
                            <td></td>
                        </tr>
                    </tfoot>
                </table>
            </div>`;
    }

    function renderMileageSection(items) {
        const container = document.getElementById("dtMileageContainer");
        if (!items || items.length === 0) {
            container.innerHTML = `<div class="empty-row">- no details -</div>`;
            return;
        }
        const subTot = items.reduce((s, r) => s + Number(r.total_amount || 0), 0);

        container.innerHTML = `
            <div class="table-scroll">
                <table class="data-table detail-table">
                    <thead>
                        <tr>
                            <th>#</th>
                            <th>Date</th>
                            <th>Vehicle Type</th>
                            <th>Charge Code</th>
                            <th>Project Code</th>
                            <th>From</th>
                            <th>To</th>
                            <th>Purpose</th>
                            <th class="text-right">Mileage (km)</th>
                            <th class="text-right">Parking (RM)</th>
                            <th class="text-right">Toll (RM)</th>
                            <th class="text-right">Public Trans. (RM)</th>
                            <th class="text-right">Total (RM)</th>
                            <th>Sup Doc</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${items.map((r, i) => `
                            <tr>
                                <td>${i + 1}</td>
                                <td>${formatDateMY(r.claim_date)}</td>
                                <td>${escapeHtml(r.vehicle_type)}</td>
                                <td>${escapeHtml(r.inter_dept_charge_code || "-")}</td>
                                <td>${escapeHtml(r.project_code || "-")}</td>
                                <td>${escapeHtml(r.route_from)}</td>
                                <td>${escapeHtml(r.route_to)}</td>
                                <td>${escapeHtml(r.purpose)}</td>
                                <td class="text-right">${Number(r.mileage_km).toFixed(1)}</td>
                                <td class="text-right">${formatCurrency(r.parking_amount)}</td>
                                <td class="text-right">${formatCurrency(r.toll_amount)}</td>
                                <td class="text-right">${formatCurrency(r.public_transport_amount)}</td>
                                <td class="text-right">${formatCurrency(r.total_amount)}</td>
                                <td class="text-center">${renderDocIconOrLink(r.supp_doc_url, r.supp_doc_name)}</td>
                            </tr>`).join("")}
                    </tbody>
                    <tfoot>
                        <tr class="subtotal-row">
                            <td colspan="12">Sub Total :</td>
                            <td class="text-right">${formatCurrency(subTot)}</td>
                            <td></td>
                        </tr>
                    </tfoot>
                </table>
            </div>`;
    }

    function renderTravelingSection(items) {
        const container = document.getElementById("dtTravelContainer");
        if (!items || items.length === 0) {
            container.innerHTML = `<div class="empty-row">- no details -</div>`;
            return;
        }
        const subTot = items.reduce((s, r) => s + Number(r.total_amount || 0), 0);

        container.innerHTML = `
            <div class="table-scroll">
                <table class="data-table detail-table">
                    <thead>
                        <tr>
                            <th>#</th>
                            <th>Date</th>
                            <th>Destination</th>
                            <th>Charge Code</th>
                            <th>Project Code</th>
                            <th>Purpose</th>
                            <th class="text-right">Transport</th>
                            <th class="text-right">Accomm.</th>
                            <th class="text-right">Meal</th>
                            <th class="text-right">Other</th>
                            <th class="text-right">Total (RM)</th>
                            <th>Sup Doc</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${items.map((r, i) => `
                            <tr>
                                <td>${i + 1}</td>
                                <td>${formatDateMY(r.claim_date)}</td>
                                <td>${escapeHtml(r.destination)}</td>
                                <td>${escapeHtml(r.inter_dept_charge_code || "-")}</td>
                                <td>${escapeHtml(r.project_code || "-")}</td>
                                <td>${escapeHtml(r.purpose)}</td>
                                <td class="text-right">${formatCurrency(r.transport_amount)}</td>
                                <td class="text-right">${formatCurrency(r.accommodation_amount)}</td>
                                <td class="text-right">${formatCurrency(r.meal_amount)}</td>
                                <td class="text-right">${formatCurrency(r.other_amount)}</td>
                                <td class="text-right">${formatCurrency(r.total_amount)}</td>
                                <td class="text-center">${renderDocIconOrLink(r.supp_doc_url, r.supp_doc_name)}</td>
                            </tr>`).join("")}
                    </tbody>
                    <tfoot>
                        <tr class="subtotal-row">
                            <td colspan="10">Sub Total :</td>
                            <td class="text-right">${formatCurrency(subTot)}</td>
                            <td></td>
                        </tr>
                    </tfoot>
                </table>
            </div>`;
    }

    function renderStandbySection(items) {
        const container = document.getElementById("dtStandbyContainer");
        if (!items || items.length === 0) {
            container.innerHTML = `<div class="empty-row">- no details -</div>`;
            return;
        }
        const subTot = items.reduce((s, r) => s + Number(r.amount || 0), 0);

        container.innerHTML = `
            <div class="table-scroll">
                <table class="data-table detail-table">
                    <thead>
                        <tr>
                            <th>#</th>
                            <th>Date</th>
                            <th>Charge Code</th>
                            <th>Project Code</th>
                            <th>Description</th>
                            <th>Time From</th>
                            <th>Time To</th>
                            <th>Day Type</th>
                            <th class="text-right">No of Hrs</th>
                            <th class="text-right">Amount (RM)</th>
                            <th>Sup Doc</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${items.map((r, i) => `
                            <tr>
                                <td>${i + 1}</td>
                                <td>${formatDateMY(r.claim_date)}</td>
                                <td>${escapeHtml(r.inter_dept_charge_code || "-")}</td>
                                <td>${escapeHtml(r.project_code || "-")}</td>
                                <td>${escapeHtml(r.description)}</td>
                                <td>${escapeHtml(r.time_from)}</td>
                                <td>${escapeHtml(r.time_to)}</td>
                                <td>${escapeHtml(r.day_type)}</td>
                                <td class="text-right">${Number(r.no_of_hrs || 0).toFixed(2)}</td>
                                <td class="text-right">${formatCurrency(r.amount)}</td>
                                <td class="text-center">${renderDocIconOrLink(r.supp_doc_url, r.supp_doc_name)}</td>
                            </tr>`).join("")}
                    </tbody>
                    <tfoot>
                        <tr class="subtotal-row">
                            <td colspan="9">Sub Total :</td>
                            <td class="text-right">${formatCurrency(subTot)}</td>
                            <td></td>
                        </tr>
                    </tfoot>
                </table>
            </div>`;
    }

    document.addEventListener("DOMContentLoaded", async () => {
        const currentUser = window.AppAuth.requireAuth();
        if (!currentUser) return;
        window.AppAuth.renderHeaderUser();

        const sb = await window.AppSupabase.getClient();
        if (!sb) {
            window.location.href = "index.html";
            return;
        }

        const params = new URLSearchParams(window.location.search);
        const claimId = params.get("id");
        if (!claimId) {
            window.location.href = "profile.html";
            return;
        }

        const { data: claim, error } = await sb
            .from("claims")
            .select("*")
            .eq("id", claimId)
            .single();

        if (error || !claim) {
            showToast("Claim record not found.", "error");
            window.location.href = "profile.html";
            return;
        }

        // Security check: intern can only view own claims; approvers/admins can view all
        if (currentUser.role === "intern" && claim.intern_id !== currentUser.id) {
            showToast("Unauthorized access to claim record.", "error");
            window.location.href = "profile.html";
            return;
        }

        const { data: owner } = await sb
            .from("interns")
            .select("id, staff_id, full_name, pl_code, immediate_superior, approval_manager, bank_name, bank_account_number")
            .eq("id", claim.intern_id)
            .single();

        const intern = owner || currentUser;

        document.getElementById("dtName").textContent = `${intern.full_name} (${intern.staff_id})`;
        document.getElementById("dtPlCode").textContent = intern.pl_code || "-";
        document.getElementById("dtSuperior").textContent = intern.immediate_superior || "-";
        document.getElementById("dtManager").textContent = intern.approval_manager || "-";
        document.getElementById("dtClaimNo").textContent = claim.claim_number;
        document.getElementById("dtMonthYear").textContent = `${getMonthName(claim.claim_month)} ${claim.claim_year}`;
        document.getElementById("dtSubmissionDate").textContent = formatDateMY(claim.submission_date || claim.date_applied);
        document.getElementById("dtClaimsTotal").textContent = `RM ${formatCurrency(claim.total_amount)}`;

        const stEl = document.getElementById("dtStatus");
        stEl.textContent = claim.status;
        stEl.className = getStatusClass(claim.status);

        // Signature print block
        document.getElementById("sigInternName").textContent = `${intern.full_name} (${intern.staff_id})`;
        document.getElementById("sigBankInfo").textContent = `${intern.bank_name || "-"} / ${intern.bank_account_number || "-"}`;
        document.getElementById("sigSubDate").textContent = formatDateMY(claim.submission_date || claim.date_applied);
        document.getElementById("sigSuperiorName").textContent = intern.immediate_superior || "-";
        document.getElementById("sigManagerName").textContent = intern.approval_manager || "-";

        const [
            { data: reimbs },
            { data: daily },
            { data: ot },
            { data: mileage },
            { data: travel },
            { data: standby }
        ] = await Promise.all([
            sb.from("claim_reimbursements").select("*").eq("claim_id", claim.id).order("created_at"),
            sb.from("claim_daily").select("*").eq("claim_id", claim.id).order("created_at"),
            sb.from("claim_overtime").select("*").eq("claim_id", claim.id).order("created_at"),
            sb.from("claim_mileage").select("*").eq("claim_id", claim.id).order("created_at"),
            sb.from("claim_traveling").select("*").eq("claim_id", claim.id).order("created_at"),
            sb.from("claim_standby").select("*").eq("claim_id", claim.id).order("created_at")
        ]);

        renderReimbursementSection(reimbs);
        renderDailySection(daily);
        renderOvertimeSection(ot);
        renderMileageSection(mileage);
        renderTravelingSection(travel);
        renderStandbySection(standby);

        document.getElementById("btnPrintForm").addEventListener("click", () => window.print());

        if (params.get("print") === "1") {
            setTimeout(() => window.print(), 350);
        }
    });
})();
