/**
 * Apply Claims Multi-Tab Workspace Logic
 * Supports Reimbursement, Daily Attendance & Allowance, Overtime, and Mileage claims + Summary / Send for Approval & Print
 */
(function () {
    const {
        escapeHtml,
        toSentenceCase,
        wireLiveSentenceCase,
        updateWallClock,
        formatVehicleTypeLabel,
        getMalaysianDayInfo,
        formatCurrentPunchTime,
        buildMonthAttendanceRows,
        computeAttendanceEntitlement,
        serializeMonthAttendanceRows,
        formatCurrency,
        round2,
        formatDateMY,
        getTodayISO,
        getMonthName,
        getDaysInMonth,
        isClaimOverdue,
        toMinutes24,
        format12Hour,
        parse12HourString,
        calculateOvertime,
        getStatusClass,
        showToast,
        populateMonthSelect,
        populateYearSelect
    } = window.AppUtils;

    const REIMBURSEMENT_TYPES = [
        "Handphone charges",
        "Medical Fees"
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

    // DB enum values kept for PostgreSQL CHECK constraint compatibility; display labels omit rates
    const VEHICLE_TYPES = [
        { value: "Car RM0.80", label: "Car", rate: 0.8 },
        { value: "Motorcycle RM0.50", label: "Motorcycle", rate: 0.5 },
        { value: "Public Transport", label: "Public Transport", rate: 0 }
    ];

    // Selectable status options on weekdays without a punch record
    const LEAVE_ATTENDANCE_OPTIONS = [
        { value: "Not Yet Started", label: "Not Yet Started" },
        { value: "Day Leave", label: "Day Leave" },
        { value: "Medical Leave", label: "Medical Leave" }
    ];

    const ENTITLED_STATUS_SET = new Set([
        "Work Day",
        "Off Day (Saturday)",
        "Rest Day (Sunday)",
        "Public Holiday"
    ]);

    let sb = null;
    let currentUser = null;
    let currentClaim = null;
    let liveClockTimer = null;

    let state = {
        managers: [],
        reimbursements: [],
        daily: [],
        attendanceRows: [],
        attendanceDirty: false,
        overtime: [],
        mileage: [],
        editingId: {
            reimbursement: null,
            overtime: null,
            mileage: null
        }
    };

    function closeModal(id) {
        const el = document.getElementById(id);
        if (el) el.classList.remove("open");
    }

    function wireSentenceCaseInput(inputEl) {
        wireLiveSentenceCase(inputEl);
    }

    /**
     * Ensures descriptions / purposes contain genuine words rather than gibberish like "aaaa" or "123".
     */
    function isMeaningfulText(str, minLetters = 3) {
        const clean = String(str || "").trim();
        if (clean.length < minLetters) return false;
        const lettersOnly = clean.replace(/[^a-zA-Z]/g, "").toLowerCase();
        if (lettersOnly.length < minLetters) return false;
        // Reject single character repeated (e.g. "aaaaa")
        if (/^([a-z])\1+$/i.test(lettersOnly)) return false;
        return true;
    }

    function isValidLocationText(str) {
        const clean = String(str || "").trim();
        if (clean.length < 2) return false;
        const alnum = clean.replace(/[^a-zA-Z0-9]/g, "");
        if (alnum.length < 2) return false;
        if (/^([a-z0-9])\1{2,}$/i.test(alnum)) return false;
        return true;
    }

    function normalizeKey(str) {
        return String(str || "")
            .trim()
            .toLowerCase()
            .replace(/\s+/g, " ");
    }

    function parseHHMMToMinutes(hhmm) {
        if (!hhmm || typeof hhmm !== "string") return null;
        const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
        if (!m) return null;
        const h = parseInt(m[1], 10);
        const min = parseInt(m[2], 10);
        if (h < 0 || h > 23 || min < 0 || min > 59) return null;
        return h * 60 + min;
    }

    function getCurrentHHMM() {
        const now = new Date();
        return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    }

    function isOutsideInternshipPeriod(isoDate) {
        if (!isoDate || !currentUser) return false;
        const start = currentUser.start_period ? String(currentUser.start_period).slice(0, 10) : null;
        const end = currentUser.end_period ? String(currentUser.end_period).slice(0, 10) : null;
        if (start && isoDate < start) return true;
        if (end && isoDate > end) return true;
        return false;
    }

    function getAttendanceStatusForDate(isoDate) {
        // Check live state.attendanceRows first, fallback to saved state.daily
        const row = state.attendanceRows.find((r) => r.isoDate === isoDate);
        if (row && row.status) return row.status;
        const saved = state.daily[0]?.timesheet_entries;
        if (Array.isArray(saved)) {
            const found = saved.find((e) => e && e.isoDate === isoDate);
            if (found && found.status) {
                return found.status === "Take Leave" ? "Day Leave" : found.status;
            }
        }
        return "";
    }

    /**
     * Date validation for Reimbursement, Overtime, and Mileage items.
     */
    function validateClaimItemDate(isoDate, categoryLabel, disallowOnLeaveDay = false) {
        if (!isoDate) {
            return `Please select a date for ${categoryLabel}.`;
        }
        const [y, m] = isoDate.split("-").map(Number);
        if (y !== Number(currentClaim.claim_year) || m !== Number(currentClaim.claim_month)) {
            return `${categoryLabel} date (${formatDateMY(isoDate)}) must be within ${getMonthName(currentClaim.claim_month)} ${currentClaim.claim_year}.`;
        }
        const today = getTodayISO();
        if (isoDate > today) {
            return `Cannot add ${categoryLabel.toLowerCase()} for a future date (${formatDateMY(isoDate)}).`;
        }
        const attStatus = getAttendanceStatusForDate(isoDate);
        if (attStatus === "Not Yet Started") {
            return `Cannot claim ${categoryLabel.toLowerCase()} on ${formatDateMY(isoDate)} because that date is marked as Not Yet Started in Daily Attendance.`;
        }
        if (disallowOnLeaveDay && (attStatus === "Day Leave" || attStatus === "Medical Leave")) {
            return `Cannot claim ${categoryLabel.toLowerCase()} on ${formatDateMY(isoDate)} because that date is marked as ${attStatus} in Daily Attendance.`;
        }
        return null;
    }

    function defaultDateForClaim() {
        if (!currentClaim) return getTodayISO();
        const yyyy = currentClaim.claim_year;
        const mm = String(currentClaim.claim_month).padStart(2, "0");
        const today = getTodayISO();
        const monthStart = `${yyyy}-${mm}-01`;
        const maxDay = getDaysInMonth(currentClaim.claim_month, yyyy);
        const monthEnd = `${yyyy}-${mm}-${String(maxDay).padStart(2, "0")}`;
        if (today >= monthStart && today <= monthEnd) {
            return today;
        }
        return monthStart;
    }

    async function loadRegisteredManagers() {
        const { data, error } = await sb
            .from("interns")
            .select("id, staff_id, full_name, department_name, role")
            .eq("role", "manager")
            .order("full_name");

        if (!error && Array.isArray(data)) {
            const seen = new Set();
            state.managers = data.filter((m) => {
                if (m.role !== "manager") return false;
                if (String(m.department_name || "").trim().toLowerCase() === "finance") return false;
                const name = (m.full_name || "").trim();
                if (!name || seen.has(name.toLowerCase())) return false;
                seen.add(name.toLowerCase());
                return true;
            });
        } else {
            state.managers = [];
        }
    }

    function renderStep1Profile() {
        document.getElementById("s1Name").textContent = currentUser.full_name;
        document.getElementById("s1Department").textContent = currentUser.department_name || "-";
        document.getElementById("s1Manager").textContent = currentUser.approval_manager || "-";
        document.getElementById("s1Salary").textContent = Number(currentUser.basic_salary || 0).toFixed(2);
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

    async function refreshAllClaimData() {
        const claimId = currentClaim.id;
        const [
            { data: claimRow },
            { data: reimbs },
            { data: daily },
            { data: ot },
            { data: mileage }
        ] = await Promise.all([
            sb.from("claims").select("*").eq("id", claimId).single(),
            sb.from("claim_reimbursements").select("*").eq("claim_id", claimId).order("created_at"),
            sb.from("claim_daily").select("*").eq("claim_id", claimId).order("created_at"),
            sb.from("claim_overtime").select("*").eq("claim_id", claimId).order("created_at"),
            sb.from("claim_mileage").select("*").eq("claim_id", claimId).order("created_at")
        ]);

        if (claimRow) currentClaim = claimRow;
        state.reimbursements = reimbs || [];
        state.daily = daily || [];
        state.overtime = ot || [];
        state.mileage = mileage || [];

        renderStep2Header();
        renderReimbursementTable();
        if (!state.attendanceDirty) {
            renderDailyPanel();
        }
        renderOvertimeTable();
        renderMileageTable();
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
            const hpCell = item.reimbursement_type === "Handphone charges" ? escapeHtml(item.hp_operator || "-") : "-";
            html += `
                <tr>
                    <td class="text-center">${idx + 1}.</td>
                    <td>${formatDateMY(item.claim_date)}</td>
                    <td>${escapeHtml(item.reimbursement_type)}</td>
                    <td>${escapeHtml(toSentenceCase(item.description))}</td>
                    <td class="reimb-hp-cell">${hpCell}</td>
                    <td class="text-right">${formatCurrency(item.amount)}</td>
                    <td class="text-right">${formatCurrency(item.total_amount)}</td>
                    <td>${docCell}</td>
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
                <td><input type="text" id="reimbDesc" value="${escapeHtml(toSentenceCase(editingItem?.description || ""))}" placeholder="Description"></td>
                <td class="reimb-hp-cell">
                    <select id="reimbHpOp" style="display: ${isHp ? "block" : "none"};">
                        <option value="">[Select HP Operator]</option>
                        ${HP_OPERATORS.map((op) => `<option value="${escapeHtml(op)}" ${editingItem?.hp_operator === op ? "selected" : ""}>${escapeHtml(op)}</option>`).join("")}
                    </select>
                    <span id="reimbHpNa" style="display: ${isHp ? "none" : "inline"}; color: #6b7280;">-</span>
                </td>
                <td><input type="number" id="reimbAmount" step="0.01" min="0" value="${editingItem ? editingItem.amount : ""}" placeholder="0.00"></td>
                <td><input type="text" id="reimbTotalInput" readonly value="${editingItem ? Number(editingItem.total_amount).toFixed(2) : ""}"></td>
                <td class="file-upload-cell">
                    <input type="file" id="reimbFile" accept=".pdf,.png,.jpg,.jpeg">
                    ${editingItem?.supp_doc_name ? `<div class="uploaded-file-tag">Saved: ${escapeHtml(editingItem.supp_doc_name)}</div>` : ""}
                </td>
                <td class="text-center" colspan="2">
                    <button type="button" class="btn btn-primary btn-sm" id="btnReimbSave">${editingItem ? "Update" : "Save"}</button>
                </td>
            </tr>`;

        tbody.innerHTML = html;

        const sum = state.reimbursements.reduce((acc, r) => acc + Number(r.total_amount || 0), 0);
        document.getElementById("reimbTotalCell").textContent = formatCurrency(sum);
        document.getElementById("reimbDescLabel").textContent = selectedType || "-";

        wireSentenceCaseInput(document.getElementById("reimbDesc"));

        const typeSel = document.getElementById("reimbType");
        const hpSel = document.getElementById("reimbHpOp");
        const hpNa = document.getElementById("reimbHpNa");
        const amtInput = document.getElementById("reimbAmount");
        const totInput = document.getElementById("reimbTotalInput");

        function syncHpColumnVisibility() {
            const val = typeSel.value;
            const hasSavedHp = state.reimbursements.some((r) => r.reimbursement_type === "Handphone charges");
            const showCol = val === "Handphone charges" || hasSavedHp;
            document.getElementById("reimbHpHeader").style.display = showCol ? "" : "none";
            document.getElementById("reimbFooterDescCell").colSpan = showCol ? 5 : 4;
            tbody.querySelectorAll(".reimb-hp-cell").forEach((cell) => {
                cell.style.display = showCol ? "" : "none";
            });
            if (val === "Handphone charges") {
                hpSel.style.display = "block";
                hpNa.style.display = "none";
            } else {
                hpSel.value = "";
                hpSel.style.display = "none";
                hpNa.style.display = "inline";
            }
        }

        typeSel.addEventListener("change", () => {
            document.getElementById("reimbDescLabel").textContent = typeSel.value || "-";
            syncHpColumnVisibility();
        });
        syncHpColumnVisibility();

        amtInput.addEventListener("input", () => {
            const v = Number(amtInput.value) || 0;
            totInput.value = v > 0 ? v.toFixed(2) : "";
        });

        document.getElementById("btnReimbSave").addEventListener("click", saveReimbursementRow);
        tbody.querySelectorAll("[data-reimb-edit]").forEach((b) => b.addEventListener("click", () => {
            state.editingId.reimbursement = b.dataset.reimbEdit;
            renderReimbursementTable();
        }));
        tbody.querySelectorAll("[data-reimb-del]").forEach((b) => b.addEventListener("click", () => deleteLineItem("claim_reimbursements", b.dataset.reimbDel)));
    }

    async function saveReimbursementRow() {
        const claimDate = document.getElementById("reimbDate").value;
        const type = document.getElementById("reimbType").value;
        const rawDesc = document.getElementById("reimbDesc").value;
        const desc = toSentenceCase(rawDesc || type);
        const hpOp = type === "Handphone charges" ? document.getElementById("reimbHpOp").value : "";
        const amount = round2(document.getElementById("reimbAmount").value);
        const file = document.getElementById("reimbFile").files[0];
        const editingItem = state.reimbursements.find((r) => r.id === state.editingId.reimbursement);

        if (!claimDate || !type || amount <= 0) {
            showToast("Please enter the date, reimbursement type, and amount.", "warning");
            return;
        }

        const dateErr = validateClaimItemDate(claimDate, "Reimbursement", false);
        if (dateErr) {
            showToast(dateErr, "warning");
            return;
        }

        if (!isMeaningfulText(desc, 3)) {
            showToast("Please enter a description for this reimbursement.", "warning");
            return;
        }

        if (amount > 5000) {
            showToast("Single receipt amount cannot exceed RM 5,000.00. Please check the amount entered.", "warning");
            return;
        }

        if (type === "Handphone charges" && !hpOp) {
            showToast("Please select an HP Operator for Handphone charges.", "warning");
            return;
        }

        if (!file && !editingItem?.supp_doc_name) {
            showToast("Please attach an official receipt for this reimbursement.", "warning");
            return;
        }

        // Prevent duplicate reimbursement rows
        const others = state.reimbursements.filter((r) => r.id !== editingItem?.id);
        if (type === "Handphone charges" && others.some((r) => r.reimbursement_type === "Handphone charges")) {
            showToast("Handphone charges have already been added for this month.", "warning");
            return;
        }

        const dupMedical = others.find(
            (r) =>
                r.reimbursement_type === type &&
                r.claim_date === claimDate &&
                (Number(r.amount) === amount || normalizeKey(r.description) === normalizeKey(desc))
        );
        if (dupMedical) {
            showToast(`This ${type} entry on ${formatDateMY(claimDate)} has already been added.`, "warning");
            return;
        }

        if (file && others.some((r) => r.supp_doc_name && normalizeKey(r.supp_doc_name) === normalizeKey(file.name))) {
            showToast(`Receipt file "${file.name}" is already attached to another reimbursement item.`, "warning");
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
                description: desc,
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
    // 2. DAILY CLAIMS & DAILY ATTENDANCE SYSTEM
    // =========================================================================
    function evaluateAttendanceSummary() {
        const basicSalary = Number(currentUser.basic_salary || 1200);
        const totalMonthDays = getDaysInMonth(currentClaim.claim_month, currentClaim.claim_year);
        const stats = computeAttendanceEntitlement(state.attendanceRows, basicSalary, totalMonthDays);

        let summaryHtml =
            `Entitled Days: <strong>${stats.entitledDays}</strong> / ${totalMonthDays} ` +
            `(Work Days: <strong>${stats.workDays}</strong>, Weekend/PH: <strong>${stats.entitledCalendarDays}</strong>, ` +
            `Day Leave: <strong>${stats.dayLeaveCount}</strong>, Medical Leave: <strong>${stats.medicalLeaveCount}</strong>`;
        if (stats.notStartedDays > 0) {
            summaryHtml += `, Not Yet Started: <strong>${stats.notStartedDays}</strong>`;
        }
        if (stats.inProgressDays > 0) {
            summaryHtml += `, <span style="color:#b45309;font-weight:600;">Awaiting Punch Out: ${stats.inProgressDays}</span>`;
        }
        if (stats.absentDays > 0) {
            summaryHtml += `, Absent: <strong>${stats.absentDays}</strong>`;
        }
        summaryHtml += `)`;

        const summaryEl = document.getElementById("dailyTsSummaryText");
        if (summaryEl) summaryEl.innerHTML = summaryHtml;

        const entitledInput = document.getElementById("dailyEntitledDays");
        if (entitledInput) {
            entitledInput.value = stats.entitledDays;
        }
        updateDailyAllowancePreview(stats.entitledDays);
        return stats;
    }

    function updatePunchBarUI() {
        const bar = document.getElementById("attendancePunchBar");
        if (!bar || !currentClaim) return;

        const todayISO = getTodayISO();
        const todayRow = state.attendanceRows.find((r) => r.isoDate === todayISO);
        if (!todayRow) {
            bar.style.display = "none";
            return;
        }

        bar.style.display = "flex";
        document.getElementById("attendancePunchDate").textContent = `Today (${todayRow.displayDate}, ${todayRow.dayName})`;

        const stateEl = document.getElementById("attendanceTodayState");
        const btnIn = document.getElementById("btnClockIn");
        const btnOut = document.getElementById("btnClockOut");
        const punchDescEl = document.getElementById("attendancePunchDesc");

        if (todayRow.lockReason === "holiday" || todayRow.lockReason === "weekend") {
            stateEl.textContent = `${todayRow.status}${todayRow.holidayName ? ` (${todayRow.holidayName})` : ""}`;
            if (punchDescEl) punchDescEl.style.display = "none";
            btnIn.disabled = true;
            btnOut.disabled = true;
            return;
        }

        if (todayRow.status === "Day Leave" || todayRow.status === "Medical Leave" || todayRow.status === "Not Yet Started") {
            stateEl.textContent = `Status: ${todayRow.status}`;
            if (punchDescEl) punchDescEl.style.display = "none";
            btnIn.disabled = true;
            btnOut.disabled = true;
            return;
        }

        if (!todayRow.checkIn) {
            stateEl.textContent = "Status: Absent — click Punch In to start work";
            if (punchDescEl) punchDescEl.style.display = "none";
            btnIn.disabled = false;
            btnOut.disabled = true;
        } else if (!todayRow.checkOut) {
            stateEl.textContent = `Status: Work Day (Time In: ${todayRow.checkIn} — write job description & Punch Out)`;
            if (punchDescEl) {
                punchDescEl.style.display = "";
                punchDescEl.disabled = false;
                if (document.activeElement !== punchDescEl) {
                    punchDescEl.value = todayRow.description || "";
                }
            }
            btnIn.disabled = true;
            btnOut.disabled = false;
        } else {
            stateEl.textContent = `Status: Work Day (In: ${todayRow.checkIn} | Out: ${todayRow.checkOut})`;
            if (punchDescEl) punchDescEl.style.display = "none";
            btnIn.disabled = true;
            btnOut.disabled = true;
        }
    }

    function startLiveClock() {
        if (liveClockTimer) clearInterval(liveClockTimer);
        const tick = () => {
            const now = new Date();
            const el = document.getElementById("attendanceLiveClock");
            if (el) {
                el.textContent = now.toLocaleTimeString("en-MY", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
            }
            const wallEl = document.getElementById("attendanceWallClock");
            if (wallEl) {
                updateWallClock(wallEl, now);
            }
        };
        tick();
        liveClockTimer = setInterval(tick, 1000);
    }

    async function persistPunchImmediately() {
        const stats = evaluateAttendanceSummary();
        const { basicSalary, totalMonthDays, days, amount } = updateDailyAllowancePreview(stats.entitledDays);
        const timesheetEntries = serializeMonthAttendanceRows(state.attendanceRows);
        const existing = state.daily[0] || null;
        const midDate = `${currentClaim.claim_year}-${String(currentClaim.claim_month).padStart(2, "0")}-15`;

        const payload = {
            claim_id: currentClaim.id,
            claim_date: midDate,
            description: toSentenceCase(`${days} days`),
            request_by: currentUser.staff_id,
            time_from: "9:00 am",
            time_to: "6:00 pm",
            day_type: "Daily Entitled",
            basic_allowance: basicSalary,
            entitled_days: days,
            total_month_days: totalMonthDays,
            amount,
            timesheet_entries: timesheetEntries
        };

        if (existing) {
            const { data, error } = await sb.from("claim_daily").update(payload).eq("id", existing.id).select("*").single();
            if (error) throw error;
            if (data) state.daily = [data];
        } else {
            const { data, error } = await sb.from("claim_daily").insert(payload).select("*").single();
            if (error) throw error;
            if (data) state.daily = [data];
        }
    }

    async function handleLiveClockPunch(type) {
        const todayISO = getTodayISO();
        const todayRow = state.attendanceRows.find((r) => r.isoDate === todayISO);
        if (!todayRow || todayRow.lockReason === "holiday" || todayRow.lockReason === "weekend") return;

        const btnIn = document.getElementById("btnClockIn");
        const btnOut = document.getElementById("btnClockOut");
        const punchDescEl = document.getElementById("attendancePunchDesc");

        if (type === "out") {
            if (!todayRow.checkIn) {
                showToast("Please Punch In first.", "warning");
                return;
            }
            if (todayRow.checkOut) {
                showToast("You have already Punched Out today.", "warning");
                return;
            }
            const rawDesc = (punchDescEl && punchDescEl.value) ? punchDescEl.value : (todayRow.description || "");
            const cleanDesc = toSentenceCase(rawDesc);
            if (!cleanDesc) {
                showToast("Please write today's daily job description before punching out.", "warning");
                if (punchDescEl && punchDescEl.style.display !== "none") {
                    punchDescEl.focus();
                } else {
                    const rowInp = document.querySelector(`.daily-ts-desc[data-iso-ref="${todayISO}"]`);
                    if (rowInp) rowInp.focus();
                }
                return;
            }
            todayRow.description = cleanDesc;
            if (punchDescEl) punchDescEl.value = cleanDesc;
        }

        if (btnIn) btnIn.disabled = true;
        if (btnOut) btnOut.disabled = true;

        try {
            const nowStr = formatCurrentPunchTime();
            if (type === "in") {
                if (todayRow.checkIn) {
                    showToast("You have already Punched In today.", "warning");
                    return;
                }
                todayRow.status = "Work Day";
                todayRow.checkIn = nowStr;
                await persistPunchImmediately();
                showToast(`Punched In at ${nowStr}.`, "success");
            } else if (type === "out") {
                todayRow.status = "Work Day";
                todayRow.checkOut = nowStr;
                await persistPunchImmediately();
                showToast(`Punched Out at ${nowStr}.`, "success");
            }
        } catch (err) {
            showToast(err.message || "Attendance punch failed.", "error");
        } finally {
            renderAttendanceTableRows();
            updatePunchBarUI();
            evaluateAttendanceSummary();
        }
    }

    function renderAttendanceTableRows() {
        const tbody = document.getElementById("dailyTimesheetBody");
        if (!tbody) return;

        // Find earliest date in this month with an actual Work Day punch
        let earliestPunchISO = "";
        state.attendanceRows.forEach((r) => {
            if ((r.checkIn || r.checkOut) && (!earliestPunchISO || r.isoDate < earliestPunchISO)) {
                earliestPunchISO = r.isoDate;
            }
        });

        tbody.innerHTML = state.attendanceRows
            .map((row, idx) => {
                const timeInText = row.checkIn ? escapeHtml(row.checkIn) : "-";
                const timeOutText = row.checkOut ? escapeHtml(row.checkOut) : "-";

                // Allow weekend/public-holiday rows before the first punched work day (or currently Not Yet Started)
                // to toggle between their calendar status and "Not Yet Started"
                const canToggleCalendarNotStarted =
                    row.lockReason !== "future" &&
                    row.isCalendarOffDay &&
                    (row.status === "Not Yet Started" || !earliestPunchISO || row.isoDate < earliestPunchISO);

                if (row.locked && !canToggleCalendarNotStarted) {
                    const allowEditDesc = row.lockReason === "workday_complete";
                    return `
                        <tr class="attendance-row-locked" data-iso-date="${escapeHtml(row.isoDate)}" data-row-idx="${idx}">
                            <td>${escapeHtml(row.displayDate)}</td>
                            <td>${escapeHtml(row.dayName)}</td>
                            <td><strong>${escapeHtml(row.status)}</strong></td>
                            <td class="text-center">${timeInText}</td>
                            <td class="text-center">${timeOutText}</td>
                            <td>
                                <input type="text" class="daily-ts-desc" data-row-idx="${idx}" value="${escapeHtml(row.description)}" ${allowEditDesc ? "" : "readonly disabled"} style="width: 100%;" placeholder="Enter daily job description...">
                            </td>
                        </tr>`;
                }

                if (canToggleCalendarNotStarted) {
                    const calLabel = row.calendarStatus || "Weekend / Holiday";
                    const isNotStarted = row.status === "Not Yet Started";
                    return `
                        <tr class="${isNotStarted ? "" : "attendance-row-locked"}" data-iso-date="${escapeHtml(row.isoDate)}" data-row-idx="${idx}">
                            <td>${escapeHtml(row.displayDate)}</td>
                            <td>${escapeHtml(row.dayName)}</td>
                            <td>
                                <select class="daily-ts-status" data-row-idx="${idx}" style="width: 100%;">
                                    <option value="${escapeHtml(calLabel)}" ${!isNotStarted ? "selected" : ""}>${escapeHtml(calLabel)}</option>
                                    <option value="Not Yet Started" ${isNotStarted ? "selected" : ""}>Not Yet Started</option>
                                </select>
                            </td>
                            <td class="text-center">-</td>
                            <td class="text-center">-</td>
                            <td>
                                <input type="text" class="daily-ts-desc" data-row-idx="${idx}" style="width: 100%;" value="${escapeHtml(row.description)}" readonly disabled placeholder="-">
                            </td>
                        </tr>`;
                }

                const hasPunch = Boolean(row.checkIn);
                const isLeave = row.status === "Day Leave" || row.status === "Medical Leave";
                const isNotStarted = row.status === "Not Yet Started";
                const placeholder = isLeave
                    ? "Enter leave reason..."
                    : isNotStarted
                    ? "-"
                    : hasPunch && !row.checkOut
                    ? "Write daily job description to Punch Out..."
                    : hasPunch
                    ? "Enter daily job description..."
                    : row.isToday
                    ? "Punch In first — write job description when punching out"
                    : "-";

                const statusOptionsHtml = hasPunch
                    ? `<option value="Work Day" selected>Work Day</option>`
                    : `<option value="" ${!row.status ? "selected" : ""}>Absent</option>` +
                      LEAVE_ATTENDANCE_OPTIONS.map(
                          (opt) =>
                              `<option value="${escapeHtml(opt.value)}" ${row.status === opt.value ? "selected" : ""}>${escapeHtml(opt.label)}</option>`
                      ).join("");

                const leaveUploadHtml = isLeave
                    ? `<div class="leave-attach-bar">
                        <span>Supporting file / image (optional):</span>
                        <input type="file" class="daily-leave-file" data-row-idx="${idx}" accept=".pdf,.png,.jpg,.jpeg,.webp">
                        ${
                            row.docUrl
                                ? `<a href="${escapeHtml(row.docUrl)}" target="_blank" rel="noopener" class="leave-attach-link">${escapeHtml(row.docName || "View attachment")}</a>
                                   <button type="button" class="btn btn-outline btn-xs daily-leave-remove-doc" data-row-idx="${idx}">Remove</button>`
                                : row.docName
                                ? `<span>${escapeHtml(row.docName)}</span>`
                                : ""
                        }
                    </div>`
                    : "";

                return `
                    <tr data-iso-date="${escapeHtml(row.isoDate)}" data-row-idx="${idx}">
                        <td>${escapeHtml(row.displayDate)}</td>
                        <td>${escapeHtml(row.dayName)}</td>
                        <td>
                            <select class="daily-ts-status" data-row-idx="${idx}" style="width: 100%;" ${hasPunch ? "disabled" : ""}>
                                ${statusOptionsHtml}
                            </select>
                        </td>
                        <td class="text-center">${timeInText}</td>
                        <td class="text-center">${timeOutText}</td>
                        <td>
                            <input type="text" class="daily-ts-desc" data-row-idx="${idx}" data-iso-ref="${escapeHtml(row.isoDate)}" style="width: 100%;" value="${escapeHtml(isNotStarted ? "" : row.description)}" placeholder="${placeholder}" ${!row.status || isNotStarted ? "readonly disabled" : ""}>
                            ${leaveUploadHtml}
                        </td>
                    </tr>`;
            })
            .join("");

        tbody.querySelectorAll(".daily-ts-status").forEach((sel) => {
            sel.addEventListener("change", () => {
                const idx = Number(sel.dataset.rowIdx);
                const row = state.attendanceRows[idx];
                if (!row) return;
                const prevStatus = row.status;
                const nextStatus = sel.value;

                if (nextStatus === "Not Yet Started") {
                    // Check if row idx or any earlier row has a work punch or claim item
                    for (let i = 0; i <= idx; i++) {
                        const r = state.attendanceRows[i];
                        if (!r || r.lockReason === "future") continue;
                        if (r.checkIn || r.checkOut) {
                            showToast(
                                `Cannot mark ${row.displayDate} as Not Yet Started because ${r.displayDate} already has a punch record.`,
                                "warning"
                            );
                            sel.value = prevStatus || (row.isCalendarOffDay ? row.calendarStatus : "");
                            return;
                        }
                        const hasReimb = state.reimbursements.some((x) => x.claim_date === r.isoDate);
                        const hasOt = state.overtime.some((x) => x.claim_date === r.isoDate);
                        const hasMil = state.mileage.some((x) => x.claim_date === r.isoDate);
                        if (hasReimb || hasOt || hasMil) {
                            const kind = hasOt ? "Overtime" : hasMil ? "Mileage" : "Reimbursement";
                            showToast(
                                `Cannot mark ${row.displayDate} as Not Yet Started because ${r.displayDate} already has a ${kind} claim.`,
                                "warning"
                            );
                            sel.value = prevStatus || (row.isCalendarOffDay ? row.calendarStatus : "");
                            return;
                        }
                    }

                    // Automatically cascade "Not Yet Started" to this date and all dates before it
                    for (let i = 0; i <= idx; i++) {
                        const r = state.attendanceRows[i];
                        if (!r || r.lockReason === "future") continue;
                        r.status = "Not Yet Started";
                        r.locked = false;
                        r.lockReason = null;
                        r.docName = "";
                        r.docPath = "";
                        r.docUrl = "";
                        r.description = "";
                    }

                    if (idx > 0) {
                        showToast(
                            `Marked ${state.attendanceRows[0].displayDate} to ${row.displayDate} as Not Yet Started.`,
                            "info"
                        );
                    }
                    state.attendanceDirty = true;
                    renderAttendanceTableRows();
                    updatePunchBarUI();
                    evaluateAttendanceSummary();
                    return;
                }

                if (nextStatus === "Day Leave" || nextStatus === "Medical Leave") {
                    const hasOt = state.overtime.some((o) => o.claim_date === row.isoDate);
                    const hasMil = state.mileage.some((m) => m.claim_date === row.isoDate);
                    if (hasOt || hasMil) {
                        showToast(
                            `${row.displayDate} already has an ${hasOt ? "Overtime" : "Mileage"} claim. Delete that claim before marking ${nextStatus}.`,
                            "warning"
                        );
                        sel.value = prevStatus || "";
                        return;
                    }
                } else {
                    row.docName = "";
                    row.docPath = "";
                    row.docUrl = "";
                }

                if (row.isCalendarOffDay && nextStatus === row.calendarStatus) {
                    row.status = row.calendarStatus;
                    row.description = row.defaultCalendarDesc || "";
                    row.locked = true;
                    row.lockReason = row.isPublicHoliday ? "holiday" : "weekend";
                } else {
                    row.status = nextStatus;
                }

                // If changing this date away from "Not Yet Started", any later dates still marked
                // "Not Yet Started" automatically revert to their normal weekday/weekend status
                if (prevStatus === "Not Yet Started") {
                    for (let j = idx + 1; j < state.attendanceRows.length; j++) {
                        const later = state.attendanceRows[j];
                        if (!later || later.lockReason === "future") continue;
                        if (later.status === "Not Yet Started") {
                            if (later.isCalendarOffDay) {
                                later.status = later.calendarStatus;
                                later.description = later.defaultCalendarDesc || "";
                                later.locked = true;
                                later.lockReason = later.isPublicHoliday ? "holiday" : "weekend";
                            } else {
                                later.status = "";
                                later.locked = false;
                                later.lockReason = null;
                            }
                        }
                    }
                }

                state.attendanceDirty = true;
                renderAttendanceTableRows();
                updatePunchBarUI();
                evaluateAttendanceSummary();
            });
        });

        tbody.querySelectorAll(".daily-ts-desc").forEach((inp) => {
            if (inp.disabled) return;
            wireLiveSentenceCase(inp, (val) => {
                const row = state.attendanceRows[Number(inp.dataset.rowIdx)];
                if (!row) return;
                row.description = val;
                state.attendanceDirty = true;
                if (row.isToday) {
                    const punchDescEl = document.getElementById("attendancePunchDesc");
                    if (punchDescEl && document.activeElement !== punchDescEl) {
                        punchDescEl.value = val;
                    }
                }
            });
        });

        tbody.querySelectorAll(".daily-leave-file").forEach((fileInp) => {
            fileInp.addEventListener("change", async () => {
                const idx = Number(fileInp.dataset.rowIdx);
                const row = state.attendanceRows[idx];
                const file = fileInp.files && fileInp.files[0];
                if (!row || !file) return;
                fileInp.disabled = true;
                try {
                    const docInfo = await window.AppSupabase.uploadSupportingDocument(file, currentClaim.id, "leave");
                    row.docName = docInfo.name;
                    row.docPath = docInfo.path;
                    row.docUrl = docInfo.url;
                    state.attendanceDirty = true;
                    showToast(`Uploaded "${docInfo.name}" for ${row.displayDate}.`, "success");
                } catch (err) {
                    showToast(err.message || "Failed to upload file.", "error");
                } finally {
                    renderAttendanceTableRows();
                }
            });
        });

        tbody.querySelectorAll(".daily-leave-remove-doc").forEach((rmBtn) => {
            rmBtn.addEventListener("click", () => {
                const idx = Number(rmBtn.dataset.rowIdx);
                const row = state.attendanceRows[idx];
                if (!row) return;
                row.docName = "";
                row.docPath = "";
                row.docUrl = "";
                state.attendanceDirty = true;
                renderAttendanceTableRows();
                showToast(`Attachment removed for ${row.displayDate}.`, "info");
            });
        });
    }

    function validateAttendanceBeforeSave(requireTodayPunchOut = true) {
        for (const row of state.attendanceRows) {
            if (row.lockReason === "future" || row.lockReason === "holiday" || row.lockReason === "weekend") continue;
            if (!row.status) continue;

            if (row.status === "Work Day") {
                if (row.isToday && !requireTodayPunchOut && row.checkIn && !row.checkOut) {
                    continue;
                }
                if (!row.checkIn || !row.checkOut) {
                    return `Punch Out is missing on ${row.displayDate}. Both Punch In and Punch Out are required for a Work Day.`;
                }
                if (!toSentenceCase(row.description)) {
                    return `Please write the daily job description for ${row.displayDate}.`;
                }
            } else if (row.status === "Not Yet Started") {
                if (
                    state.reimbursements.some((x) => x.claim_date === row.isoDate) ||
                    state.overtime.some((o) => o.claim_date === row.isoDate) ||
                    state.mileage.some((m) => m.claim_date === row.isoDate)
                ) {
                    return `${row.displayDate} cannot be marked as Not Yet Started because a claim item exists on that date.`;
                }
            } else if (row.status === "Day Leave" || row.status === "Medical Leave") {
                if (state.overtime.some((o) => o.claim_date === row.isoDate) || state.mileage.some((m) => m.claim_date === row.isoDate)) {
                    return `${row.displayDate} cannot be marked as ${row.status} because an Overtime or Mileage claim exists on that date.`;
                }
            }
        }
        return null;
    }

    function downloadDailyTimesheetCsv() {
        const entries = serializeMonthAttendanceRows(state.attendanceRows);
        const lines = [
            `"Intern Name","${currentUser.full_name.replace(/"/g, '""')}"`,
            `"Staff ID","${currentUser.staff_id}"`,
            `"Month","${getMonthName(currentClaim.claim_month)} ${currentClaim.claim_year}"`,
            `"Approval Manager","${(currentUser.approval_manager || "").replace(/"/g, '""')}"`,
            "",
            `"Date","Day","Status","Time In","Time Out","Daily Job Description / Remarks","Attachment"`
        ];

        entries.forEach((e) => {
            lines.push(
                `"${e.displayDate}","${e.dayName}","${e.status || "Absent"}","${e.checkIn || "-"}","${e.checkOut || "-"}","${(e.description || "").replace(/"/g, '""')}","${(e.docName || "").replace(/"/g, '""')}"`
            );
        });

        const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `attendance-${currentUser.staff_id}-${getMonthName(currentClaim.claim_month)}-${currentClaim.claim_year}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
    }

    function renderDailyPanel() {
        const basicSalary = Number(currentUser.basic_salary || 1200);
        const totalMonthDays = getDaysInMonth(currentClaim.claim_month, currentClaim.claim_year);
        const existing = state.daily[0] || null;

        document.getElementById("dailyBasicAllowance").value = formatCurrency(basicSalary);
        document.getElementById("dailyTotalMonthDays").value = totalMonthDays;
        document.getElementById("dailyEntitledDays").max = totalMonthDays;

        document.getElementById("dailyTimesheetSubtitle").textContent =
            `${getMonthName(currentClaim.claim_month)} ${currentClaim.claim_year} — punch in and punch out daily; weekends & public holidays are auto-detected`;

        state.attendanceRows = buildMonthAttendanceRows(
            currentClaim.claim_month,
            currentClaim.claim_year,
            existing?.timesheet_entries,
            currentUser.start_period
        );

        renderAttendanceTableRows();
        startLiveClock();
        updatePunchBarUI();
        evaluateAttendanceSummary();
    }

    function updateDailyAllowancePreview(forcedEntitledDays) {
        const basicSalary = Number(currentUser.basic_salary || 1200);
        const totalMonthDays = getDaysInMonth(currentClaim.claim_month, currentClaim.claim_year);
        const days = Math.max(
            0,
            forcedEntitledDays !== undefined
                ? Number(forcedEntitledDays)
                : Number(document.getElementById("dailyEntitledDays").value) || 0
        );
        const clampedDays = Math.min(days, totalMonthDays);
        const amount =
            clampedDays === totalMonthDays
                ? round2(basicSalary)
                : round2((basicSalary * clampedDays) / totalMonthDays);
        document.getElementById("dailyTotalAllowance").textContent = `RM ${formatCurrency(amount)}`;
        return { basicSalary, totalMonthDays, days: clampedDays, amount };
    }

    async function saveDailyClaim() {
        const validationErr = validateAttendanceBeforeSave(false);
        if (validationErr) {
            showToast(validationErr, "warning");
            return;
        }

        const stats = evaluateAttendanceSummary();
        const { basicSalary, totalMonthDays, days, amount } = updateDailyAllowancePreview(stats.entitledDays);
        const existing = state.daily[0] || null;
        const timesheetEntries = serializeMonthAttendanceRows(state.attendanceRows);

        const btn = document.getElementById("btnDailySubmit");
        if (btn) btn.disabled = true;

        try {
            const midDate = `${currentClaim.claim_year}-${String(currentClaim.claim_month).padStart(2, "0")}-15`;
            const payload = {
                claim_id: currentClaim.id,
                claim_date: midDate,
                description: toSentenceCase(`${days} days`),
                request_by: currentUser.staff_id,
                time_from: "9:00 am",
                time_to: "6:00 pm",
                day_type: "Daily Entitled",
                basic_allowance: basicSalary,
                entitled_days: days,
                total_month_days: totalMonthDays,
                amount,
                timesheet_entries: timesheetEntries
            };

            if (existing) {
                const { error } = await sb.from("claim_daily").update(payload).eq("id", existing.id);
                if (error) throw error;
            } else {
                const { error } = await sb.from("claim_daily").insert(payload);
                if (error) throw error;
            }

            state.attendanceDirty = false;
            showToast("Daily claim and attendance progress saved.", "success");
            await refreshAllClaimData();
        } catch (err) {
            showToast(err.message || "Failed to save daily claim.", "error");
        } finally {
            if (btn) btn.disabled = false;
        }
    }

    async function resetDailyClaim() {
        if (!confirm("Reset Daily Claims and all attendance entries for this month?")) return;
        const btn = document.getElementById("btnDailyReset");
        if (btn) btn.disabled = true;

        try {
            if (state.daily[0]) {
                const { error } = await sb.from("claim_daily").delete().eq("id", state.daily[0].id);
                if (error) throw error;
            }
            state.attendanceDirty = false;
            await refreshAllClaimData();
            showToast("Daily claim and attendance reset.", "success");
        } catch (err) {
            showToast(err.message || "Failed to reset daily claim.", "error");
        } finally {
            if (btn) btn.disabled = false;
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
            const calInfo = getMalaysianDayInfo(item.claim_date);
            const dayTypeLabel = calInfo.isPublicHoliday
                ? `${escapeHtml(item.day_type)} (${escapeHtml(calInfo.holidayName)})`
                : escapeHtml(item.day_type);
            html += `
                <tr>
                    <td class="text-center">${idx + 1}.</td>
                    <td>${formatDateMY(item.claim_date)}</td>
                    <td>${escapeHtml(toSentenceCase(item.description))}</td>
                    <td>${escapeHtml(item.request_by)}</td>
                    <td>${escapeHtml(item.time_from)}</td>
                    <td>${escapeHtml(item.time_to)}</td>
                    <td>${dayTypeLabel}</td>
                    <td class="text-right">${Number(item.rest_time_hrs).toFixed(2)}</td>
                    <td class="text-right">${Number(item.no_of_hrs).toFixed(2)}</td>
                    <td class="text-right">${formatCurrency(item.hourly_wage)}</td>
                    <td class="text-right">${formatCurrency(item.ot_allowance_per_hr)}</td>
                    <td class="text-right">${formatCurrency(item.amount)}</td>
                    <td>${docCell}</td>
                    <td class="text-center"><button type="button" class="btn btn-outline btn-xs" data-ot-edit="${item.id}">Edit</button></td>
                    <td class="text-center"><button type="button" class="btn btn-danger btn-xs" data-ot-del="${item.id}">Delete</button></td>
                </tr>`;
        });

        const nextIdx = editingItem ? state.overtime.findIndex((r) => r.id === editingItem.id) + 1 : state.overtime.length + 1;
        const initialDate = editingItem ? editingItem.claim_date : defaultDateForClaim();
        const initialDayInfo = getMalaysianDayInfo(initialDate);
        const tFrom = parse12HourString(editingItem?.time_from || (initialDayInfo.otDayType === "Normal Day" ? "6:00 pm" : "9:00 am"));
        const tTo = parse12HourString(editingItem?.time_to || (initialDayInfo.otDayType === "Normal Day" ? "8:00 pm" : "1:00 pm"));
        const salaryDefault = editingItem ? editingItem.basic_salary_used : Number(currentUser.basic_salary || 1200);

        const defaultReqBy = editingItem?.request_by ||
            (state.managers.some((m) => m.full_name === currentUser.approval_manager) ? currentUser.approval_manager : "");

        html += `
            <tr style="background: #f8fbff;">
                <td class="text-center">${nextIdx}.</td>
                <td>
                    <input type="date" id="otDate" value="${initialDate}">
                </td>
                <td><input type="text" id="otDesc" value="${escapeHtml(toSentenceCase(editingItem?.description || ""))}" placeholder="Task description"></td>
                <td>
                    <select id="otRequestBy">
                        <option value="">[Select Manager]</option>
                        ${state.managers
                            .map(
                                (m) =>
                                    `<option value="${escapeHtml(m.full_name)}" ${defaultReqBy === m.full_name ? "selected" : ""}>${escapeHtml(m.full_name)}</option>`
                            )
                            .join("")}
                    </select>
                </td>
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
                    <select id="otDayType" disabled title="Day type and rate are automatically detected from the selected date">
                        ${DAY_TYPES.map((d) => `<option value="${d}" ${initialDayInfo.otDayType === d ? "selected" : ""}>${d}</option>`).join("")}
                    </select>
                    <div class="ot-rate-hint" id="otRateHint">${escapeHtml(initialDayInfo.otRateSummary)}</div>
                </td>
                <td><input type="number" id="otRest" step="0.5" min="0" value="${editingItem ? editingItem.rest_time_hrs : 0}"></td>
                <td><input type="text" id="otHrs" readonly></td>
                <td>
                    <input type="text" id="otHourlyWage" readonly>
                    <input type="number" id="otBasicSalary" step="0.01" min="0" value="${Number(salaryDefault).toFixed(2)}" readonly class="readonly-light" style="margin-top: 4px;">
                    <div style="color: #64748b; font-size: 10px; text-align: center;">(Basic Salary)</div>
                </td>
                <td><input type="text" id="otAllowanceHr" readonly></td>
                <td><input type="text" id="otTotalInput" readonly></td>
                <td class="file-upload-cell">
                    <input type="file" id="otFile" accept=".pdf,.png,.jpg,.jpeg">
                    ${editingItem?.supp_doc_name ? `<div class="uploaded-file-tag">Saved: ${escapeHtml(editingItem.supp_doc_name)}</div>` : ""}
                </td>
                <td class="text-center" colspan="2">
                    <button type="button" class="btn btn-primary btn-sm" id="btnOtSave">${editingItem ? "Update" : "Save"}</button>
                </td>
            </tr>`;

        tbody.innerHTML = html;

        const sum = state.overtime.reduce((acc, r) => acc + Number(r.amount || 0), 0);
        document.getElementById("otTotalCell").textContent = formatCurrency(sum);

        wireSentenceCaseInput(document.getElementById("otDesc"));

        function syncOtDayFromDate() {
            const dateVal = document.getElementById("otDate").value;
            const info = getMalaysianDayInfo(dateVal);
            const daySel = document.getElementById("otDayType");
            const hintEl = document.getElementById("otRateHint");
            if (info.valid) {
                daySel.value = info.otDayType;
                hintEl.textContent = info.otRateSummary;
            }
            updateOtPreview();
        }

        document.getElementById("otDate").addEventListener("change", syncOtDayFromDate);
        document.getElementById("otDate").addEventListener("input", syncOtDayFromDate);

        const recalcIds = ["otFromHr", "otFromMin", "otToHr", "otToMin", "otRest"];
        recalcIds.forEach((id) => document.getElementById(id).addEventListener("input", updateOtPreview));
        document.querySelectorAll('input[name="otFromAmPm"], input[name="otToAmPm"]').forEach((r) => {
            r.addEventListener("change", updateOtPreview);
        });

        document.getElementById("btnOtSave").addEventListener("click", saveOvertimeRow);
        tbody.querySelectorAll("[data-ot-edit]").forEach((b) => b.addEventListener("click", () => {
            state.editingId.overtime = b.dataset.otEdit;
            renderOvertimeTable();
        }));
        tbody.querySelectorAll("[data-ot-del]").forEach((b) => b.addEventListener("click", () => deleteLineItem("claim_overtime", b.dataset.otDel)));

        syncOtDayFromDate();
    }

    function getOtTimeInterval(fromStr, toStr) {
        const f = parse12HourString(fromStr);
        const t = parse12HourString(toStr);
        const s = toMinutes24(f.hour, f.minute, f.ampm);
        let e = toMinutes24(t.hour, t.minute, t.ampm);
        if (s === null || e === null || s === e) return null;
        if (e < s) e += 1440;
        return [s, e];
    }

    function intervalsOverlap(aStart, aEnd, bStart, bEnd) {
        return Math.max(aStart, bStart) < Math.min(aEnd, bEnd);
    }

    function getOtFormCalculation() {
        const dateVal = document.getElementById("otDate").value;
        const dayInfo = getMalaysianDayInfo(dateVal);
        const dayType = dayInfo.valid ? dayInfo.otDayType : document.getElementById("otDayType").value;
        const fromHour = document.getElementById("otFromHr").value;
        const fromMin = document.getElementById("otFromMin").value;
        const fromAmPm = document.querySelector('input[name="otFromAmPm"]:checked')?.value || "PM";
        const toHour = document.getElementById("otToHr").value;
        const toMin = document.getElementById("otToMin").value;
        const toAmPm = document.querySelector('input[name="otToAmPm"]:checked')?.value || "PM";
        const restHours = document.getElementById("otRest").value;
        const basicSalary = document.getElementById("otBasicSalary").value;

        return {
            fromHour,
            fromMin,
            fromAmPm,
            toHour,
            toMin,
            toAmPm,
            dayType,
            dayInfo,
            restHours,
            basicSalary,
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
        const desc = toSentenceCase(document.getElementById("otDesc").value);
        const reqBy = document.getElementById("otRequestBy").value.trim();
        const { fromHour, fromMin, fromAmPm, toHour, toMin, toAmPm, dayType, restHours, basicSalary, calc } = getOtFormCalculation();
        const editingItem = state.overtime.find((r) => r.id === state.editingId.overtime);

        const dateErr = validateClaimItemDate(claimDate, "Overtime", true);
        if (dateErr) {
            showToast(dateErr, "warning");
            return;
        }

        if (!isMeaningfulText(desc, 4)) {
            showToast("Please enter the task description for this overtime claim.", "warning");
            return;
        }

        if (!reqBy || !state.managers.some((m) => m.full_name === reqBy)) {
            showToast("Please select an Approval Manager in Request By.", "warning");
            return;
        }

        if (!calc.valid) {
            showToast("Start time and end time cannot be the same, and rest time must be less than total overtime hours.", "warning");
            return;
        }

        if (calc.hours < 0.5) {
            showToast("Overtime duration must be at least 0.50 hours (30 minutes).", "warning");
            return;
        }

        const startMins = calc.startMins;
        const endMins = calc.endMins < startMins ? calc.endMins + 1440 : calc.endMins;

        // Normal Working Day office-hours check (9:00 AM = 540 .. 6:00 PM = 1080)
        if (dayType === "Normal Day") {
            const overlapsTodayOffice = intervalsOverlap(startMins, endMins, 540, 1080);
            const overlapsNextDayOffice = intervalsOverlap(startMins, endMins, 540 + 1440, 1080 + 1440);
            if (overlapsTodayOffice || overlapsNextDayOffice) {
                showToast("Overtime on a normal working day cannot overlap regular working hours (9:00 AM – 6:00 PM).", "warning");
                return;
            }
            if (calc.hours > 12) {
                showToast("Overtime on a normal working day cannot exceed 12.00 hours.", "warning");
                return;
            }
        } else if (calc.hours > 16) {
            showToast(`Overtime on ${dayType} cannot exceed 16.00 hours in a single day.`, "warning");
            return;
        }

        // Prevent duplicate or overlapping OT intervals on the same date
        const sameDayOthers = state.overtime.filter((r) => r.id !== editingItem?.id && r.claim_date === claimDate);
        for (const existingOt of sameDayOthers) {
            const iv = getOtTimeInterval(existingOt.time_from, existingOt.time_to);
            if (iv && intervalsOverlap(startMins, endMins, iv[0], iv[1])) {
                showToast(
                    `${format12Hour(fromHour, fromMin, fromAmPm)} – ${format12Hour(toHour, toMin, toAmPm)} overlaps with an existing overtime entry (${existingOt.time_from} – ${existingOt.time_to}) on ${formatDateMY(claimDate)}.`,
                    "warning"
                );
                return;
            }
        }

        const totalDayOtHours = sameDayOthers.reduce((acc, r) => acc + Number(r.no_of_hrs || 0), 0) + calc.hours;
        const maxCombined = dayType === "Normal Day" ? 12 : 16;
        if (totalDayOtHours > maxCombined) {
            showToast(`Total overtime on ${formatDateMY(claimDate)} (${totalDayOtHours.toFixed(2)} hrs) exceeds ${maxCombined} hours.`, "warning");
            return;
        }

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
                time_from: format12Hour(fromHour, fromMin, fromAmPm),
                time_to: format12Hour(toHour, toMin, toAmPm),
                day_type: dayType,
                rest_time_hrs: Number(restHours) || 0,
                no_of_hrs: calc.hours,
                basic_salary_used: Number(basicSalary) || Number(currentUser.basic_salary || 1200),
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
                    <td>${escapeHtml(formatVehicleTypeLabel(item.vehicle_type))}</td>
                    <td>${escapeHtml(item.route_from)}</td>
                    <td>${escapeHtml(item.route_to)}</td>
                    <td>${escapeHtml(toSentenceCase(item.purpose))}</td>
                    <td style="font-size: 11px;">
                        Mileage: ${Number(item.mileage_km).toFixed(1)} km (RM ${formatCurrency(item.mileage_amount)})<br>
                        Parking: RM ${formatCurrency(item.parking_amount)} | Toll: RM ${formatCurrency(item.toll_amount)}<br>
                        Public Transport: RM ${formatCurrency(item.public_transport_amount)}
                    </td>
                    <td class="text-right">${formatCurrency(item.total_amount)}</td>
                    <td>${docCell}</td>
                    <td class="text-center"><button type="button" class="btn btn-outline btn-xs" data-mil-edit="${item.id}">Edit</button></td>
                    <td class="text-center"><button type="button" class="btn btn-danger btn-xs" data-mil-del="${item.id}">Delete</button></td>
                </tr>`;
        });

        const nextIdx = editingItem ? state.mileage.findIndex((r) => r.id === editingItem.id) + 1 : state.mileage.length + 1;
        const selectedVehicle = editingItem?.vehicle_type || "Car RM0.80";
        const isPublic = selectedVehicle === "Public Transport";
        const isTollDisabled = isPublic || selectedVehicle === "Motorcycle RM0.50";

        html += `
            <tr style="background: #f8fbff;">
                <td class="text-center">${nextIdx}.</td>
                <td><input type="date" id="milDate" value="${editingItem ? editingItem.claim_date : defaultDateForClaim()}"></td>
                <td>
                    <select id="milVehicle">
                        ${VEHICLE_TYPES.map((v) => `<option value="${escapeHtml(v.value)}" ${selectedVehicle === v.value ? "selected" : ""}>${escapeHtml(v.label)}</option>`).join("")}
                    </select>
                </td>
                <td><input type="text" id="milFrom" value="${escapeHtml(editingItem?.route_from || "")}" placeholder="From"></td>
                <td><input type="text" id="milTo" value="${escapeHtml(editingItem?.route_to || "")}" placeholder="To"></td>
                <td><input type="text" id="milPurpose" value="${escapeHtml(toSentenceCase(editingItem?.purpose || ""))}" placeholder="Purpose"></td>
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
                            <input type="number" id="milParking" step="0.01" min="0" value="${editingItem ? editingItem.parking_amount : ""}" ${isPublic ? "disabled" : ""}>
                        </div>
                        <div class="mileage-input-row">
                            <label>Toll :</label>
                            <input type="number" id="milToll" step="0.01" min="0" value="${editingItem ? editingItem.toll_amount : ""}" ${isTollDisabled ? "disabled" : ""}>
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
                <td class="text-center" colspan="2">
                    <button type="button" class="btn btn-primary btn-sm" id="btnMilSave">${editingItem ? "Update" : "Save"}</button>
                </td>
            </tr>`;

        tbody.innerHTML = html;

        const sum = state.mileage.reduce((acc, r) => acc + Number(r.total_amount || 0), 0);
        document.getElementById("mileageTotalCell").textContent = formatCurrency(sum);

        wireSentenceCaseInput(document.getElementById("milPurpose"));

        const vehicleSel = document.getElementById("milVehicle");
        const kmEl = document.getElementById("milKm");
        const parkEl = document.getElementById("milParking");
        const tollEl = document.getElementById("milToll");
        const pubEl = document.getElementById("milPublic");

        vehicleSel.addEventListener("change", () => {
            const pubMode = vehicleSel.value === "Public Transport";
            const tollDisabled = pubMode || vehicleSel.value === "Motorcycle RM0.50";
            kmEl.disabled = pubMode;
            parkEl.disabled = pubMode;
            tollEl.disabled = tollDisabled;
            pubEl.disabled = !pubMode;
            if (pubMode) {
                kmEl.value = "";
                parkEl.value = "";
            } else {
                pubEl.value = "";
            }
            if (tollDisabled) {
                tollEl.value = "";
            }
            updateMileagePreview();
        });

        [kmEl, parkEl, tollEl, pubEl].forEach((el) => el.addEventListener("input", updateMileagePreview));

        document.getElementById("btnMilSave").addEventListener("click", saveMileageRow);
        tbody.querySelectorAll("[data-mil-edit]").forEach((b) => b.addEventListener("click", () => {
            state.editingId.mileage = b.dataset.milEdit;
            renderMileageTable();
        }));
        tbody.querySelectorAll("[data-mil-del]").forEach((b) => b.addEventListener("click", () => deleteLineItem("claim_mileage", b.dataset.milDel)));

        updateMileagePreview();
    }

    function updateMileagePreview() {
        const vehicle = document.getElementById("milVehicle").value;
        const isPublic = vehicle === "Public Transport";
        const isTollDisabled = isPublic || vehicle === "Motorcycle RM0.50";
        const rate = VEHICLE_TYPES.find((v) => v.value === vehicle)?.rate || 0;
        const km = isPublic ? 0 : Math.max(0, Number(document.getElementById("milKm").value) || 0);
        const parking = isPublic ? 0 : Math.max(0, Number(document.getElementById("milParking").value) || 0);
        const toll = isTollDisabled ? 0 : Math.max(0, Number(document.getElementById("milToll").value) || 0);
        const pub = isPublic ? Math.max(0, Number(document.getElementById("milPublic").value) || 0) : 0;
        const mileageAmt = round2(km * rate);
        const total = round2(mileageAmt + parking + toll + pub);
        document.getElementById("milTotalInput").value = total > 0 ? total.toFixed(2) : "";
        return { vehicle, rate, km, mileageAmt, parking, toll, pub, total, isPublic };
    }

    async function saveMileageRow() {
        const claimDate = document.getElementById("milDate").value;
        const from = document.getElementById("milFrom").value.trim().replace(/\s+/g, " ");
        const to = document.getElementById("milTo").value.trim().replace(/\s+/g, " ");
        const purpose = toSentenceCase(document.getElementById("milPurpose").value);
        const { vehicle, rate, km, mileageAmt, parking, toll, pub, total, isPublic } = updateMileagePreview();
        const editingItem = state.mileage.find((r) => r.id === state.editingId.mileage);
        const file = document.getElementById("milFile").files[0];

        if (!claimDate || !from || !to || !purpose || total <= 0) {
            showToast("Please fill in the date, From, To, purpose, and claim amount.", "warning");
            return;
        }

        const dateErr = validateClaimItemDate(claimDate, "Mileage", true);
        if (dateErr) {
            showToast(dateErr, "warning");
            return;
        }

        if (!isValidLocationText(from) || !isValidLocationText(to)) {
            showToast("Please enter valid From and To locations.", "warning");
            return;
        }

        if (normalizeKey(from) === normalizeKey(to)) {
            showToast("From and To locations cannot be the same.", "warning");
            return;
        }

        if (!isMeaningfulText(purpose, 4)) {
            showToast("Please enter the trip purpose.", "warning");
            return;
        }

        if (!isPublic && km <= 0) {
            showToast(`Please enter a distance greater than 0 km for ${formatVehicleTypeLabel(vehicle)}.`, "warning");
            return;
        }

        if (km > 1000 || parking > 250 || toll > 300 || pub > 1000) {
            showToast("Amount entered exceeds the single-trip limit (max 1,000 km, parking RM 250, toll RM 300, public transport RM 1,000).", "warning");
            return;
        }

        if ((pub > 0 || parking > 0 || toll > 0) && !file && !editingItem?.supp_doc_name) {
            showToast("Please attach an official receipt when claiming public transport, parking, or toll.", "warning");
            return;
        }

        // Prevent duplicate mileage entries
        const others = state.mileage.filter((r) => r.id !== editingItem?.id);
        const duplicateTrip = others.find(
            (r) =>
                r.claim_date === claimDate &&
                normalizeKey(r.route_from) === normalizeKey(from) &&
                normalizeKey(r.route_to) === normalizeKey(to) &&
                (normalizeKey(r.purpose) === normalizeKey(purpose) ||
                    (Number(r.mileage_km) === km && Number(r.total_amount) === total))
        );
        if (duplicateTrip) {
            showToast(
                `A trip from "${from}" to "${to}" on ${formatDateMY(claimDate)} has already been added.`,
                "warning"
            );
            return;
        }

        if (file && others.some((r) => r.supp_doc_name && normalizeKey(r.supp_doc_name) === normalizeKey(file.name))) {
            showToast(`Receipt file "${file.name}" is already attached to another mileage entry.`, "warning");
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
    // 5. SUMMARY & SHARED HELPERS
    // =========================================================================
    function renderSummary() {
        if (!currentClaim) return;
        const reimb = Number(currentClaim.reimbursement_total || 0);
        const dailyOt = Number(currentClaim.daily_total || 0) + Number(currentClaim.overtime_total || 0);
        const mileage = Number(currentClaim.mileage_total || 0);
        const grand = Number(currentClaim.total_amount || 0);

        document.getElementById("sumReimb").textContent = formatCurrency(reimb);
        document.getElementById("sumDailyOt").textContent = formatCurrency(dailyOt);
        document.getElementById("sumMileage").textContent = formatCurrency(mileage);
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

        const now = new Date();
        if (year > now.getFullYear() || (year === now.getFullYear() && month > now.getMonth() + 1)) {
            showToast(`Cannot create a claim for a future month (${getMonthName(month)} ${year}).`, "warning");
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

    async function syncAttendanceBeforeSubmit() {
        const hasAnyAttendance = state.attendanceRows.some(
            (r) => r.lockReason !== "future" && r.lockReason !== "holiday" && r.lockReason !== "weekend" && r.status
        );
        const existing = state.daily[0] || null;

        if (!existing && !hasAnyAttendance) {
            return null;
        }

        const attErr = validateAttendanceBeforeSave();
        if (attErr) {
            throw new Error(attErr);
        }

        const stats = evaluateAttendanceSummary();
        const { basicSalary, totalMonthDays, days, amount } = updateDailyAllowancePreview(stats.entitledDays);
        const timesheetEntries = serializeMonthAttendanceRows(state.attendanceRows);

        if (existing) {
            const { error } = await sb
                .from("claim_daily")
                .update({
                    entitled_days: days,
                    description: toSentenceCase(`${days} days`),
                    amount,
                    timesheet_entries: timesheetEntries
                })
                .eq("id", existing.id);
            if (error) throw error;
            state.attendanceDirty = false;
            await refreshAllClaimData();
        } else if (hasAnyAttendance && stats.entitledDays > 0) {
            const midDate = `${currentClaim.claim_year}-${String(currentClaim.claim_month).padStart(2, "0")}-15`;
            const { error } = await sb.from("claim_daily").insert({
                claim_id: currentClaim.id,
                claim_date: midDate,
                description: toSentenceCase(`${days} days`),
                request_by: currentUser.staff_id,
                time_from: "9:00 am",
                time_to: "6:00 pm",
                day_type: "Daily Entitled",
                basic_allowance: basicSalary,
                entitled_days: days,
                total_month_days: totalMonthDays,
                amount,
                timesheet_entries: timesheetEntries
            });
            if (error) throw error;
            state.attendanceDirty = false;
            await refreshAllClaimData();
        }
        return null;
    }

    async function handleSendForApproval() {
        if (!currentClaim) return;

        if (isClaimOverdue(currentClaim.claim_month, currentClaim.claim_year)) {
            showToast("This claim is more than 3 months overdue and cannot be submitted for approval.", "error");
            return;
        }

        const btn = document.getElementById("btnSendForApproval");
        btn.disabled = true;

        try {
            await syncAttendanceBeforeSubmit();

            if (Number(currentClaim.total_amount || 0) <= 0) {
                showToast("Please add at least one valid claim item before sending for approval.", "warning");
                btn.disabled = false;
                return;
            }

            const { error } = await sb
                .from("claims")
                .update({
                    status: "Pending for Approval",
                    submission_date: getTodayISO(),
                    updated_at: new Date().toISOString()
                })
                .eq("id", currentClaim.id);

            if (error) throw error;

            showToast("Claim and attendance log sent for approval! Opening printable form...", "success");
            window.location.href = `profile-details.html?id=${encodeURIComponent(currentClaim.id)}&print=1`;
        } catch (err) {
            showToast(err.message || "Submission failed.", "error");
            btn.disabled = false;
        }
    }

    document.addEventListener("DOMContentLoaded", async () => {
        currentUser = window.AppAuth.requireIntern();
        if (!currentUser) return;
        window.AppAuth.renderHeaderUser();

        sb = await window.AppSupabase.getClient();
        if (!sb) {
            showToast("Supabase is not configured. Returning to login.", "error");
            window.location.href = "index.html";
            return;
        }

        const refreshed = await window.AppAuth.refreshSessionProfile();
        if (refreshed) currentUser = refreshed;
        await loadRegisteredManagers();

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

        // Live Clock-In / Clock-Out buttons & inline Punch-Out job description
        const btnIn = document.getElementById("btnClockIn");
        const btnOut = document.getElementById("btnClockOut");
        const punchDescEl = document.getElementById("attendancePunchDesc");
        if (punchDescEl) {
            wireLiveSentenceCase(punchDescEl, (val) => {
                const todayISO = getTodayISO();
                const todayRow = state.attendanceRows.find((r) => r.isoDate === todayISO);
                if (todayRow) todayRow.description = val;
                const rowInp = document.querySelector(`.daily-ts-desc[data-iso-ref="${todayISO}"]`);
                if (rowInp && document.activeElement !== rowInp) {
                    rowInp.value = val;
                }
            });
        }
        if (btnIn) btnIn.addEventListener("click", () => handleLiveClockPunch("in"));
        if (btnOut) btnOut.addEventListener("click", () => handleLiveClockPunch("out"));

        // Daily Claims save, reset & export
        document.getElementById("btnDailyDownloadTs").addEventListener("click", downloadDailyTimesheetCsv);
        document.getElementById("btnDailySubmit").addEventListener("click", saveDailyClaim);
        document.getElementById("btnDailyReset").addEventListener("click", resetDailyClaim);

        // Clear buttons
        document.getElementById("btnReimbClear").addEventListener("click", () => clearCategory("claim_reimbursements", "Reimbursement Claims"));
        document.getElementById("btnOtClear").addEventListener("click", () => clearCategory("claim_overtime", "Overtime Claims"));
        document.getElementById("btnMileageClear").addEventListener("click", () => clearCategory("claim_mileage", "Mileage Claims"));

        // Send for Approval/Print
        document.getElementById("btnSendForApproval").addEventListener("click", handleSendForApproval);

        // Modals
        document.querySelectorAll("[data-close-modal]").forEach((btn) => {
            btn.addEventListener("click", () => closeModal(btn.getAttribute("data-close-modal")));
        });
    });
})();
