/**
 * Claims Approval/Verify/View Page Logic
 * Two-stage approval flow:
 *  1. Approval Manager (role: manager/approver): Pending for Approval -> Verified/Viewed (can be retracted)
 *  2. Finance Staff (role: finance): Verified/Viewed -> Approved (can be retracted back to Verified/Viewed)
 */
(function () {
    const {
        escapeHtml,
        toSentenceCase,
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
            tbody.innerHTML = `<tr><td colspan="10" class="empty-row">Error: ${escapeHtml(error.message)}</td></tr>`;
            return;
        }

        if (!data || data.length === 0) {
            tbody.innerHTML = `<tr><td colspan="10" class="empty-row">- No matching claims found -</td></tr>`;
            return;
        }

        const isManager = window.AppAuth.isManagerRole(currentUser);
        const isFinance = window.AppAuth.isFinanceRole(currentUser);

        tbody.innerHTML = data
            .map((c, idx) => {
                const internLabel = c.interns
                    ? `${escapeHtml(c.interns.full_name)} (${escapeHtml(c.interns.staff_id)})`
                    : "-";

                const managerCell = c.approved_by
                    ? `<div><strong>${escapeHtml(c.approved_by)}</strong></div><div style="font-size: 11px; color: #1b3a63;">Verified${c.approved_at ? " &bull; " + formatDateMY(c.approved_at) : ""}</div>`
                    : `<div>${escapeHtml(c.interns?.approval_manager || "-")}</div><div style="font-size: 11px; color: #64748b;">${c.status === "Rejected" ? "Rejected at Manager stage" : "Pending verification"}</div>`;

                const financeCell = c.finance_approved_by
                    ? `<div><strong>${escapeHtml(c.finance_approved_by)}</strong></div><div style="font-size: 11px; color: #15803d;">Approved${c.finance_approved_at ? " &bull; " + formatDateMY(c.finance_approved_at) : ""}</div>`
                    : c.status === "Rejected" && c.approved_by
                    ? `<div style="font-size: 11.5px; color: #b91c1c;">Rejected at Finance stage</div>`
                    : `<div style="font-size: 11.5px; color: #64748b;">${c.status === "Verified/Viewed" ? "Pending approval" : "-"}</div>`;

                let actionButtons = `<a href="profile-details.html?id=${encodeURIComponent(c.id)}" class="btn btn-outline btn-xs">View</a>`;
                actionButtons += ` <button type="button" class="btn btn-outline btn-xs" data-ts-claim-id="${c.id}" data-ts-label="${escapeHtml(c.claim_number)} - ${escapeHtml(c.interns?.full_name || "")} (${getMonthName(c.claim_month)} ${c.claim_year})">Attendance</button>`;

                if (isManager && c.status === "Pending for Approval") {
                    actionButtons += ` <button type="button" class="btn btn-primary btn-xs" data-mgr-approve-id="${c.id}">Approve</button>`;
                    actionButtons += ` <button type="button" class="btn btn-danger btn-xs" data-reject-id="${c.id}">Reject</button>`;
                } else if (isManager && c.status === "Verified/Viewed") {
                    actionButtons += ` <button type="button" class="btn btn-secondary btn-xs" data-mgr-retract-id="${c.id}" data-claim-no="${escapeHtml(c.claim_number)}">Retract Approval</button>`;
                } else if (isManager && c.status === "Rejected" && !c.approved_by) {
                    actionButtons += ` <button type="button" class="btn btn-secondary btn-xs" data-mgr-retract-reject-id="${c.id}" data-claim-no="${escapeHtml(c.claim_number)}">Retract Rejection</button>`;
                }

                if (isFinance) {
                    if (c.status === "Verified/Viewed") {
                        actionButtons += ` <button type="button" class="btn btn-primary btn-xs" style="background:#15803d;border-color:#14532d;" data-fin-approve-id="${c.id}">Approve</button>`;
                        actionButtons += ` <button type="button" class="btn btn-danger btn-xs" data-reject-id="${c.id}">Reject</button>`;
                    } else if (c.status === "Approved") {
                        actionButtons += ` <button type="button" class="btn btn-secondary btn-xs" data-fin-retract-id="${c.id}" data-claim-no="${escapeHtml(c.claim_number)}">Retract Approval</button>`;
                    } else if (c.status === "Rejected" && c.approved_by) {
                        actionButtons += ` <button type="button" class="btn btn-secondary btn-xs" data-fin-retract-reject-id="${c.id}" data-claim-no="${escapeHtml(c.claim_number)}">Retract Rejection</button>`;
                    } else if (c.status === "Pending for Approval") {
                        actionButtons += ` <span style="font-size:11px;color:#64748b;margin-left:4px;">Awaiting Manager</span>`;
                    }
                }

                const rejectReasonHtml = c.status === "Rejected" && c.rejection_reason
                    ? `<div style="font-size: 11px; color: #64748b; max-width: 180px; white-space: normal;">Reason: ${escapeHtml(toSentenceCase(c.rejection_reason))}</div>`
                    : "";

                return `
                    <tr>
                        <td>${idx + 1}.</td>
                        <td><a href="profile-details.html?id=${encodeURIComponent(c.id)}">${escapeHtml(c.claim_number)}</a></td>
                        <td>${internLabel}</td>
                        <td>${getMonthName(c.claim_month)} ${c.claim_year}</td>
                        <td>${formatDateMY(c.submission_date || c.date_applied)}</td>
                        <td class="text-right">${formatCurrency(c.total_amount)}</td>
                        <td>${managerCell}</td>
                        <td>${financeCell}</td>
                        <td><span class="${getStatusClass(c.status)}">${escapeHtml(c.status)}</span>${rejectReasonHtml}</td>
                        <td style="white-space: nowrap;">${actionButtons}</td>
                    </tr>`;
            })
            .join("");

        tbody.querySelectorAll("[data-ts-claim-id]").forEach((btn) => {
            btn.addEventListener("click", () => openTimesheetModal(btn.dataset.tsClaimId, btn.dataset.tsLabel));
        });
        tbody.querySelectorAll("[data-mgr-approve-id]").forEach((btn) => {
            btn.addEventListener("click", () => updateClaimStatus(btn.dataset.mgrApproveId, "Verified/Viewed"));
        });
        tbody.querySelectorAll("[data-mgr-retract-id]").forEach((btn) => {
            btn.addEventListener("click", () => retractManagerApproval(btn.dataset.mgrRetractId, btn.dataset.claimNo));
        });
        tbody.querySelectorAll("[data-mgr-retract-reject-id]").forEach((btn) => {
            btn.addEventListener("click", () => retractRejection(btn.dataset.mgrRetractRejectId, btn.dataset.claimNo, "Pending for Approval"));
        });
        tbody.querySelectorAll("[data-fin-retract-id]").forEach((btn) => {
            btn.addEventListener("click", () => retractFinanceApproval(btn.dataset.finRetractId, btn.dataset.claimNo));
        });
        tbody.querySelectorAll("[data-fin-retract-reject-id]").forEach((btn) => {
            btn.addEventListener("click", () => retractRejection(btn.dataset.finRetractRejectId, btn.dataset.claimNo, "Verified/Viewed"));
        });
        tbody.querySelectorAll("[data-fin-approve-id]").forEach((btn) => {
            btn.addEventListener("click", () => updateClaimStatus(btn.dataset.finApproveId, "Approved"));
        });
        tbody.querySelectorAll("[data-reject-id]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const reason = prompt("Enter reason for rejecting this claim:");
                if (reason === null) return;
                updateClaimStatus(btn.dataset.rejectId, "Rejected", toSentenceCase(reason.trim() || "Rejected by staff"));
            });
        });
    }

    async function openTimesheetModal(claimId, label) {
        const modal = document.getElementById("approvalTimesheetModal");
        const titleEl = document.getElementById("apTimesheetModalTitle");
        const sumEl = document.getElementById("apTimesheetSummary");
        const bodyEl = document.getElementById("apTimesheetModalBody");

        titleEl.textContent = `Daily Attendance Log (${label})`;
        sumEl.textContent = "Loading attendance records...";
        bodyEl.innerHTML = "";
        modal.classList.add("open");

        const { data, error } = await sb
            .from("claim_daily")
            .select("entitled_days, total_month_days, amount, timesheet_entries")
            .eq("claim_id", claimId)
            .order("created_at");

        if (error) {
            sumEl.textContent = `Error loading attendance: ${error.message}`;
            return;
        }

        const dailyRow = data && data[0];
        const entries = dailyRow && Array.isArray(dailyRow.timesheet_entries) ? dailyRow.timesheet_entries : [];
        const hasAny = entries.length > 0;

        if (!dailyRow || !hasAny) {
            sumEl.textContent = dailyRow
                ? `Daily Claim Entitled Days: ${dailyRow.entitled_days} / ${dailyRow.total_month_days} (RM ${formatCurrency(dailyRow.amount)})`
                : "No Daily Claim / Attendance Log submitted for this claim.";
            bodyEl.innerHTML = `<tr><td colspan="6" class="empty-row">- No attendance entries recorded -</td></tr>`;
            return;
        }

        const calSet = new Set(["Off Day (Saturday)", "Rest Day (Sunday)", "Public Holiday"]);
        let workCount = 0;
        let calCount = 0;
        let leaveCount = 0;
        let notStartedCount = 0;
        let absentCount = 0;
        entries.forEach((e) => {
            if (!e) return;
            const st = e.status === "Take Leave" ? "Day Leave" : (e.status || "");
            if (st === "Not Yet Started") {
                notStartedCount += 1;
            } else if (calSet.has(st)) {
                calCount += 1;
            } else if (st === "Work Day" && e.checkIn && e.checkOut) {
                workCount += 1;
            } else if (st === "Day Leave" || st === "Medical Leave") {
                leaveCount += 1;
            } else if (!st) {
                absentCount += 1;
            }
        });
        const entitledCount = workCount > 0 ? workCount + calCount : 0;

        sumEl.innerHTML = `
            <strong>Claimed Days:</strong> ${dailyRow.entitled_days} / ${dailyRow.total_month_days} (RM ${formatCurrency(dailyRow.amount)})
            &nbsp;|&nbsp; <strong>Work Days:</strong> ${workCount}
            &nbsp;|&nbsp; <strong>Entitled (incl. Weekend/PH):</strong> ${entitledCount}
            &nbsp;|&nbsp; <strong>Day / Medical Leave:</strong> ${leaveCount}
            ${notStartedCount > 0 ? `&nbsp;|&nbsp; <strong>Not Yet Started:</strong> ${notStartedCount}` : ""}
            &nbsp;|&nbsp; <strong>Absent:</strong> ${absentCount}
        `;

        bodyEl.innerHTML = entries
            .map((e) => {
                const statusLabel = e.status === "Take Leave" ? "Day Leave" : (e.status || "Absent");
                const descText = escapeHtml(toSentenceCase(e.description) || "-");
                const docHtml = e.docUrl
                    ? ` &mdash; <a href="${escapeHtml(e.docUrl)}" target="_blank" rel="noopener">Attachment: ${escapeHtml(e.docName || "View file")}</a>`
                    : e.docName
                    ? ` (${escapeHtml(e.docName)})`
                    : "";
                return `
                    <tr>
                        <td>${escapeHtml(e.displayDate || formatDateMY(e.isoDate))}</td>
                        <td>${escapeHtml(e.dayName || "-")}</td>
                        <td>${escapeHtml(statusLabel)}</td>
                        <td class="text-center">${escapeHtml(e.checkIn || "-")}</td>
                        <td class="text-center">${escapeHtml(e.checkOut || "-")}</td>
                        <td>${descText}${docHtml}</td>
                    </tr>`;
            })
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
            .eq("status", "Verified/Viewed")
            .select("id");

        if (error) {
            showToast(error.message, "error");
            return;
        }
        if (!data || data.length === 0) {
            showToast("Cannot retract: claim is no longer in 'Verified/Viewed' status (it may already be finalized by Finance).", "warning");
            await loadApprovalClaims();
            return;
        }
        showToast(`Manager approval retracted for claim ${claimNo}.`, "info");
        await loadApprovalClaims();
    }

    async function retractFinanceApproval(claimId, claimNo) {
        if (!confirm(`Retract Finance Approval for claim ${claimNo} and return it to "Verified/Viewed"?`)) {
            return;
        }
        const { data, error } = await sb
            .from("claims")
            .update({
                status: "Verified/Viewed",
                finance_approved_by: null,
                finance_approved_at: null,
                updated_at: new Date().toISOString()
            })
            .eq("id", claimId)
            .eq("status", "Approved")
            .select("id");

        if (error) {
            showToast(error.message, "error");
            return;
        }
        if (!data || data.length === 0) {
            showToast("Cannot retract: claim is no longer in 'Approved' status.", "warning");
            await loadApprovalClaims();
            return;
        }
        showToast(`Finance approval retracted for claim ${claimNo}.`, "info");
        await loadApprovalClaims();
    }

    async function retractRejection(claimId, claimNo, targetStatus) {
        if (!confirm(`Retract rejection for claim ${claimNo} and return it to "${targetStatus}"?`)) {
            return;
        }
        let query = sb
            .from("claims")
            .update({
                status: targetStatus,
                rejection_reason: null,
                updated_at: new Date().toISOString()
            })
            .eq("id", claimId)
            .eq("status", "Rejected");

        if (targetStatus === "Pending for Approval") {
            query = query.is("approved_by", null);
        } else {
            query = query.not("approved_by", "is", null);
        }

        const { data, error } = await query.select("id");

        if (error) {
            if (error.code === "23505" || (error.message && error.message.includes("idx_unique_active_claim_month"))) {
                showToast("Cannot retract rejection: the intern has already applied a new claim for this month/year.", "warning");
                return;
            }
            showToast(error.message, "error");
            return;
        }
        if (!data || data.length === 0) {
            showToast("Cannot retract: claim is no longer in 'Rejected' status.", "warning");
            await loadApprovalClaims();
            return;
        }
        showToast(`Rejection retracted for claim ${claimNo}. Returned to "${targetStatus}".`, "info");
        await loadApprovalClaims();
    }

    async function updateClaimStatus(claimId, newStatus, reason = null) {
        const updatePayload = {
            status: newStatus,
            updated_at: new Date().toISOString()
        };

        if (newStatus === "Verified/Viewed") {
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
        document.getElementById("apCompany").textContent = "";
        const apDeptEl = document.getElementById("apDepartment");
        if (apDeptEl) apDeptEl.textContent = currentUser.department_name || "-";

        const statusFilter = document.getElementById("apStatusFilter");
        statusFilter.value = "ALL";
        if (currentUser.role === "finance") {
            document.getElementById("apWorkflowHint").innerHTML =
                "Finance Staff Queue: You can review all submitted claims and give final <strong>Finance Approval</strong> on claims marked <strong>Verified/Viewed</strong> by the Approval Manager. You can also retract <strong>Approved</strong> claims back to Verified/Viewed.";
        } else {
            document.getElementById("apWorkflowHint").innerHTML =
                "Approval Manager Queue: Verify/approve submitted intern claims (<strong>Verified/Viewed</strong>) so Finance Staff can perform final approval. You can also retract <strong>Verified/Viewed</strong> claims before Finance approval.";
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
