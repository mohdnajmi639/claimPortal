/**
 * Apply Claims Multi-Tab Workspace Logic
 * Supports all 6 claim categories + Summary / Send for Approval & Print
 */
(function () {
    const {
        escapeHtml,
        formatCurrency,
        round2,
        formatDateMY,
        getTodayISO,
        getMonthName,
        getDaysInMonth,
        isClaimOverdue,
        format12Hour,
        parse12HourString,
        calculateOvertime,
        getStatusClass,
        showToast,
        populateMonthSelect,
        populateYearSelect
    } = window.AppUtils;

    const REIMBURSEMENT_TYPES = [
        "Accommodation",
        "Daily Allowance",
        "Handphone charges",
        "Medical Fees",
        "Office Stationery and Consumables",
        "Postage"
    ];

    const HP_OPERATORS = [
        "Maxis",
        "Celcom",
        "Digi",
        "U-Mobile",
        "Yes 4G",
        "Unifi Mobile",
        "Tune Talk",
        "RedONE",
        "Other"
    ];

    const DAY_TYPES = ["Normal Day", "Off Day", "Rest Day", "Public Holiday"];
    const VEHICLE_TYPES = [
        { label: "Car RM0.80", rate: 0.8 },
        { label: "Motorcycle RM0.50", rate: 0.5 },
        { label: "Public Transport", rate: 0 }
    ];

    let sb = null;
    let currentUser = null;
    let currentClaim = null;
    let chargeCodes = [];
    let activeChargeCodeTargetId = null;

    let state = {
        reimbursements: [],
        daily: [],
        overtime: [],
        mileage: [],
        traveling: [],
        standby: [],
        editingId: {
            reimbursement: null,
            overtime: null,
            mileage: null,
            traveling: null,
            standby: null
        }
    };

    function openModal(id) {
        const el = document.getElementById(id);
        if (el) el.classList.add("open");
    }

    function closeModal(id) {
        const el = document.getElementById(id);
        if (el) el.classList.remove("open");
    }

    function defaultDateForClaim() {
        if (!currentClaim) return getTodayISO();
        const yyyy = currentClaim.claim_year;
        const mm = String(currentClaim.claim_month).padStart(2, "0");
        const now = new Date();
        if (now.getFullYear() === yyyy && now.getMonth() + 1 === currentClaim.claim_month) {
            return getTodayISO();
        }
        return `${yyyy}-${mm}-01`;
    }

    function renderStep1Profile() {
        document.getElementById("s1Name").textContent = currentUser.full_name;
        document.getElementById("s1Gdd").textContent = currentUser.gdd || "-";
        document.getElementById("s1Superior").textContent = currentUser.immediate_superior || "-";
        document.getElementById("s1Manager").textContent = currentUser.approval_manager || "-";
        document.getElementById("s1Salary").textContent = Number(currentUser.basic_salary || 0).toFixed(2);
        document.getElementById("s1Pl").textContent = currentUser.pl_code || "-";
        document.getElementById("s1StartPeriod").textContent = formatDateMY(currentUser.start_period);
        document.getElementById("s1EndPeriod").textContent = formatDateMY(currentUser.end_period);
        document.getElementById("s1BankName").value = currentUser.bank_name || "";
        document.getElementById("s1BankAccount").value = currentUser.bank_account_number || "";

        const now = new Date();
        populateMonthSelect(document.getElementById("s1Month"), now.getMonth() + 1);
        populateYearSelect(document.getElementById("s1Year"), now.getFullYear());
    }

    function renderStep2Header() {
        document.getElementById("s2Name").textContent = currentUser.full_name;
        document.getElementById("s2ClaimNo").textContent = currentClaim.claim_number;
        document.getElementById("s2Superior").textContent = currentUser.immediate_superior || "-";
        document.getElementById("s2Manager").textContent = currentUser.approval_manager || "-";
        document.getElementById("s2MonthYear").textContent = `${getMonthName(currentClaim.claim_month)} ${currentClaim.claim_year}`;

        const st = document.getElementById("s2Status");
        st.textContent = currentClaim.status;
        st.className = getStatusClass(currentClaim.status);
    }

    function showStep2Workspace() {
        document.getElementById("step1Card").style.display = "none";
        document.getElementById("step1PlaceholderCard").style.display = "none";
        document.getElementById("step2HeaderCard").style.display = "block";
        document.getElementById("tabWorkspaceCard").style.display = "block";
        renderStep2Header();
    }

    function switchTab(tabName) {
        if (tabName === "exit") {
            window.location.href = "main.html";
            return;
        }
        document.querySelectorAll(".claim-tab-btn").forEach((btn) => {
            btn.classList.toggle("active", btn.dataset.tab === tabName);
        });
        document.querySelectorAll(".tab-panel").forEach((panel) => {
            panel.style.display = panel.id === `panel-${tabName}` ? "block" : "none";
        });
        if (tabName === "summary") {
            renderSummary();
        }
    }

    async function loadChargeCodes() {
        const { data } = await sb.from("charge_codes").select("*").eq("is_active", true).order("code");
        chargeCodes = data || [];
        const tbody = document.getElementById("chargeCodeListBody");
        if (chargeCodes.length === 0) {
            tbody.innerHTML = `<tr><td colspan="4" class="empty-row">No charge codes configured.</td></tr>`;
            return;
        }
        tbody.innerHTML = chargeCodes
            .map(
                (cc) => `
            <tr>
                <td><strong>${escapeHtml(cc.code)}</strong></td>
                <td>${escapeHtml(cc.department)}</td>
                <td>${escapeHtml(cc.description)}</td>
                <td><button type="button" class="btn btn-primary btn-xs btn-pick-cc" data-code="${escapeHtml(cc.code)}">Select</button></td>
            </tr>`
            )
            .join("");

        tbody.querySelectorAll(".btn-pick-cc").forEach((btn) => {
            btn.addEventListener("click", () => {
                if (activeChargeCodeTargetId) {
                    const input = document.getElementById(activeChargeCodeTargetId);
                    if (input) input.value = btn.dataset.code;
                }
                closeModal("chargeCodeModal");
            });
        });
    }

    function openChargeCodePicker(targetInputId) {
        activeChargeCodeTargetId = targetInputId;
        openModal("chargeCodeModal");
    }

    async function refreshAllClaimData() {
        const claimId = currentClaim.id;
        const [
            { data: claimRow },
            { data: reimbs },
            { data: daily },
            { data: ot },
            { data: mileage },
            { data: travel },
            { data: standby }
        ] = await Promise.all([
            sb.from("claims").select("*").eq("id", claimId).single(),
            sb.from("claim_reimbursements").select("*").eq("claim_id", claimId).order("created_at"),
            sb.from("claim_daily").select("*").eq("claim_id", claimId).order("created_at"),
            sb.from("claim_overtime").select("*").eq("claim_id", claimId).order("created_at"),
            sb.from("claim_mileage").select("*").eq("claim_id", claimId).order("created_at"),
            sb.from("claim_traveling").select("*").eq("claim_id", claimId).order("created_at"),
            sb.from("claim_standby").select("*").eq("claim_id", claimId).order("created_at")
        ]);

        if (claimRow) currentClaim = claimRow;
        state.reimbursements = reimbs || [];
        state.daily = daily || [];
        state.overtime = ot || [];
        state.mileage = mileage || [];
        state.traveling = travel || [];
        state.standby = standby || [];

        renderStep2Header();
        renderReimbursementTable();
        renderDailyPanel();
        renderOvertimeTable();
        renderMileageTable();
        renderTravelingTable();
        renderStandbyTable();
        renderSummary();
    }

    // =========================================================================
    // 1. REIMBURSEMENT CLAIMS
    // =========================================================================
    function renderReimbursementTable() {
        const tbody = document.getElementById("reimbTableBody");
        const editingItem = state.reimbursements.find((r) => r.id === state.editingId.reimbursement);
        let html = "";

        state.reimbursements.forEach((item, idx) => {
            if (item.id === state.editingId.reimbursement) return;
            const docCell = item.supp_doc_url
                ? `<a href="${escapeHtml(item.supp_doc_url)}" target="_blank" rel="noopener">${escapeHtml(item.supp_doc_name || "View File")}</a>`
                : escapeHtml(item.supp_doc_name || "-");
            html += `
                <tr>
                    <td class="text-center">${idx + 1}.</td>
                    <td>${formatDateMY(item.claim_date)}</td>
                    <td>${escapeHtml(item.reimbursement_type)}</td>
                    <td>${escapeHtml(item.inter_dept_charge_code || "-")}</td>
                    <td>${escapeHtml(item.project_code || "-")}</td>
                    <td>${escapeHtml(item.description)}</td>
                    <td>${escapeHtml(item.hp_operator || "-")}</td>
                    <td class="text-right">${formatCurrency(item.amount)}</td>
                    <td class="text-right">${formatCurrency(item.total_amount)}</td>
                    <td>${docCell}</td>
                    <td class="text-center" style="color: #b45309; font-weight: 700;">&#10004;</td>
                    <td class="text-center"><button type="button" class="btn btn-outline btn-xs" data-reimb-edit="${item.id}">Edit</button></td>
                    <td class="text-center"><button type="button" class="btn btn-danger btn-xs" data-reimb-del="${item.id}">Delete</button></td>
                </tr>`;
        });

        const nextIndex = editingItem ? state.reimbursements.findIndex((r) => r.id === editingItem.id) + 1 : state.reimbursements.length + 1;
        const selectedType = editingItem ? editingItem.reimbursement_type : "";
        const isHp = selectedType === "Handphone charges";

        html += `
            <tr style="background: #f8fbff;">
                <td class="text-center">${nextIndex}.</td>
                <td><input type="date" id="reimbDate" value="${editingItem ? editingItem.claim_date : defaultDateForClaim()}"></td>
                <td>
                    <select id="reimbType">
                        <option value="">[Select Type]</option>
                        ${REIMBURSEMENT_TYPES.map((t) => `<option value="${escapeHtml(t)}" ${selectedType === t ? "selected" : ""}>${escapeHtml(t)}</option>`).join("")}
                    </select>
                </td>
                <td class="charge-code-cell">
                    <input type="text" id="reimbCc" value="${escapeHtml(editingItem?.inter_dept_charge_code || "")}" placeholder="Charge Code">
                    <div class="icon-actions-row">
                        <button type="button" class="icon-btn" title="Lookup Charge Code" data-cc-pick="reimbCc">&#128269;</button>
                        <button type="button" class="icon-btn" title="Clear" data-cc-clear="reimbCc">&#128465;</button>
                    </div>
                </td>
                <td><input type="text" id="reimbProject" value="${escapeHtml(editingItem?.project_code || "")}" placeholder="Project"></td>
                <td><input type="text" id="reimbDesc" value="${escapeHtml(editingItem?.description || "")}" placeholder="Description"></td>
                <td>
                    <select id="reimbHpOp" ${isHp ? "" : "disabled"}>
                        <option value="">[Select HP Operator]</option>
                        ${HP_OPERATORS.map((op) => `<option value="${escapeHtml(op)}" ${editingItem?.hp_operator === op ? "selected" : ""}>${escapeHtml(op)}</option>`).join("")}
                    </select>
                </td>
                <td><input type="number" id="reimbAmount" step="0.01" min="0" value="${editingItem ? editingItem.amount : ""}" placeholder="0.00"></td>
                <td><input type="text" id="reimbTotalInput" readonly value="${editingItem ? Number(editingItem.total_amount).toFixed(2) : ""}"></td>
                <td class="file-upload-cell">
                    <input type="file" id="reimbFile" accept=".pdf,.png,.jpg,.jpeg">
                    ${editingItem?.supp_doc_name ? `<div class="uploaded-file-tag">Saved: ${escapeHtml(editingItem.supp_doc_name)}</div>` : ""}
                </td>
                <td class="text-center" style="color: #b45309; font-weight: 700;">&#10004;</td>
                <td class="text-center" colspan="2">
                    <button type="button" class="btn btn-primary btn-sm" id="btnReimbSave">${editingItem ? "Update" : "Save"}</button>
                </td>
            </tr>`;

        tbody.innerHTML = html;

        const sum = state.reimbursements.reduce((acc, r) => acc + Number(r.total_amount || 0), 0);
        document.getElementById("reimbTotalCell").textContent = formatCurrency(sum);
        document.getElementById("reimbDescLabel").textContent = selectedType || "-";

        // Wire live events
        const typeSel = document.getElementById("reimbType");
        const hpSel = document.getElementById("reimbHpOp");
        const amtInput = document.getElementById("reimbAmount");
        const totInput = document.getElementById("reimbTotalInput");

        typeSel.addEventListener("change", () => {
            const val = typeSel.value;
            document.getElementById("reimbDescLabel").textContent = val || "-";
            if (val === "Handphone charges") {
                hpSel.disabled = false;
            } else {
                hpSel.value = "";
                hpSel.disabled = true;
            }
        });

        amtInput.addEventListener("input", () => {
            const v = Number(amtInput.value) || 0;
            totInput.value = v > 0 ? v.toFixed(2) : "";
        });

        document.getElementById("btnReimbSave").addEventListener("click", saveReimbursementRow);
        tbody.querySelectorAll("[data-cc-pick]").forEach((b) => b.addEventListener("click", () => openChargeCodePicker(b.dataset.ccPick)));
        tbody.querySelectorAll("[data-cc-clear]").forEach((b) => b.addEventListener("click", () => {
            document.getElementById(b.dataset.ccClear).value = "";
        }));
        tbody.querySelectorAll("[data-reimb-edit]").forEach((b) => b.addEventListener("click", () => {
            state.editingId.reimbursement = b.dataset.reimbEdit;
            renderReimbursementTable();
        }));
        tbody.querySelectorAll("[data-reimb-del]").forEach((b) => b.addEventListener("click", () => deleteLineItem("claim_reimbursements", b.dataset.reimbDel)));
    }

    async function saveReimbursementRow() {
        const claimDate = document.getElementById("reimbDate").value;
        const type = document.getElementById("reimbType").value;
        const cc = document.getElementById("reimbCc").value.trim();
        const project = document.getElementById("reimbProject").value.trim();
        const desc = document.getElementById("reimbDesc").value.trim();
        const hpOp = document.getElementById("reimbHpOp").value;
        const amount = round2(document.getElementById("reimbAmount").value);
        const file = document.getElementById("reimbFile").files[0];

        if (!claimDate || !type || amount <= 0) {
            showToast("Please enter Date, Reimbursement Type, and a valid Amount.", "warning");
            return;
        }
        if (type === "Handphone charges" && !hpOp) {
            showToast("Please select an HP Operator for Handphone charges.", "warning");
            return;
        }

        const editingItem = state.reimbursements.find((r) => r.id === state.editingId.reimbursement);
        if (!file && (!editingItem || !editingItem.supp_doc_name)) {
            showToast("Supporting receipt is required for reimbursement claims.", "warning");
            return;
        }

        try {
            let docInfo = {
                name: editingItem?.supp_doc_name || "",
                path: editingItem?.supp_doc_path || "",
                url: editingItem?.supp_doc_url || ""
            };
            if (file) {
                docInfo = await window.AppSupabase.uploadSupportingDocument(file, currentClaim.id, "reimbursement");
            }

            const payload = {
                claim_id: currentClaim.id,
                claim_date: claimDate,
                reimbursement_type: type,
                inter_dept_charge_code: cc,
                project_code: project,
                description: desc || type,
                hp_operator: hpOp,
                amount,
                gst_amount: 0,
                total_amount: amount,
                supp_doc_name: docInfo.name,
                supp_doc_path: docInfo.path,
                supp_doc_url: docInfo.url
            };

            if (editingItem) {
                const { error } = await sb.from("claim_reimbursements").update(payload).eq("id", editingItem.id);
                if (error) throw error;
                state.editingId.reimbursement = null;
                showToast("Reimbursement item updated.", "success");
            } else {
                const { error } = await sb.from("claim_reimbursements").insert(payload);
                if (error) throw error;
                showToast("Reimbursement item saved.", "success");
            }

            await refreshAllClaimData();
        } catch (err) {
            showToast(err.message || "Failed to save reimbursement.", "error");
        }
    }

    // =========================================================================
    // 2. DAILY CLAIMS
    // =========================================================================
    function renderDailyPanel() {
        const basicSalary = Number(currentUser.basic_salary || 1200);
        const totalMonthDays = getDaysInMonth(currentClaim.claim_month, currentClaim.claim_year);
        const existing = state.daily[0] || null;

        document.getElementById("dailyBasicAllowance").value = formatCurrency(basicSalary);
        document.getElementById("dailyTotalMonthDays").value = totalMonthDays;
        document.getElementById("dailyEntitledDays").value = existing ? existing.entitled_days : "";
        document.getElementById("dailyEntitledDays").max = totalMonthDays;

        const fileTag = document.getElementById("dailyExistingFile");
        const delBtn = document.getElementById("btnDailyDelete");
        if (existing && existing.supp_doc_name) {
            fileTag.innerHTML = existing.supp_doc_url
                ? `Uploaded: <a href="${escapeHtml(existing.supp_doc_url)}" target="_blank" rel="noopener">${escapeHtml(existing.supp_doc_name)}</a>`
                : `Uploaded: ${escapeHtml(existing.supp_doc_name)}`;
        } else {
            fileTag.textContent = "No file uploaded";
        }
        delBtn.style.display = existing ? "inline-flex" : "none";

        updateDailyAllowancePreview();
    }

    function updateDailyAllowancePreview() {
        const basicSalary = Number(currentUser.basic_salary || 1200);
        const totalMonthDays = getDaysInMonth(currentClaim.claim_month, currentClaim.claim_year);
        const days = Math.max(0, Number(document.getElementById("dailyEntitledDays").value) || 0);
        const clampedDays = Math.min(days, totalMonthDays);
        const amount = round2((basicSalary / totalMonthDays) * clampedDays);
        document.getElementById("dailyTotalAllowance").textContent = `RM ${formatCurrency(amount)}`;
        return { basicSalary, totalMonthDays, days: clampedDays, amount };
    }

    async function saveDailyClaim() {
        const { basicSalary, totalMonthDays, days, amount } = updateDailyAllowancePreview();
        const rawDays = Number(document.getElementById("dailyEntitledDays").value);
        if (isNaN(rawDays) || rawDays <= 0 || rawDays > totalMonthDays) {
            showToast(`Enter valid entitled days between 0.5 and ${totalMonthDays}.`, "warning");
            return;
        }

        const existing = state.daily[0] || null;
        const file = document.getElementById("dailySuppDoc").files[0];

        try {
            let docInfo = {
                name: existing?.supp_doc_name || "",
                path: existing?.supp_doc_path || "",
                url: existing?.supp_doc_url || ""
            };
            if (file) {
                docInfo = await window.AppSupabase.uploadSupportingDocument(file, currentClaim.id, "daily");
            }

            const midDate = `${currentClaim.claim_year}-${String(currentClaim.claim_month).padStart(2, "0")}-15`;
            const payload = {
                claim_id: currentClaim.id,
                claim_date: midDate,
                description: `${days} days`,
                request_by: currentUser.staff_id,
                time_from: "9:00 am",
                time_to: "6:00 pm",
                day_type: "Daily Entitled",
                basic_allowance: basicSalary,
                entitled_days: days,
                total_month_days: totalMonthDays,
                amount,
                supp_doc_name: docInfo.name,
                supp_doc_path: docInfo.path,
                supp_doc_url: docInfo.url
            };

            if (existing) {
                const { error } = await sb.from("claim_daily").update(payload).eq("id", existing.id);
                if (error) throw error;
            } else {
                const { error } = await sb.from("claim_daily").insert(payload);
                if (error) throw error;
            }

            showToast("Daily claim saved.", "success");
            document.getElementById("dailySuppDoc").value = "";
            await refreshAllClaimData();
        } catch (err) {
            showToast(err.message || "Failed to save daily claim.", "error");
        }
    }

    // =========================================================================
    // 3. OVERTIME CLAIMS (Employment Act 1955)
    // =========================================================================
    function renderOvertimeTable() {
        const tbody = document.getElementById("otTableBody");
        const editingItem = state.overtime.find((r) => r.id === state.editingId.overtime);
        let html = "";

        state.overtime.forEach((item, idx) => {
            if (item.id === state.editingId.overtime) return;
            const docCell = item.supp_doc_url
                ? `<a href="${escapeHtml(item.supp_doc_url)}" target="_blank" rel="noopener">${escapeHtml(item.supp_doc_name || "View")}</a>`
                : escapeHtml(item.supp_doc_name || "-");
            html += `
                <tr>
                    <td class="text-center">${idx + 1}.</td>
                    <td>${formatDateMY(item.claim_date)}</td>
                    <td>${escapeHtml(item.description)}</td>
                    <td>${escapeHtml(item.request_by)}</td>
                    <td>${escapeHtml(item.inter_dept_charge_code || "-")}</td>
                    <td>${escapeHtml(item.project_code || "-")}</td>
                    <td>${escapeHtml(item.time_from)}</td>
                    <td>${escapeHtml(item.time_to)}</td>
                    <td>${escapeHtml(item.day_type)}</td>
                    <td class="text-right">${Number(item.rest_time_hrs).toFixed(2)}</td>
                    <td class="text-right">${Number(item.no_of_hrs).toFixed(2)}</td>
                    <td class="text-right">${formatCurrency(item.hourly_wage)}</td>
                    <td class="text-right">${formatCurrency(item.ot_allowance_per_hr)}</td>
                    <td class="text-right">${formatCurrency(item.amount)}</td>
                    <td>${docCell}</td>
                    <td class="text-center" style="color: #b45309; font-weight: 700;">&#10004;</td>
                    <td class="text-center"><button type="button" class="btn btn-outline btn-xs" data-ot-edit="${item.id}">Edit</button></td>
                    <td class="text-center"><button type="button" class="btn btn-danger btn-xs" data-ot-del="${item.id}">Delete</button></td>
                </tr>`;
        });

        const nextIdx = editingItem ? state.overtime.findIndex((r) => r.id === editingItem.id) + 1 : state.overtime.length + 1;
        const tFrom = parse12HourString(editingItem?.time_from || "6:00 pm");
        const tTo = parse12HourString(editingItem?.time_to || "8:00 pm");
        const salaryDefault = editingItem ? editingItem.basic_salary_used : Number(currentUser.basic_salary || 1200);

        html += `
            <tr style="background: #f8fbff;">
                <td class="text-center">${nextIdx}.</td>
                <td>
                    <input type="date" id="otDate" value="${editingItem ? editingItem.claim_date : defaultDateForClaim()}">
                    <button type="button" class="btn btn-outline btn-xs" id="btnOtCheckDate" style="margin-top: 4px;">check</button>
                </td>
                <td><input type="text" id="otDesc" value="${escapeHtml(editingItem?.description || "")}" placeholder="Task description"></td>
                <td><input type="text" id="otRequestBy" value="${escapeHtml(editingItem?.request_by || "")}" placeholder="Requested by"></td>
                <td class="charge-code-cell">
                    <input type="text" id="otCc" value="${escapeHtml(editingItem?.inter_dept_charge_code || "")}" placeholder="Charge Code">
                    <div class="icon-actions-row">
                        <button type="button" class="icon-btn" data-cc-pick="otCc">&#128269;</button>
                        <button type="button" class="icon-btn" data-cc-clear="otCc">&#128465;</button>
                    </div>
                </td>
                <td><input type="text" id="otProject" value="${escapeHtml(editingItem?.project_code || "")}" placeholder="Project"></td>
                <td>
                    <div class="time-picker-box">
                        <input type="number" id="otFromHr" min="1" max="12" value="${tFrom.hour}">
                        <span>:</span>
                        <input type="number" id="otFromMin" min="0" max="59" value="${String(tFrom.minute).padStart(2, "0")}">
                        <div class="ampm-radios">
                            <label><input type="radio" name="otFromAmPm" value="AM" ${tFrom.ampm === "AM" ? "checked" : ""}>AM</label>
                            <label><input type="radio" name="otFromAmPm" value="PM" ${tFrom.ampm === "PM" ? "checked" : ""}>PM</label>
                        </div>
                    </div>
                </td>
                <td>
                    <div class="time-picker-box">
                        <input type="number" id="otToHr" min="1" max="12" value="${tTo.hour}">
                        <span>:</span>
                        <input type="number" id="otToMin" min="0" max="59" value="${String(tTo.minute).padStart(2, "0")}">
                        <div class="ampm-radios">
                            <label><input type="radio" name="otToAmPm" value="AM" ${tTo.ampm === "AM" ? "checked" : ""}>AM</label>
                            <label><input type="radio" name="otToAmPm" value="PM" ${tTo.ampm === "PM" ? "checked" : ""}>PM</label>
                        </div>
                    </div>
                </td>
                <td>
                    <select id="otDayType">
                        ${DAY_TYPES.map((d) => `<option value="${d}" ${(editingItem?.day_type || "Normal Day") === d ? "selected" : ""}>${d}</option>`).join("")}
                    </select>
                </td>
                <td><input type="number" id="otRest" step="0.5" min="0" value="${editingItem ? editingItem.rest_time_hrs : 0}"></td>
                <td><input type="text" id="otHrs" readonly></td>
                <td>
                    <input type="text" id="otHourlyWage" readonly>
                    <input type="number" id="otBasicSalary" step="0.01" min="0" value="${Number(salaryDefault).toFixed(2)}" style="margin-top: 4px;">
                    <div style="color: #dc2626; font-size: 10px; text-align: center;">(Basic Salary)</div>
                </td>
                <td><input type="text" id="otAllowanceHr" readonly></td>
                <td><input type="text" id="otTotalInput" readonly></td>
                <td class="file-upload-cell">
                    <input type="file" id="otFile" accept=".pdf,.png,.jpg,.jpeg">
                    ${editingItem?.supp_doc_name ? `<div class="uploaded-file-tag">Saved: ${escapeHtml(editingItem.supp_doc_name)}</div>` : ""}
                </td>
                <td class="text-center" style="color: #b45309; font-weight: 700;">&#10004;</td>
                <td class="text-center" colspan="2">
                    <button type="button" class="btn btn-primary btn-sm" id="btnOtSave">${editingItem ? "Update" : "Save"}</button>
                </td>
            </tr>`;

        tbody.innerHTML = html;

        const sum = state.overtime.reduce((acc, r) => acc + Number(r.amount || 0), 0);
        document.getElementById("otTotalCell").textContent = formatCurrency(sum);

        // Live calculate OT fields
        const recalcIds = ["otFromHr", "otFromMin", "otToHr", "otToMin", "otDayType", "otRest", "otBasicSalary"];
        recalcIds.forEach((id) => document.getElementById(id).addEventListener("input", updateOtPreview));
        document.querySelectorAll('input[name="otFromAmPm"], input[name="otToAmPm"]').forEach((r) => {
            r.addEventListener("change", updateOtPreview);
        });

        document.getElementById("btnOtCheckDate").addEventListener("click", () => {
            const val = document.getElementById("otDate").value;
            if (!val) {
                showToast("Select a date first.", "warning");
                return;
            }
            const dt = new Date(val + "T00:00:00");
            const dow = dt.getDay();
            let suggested = "Normal Day";
            if (dow === 0) suggested = "Rest Day";
            else if (dow === 6) suggested = "Off Day";
            document.getElementById("otDayType").value = suggested;
            updateOtPreview();
            showToast(`Date verified: ${formatDateMY(val)} (${suggested}).`, "info");
        });

        document.getElementById("btnOtSave").addEventListener("click", saveOvertimeRow);
        tbody.querySelectorAll("[data-cc-pick]").forEach((b) => b.addEventListener("click", () => openChargeCodePicker(b.dataset.ccPick)));
        tbody.querySelectorAll("[data-cc-clear]").forEach((b) => b.addEventListener("click", () => {
            document.getElementById(b.dataset.ccClear).value = "";
        }));
        tbody.querySelectorAll("[data-ot-edit]").forEach((b) => b.addEventListener("click", () => {
            state.editingId.overtime = b.dataset.otEdit;
            renderOvertimeTable();
        }));
        tbody.querySelectorAll("[data-ot-del]").forEach((b) => b.addEventListener("click", () => deleteLineItem("claim_overtime", b.dataset.otDel)));

        updateOtPreview();
    }

    function getOtFormCalculation() {
        const fromHour = document.getElementById("otFromHr").value;
        const fromMin = document.getElementById("otFromMin").value;
        const fromAmPm = document.querySelector('input[name="otFromAmPm"]:checked')?.value || "PM";
        const toHour = document.getElementById("otToHr").value;
        const toMin = document.getElementById("otToMin").value;
        const toAmPm = document.querySelector('input[name="otToAmPm"]:checked')?.value || "PM";
        const dayType = document.getElementById("otDayType").value;
        const restHours = document.getElementById("otRest").value;
        const basicSalary = document.getElementById("otBasicSalary").value;

        return {
            fromHour, fromMin, fromAmPm, toHour, toMin, toAmPm, dayType, restHours, basicSalary,
            calc: calculateOvertime({ fromHour, fromMin, fromAmPm, toHour, toMin, toAmPm, restHours, dayType, basicSalary })
        };
    }

    function updateOtPreview() {
        const { calc } = getOtFormCalculation();
        document.getElementById("otHrs").value = calc.valid ? calc.hours.toFixed(2) : "0.00";
        document.getElementById("otHourlyWage").value = calc.valid ? calc.hourlyWage.toFixed(2) : "0.00";
        document.getElementById("otAllowanceHr").value = calc.valid ? calc.otRatePerHr.toFixed(2) : "0.00";
        document.getElementById("otTotalInput").value = calc.valid ? calc.total.toFixed(2) : "0.00";
    }

    async function saveOvertimeRow() {
        const claimDate = document.getElementById("otDate").value;
        const desc = document.getElementById("otDesc").value.trim();
        const reqBy = document.getElementById("otRequestBy").value.trim();
        const cc = document.getElementById("otCc").value.trim();
        const project = document.getElementById("otProject").value.trim();
        const { fromHour, fromMin, fromAmPm, toHour, toMin, toAmPm, dayType, restHours, basicSalary, calc } = getOtFormCalculation();

        if (!claimDate || !desc || !reqBy || !calc.valid || calc.hours <= 0) {
            showToast("Please fill Date, Description, Request By, and valid Time From/To.", "warning");
            return;
        }

        const editingItem = state.overtime.find((r) => r.id === state.editingId.overtime);
        const file = document.getElementById("otFile").files[0];

        try {
            let docInfo = {
                name: editingItem?.supp_doc_name || "",
                path: editingItem?.supp_doc_path || "",
                url: editingItem?.supp_doc_url || ""
            };
            if (file) {
                docInfo = await window.AppSupabase.uploadSupportingDocument(file, currentClaim.id, "overtime");
            }

            const payload = {
                claim_id: currentClaim.id,
                claim_date: claimDate,
                description: desc,
                request_by: reqBy,
                inter_dept_charge_code: cc,
                project_code: project,
                time_from: format12Hour(fromHour, fromMin, fromAmPm),
                time_to: format12Hour(toHour, toMin, toAmPm),
                day_type: dayType,
                rest_time_hrs: Number(restHours) || 0,
                no_of_hrs: calc.hours,
                basic_salary_used: Number(basicSalary) || 1200,
                hourly_wage: calc.hourlyWage,
                ot_allowance_per_hr: calc.otRatePerHr,
                amount: calc.total,
                supp_doc_name: docInfo.name,
                supp_doc_path: docInfo.path,
                supp_doc_url: docInfo.url
            };

            if (editingItem) {
                const { error } = await sb.from("claim_overtime").update(payload).eq("id", editingItem.id);
                if (error) throw error;
                state.editingId.overtime = null;
                showToast("Overtime item updated.", "success");
            } else {
                const { error } = await sb.from("claim_overtime").insert(payload);
                if (error) throw error;
                showToast("Overtime item saved.", "success");
            }

            await refreshAllClaimData();
        } catch (err) {
            showToast(err.message || "Failed to save overtime.", "error");
        }
    }

    // =========================================================================
    // 4. MILEAGE CLAIMS
    // =========================================================================
    function renderMileageTable() {
        const tbody = document.getElementById("mileageTableBody");
        const editingItem = state.mileage.find((r) => r.id === state.editingId.mileage);
        let html = "";

        state.mileage.forEach((item, idx) => {
            if (item.id === state.editingId.mileage) return;
            const docCell = item.supp_doc_url
                ? `<a href="${escapeHtml(item.supp_doc_url)}" target="_blank" rel="noopener">${escapeHtml(item.supp_doc_name || "View")}</a>`
                : escapeHtml(item.supp_doc_name || "-");
            html += `
                <tr>
                    <td class="text-center">${idx + 1}.</td>
                    <td>${formatDateMY(item.claim_date)}</td>
                    <td>${escapeHtml(item.vehicle_type)}</td>
                    <td>${escapeHtml(item.inter_dept_charge_code || "-")}</td>
                    <td>${escapeHtml(item.project_code || "-")}</td>
                    <td>${escapeHtml(item.route_from)}</td>
                    <td>${escapeHtml(item.route_to)}</td>
                    <td>${escapeHtml(item.purpose)}</td>
                    <td style="font-size: 11px;">
                        Mileage: ${Number(item.mileage_km).toFixed(1)} km (RM ${formatCurrency(item.mileage_amount)})<br>
                        Parking: RM ${formatCurrency(item.parking_amount)} | Toll: RM ${formatCurrency(item.toll_amount)}<br>
                        Public Transport: RM ${formatCurrency(item.public_transport_amount)}
                    </td>
                    <td class="text-right">${formatCurrency(item.total_amount)}</td>
                    <td>${docCell}</td>
                    <td class="text-center" style="color: #b45309; font-weight: 700;">&#10004;</td>
                    <td class="text-center"><button type="button" class="btn btn-outline btn-xs" data-mil-edit="${item.id}">Edit</button></td>
                    <td class="text-center"><button type="button" class="btn btn-danger btn-xs" data-mil-del="${item.id}">Delete</button></td>
                </tr>`;
        });

        const nextIdx = editingItem ? state.mileage.findIndex((r) => r.id === editingItem.id) + 1 : state.mileage.length + 1;
        const selectedVehicle = editingItem?.vehicle_type || "Car RM0.80";
        const isPublic = selectedVehicle === "Public Transport";

        html += `
            <tr style="background: #f8fbff;">
                <td class="text-center">${nextIdx}.</td>
                <td><input type="date" id="milDate" value="${editingItem ? editingItem.claim_date : defaultDateForClaim()}"></td>
                <td>
                    <select id="milVehicle">
                        ${VEHICLE_TYPES.map((v) => `<option value="${v.label}" ${selectedVehicle === v.label ? "selected" : ""}>${v.label}</option>`).join("")}
                    </select>
                </td>
                <td class="charge-code-cell">
                    <input type="text" id="milCc" value="${escapeHtml(editingItem?.inter_dept_charge_code || "")}" placeholder="Charge Code">
                    <div class="icon-actions-row">
                        <button type="button" class="icon-btn" data-cc-pick="milCc">&#128269;</button>
                        <button type="button" class="icon-btn" data-cc-clear="milCc">&#128465;</button>
                    </div>
                </td>
                <td><input type="text" id="milProject" value="${escapeHtml(editingItem?.project_code || "")}" placeholder="Project"></td>
                <td><input type="text" id="milFrom" value="${escapeHtml(editingItem?.route_from || "")}" placeholder="From"></td>
                <td><input type="text" id="milTo" value="${escapeHtml(editingItem?.route_to || "")}" placeholder="To"></td>
                <td><input type="text" id="milPurpose" value="${escapeHtml(editingItem?.purpose || "")}" placeholder="Purpose"></td>
                <td>
                    <div class="mileage-stacked-inputs">
                        <div class="mileage-input-row">
                            <label>Mileage :</label>
                            <div style="display: flex; align-items: center; gap: 3px;">
                                <input type="number" id="milKm" step="0.1" min="0" value="${editingItem ? editingItem.mileage_km : ""}" ${isPublic ? "disabled" : ""}>
                                <span>km</span>
                            </div>
                        </div>
                        <div class="mileage-input-row">
                            <label>Parking :</label>
                            <input type="number" id="milParking" step="0.01" min="0" value="${editingItem ? editingItem.parking_amount : ""}">
                        </div>
                        <div class="mileage-input-row">
                            <label>Toll :</label>
                            <input type="number" id="milToll" step="0.01" min="0" value="${editingItem ? editingItem.toll_amount : ""}">
                        </div>
                        <div class="mileage-input-row">
                            <label>Public Transport :</label>
                            <input type="number" id="milPublic" step="0.01" min="0" value="${editingItem ? editingItem.public_transport_amount : ""}" ${isPublic ? "" : "disabled"}>
                        </div>
                    </div>
                </td>
                <td><input type="text" id="milTotalInput" readonly value="${editingItem ? Number(editingItem.total_amount).toFixed(2) : ""}"></td>
                <td class="file-upload-cell">
                    <input type="file" id="milFile" accept=".pdf,.png,.jpg,.jpeg">
                    ${editingItem?.supp_doc_name ? `<div class="uploaded-file-tag">Saved: ${escapeHtml(editingItem.supp_doc_name)}</div>` : ""}
                </td>
                <td class="text-center" style="color: #b45309; font-weight: 700;">&#10004;</td>
                <td class="text-center" colspan="2">
                    <button type="button" class="btn btn-primary btn-sm" id="btnMilSave">${editingItem ? "Update" : "Save"}</button>
                </td>
            </tr>`;

        tbody.innerHTML = html;

        const sum = state.mileage.reduce((acc, r) => acc + Number(r.total_amount || 0), 0);
        document.getElementById("mileageTotalCell").textContent = formatCurrency(sum);

        const vehicleSel = document.getElementById("milVehicle");
        const kmEl = document.getElementById("milKm");
        const parkEl = document.getElementById("milParking");
        const tollEl = document.getElementById("milToll");
        const pubEl = document.getElementById("milPublic");

        vehicleSel.addEventListener("change", () => {
            const pubMode = vehicleSel.value === "Public Transport";
            kmEl.disabled = pubMode;
            pubEl.disabled = !pubMode;
            if (pubMode) kmEl.value = "";
            else pubEl.value = "";
            updateMileagePreview();
        });

        [kmEl, parkEl, tollEl, pubEl].forEach((el) => el.addEventListener("input", updateMileagePreview));

        document.getElementById("btnMilSave").addEventListener("click", saveMileageRow);
        tbody.querySelectorAll("[data-cc-pick]").forEach((b) => b.addEventListener("click", () => openChargeCodePicker(b.dataset.ccPick)));
        tbody.querySelectorAll("[data-cc-clear]").forEach((b) => b.addEventListener("click", () => {
            document.getElementById(b.dataset.ccClear).value = "";
        }));
        tbody.querySelectorAll("[data-mil-edit]").forEach((b) => b.addEventListener("click", () => {
            state.editingId.mileage = b.dataset.milEdit;
            renderMileageTable();
        }));
        tbody.querySelectorAll("[data-mil-del]").forEach((b) => b.addEventListener("click", () => deleteLineItem("claim_mileage", b.dataset.milDel)));

        updateMileagePreview();
    }

    function updateMileagePreview() {
        const vehicle = document.getElementById("milVehicle").value;
        const rate = VEHICLE_TYPES.find((v) => v.label === vehicle)?.rate || 0;
        const km = Math.max(0, Number(document.getElementById("milKm").value) || 0);
        const parking = Math.max(0, Number(document.getElementById("milParking").value) || 0);
        const toll = Math.max(0, Number(document.getElementById("milToll").value) || 0);
        const pub = Math.max(0, Number(document.getElementById("milPublic").value) || 0);
        const mileageAmt = round2(km * rate);
        const total = round2(mileageAmt + parking + toll + pub);
        document.getElementById("milTotalInput").value = total > 0 ? total.toFixed(2) : "";
        return { vehicle, rate, km, mileageAmt, parking, toll, pub, total };
    }

    async function saveMileageRow() {
        const claimDate = document.getElementById("milDate").value;
        const cc = document.getElementById("milCc").value.trim();
        const project = document.getElementById("milProject").value.trim();
        const from = document.getElementById("milFrom").value.trim();
        const to = document.getElementById("milTo").value.trim();
        const purpose = document.getElementById("milPurpose").value.trim();
        const { vehicle, rate, km, mileageAmt, parking, toll, pub, total } = updateMileagePreview();

        if (!claimDate || !from || !to || !purpose || total <= 0) {
            showToast("Please fill Date, From, To, Purpose, and Mileage/Transport amounts.", "warning");
            return;
        }

        const editingItem = state.mileage.find((r) => r.id === state.editingId.mileage);
        const file = document.getElementById("milFile").files[0];

        if ((parking > 0 || toll > 0 || pub > 0) && !file && (!editingItem || !editingItem.supp_doc_name)) {
            showToast("Supporting document is required when claiming Parking, Toll, or Public Transport.", "warning");
            return;
        }

        try {
            let docInfo = {
                name: editingItem?.supp_doc_name || "",
                path: editingItem?.supp_doc_path || "",
                url: editingItem?.supp_doc_url || ""
            };
            if (file) {
                docInfo = await window.AppSupabase.uploadSupportingDocument(file, currentClaim.id, "mileage");
            }

            const payload = {
                claim_id: currentClaim.id,
                claim_date: claimDate,
                vehicle_type: vehicle,
                inter_dept_charge_code: cc,
                project_code: project,
                route_from: from,
                route_to: to,
                purpose,
                mileage_km: km,
                rate_per_km: rate,
                mileage_amount: mileageAmt,
                parking_amount: parking,
                toll_amount: toll,
                public_transport_amount: pub,
                total_amount: total,
                supp_doc_name: docInfo.name,
                supp_doc_path: docInfo.path,
                supp_doc_url: docInfo.url
            };

            if (editingItem) {
                const { error } = await sb.from("claim_mileage").update(payload).eq("id", editingItem.id);
                if (error) throw error;
                state.editingId.mileage = null;
                showToast("Mileage item updated.", "success");
            } else {
                const { error } = await sb.from("claim_mileage").insert(payload);
                if (error) throw error;
                showToast("Mileage item saved.", "success");
            }

            await refreshAllClaimData();
        } catch (err) {
            showToast(err.message || "Failed to save mileage item.", "error");
        }
    }

    // =========================================================================
    // 5. TRAVELING CLAIMS
    // =========================================================================
    function renderTravelingTable() {
        const tbody = document.getElementById("travelTableBody");
        const editingItem = state.traveling.find((r) => r.id === state.editingId.traveling);
        let html = "";

        state.traveling.forEach((item, idx) => {
            if (item.id === state.editingId.traveling) return;
            const docCell = item.supp_doc_url
                ? `<a href="${escapeHtml(item.supp_doc_url)}" target="_blank" rel="noopener">${escapeHtml(item.supp_doc_name || "View")}</a>`
                : escapeHtml(item.supp_doc_name || "-");
            html += `
                <tr>
                    <td class="text-center">${idx + 1}.</td>
                    <td>${formatDateMY(item.claim_date)}</td>
                    <td>${escapeHtml(item.destination)}</td>
                    <td>${escapeHtml(item.inter_dept_charge_code || "-")}</td>
                    <td>${escapeHtml(item.project_code || "-")}</td>
                    <td>${escapeHtml(item.purpose)}</td>
                    <td class="text-right">${formatCurrency(item.transport_amount)}</td>
                    <td class="text-right">${formatCurrency(item.accommodation_amount)}</td>
                    <td class="text-right">${formatCurrency(item.meal_amount)}</td>
                    <td class="text-right">${formatCurrency(item.other_amount)}</td>
                    <td class="text-right">${formatCurrency(item.total_amount)}</td>
                    <td>${docCell}</td>
                    <td class="text-center" style="color: #b45309; font-weight: 700;">&#10004;</td>
                    <td class="text-center"><button type="button" class="btn btn-outline btn-xs" data-trv-edit="${item.id}">Edit</button></td>
                    <td class="text-center"><button type="button" class="btn btn-danger btn-xs" data-trv-del="${item.id}">Delete</button></td>
                </tr>`;
        });

        const nextIdx = editingItem ? state.traveling.findIndex((r) => r.id === editingItem.id) + 1 : state.traveling.length + 1;
        html += `
            <tr style="background: #f8fbff;">
                <td class="text-center">${nextIdx}.</td>
                <td><input type="date" id="trvDate" value="${editingItem ? editingItem.claim_date : defaultDateForClaim()}"></td>
                <td><input type="text" id="trvDest" value="${escapeHtml(editingItem?.destination || "")}" placeholder="e.g. Penang / JB"></td>
                <td class="charge-code-cell">
                    <input type="text" id="trvCc" value="${escapeHtml(editingItem?.inter_dept_charge_code || "")}" placeholder="Charge Code">
                    <div class="icon-actions-row">
                        <button type="button" class="icon-btn" data-cc-pick="trvCc">&#128269;</button>
                        <button type="button" class="icon-btn" data-cc-clear="trvCc">&#128465;</button>
                    </div>
                </td>
                <td><input type="text" id="trvProject" value="${escapeHtml(editingItem?.project_code || "")}" placeholder="Project"></td>
                <td><input type="text" id="trvPurpose" value="${escapeHtml(editingItem?.purpose || "")}" placeholder="Purpose"></td>
                <td><input type="number" id="trvTrans" step="0.01" min="0" value="${editingItem ? editingItem.transport_amount : ""}" placeholder="0.00"></td>
                <td><input type="number" id="trvAccom" step="0.01" min="0" value="${editingItem ? editingItem.accommodation_amount : ""}" placeholder="0.00"></td>
                <td><input type="number" id="trvMeal" step="0.01" min="0" value="${editingItem ? editingItem.meal_amount : ""}" placeholder="0.00"></td>
                <td><input type="number" id="trvOther" step="0.01" min="0" value="${editingItem ? editingItem.other_amount : ""}" placeholder="0.00"></td>
                <td><input type="text" id="trvTotalInput" readonly value="${editingItem ? Number(editingItem.total_amount).toFixed(2) : ""}"></td>
                <td class="file-upload-cell">
                    <input type="file" id="trvFile" accept=".pdf,.png,.jpg,.jpeg">
                    ${editingItem?.supp_doc_name ? `<div class="uploaded-file-tag">Saved: ${escapeHtml(editingItem.supp_doc_name)}</div>` : ""}
                </td>
                <td class="text-center" style="color: #b45309; font-weight: 700;">&#10004;</td>
                <td class="text-center" colspan="2">
                    <button type="button" class="btn btn-primary btn-sm" id="btnTrvSave">${editingItem ? "Update" : "Save"}</button>
                </td>
            </tr>`;

        tbody.innerHTML = html;

        const sum = state.traveling.reduce((acc, r) => acc + Number(r.total_amount || 0), 0);
        document.getElementById("travelTotalCell").textContent = formatCurrency(sum);

        ["trvTrans", "trvAccom", "trvMeal", "trvOther"].forEach((id) => {
            document.getElementById(id).addEventListener("input", () => {
                const total = round2(
                    (Number(document.getElementById("trvTrans").value) || 0) +
                    (Number(document.getElementById("trvAccom").value) || 0) +
                    (Number(document.getElementById("trvMeal").value) || 0) +
                    (Number(document.getElementById("trvOther").value) || 0)
                );
                document.getElementById("trvTotalInput").value = total > 0 ? total.toFixed(2) : "";
            });
        });

        document.getElementById("btnTrvSave").addEventListener("click", saveTravelingRow);
        tbody.querySelectorAll("[data-cc-pick]").forEach((b) => b.addEventListener("click", () => openChargeCodePicker(b.dataset.ccPick)));
        tbody.querySelectorAll("[data-cc-clear]").forEach((b) => b.addEventListener("click", () => {
            document.getElementById(b.dataset.ccClear).value = "";
        }));
        tbody.querySelectorAll("[data-trv-edit]").forEach((b) => b.addEventListener("click", () => {
            state.editingId.traveling = b.dataset.trvEdit;
            renderTravelingTable();
        }));
        tbody.querySelectorAll("[data-trv-del]").forEach((b) => b.addEventListener("click", () => deleteLineItem("claim_traveling", b.dataset.trvDel)));
    }

    async function saveTravelingRow() {
        const claimDate = document.getElementById("trvDate").value;
        const dest = document.getElementById("trvDest").value.trim();
        const cc = document.getElementById("trvCc").value.trim();
        const project = document.getElementById("trvProject").value.trim();
        const purpose = document.getElementById("trvPurpose").value.trim();
        const trans = round2(document.getElementById("trvTrans").value || 0);
        const accom = round2(document.getElementById("trvAccom").value || 0);
        const meal = round2(document.getElementById("trvMeal").value || 0);
        const other = round2(document.getElementById("trvOther").value || 0);
        const total = round2(trans + accom + meal + other);

        if (!claimDate || !dest || !purpose || total <= 0) {
            showToast("Please fill Date, Destination, Purpose, and at least one amount.", "warning");
            return;
        }

        const editingItem = state.traveling.find((r) => r.id === state.editingId.traveling);
        const file = document.getElementById("trvFile").files[0];

        try {
            let docInfo = {
                name: editingItem?.supp_doc_name || "",
                path: editingItem?.supp_doc_path || "",
                url: editingItem?.supp_doc_url || ""
            };
            if (file) {
                docInfo = await window.AppSupabase.uploadSupportingDocument(file, currentClaim.id, "traveling");
            }

            const payload = {
                claim_id: currentClaim.id,
                claim_date: claimDate,
                destination: dest,
                inter_dept_charge_code: cc,
                project_code: project,
                purpose,
                transport_amount: trans,
                accommodation_amount: accom,
                meal_amount: meal,
                other_amount: other,
                total_amount: total,
                supp_doc_name: docInfo.name,
                supp_doc_path: docInfo.path,
                supp_doc_url: docInfo.url
            };

            if (editingItem) {
                const { error } = await sb.from("claim_traveling").update(payload).eq("id", editingItem.id);
                if (error) throw error;
                state.editingId.traveling = null;
                showToast("Traveling item updated.", "success");
            } else {
                const { error } = await sb.from("claim_traveling").insert(payload);
                if (error) throw error;
                showToast("Traveling item saved.", "success");
            }

            await refreshAllClaimData();
        } catch (err) {
            showToast(err.message || "Failed to save traveling item.", "error");
        }
    }

    // =========================================================================
    // 6. STANDBY ALLOWANCE
    // =========================================================================
    function renderStandbyTable() {
        const tbody = document.getElementById("standbyTableBody");
        const editingItem = state.standby.find((r) => r.id === state.editingId.standby);
        let html = "";

        state.standby.forEach((item, idx) => {
            if (item.id === state.editingId.standby) return;
            const docCell = item.supp_doc_url
                ? `<a href="${escapeHtml(item.supp_doc_url)}" target="_blank" rel="noopener">${escapeHtml(item.supp_doc_name || "View")}</a>`
                : escapeHtml(item.supp_doc_name || "-");
            html += `
                <tr>
                    <td class="text-center">${idx + 1}.</td>
                    <td>${formatDateMY(item.claim_date)}</td>
                    <td>${escapeHtml(item.inter_dept_charge_code || "-")}</td>
                    <td>${escapeHtml(item.project_code || "-")}</td>
                    <td>${escapeHtml(item.description)}</td>
                    <td>${escapeHtml(item.time_from)}</td>
                    <td>${escapeHtml(item.time_to)}</td>
                    <td>${escapeHtml(item.day_type)}</td>
                    <td class="text-right">${Number(item.no_of_hrs).toFixed(2)}</td>
                    <td class="text-right">${formatCurrency(item.amount)}</td>
                    <td>${docCell}</td>
                    <td class="text-center" style="color: #b45309; font-weight: 700;">&#10004;</td>
                    <td class="text-center"><button type="button" class="btn btn-outline btn-xs" data-sb-edit="${item.id}">Edit</button></td>
                    <td class="text-center"><button type="button" class="btn btn-danger btn-xs" data-sb-del="${item.id}">Delete</button></td>
                </tr>`;
        });

        const nextIdx = editingItem ? state.standby.findIndex((r) => r.id === editingItem.id) + 1 : state.standby.length + 1;
        html += `
            <tr style="background: #f8fbff;">
                <td class="text-center">${nextIdx}.</td>
                <td><input type="date" id="sbDate" value="${editingItem ? editingItem.claim_date : defaultDateForClaim()}"></td>
                <td class="charge-code-cell">
                    <input type="text" id="sbCc" value="${escapeHtml(editingItem?.inter_dept_charge_code || "")}" placeholder="Charge Code">
                    <div class="icon-actions-row">
                        <button type="button" class="icon-btn" data-cc-pick="sbCc">&#128269;</button>
                        <button type="button" class="icon-btn" data-cc-clear="sbCc">&#128465;</button>
                    </div>
                </td>
                <td><input type="text" id="sbProject" value="${escapeHtml(editingItem?.project_code || "")}" placeholder="Project"></td>
                <td><input type="text" id="sbDesc" value="${escapeHtml(editingItem?.description || "")}" placeholder="Standby duty description"></td>
                <td><input type="text" id="sbFrom" value="${escapeHtml(editingItem?.time_from || "6:00 pm")}" placeholder="e.g. 6:00 pm"></td>
                <td><input type="text" id="sbTo" value="${escapeHtml(editingItem?.time_to || "8:00 am")}" placeholder="e.g. 8:00 am"></td>
                <td>
                    <select id="sbDayType">
                        ${DAY_TYPES.map((d) => `<option value="${d}" ${(editingItem?.day_type || "Normal Day") === d ? "selected" : ""}>${d}</option>`).join("")}
                    </select>
                </td>
                <td><input type="number" id="sbHrs" step="0.5" min="0" value="${editingItem ? editingItem.no_of_hrs : ""}" placeholder="0"></td>
                <td><input type="number" id="sbAmount" step="0.01" min="0" value="${editingItem ? editingItem.amount : ""}" placeholder="0.00"></td>
                <td class="file-upload-cell">
                    <input type="file" id="sbFile" accept=".pdf,.png,.jpg,.jpeg">
                    ${editingItem?.supp_doc_name ? `<div class="uploaded-file-tag">Saved: ${escapeHtml(editingItem.supp_doc_name)}</div>` : ""}
                </td>
                <td class="text-center" style="color: #b45309; font-weight: 700;">&#10004;</td>
                <td class="text-center" colspan="2">
                    <button type="button" class="btn btn-primary btn-sm" id="btnSbSave">${editingItem ? "Update" : "Save"}</button>
                </td>
            </tr>`;

        tbody.innerHTML = html;

        const sum = state.standby.reduce((acc, r) => acc + Number(r.amount || 0), 0);
        document.getElementById("standbyTotalCell").textContent = formatCurrency(sum);

        document.getElementById("btnSbSave").addEventListener("click", saveStandbyRow);
        tbody.querySelectorAll("[data-cc-pick]").forEach((b) => b.addEventListener("click", () => openChargeCodePicker(b.dataset.ccPick)));
        tbody.querySelectorAll("[data-cc-clear]").forEach((b) => b.addEventListener("click", () => {
            document.getElementById(b.dataset.ccClear).value = "";
        }));
        tbody.querySelectorAll("[data-sb-edit]").forEach((b) => b.addEventListener("click", () => {
            state.editingId.standby = b.dataset.sbEdit;
            renderStandbyTable();
        }));
        tbody.querySelectorAll("[data-sb-del]").forEach((b) => b.addEventListener("click", () => deleteLineItem("claim_standby", b.dataset.sbDel)));
    }

    async function saveStandbyRow() {
        const claimDate = document.getElementById("sbDate").value;
        const cc = document.getElementById("sbCc").value.trim();
        const project = document.getElementById("sbProject").value.trim();
        const desc = document.getElementById("sbDesc").value.trim();
        const timeFrom = document.getElementById("sbFrom").value.trim();
        const timeTo = document.getElementById("sbTo").value.trim();
        const dayType = document.getElementById("sbDayType").value;
        const hrs = round2(document.getElementById("sbHrs").value || 0);
        const amount = round2(document.getElementById("sbAmount").value || 0);

        if (!claimDate || !desc || amount <= 0) {
            showToast("Please fill Date, Description, and Allowance Amount.", "warning");
            return;
        }

        const editingItem = state.standby.find((r) => r.id === state.editingId.standby);
        const file = document.getElementById("sbFile").files[0];

        try {
            let docInfo = {
                name: editingItem?.supp_doc_name || "",
                path: editingItem?.supp_doc_path || "",
                url: editingItem?.supp_doc_url || ""
            };
            if (file) {
                docInfo = await window.AppSupabase.uploadSupportingDocument(file, currentClaim.id, "standby");
            }

            const payload = {
                claim_id: currentClaim.id,
                claim_date: claimDate,
                inter_dept_charge_code: cc,
                project_code: project,
                description: desc,
                time_from: timeFrom,
                time_to: timeTo,
                day_type: dayType,
                no_of_hrs: hrs,
                amount,
                supp_doc_name: docInfo.name,
                supp_doc_path: docInfo.path,
                supp_doc_url: docInfo.url
            };

            if (editingItem) {
                const { error } = await sb.from("claim_standby").update(payload).eq("id", editingItem.id);
                if (error) throw error;
                state.editingId.standby = null;
                showToast("Standby item updated.", "success");
            } else {
                const { error } = await sb.from("claim_standby").insert(payload);
                if (error) throw error;
                showToast("Standby item saved.", "success");
            }

            await refreshAllClaimData();
        } catch (err) {
            showToast(err.message || "Failed to save standby item.", "error");
        }
    }

    // =========================================================================
    // 7. SUMMARY & SHARED HELPERS
    // =========================================================================
    function renderSummary() {
        if (!currentClaim) return;
        const reimb = Number(currentClaim.reimbursement_total || 0);
        const dailyOt = Number(currentClaim.daily_total || 0) + Number(currentClaim.overtime_total || 0);
        const mileage = Number(currentClaim.mileage_total || 0);
        const travel = Number(currentClaim.traveling_total || 0);
        const standby = Number(currentClaim.standby_total || 0);
        const grand = Number(currentClaim.total_amount || 0);

        document.getElementById("sumReimb").textContent = formatCurrency(reimb);
        document.getElementById("sumDailyOt").textContent = formatCurrency(dailyOt);
        document.getElementById("sumMileage").textContent = formatCurrency(mileage);
        document.getElementById("sumTravel").textContent = formatCurrency(travel);
        document.getElementById("sumStandby").textContent = formatCurrency(standby);
        document.getElementById("sumGrandTotal").textContent = formatCurrency(grand);

        const overdue = isClaimOverdue(currentClaim.claim_month, currentClaim.claim_year);
        document.getElementById("overdueWarningBanner").style.display = overdue ? "flex" : "none";
    }

    async function deleteLineItem(table, id) {
        if (!confirm("Delete this claim line item?")) return;
        const { error } = await sb.from(table).delete().eq("id", id);
        if (error) {
            showToast(error.message, "error");
            return;
        }
        showToast("Item deleted.", "info");
        await refreshAllClaimData();
    }

    async function clearCategory(table, label) {
        if (!confirm(`Clear all ${label} items in this claim?`)) return;
        const { error } = await sb.from(table).delete().eq("claim_id", currentClaim.id);
        if (error) {
            showToast(error.message, "error");
            return;
        }
        showToast(`${label} cleared.`, "info");
        await refreshAllClaimData();
    }

    async function handleStep1Yes() {
        const bankName = document.getElementById("s1BankName").value.trim();
        const bankAcc = document.getElementById("s1BankAccount").value.trim();
        const month = Number(document.getElementById("s1Month").value);
        const year = Number(document.getElementById("s1Year").value);

        if (!bankName || !bankAcc) {
            showToast("Please fill in your Bank Name and Bank Account Number before proceeding.", "warning");
            return;
        }

        const btn = document.getElementById("btnStep1Yes");
        btn.disabled = true;

        try {
            if (bankName !== currentUser.bank_name || bankAcc !== currentUser.bank_account_number) {
                const { error: bankErr } = await sb
                    .from("interns")
                    .update({ bank_name: bankName, bank_account_number: bankAcc, updated_at: new Date().toISOString() })
                    .eq("id", currentUser.id);
                if (bankErr) throw bankErr;
                currentUser.bank_name = bankName;
                currentUser.bank_account_number = bankAcc;
                window.AppAuth.setSession(currentUser);
            }

            // Check existing non-rejected/non-cancelled claim for month/year
            const { data: existingList, error: findErr } = await sb
                .from("claims")
                .select("*")
                .eq("intern_id", currentUser.id)
                .eq("claim_month", month)
                .eq("claim_year", year)
                .not("status", "in", '("Rejected","Cancelled")');

            if (findErr) throw findErr;

            if (existingList && existingList.length > 0) {
                const existing = existingList[0];
                if (existing.status === "New" || existing.status === "Pending for Submission") {
                    currentClaim = existing;
                    showToast(`Loaded existing draft claim ${existing.claim_number} for ${getMonthName(month)} ${year}.`, "info");
                    showStep2Workspace();
                    await refreshAllClaimData();
                    return;
                } else {
                    showToast(
                        `Claim ${existing.claim_number} for ${getMonthName(month)} ${year} already exists with status "${existing.status}".`,
                        "warning"
                    );
                    return;
                }
            }

            // Create new claim
            const { data: created, error: createErr } = await sb
                .from("claims")
                .insert({
                    intern_id: currentUser.id,
                    claim_month: month,
                    claim_year: year,
                    status: "Pending for Submission",
                    date_applied: getTodayISO()
                })
                .select("*")
                .single();

            if (createErr) throw createErr;

            currentClaim = created;
            showToast(`Claim ${created.claim_number} created.`, "success");
            showStep2Workspace();
            await refreshAllClaimData();
        } catch (err) {
            showToast(err.message || "Could not start claim.", "error");
        } finally {
            btn.disabled = false;
        }
    }

    async function handleSendForApproval() {
        if (!currentClaim) return;

        if (Number(currentClaim.total_amount || 0) <= 0) {
            showToast("Please add at least one claim item before sending for approval.", "warning");
            return;
        }

        if (isClaimOverdue(currentClaim.claim_month, currentClaim.claim_year)) {
            showToast("Claims overdue more than 3 months strictly not allow to send for Approval.", "error");
            return;
        }

        const btn = document.getElementById("btnSendForApproval");
        btn.disabled = true;

        try {
            const { error } = await sb
                .from("claims")
                .update({
                    status: "Pending for Approval",
                    submission_date: getTodayISO(),
                    updated_at: new Date().toISOString()
                })
                .eq("id", currentClaim.id);

            if (error) throw error;

            showToast("Claim sent for approval! Opening printable form...", "success");
            window.location.href = `profile-details.html?id=${encodeURIComponent(currentClaim.id)}&print=1`;
        } catch (err) {
            showToast(err.message || "Submission failed.", "error");
            btn.disabled = false;
        }
    }

    document.addEventListener("DOMContentLoaded", async () => {
        currentUser = window.AppAuth.requireAuth();
        if (!currentUser) return;
        window.AppAuth.renderHeaderUser();

        sb = await window.AppSupabase.getClient();
        if (!sb) {
            showToast("Supabase is not configured. Returning to login.", "error");
            window.location.href = "index.html";
            return;
        }

        await loadChargeCodes();

        const params = new URLSearchParams(window.location.search);
        const editClaimId = params.get("claimId");

        if (editClaimId) {
            const { data: claim, error } = await sb
                .from("claims")
                .select("*")
                .eq("id", editClaimId)
                .eq("intern_id", currentUser.id)
                .single();

            if (error || !claim) {
                showToast("Claim not found.", "error");
                window.location.href = "edit-claims.html";
                return;
            }
            if (!["New", "Pending for Submission"].includes(claim.status)) {
                showToast("Claims sent for approval or verified cannot be edited.", "error");
                window.location.href = `profile-details.html?id=${encodeURIComponent(claim.id)}`;
                return;
            }
            currentClaim = claim;
            showStep2Workspace();
            await refreshAllClaimData();
        } else {
            renderStep1Profile();
        }

        // Step 1 Buttons
        document.getElementById("btnStep1Yes").addEventListener("click", handleStep1Yes);
        document.getElementById("btnStep1No").addEventListener("click", () => {
            window.location.href = "main.html";
        });

        // Tabs
        document.querySelectorAll(".claim-tab-btn").forEach((btn) => {
            btn.addEventListener("click", () => switchTab(btn.dataset.tab));
        });

        // Daily Claims live preview & submit
        document.getElementById("dailyEntitledDays").addEventListener("input", updateDailyAllowancePreview);
        document.getElementById("btnDailySubmit").addEventListener("click", saveDailyClaim);
        document.getElementById("btnDailyDelete").addEventListener("click", async () => {
            if (state.daily[0]) await deleteLineItem("claim_daily", state.daily[0].id);
        });

        // Clear buttons
        document.getElementById("btnReimbClear").addEventListener("click", () => clearCategory("claim_reimbursements", "Reimbursement Claims"));
        document.getElementById("btnOtClear").addEventListener("click", () => clearCategory("claim_overtime", "Overtime Claims"));
        document.getElementById("btnMileageClear").addEventListener("click", () => clearCategory("claim_mileage", "Mileage Claims"));
        document.getElementById("btnTravelClear").addEventListener("click", () => clearCategory("claim_traveling", "Traveling Claims"));
        document.getElementById("btnStandbyClear").addEventListener("click", () => clearCategory("claim_standby", "Standby Allowance"));

        // Send for Approval/Print
        document.getElementById("btnSendForApproval").addEventListener("click", handleSendForApproval);

        // Modals
        document.querySelectorAll("[data-close-modal]").forEach((btn) => {
            btn.addEventListener("click", () => closeModal(btn.getAttribute("data-close-modal")));
        });
    });
})();
