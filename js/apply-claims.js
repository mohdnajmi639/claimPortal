/**
 * Apply Claims Multi-Tab Workspace Logic
 * Supports Reimbursement, Daily Attendance & Allowance, Overtime, and Mileage claims + Summary / Send for Approval & Print
 */
(function () {
    const {
        escapeHtml,
        toSentenceCase,
        formatVehicleTypeLabel,
        getMalaysianDayInfo,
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

    // Today's selectable statuses (Live Clock-In/Out controls Work Day)
    const TODAY_ATTENDANCE_OPTIONS = [
        { value: "Work Day", label: "Work Day (Live Clock-In/Out)" },
        { value: "Day Leave", label: "Day Leave" },
        { value: "Medical Leave", label: "Medical Leave" }
    ];

    // Past unpunched weekdays CANNOT self-select "Work Day" — must request Manager Verification with proof
    const PAST_UNPUNCHED_OPTIONS = [
        { value: "Missed Punch", label: "Missed Punch (Manager Verify)" },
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
        if (!inputEl) return;
        inputEl.addEventListener("blur", () => {
            if (inputEl.value) {
                inputEl.value = toSentenceCase(inputEl.value);
            }
        });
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
     * Common logical date validation for Reimbursement, Overtime, and Mileage items.
     */
    function validateClaimItemDate(isoDate, categoryLabel, disallowOnLeaveDay = false) {
        if (!isoDate) {
            return `Please select a valid date for ${categoryLabel}.`;
        }
        const [y, m] = isoDate.split("-").map(Number);
        if (y !== Number(currentClaim.claim_year) || m !== Number(currentClaim.claim_month)) {
            return `${categoryLabel} date (${formatDateMY(isoDate)}) must fall within the claim month (${getMonthName(currentClaim.claim_month)} ${currentClaim.claim_year}).`;
        }
        const today = getTodayISO();
        if (isoDate > today) {
            return `Illogical date: Cannot submit ${categoryLabel} for a future date (${formatDateMY(isoDate)}).`;
        }
        if (disallowOnLeaveDay) {
            const attStatus = getAttendanceStatusForDate(isoDate);
            if (attStatus === "Day Leave" || attStatus === "Medical Leave") {
                return `Illogical claim: Cannot claim ${categoryLabel} on ${formatDateMY(isoDate)} because that date is marked as "${attStatus}" in Daily Attendance.`;
            }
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
        renderDailyPanel();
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
            showToast("Please enter Date, Reimbursement Type, and a valid Amount.", "warning");
            return;
        }

        const dateErr = validateClaimItemDate(claimDate, "Reimbursement", false);
        if (dateErr) {
            showToast(dateErr, "warning");
            return;
        }

        if (!isMeaningfulText(desc, 3)) {
            showToast("Please enter a valid, meaningful description.", "warning");
            return;
        }

        if (amount > 5000) {
            showToast("Reimbursement amount exceeds logical single-receipt limit (RM 5,000.00). Please verify the figure.", "warning");
            return;
        }

        if (type === "Handphone charges" && !hpOp) {
            showToast("Please select an HP Operator for Handphone charges.", "warning");
            return;
        }

        if (!file && !editingItem?.supp_doc_name) {
            showToast("Official receipt attachment is mandatory for all reimbursement claims.", "warning");
            return;
        }

        // Anti-redundancy checks against existing reimbursement rows
        const others = state.reimbursements.filter((r) => r.id !== editingItem?.id);
        if (type === "Handphone charges" && others.some((r) => r.reimbursement_type === "Handphone charges")) {
            showToast("Redundant claim: Handphone charges can only be claimed once per monthly claim.", "warning");
            return;
        }

        const dupMedical = others.find(
            (r) =>
                r.reimbursement_type === type &&
                r.claim_date === claimDate &&
                (Number(r.amount) === amount || normalizeKey(r.description) === normalizeKey(desc))
        );
        if (dupMedical) {
            showToast(`Duplicate reimbursement: An identical ${type} claim on ${formatDateMY(claimDate)} already exists.`, "warning");
            return;
        }

        if (file && others.some((r) => r.supp_doc_name && normalizeKey(r.supp_doc_name) === normalizeKey(file.name))) {
            showToast("Duplicate supporting document: This receipt file is already attached to another reimbursement item.", "warning");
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
    // 2. DAILY CLAIMS & LIE-PROOF ATTENDANCE SYSTEM
    // =========================================================================
    const MIN_VERIFIED_SHIFT_HOURS = 4.0;

    function captureGpsLocation() {
        return new Promise((resolve, reject) => {
            if (!navigator.geolocation) {
                resolve({ available: false, label: "No Geolocation API" });
                return;
            }
            navigator.geolocation.getCurrentPosition(
                (pos) => {
                    const lat = Number(pos.coords.latitude).toFixed(5);
                    const lng = Number(pos.coords.longitude).toFixed(5);
                    const acc = Math.round(Number(pos.coords.accuracy) || 0);
                    resolve({
                        available: true,
                        lat,
                        lng,
                        accuracy: acc,
                        label: `${lat}, ${lng} (±${acc}m)`
                    });
                },
                (err) => {
                    if (err && err.code === 1) {
                        reject(new Error("Location access denied. Please allow browser GPS location permission to verify your live attendance punch."));
                    } else {
                        resolve({ available: false, label: "Desktop / GPS signal unavailable" });
                    }
                },
                { enableHighAccuracy: true, timeout: 6000, maximumAge: 0 }
            );
        });
    }

    function computeRowWorkedHours(row) {
        if (row.checkInIso && row.checkOutIso) {
            const diffMs = new Date(row.checkOutIso).getTime() - new Date(row.checkInIso).getTime();
            if (!isNaN(diffMs) && diffMs >= 0) {
                return round2(diffMs / 3600000);
            }
        }
        const inMin = parseHHMMToMinutes(row.checkIn);
        const outMin = parseHHMMToMinutes(row.checkOut);
        if (inMin !== null && outMin !== null && outMin >= inMin) {
            return round2((outMin - inMin) / 60);
        }
        return 0;
    }

    function normalizeSavedWeekdayEntry(saved, isToday) {
        const rawStatus = saved.status || "";
        if (rawStatus === "Day Leave" || rawStatus === "Take Leave" || rawStatus.includes("Annual") || rawStatus === "Unpaid Leave") {
            return { status: "Day Leave", lockedVerified: false };
        }
        if (rawStatus === "Medical Leave") {
            return { status: "Medical Leave", lockedVerified: false };
        }
        if (rawStatus === "Missed Punch" || rawStatus === "Rejected Missed Punch") {
            return { status: rawStatus, lockedVerified: false };
        }
        if (rawStatus === "Work Day" || rawStatus === "Present") {
            // Manager-verified work day is trusted & locked
            if (saved.punchMode === "manager_verified") {
                return { status: "Work Day", lockedVerified: true };
            }
            // Genuine live punch with timestamps
            if (saved.punchMode === "live" && (saved.checkIn || saved.checkOut)) {
                return { status: "Work Day", lockedVerified: !isToday && Boolean(saved.checkIn && saved.checkOut) };
            }
            // Legacy/unverified past "Work Day" without live punch or manager verification cannot self-approve
            if (!isToday) {
                return { status: "Missed Punch", lockedVerified: false };
            }
            return { status: "Work Day", lockedVerified: false };
        }
        return { status: "", lockedVerified: false };
    }

    function buildAttendanceRows(month, year, savedEntries) {
        const m = Number(month);
        const y = Number(year);
        const totalDays = getDaysInMonth(m, y);
        const todayISO = getTodayISO();

        const savedMap = new Map();
        if (Array.isArray(savedEntries)) {
            savedEntries.forEach((e) => {
                if (e && e.isoDate) savedMap.set(e.isoDate, e);
            });
        }

        const rows = [];
        for (let d = 1; d <= totalDays; d++) {
            const isoDate = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
            const displayDate = `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`;
            const cal = getMalaysianDayInfo(isoDate);
            const saved = savedMap.get(isoDate) || {};
            const isFuture = isoDate > todayISO;
            const isToday = isoDate === todayISO;

            if (isFuture) {
                rows.push({
                    isoDate,
                    displayDate,
                    dayName: cal.dayName,
                    locked: true,
                    lockReason: "future",
                    status: "Upcoming",
                    description: cal.isPublicHoliday ? toSentenceCase(`Public holiday - ${cal.holidayName}`) : "",
                    checkIn: "",
                    checkOut: "",
                    checkInIso: "",
                    checkOutIso: "",
                    gpsIn: null,
                    gpsOut: null,
                    punchMode: "system",
                    verifiedBy: "",
                    mcDocName: "",
                    mcDocPath: "",
                    mcDocUrl: ""
                });
                continue;
            }

            if (cal.isPublicHoliday) {
                rows.push({
                    isoDate,
                    displayDate,
                    dayName: cal.dayName,
                    locked: true,
                    lockReason: "holiday",
                    holidayName: cal.holidayName,
                    status: "Public Holiday",
                    description: toSentenceCase(cal.holidayName || "Public holiday"),
                    checkIn: "",
                    checkOut: "",
                    checkInIso: "",
                    checkOutIso: "",
                    gpsIn: null,
                    gpsOut: null,
                    punchMode: "calendar",
                    verifiedBy: "",
                    mcDocName: "",
                    mcDocPath: "",
                    mcDocUrl: ""
                });
                continue;
            }

            if (cal.isWeekend) {
                rows.push({
                    isoDate,
                    displayDate,
                    dayName: cal.dayName,
                    locked: true,
                    lockReason: "weekend",
                    status: cal.attendanceStatus,
                    description: toSentenceCase(cal.attendanceStatus),
                    checkIn: "",
                    checkOut: "",
                    checkInIso: "",
                    checkOutIso: "",
                    gpsIn: null,
                    gpsOut: null,
                    punchMode: "calendar",
                    verifiedBy: "",
                    mcDocName: "",
                    mcDocPath: "",
                    mcDocUrl: ""
                });
                continue;
            }

            const norm = normalizeSavedWeekdayEntry(saved, isToday);
            rows.push({
                isoDate,
                displayDate,
                dayName: cal.dayName,
                isToday,
                locked: norm.lockedVerified,
                lockReason: norm.lockedVerified ? "verified_workday" : null,
                status: norm.status,
                description: saved.description ? toSentenceCase(saved.description) : "",
                checkIn: saved.punchMode === "live" ? (saved.checkIn || "") : "",
                checkOut: saved.punchMode === "live" ? (saved.checkOut || "") : "",
                checkInIso: saved.punchMode === "live" ? (saved.checkInIso || "") : "",
                checkOutIso: saved.punchMode === "live" ? (saved.checkOutIso || "") : "",
                gpsIn: saved.gpsIn || null,
                gpsOut: saved.gpsOut || null,
                punchMode:
                    saved.punchMode === "manager_verified"
                        ? "manager_verified"
                        : saved.punchMode === "live"
                        ? "live"
                        : norm.status === "Missed Punch"
                        ? "missed_pending"
                        : "",
                verifiedBy: saved.verifiedBy || "",
                mcDocName: saved.mcDocName || "",
                mcDocPath: saved.mcDocPath || "",
                mcDocUrl: saved.mcDocUrl || ""
            });
        }

        return rows;
    }

    /**
     * A Work Day ONLY counts toward salary allowance if:
     *  (A) Approved explicitly by the Approval Manager (punchMode === "manager_verified"), OR
     *  (B) Live-punched on the actual day with >= 4.0 elapsed working hours AND a meaningful work log.
     */
    function isWorkDayVerified(row) {
        if (row.status !== "Work Day") return false;
        if (row.punchMode === "manager_verified") return true;
        if (row.punchMode !== "live") return false;
        if (!row.checkIn || !row.checkOut) return false;
        if (!isMeaningfulText(row.description, 3)) return false;
        const hrs = computeRowWorkedHours(row);
        return hrs >= MIN_VERIFIED_SHIFT_HOURS;
    }

    function evaluateAttendanceSummary() {
        let verifiedWorkDays = 0;
        let pendingManagerDays = 0;
        let shortOrOpenLiveDays = 0;
        let calendarOffDays = 0;
        let dayLeaveCount = 0;
        let medicalLeaveCount = 0;
        let absentUnpunched = 0;

        state.attendanceRows.forEach((row) => {
            if (row.lockReason === "future") return;
            if (row.lockReason === "holiday" || row.lockReason === "weekend") {
                calendarOffDays += 1;
                return;
            }
            if (!row.status) {
                absentUnpunched += 1;
            } else if (row.status === "Work Day") {
                if (isWorkDayVerified(row)) {
                    verifiedWorkDays += 1;
                } else {
                    shortOrOpenLiveDays += 1;
                }
            } else if (row.status === "Missed Punch") {
                pendingManagerDays += 1;
            } else if (row.status === "Rejected Missed Punch") {
                absentUnpunched += 1;
            } else if (row.status === "Day Leave") {
                dayLeaveCount += 1;
            } else if (row.status === "Medical Leave") {
                medicalLeaveCount += 1;
            }
        });

        const entitledCalendarDays = verifiedWorkDays > 0 ? calendarOffDays : 0;
        const entitledDays = verifiedWorkDays + entitledCalendarDays;
        const totalMonthDays = getDaysInMonth(currentClaim.claim_month, currentClaim.claim_year);

        let summaryHtml =
            `Verified Entitled Days: <strong>${entitledDays}</strong> / ${totalMonthDays} ` +
            `(Verified Work Days: <strong>${verifiedWorkDays}</strong>, Weekend/PH: <strong>${entitledCalendarDays}</strong>, ` +
            `Day Leave: <strong>${dayLeaveCount}</strong>, Medical Leave: <strong>${medicalLeaveCount}</strong>`;
        if (pendingManagerDays > 0) {
            summaryHtml += `, <span style="color:#b45309;font-weight:600;">Pending Manager Verify: ${pendingManagerDays} (RM 0 until verified)</span>`;
        }
        if (shortOrOpenLiveDays > 0) {
            summaryHtml += `, <span style="color:#b45309;font-weight:600;">Incomplete / &lt;4h Live Shift: ${shortOrOpenLiveDays}</span>`;
        }
        if (absentUnpunched > 0) {
            summaryHtml += `, Unpunched/Absent: ${absentUnpunched}`;
        }
        summaryHtml += `)`;

        const summaryEl = document.getElementById("dailyTsSummaryText");
        if (summaryEl) summaryEl.innerHTML = summaryHtml;

        const entitledInput = document.getElementById("dailyEntitledDays");
        if (entitledInput) {
            entitledInput.value = entitledDays;
        }
        updateDailyAllowancePreview(entitledDays);

        return {
            entitledDays,
            verifiedWorkDays,
            pendingManagerDays,
            shortOrOpenLiveDays,
            dayLeaveCount,
            medicalLeaveCount,
            absentUnpunched
        };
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

        if (todayRow.lockReason === "holiday" || todayRow.lockReason === "weekend") {
            stateEl.textContent = `Auto-detected: ${todayRow.status}${todayRow.holidayName ? ` (${todayRow.holidayName})` : ""}`;
            btnIn.disabled = true;
            btnOut.disabled = true;
            return;
        }

        if (todayRow.status === "Day Leave" || todayRow.status === "Medical Leave") {
            stateEl.textContent = `Marked as ${todayRow.status}`;
            btnIn.disabled = true;
            btnOut.disabled = true;
            return;
        }

        if (!todayRow.checkIn) {
            stateEl.textContent = "Not clocked in — GPS & real-time timestamp recorded on punch";
            btnIn.disabled = false;
            btnOut.disabled = true;
        } else if (!todayRow.checkOut) {
            const gpsNote = todayRow.gpsIn?.available ? `GPS ${todayRow.gpsIn.lat}, ${todayRow.gpsIn.lng}` : "Session logged";
            stateEl.textContent = `Clocked in at ${todayRow.checkIn} (${gpsNote}) — min 4.0 hrs required before Clock Out qualifies`;
            btnIn.disabled = true;
            btnOut.disabled = false;
        } else {
            const hrs = computeRowWorkedHours(todayRow);
            stateEl.textContent =
                hrs >= MIN_VERIFIED_SHIFT_HOURS
                    ? `Verified Live Shift: ${todayRow.checkIn} – ${todayRow.checkOut} (${hrs.toFixed(2)} hrs)`
                    : `Recorded ${todayRow.checkIn} – ${todayRow.checkOut} (${hrs.toFixed(2)} hrs < 4.0h min — requires Manager verification)`;
            btnIn.disabled = true;
            btnOut.disabled = true;
        }
    }

    function startLiveClock() {
        if (liveClockTimer) clearInterval(liveClockTimer);
        const tick = () => {
            const el = document.getElementById("attendanceLiveClock");
            if (!el) return;
            const now = new Date();
            el.textContent = now.toLocaleTimeString("en-MY", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
        };
        tick();
        liveClockTimer = setInterval(tick, 1000);
    }

    async function persistLivePunchImmediately() {
        const { entitledDays } = evaluateAttendanceSummary();
        const { basicSalary, totalMonthDays, days, amount } = updateDailyAllowancePreview(entitledDays);
        const timesheetEntries = serializeAttendanceEntries();
        const existing = state.daily[0] || null;
        const midDate = `${currentClaim.claim_year}-${String(currentClaim.claim_month).padStart(2, "0")}-15`;

        const payload = {
            claim_id: currentClaim.id,
            claim_date: midDate,
            description: toSentenceCase(`${days} verified attendance days`),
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
        if (btnIn) btnIn.disabled = true;
        if (btnOut) btnOut.disabled = true;

        try {
            const gps = await captureGpsLocation();
            const now = new Date();
            const nowHHMM = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
            const nowIso = now.toISOString();

            if (type === "in") {
                if (todayRow.checkIn) {
                    showToast("Today's Check-In is already locked.", "warning");
                    return;
                }
                todayRow.status = "Work Day";
                todayRow.punchMode = "live";
                todayRow.checkIn = nowHHMM;
                todayRow.checkInIso = nowIso;
                todayRow.gpsIn = gps;
                await persistLivePunchImmediately();
                showToast(
                    `Clock-In locked at ${nowHHMM}${gps.available ? ` (GPS: ${gps.lat}, ${gps.lng})` : ""}. Fill your work log and Clock Out after your shift.`,
                    "success"
                );
            } else if (type === "out") {
                if (!todayRow.checkIn) {
                    showToast("Please Clock In first.", "warning");
                    return;
                }
                if (todayRow.checkOut) {
                    showToast("Today's Check-Out is already locked.", "warning");
                    return;
                }
                todayRow.status = "Work Day";
                todayRow.punchMode = "live";
                todayRow.checkOut = nowHHMM;
                todayRow.checkOutIso = nowIso;
                todayRow.gpsOut = gps;
                await persistLivePunchImmediately();

                const hrs = computeRowWorkedHours(todayRow);
                if (hrs < MIN_VERIFIED_SHIFT_HOURS) {
                    showToast(
                        `Clock-Out locked at ${nowHHMM} (${hrs.toFixed(2)} hrs). Because shift is under 4.0 hours, it gives 0 entitled days unless verified by your Approval Manager.`,
                        "warning"
                    );
                } else {
                    showToast(`Clock-Out locked at ${nowHHMM} (${hrs.toFixed(2)} hrs verified).`, "success");
                }
            }
        } catch (err) {
            showToast(err.message || "Attendance punch failed.", "error");
        } finally {
            renderAttendanceTableRows();
            updatePunchBarUI();
            evaluateAttendanceSummary();
        }
    }

    function renderGpsSmallLink(gps, prefix) {
        if (!gps || !gps.available || !gps.lat || !gps.lng) return "";
        const url = `https://www.google.com/maps?q=${encodeURIComponent(`${gps.lat},${gps.lng}`)}`;
        return ` <a href="${url}" target="_blank" rel="noopener" style="font-size:10.5px;">[${prefix} GPS]</a>`;
    }

    function renderProofCellHtml(row, idx) {
        if (row.lockReason === "holiday") {
            return `<span class="attendance-audit-muted">Auto: Public Holiday</span>`;
        }
        if (row.lockReason === "weekend") {
            return `<span class="attendance-audit-muted">Auto: Weekend</span>`;
        }
        if (row.lockReason === "future") {
            return `<span class="attendance-audit-muted">Locked (Future date)</span>`;
        }

        if (row.status === "Work Day" && row.punchMode === "manager_verified") {
            return `<span class="attendance-audit-live">Verified by Manager${row.verifiedBy ? ` (${escapeHtml(row.verifiedBy)})` : ""}</span>`;
        }

        if (row.status === "Rejected Missed Punch") {
            return `<span style="font-size:11px;font-weight:600;color:#b91c1c;">Rejected by Manager (Unpaid)</span>`;
        }

        if (!row.status) {
            return `<span class="attendance-audit-muted">No punch (0 days)</span>`;
        }

        if (row.status === "Day Leave") {
            return `<span class="attendance-audit-muted">Unpaid Day Leave</span>`;
        }

        if (row.status === "Medical Leave") {
            const savedLink = row.mcDocUrl
                ? `<div class="uploaded-file-tag"><a href="${escapeHtml(row.mcDocUrl)}" target="_blank" rel="noopener">MC: ${escapeHtml(row.mcDocName || "View MC")}</a></div>`
                : row.mcDocName
                ? `<div class="uploaded-file-tag">MC: ${escapeHtml(row.mcDocName)}</div>`
                : `<div class="attendance-audit-backfill">Upload official MC slip *</div>`;
            return `
                <div>
                    <input type="file" class="daily-mc-file" data-row-idx="${idx}" data-doc-kind="medical-leave" accept=".pdf,.png,.jpg,.jpeg" style="font-size:10.5px; max-width:175px;">
                    ${savedLink}
                </div>`;
        }

        if (row.status === "Missed Punch") {
            const savedProof = row.mcDocUrl
                ? `<div class="uploaded-file-tag"><a href="${escapeHtml(row.mcDocUrl)}" target="_blank" rel="noopener">Proof: ${escapeHtml(row.mcDocName || "View Proof")}</a></div>`
                : row.mcDocName
                ? `<div class="uploaded-file-tag">Proof: ${escapeHtml(row.mcDocName)}</div>`
                : `<div class="attendance-audit-backfill">Upload attendance proof *</div>`;
            return `
                <div>
                    <input type="file" class="daily-mc-file" data-row-idx="${idx}" data-doc-kind="missed-punch-proof" accept=".pdf,.png,.jpg,.jpeg" style="font-size:10.5px; max-width:175px;">
                    ${savedProof}
                    <div class="attendance-audit-muted">0 days until Manager verifies</div>
                </div>`;
        }

        // status === "Work Day" (Live punch only — zero manual time inputs!)
        if (row.checkIn && row.checkOut) {
            const hrs = computeRowWorkedHours(row);
            const gpsLinks = `${renderGpsSmallLink(row.gpsIn, "In")}${renderGpsSmallLink(row.gpsOut, "Out")}`;
            if (hrs < MIN_VERIFIED_SHIFT_HOURS) {
                const proofTag = row.mcDocUrl
                    ? `<div class="uploaded-file-tag"><a href="${escapeHtml(row.mcDocUrl)}" target="_blank" rel="noopener">Proof: ${escapeHtml(row.mcDocName || "View")}</a></div>`
                    : "";
                return `
                    <div class="attendance-audit-backfill">Live: ${escapeHtml(row.checkIn)}–${escapeHtml(row.checkOut)} (${hrs.toFixed(2)}h &lt; 4h)${gpsLinks}</div>
                    <input type="file" class="daily-mc-file" data-row-idx="${idx}" data-doc-kind="short-shift-proof" accept=".pdf,.png,.jpg,.jpeg" style="font-size:10.5px; max-width:175px; margin-top:3px;">
                    ${proofTag}`;
            }
            return `<span class="attendance-audit-live">Live: ${escapeHtml(row.checkIn)} – ${escapeHtml(row.checkOut)} (${hrs.toFixed(2)}h)</span>${gpsLinks}`;
        }

        if (row.checkIn) {
            return `<span class="attendance-audit-live">In: ${escapeHtml(row.checkIn)}${renderGpsSmallLink(row.gpsIn, "In")} (Clock Out above)</span>`;
        }

        return `<span class="attendance-audit-backfill">Click "Clock In" bar above</span>`;
    }

    function renderAttendanceTableRows() {
        const tbody = document.getElementById("dailyTimesheetBody");
        if (!tbody) return;

        tbody.innerHTML = state.attendanceRows
            .map((row, idx) => {
                if (row.locked) {
                    const canEditDescOnLockedWorkday = row.lockReason === "verified_workday" && row.punchMode === "live";
                    return `
                        <tr class="attendance-row-locked" data-iso-date="${escapeHtml(row.isoDate)}" data-row-idx="${idx}">
                            <td>${escapeHtml(row.displayDate)}</td>
                            <td>${escapeHtml(row.dayName)}</td>
                            <td><strong>${escapeHtml(row.status)}</strong></td>
                            <td>${renderProofCellHtml(row, idx)}</td>
                            <td>
                                <input type="text" class="daily-ts-desc" data-row-idx="${idx}" value="${escapeHtml(row.description)}" ${canEditDescOnLockedWorkday ? "" : "readonly disabled"} style="width: 100%;" placeholder="Enter daily work tasks completed...">
                            </td>
                        </tr>`;
                }

                // If today already has a live punch started, don't allow wiping the locked live timestamp via dropdown
                const optionsList = row.isToday ? TODAY_ATTENDANCE_OPTIONS : PAST_UNPUNCHED_OPTIONS;
                const selectDisabled = row.isToday && Boolean(row.checkIn);

                const placeholder =
                    row.status === "Day Leave"
                        ? "Enter leave reason (required)..."
                        : row.status === "Medical Leave"
                        ? "Clinic name & MC ref no. (required)..."
                        : row.status === "Missed Punch"
                        ? "Tasks completed & reason punch was missed (required)..."
                        : "Enter daily work tasks completed (required)...";

                return `
                    <tr data-iso-date="${escapeHtml(row.isoDate)}" data-row-idx="${idx}">
                        <td>${escapeHtml(row.displayDate)}</td>
                        <td>${escapeHtml(row.dayName)}</td>
                        <td>
                            <select class="daily-ts-status" data-row-idx="${idx}" style="width: 100%;" ${selectDisabled ? "disabled title='Live Clock-In already recorded for today'" : ""}>
                                <option value="" ${!row.status ? "selected" : ""}>${row.isToday ? "[Select Status]" : "[Absent / No Punch]"}</option>
                                ${optionsList
                                    .map(
                                        (opt) =>
                                            `<option value="${escapeHtml(opt.value)}" ${row.status === opt.value ? "selected" : ""}>${escapeHtml(opt.label)}</option>`
                                    )
                                    .join("")}
                                ${row.status === "Rejected Missed Punch" ? `<option value="Rejected Missed Punch" selected>Rejected by Manager</option>` : ""}
                            </select>
                        </td>
                        <td>${renderProofCellHtml(row, idx)}</td>
                        <td>
                            <input type="text" class="daily-ts-desc" data-row-idx="${idx}" style="width: 100%;" value="${escapeHtml(row.description)}" placeholder="${placeholder}" ${!row.status || row.status === "Rejected Missed Punch" ? "disabled" : ""}>
                        </td>
                    </tr>`;
            })
            .join("");

        tbody.querySelectorAll(".daily-ts-status").forEach((sel) => {
            sel.addEventListener("change", () => {
                const idx = Number(sel.dataset.rowIdx);
                const row = state.attendanceRows[idx];
                if (!row) return;
                const nextStatus = sel.value;

                if (nextStatus === "Day Leave" || nextStatus === "Medical Leave") {
                    const hasOt = state.overtime.some((o) => o.claim_date === row.isoDate);
                    const hasMil = state.mileage.some((m) => m.claim_date === row.isoDate);
                    if (hasOt || hasMil) {
                        showToast(
                            `Logical conflict: ${row.displayDate} already has an ${hasOt ? "Overtime" : "Mileage"} claim. Remove that claim first before marking ${nextStatus}.`,
                            "warning"
                        );
                        sel.value = row.status || "";
                        return;
                    }
                }

                row.status = nextStatus;
                if (nextStatus === "Missed Punch") {
                    row.punchMode = "missed_pending";
                } else if (nextStatus === "Work Day" && row.isToday) {
                    row.punchMode = "live";
                } else {
                    row.punchMode = "";
                }

                renderAttendanceTableRows();
                updatePunchBarUI();
                evaluateAttendanceSummary();
            });
        });

        tbody.querySelectorAll(".daily-ts-desc").forEach((inp) => {
            if (inp.disabled) return;
            inp.addEventListener("input", () => {
                const row = state.attendanceRows[Number(inp.dataset.rowIdx)];
                if (!row) return;
                row.description = inp.value;
                evaluateAttendanceSummary();
            });
            inp.addEventListener("blur", () => {
                const row = state.attendanceRows[Number(inp.dataset.rowIdx)];
                if (!row) return;
                inp.value = toSentenceCase(inp.value);
                row.description = inp.value;
                evaluateAttendanceSummary();
            });
        });

        tbody.querySelectorAll(".daily-mc-file").forEach((fileInp) => {
            fileInp.addEventListener("change", async () => {
                const file = fileInp.files[0];
                const row = state.attendanceRows[Number(fileInp.dataset.rowIdx)];
                const docKind = fileInp.dataset.docKind || "attendance-proof";
                if (!file || !row) return;
                try {
                    showToast(`Uploading supporting proof for ${row.displayDate}...`, "info");
                    const docInfo = await window.AppSupabase.uploadSupportingDocument(file, currentClaim.id, docKind);
                    row.mcDocName = docInfo.name;
                    row.mcDocPath = docInfo.path;
                    row.mcDocUrl = docInfo.url;
                    showToast(`Supporting proof uploaded for ${row.displayDate}.`, "success");
                    renderAttendanceTableRows();
                } catch (err) {
                    showToast(err.message || "Failed to upload document.", "error");
                }
            });
        });
    }

    function serializeAttendanceEntries() {
        return state.attendanceRows
            .filter((r) => r.lockReason !== "future")
            .map((r) => ({
                isoDate: r.isoDate,
                displayDate: r.displayDate,
                dayName: r.dayName,
                status: r.status,
                description: toSentenceCase(r.description || ""),
                checkIn: r.checkIn || "",
                checkOut: r.checkOut || "",
                checkInIso: r.checkInIso || "",
                checkOutIso: r.checkOutIso || "",
                gpsIn: r.gpsIn || null,
                gpsOut: r.gpsOut || null,
                punchMode: r.punchMode || "",
                verifiedBy: r.verifiedBy || "",
                mcDocName: r.mcDocName || "",
                mcDocPath: r.mcDocPath || "",
                mcDocUrl: r.mcDocUrl || ""
            }));
    }

    function validateAttendanceBeforeSave() {
        for (const row of state.attendanceRows) {
            if (row.lockReason === "future" || row.lockReason === "holiday" || row.lockReason === "weekend") continue;
            if (!row.status || row.status === "Rejected Missed Punch") continue;

            if (row.status === "Work Day") {
                if (row.punchMode === "manager_verified") continue;
                if (!row.checkIn || !row.checkOut) {
                    return `Attendance incomplete on ${row.displayDate}: You must complete both live Clock-In and Clock-Out (or mark Leave).`;
                }
                if (!isMeaningfulText(row.description, 3)) {
                    return `Attendance incomplete on ${row.displayDate}: Please enter a meaningful Daily Work Log.`;
                }
            } else if (row.status === "Missed Punch") {
                if (!isMeaningfulText(row.description, 4)) {
                    return `Missed Punch on ${row.displayDate} requires a work log and explanation for your Approval Manager.`;
                }
                if (!row.mcDocName && !row.mcDocUrl) {
                    return `Missed Punch on ${row.displayDate} requires an uploaded supporting proof document for Manager verification.`;
                }
            } else if (row.status === "Day Leave") {
                if (!isMeaningfulText(row.description, 3)) {
                    return `Day Leave on ${row.displayDate} requires a valid leave reason.`;
                }
                if (state.overtime.some((o) => o.claim_date === row.isoDate) || state.mileage.some((m) => m.claim_date === row.isoDate)) {
                    return `Logical conflict on ${row.displayDate}: Cannot mark Day Leave on a date with Overtime or Mileage claims.`;
                }
            } else if (row.status === "Medical Leave") {
                if (!isMeaningfulText(row.description, 3)) {
                    return `Medical Leave on ${row.displayDate} requires Clinic name and MC reference details.`;
                }
                if (!row.mcDocName && !row.mcDocUrl) {
                    return `Medical Leave on ${row.displayDate} requires an uploaded official Medical Certificate (MC).`;
                }
                if (state.overtime.some((o) => o.claim_date === row.isoDate) || state.mileage.some((m) => m.claim_date === row.isoDate)) {
                    return `Logical conflict on ${row.displayDate}: Cannot mark Medical Leave on a date with Overtime or Mileage claims.`;
                }
            }
        }
        return null;
    }

    function downloadDailyTimesheetCsv() {
        const entries = serializeAttendanceEntries();
        const lines = [
            `"Intern Name","${currentUser.full_name.replace(/"/g, '""')}"`,
            `"Staff ID","${currentUser.staff_id}"`,
            `"Month","${getMonthName(currentClaim.claim_month)} ${currentClaim.claim_year}"`,
            `"Approval Manager","${(currentUser.approval_manager || "").replace(/"/g, '""')}"`,
            "",
            `"Date","Day","Status","Check-In","Check-Out","Verification","GPS In","GPS Out","Work Log / Leave Reason"`
        ];

        entries.forEach((e) => {
            lines.push(
                `"${e.displayDate}","${e.dayName}","${e.status || "Unpunched"}","${e.checkIn || "-"}","${e.checkOut || "-"}","${e.punchMode || "-"}","${e.gpsIn?.label || "-"}","${e.gpsOut?.label || "-"}","${(e.description || "").replace(/"/g, '""')}"`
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

        const delBtn = document.getElementById("btnDailyDelete");
        delBtn.style.display = existing ? "inline-flex" : "none";

        document.getElementById("dailyTimesheetSubtitle").textContent =
            `${getMonthName(currentClaim.claim_month)} ${currentClaim.claim_year} — real-time GPS clock-in only (missed punches require uploaded proof & Manager verification)`;

        state.attendanceRows = buildAttendanceRows(
            currentClaim.claim_month,
            currentClaim.claim_year,
            existing?.timesheet_entries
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
        const validationErr = validateAttendanceBeforeSave();
        if (validationErr) {
            showToast(validationErr, "warning");
            return;
        }

        const { entitledDays, pendingManagerDays } = evaluateAttendanceSummary();
        const { basicSalary, totalMonthDays, days, amount } = updateDailyAllowancePreview(entitledDays);
        if (entitledDays <= 0 && pendingManagerDays <= 0) {
            showToast("No verified attendance or pending Missed Punch requests to submit. Clock In/Out live or upload Missed Punch proof for Manager verification.", "warning");
            return;
        }

        const existing = state.daily[0] || null;
        const timesheetEntries = serializeAttendanceEntries();
        const descText =
            pendingManagerDays > 0
                ? `${days} verified days (${pendingManagerDays} pending manager verification)`
                : `${days} verified attendance days`;

        try {
            const midDate = `${currentClaim.claim_year}-${String(currentClaim.claim_month).padStart(2, "0")}-15`;
            const payload = {
                claim_id: currentClaim.id,
                claim_date: midDate,
                description: toSentenceCase(descText),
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

            showToast(
                pendingManagerDays > 0
                    ? `Attendance saved. ${pendingManagerDays} Missed Punch day(s) will be calculated once verified by your Approval Manager.`
                    : "Daily claim and verified attendance log saved.",
                "success"
            );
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
            showToast("Please enter a clear, meaningful task description for Overtime.", "warning");
            return;
        }

        if (!reqBy || !state.managers.some((m) => m.full_name === reqBy)) {
            showToast("Please select a registered Approval Manager in 'Request By'.", "warning");
            return;
        }

        if (!calc.valid) {
            showToast("Invalid Time From / Time To: start and end times cannot be identical, and rest time must be less than total duration.", "warning");
            return;
        }

        if (calc.hours < 0.5) {
            showToast("Overtime duration must be at least 0.50 hours (30 minutes).", "warning");
            return;
        }

        const startMins = calc.startMins;
        const endMins = calc.endMins < startMins ? calc.endMins + 1440 : calc.endMins;

        // Normal Working Day office-hours sanity check (9:00 AM = 540 .. 6:00 PM = 1080)
        if (dayType === "Normal Day") {
            const overlapsTodayOffice = intervalsOverlap(startMins, endMins, 540, 1080);
            const overlapsNextDayOffice = intervalsOverlap(startMins, endMins, 540 + 1440, 1080 + 1440);
            if (overlapsTodayOffice || overlapsNextDayOffice) {
                showToast("Illogical Overtime: On a Normal Working Day, overtime cannot overlap regular working hours (9:00 AM – 6:00 PM).", "warning");
                return;
            }
            if (calc.hours > 12) {
                showToast("Unrealistic Overtime: Normal Working Day overtime cannot exceed 12.00 hours.", "warning");
                return;
            }
        } else if (calc.hours > 16) {
            showToast(`Unrealistic Overtime: Single-day overtime on ${dayType} cannot exceed 16.00 hours.`, "warning");
            return;
        }

        // Prevent duplicate or overlapping OT intervals on the same date
        const sameDayOthers = state.overtime.filter((r) => r.id !== editingItem?.id && r.claim_date === claimDate);
        for (const existingOt of sameDayOthers) {
            const iv = getOtTimeInterval(existingOt.time_from, existingOt.time_to);
            if (iv && intervalsOverlap(startMins, endMins, iv[0], iv[1])) {
                showToast(
                    `Redundant / overlapping Overtime: ${format12Hour(fromHour, fromMin, fromAmPm)} – ${format12Hour(toHour, toMin, toAmPm)} overlaps an existing OT claim (${existingOt.time_from} – ${existingOt.time_to}) on ${formatDateMY(claimDate)}.`,
                    "warning"
                );
                return;
            }
        }

        const totalDayOtHours = sameDayOthers.reduce((acc, r) => acc + Number(r.no_of_hrs || 0), 0) + calc.hours;
        const maxCombined = dayType === "Normal Day" ? 12 : 16;
        if (totalDayOtHours > maxCombined) {
            showToast(`Combined overtime on ${formatDateMY(claimDate)} (${totalDayOtHours.toFixed(2)} hrs) exceeds logical daily limit (${maxCombined} hrs).`, "warning");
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
            showToast("Please fill Date, From, To, Purpose, and valid Mileage/Transport amounts.", "warning");
            return;
        }

        const dateErr = validateClaimItemDate(claimDate, "Mileage", true);
        if (dateErr) {
            showToast(dateErr, "warning");
            return;
        }

        if (!isValidLocationText(from) || !isValidLocationText(to)) {
            showToast("Please enter valid 'From' and 'To' location names.", "warning");
            return;
        }

        if (normalizeKey(from) === normalizeKey(to)) {
            showToast("Illogical route: 'From' and 'To' locations cannot be identical.", "warning");
            return;
        }

        if (!isMeaningfulText(purpose, 4)) {
            showToast("Please enter a clear, meaningful trip purpose.", "warning");
            return;
        }

        if (!isPublic && km <= 0) {
            showToast(`Illogical ${formatVehicleTypeLabel(vehicle)} claim: Mileage distance (km) must be greater than 0 km.`, "warning");
            return;
        }

        if (km > 1000 || parking > 250 || toll > 300 || pub > 1000) {
            showToast("Unrealistic mileage or fare figure entered. Please verify distance (max 1,000 km) and receipt amounts.", "warning");
            return;
        }

        if ((pub > 0 || parking > 0 || toll > 0) && !file && !editingItem?.supp_doc_name) {
            showToast("Supporting document (official receipt) is mandatory when claiming Public Transport, Parking, or Toll.", "warning");
            return;
        }

        // Anti-redundancy checks against existing mileage entries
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
                `Redundant mileage claim: An identical trip from "${from}" to "${to}" on ${formatDateMY(claimDate)} already exists.`,
                "warning"
            );
            return;
        }

        if (file && others.some((r) => r.supp_doc_name && normalizeKey(r.supp_doc_name) === normalizeKey(file.name))) {
            showToast("Duplicate supporting document: This receipt file is already attached to another mileage entry.", "warning");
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
            showToast("Illogical claim period: Cannot create claims for a future month.", "warning");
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
        const hasManualWorkdaySelection = state.attendanceRows.some((r) => !r.locked && r.status);
        const existing = state.daily[0] || null;

        if (!existing && !hasManualWorkdaySelection) {
            return null;
        }

        const attErr = validateAttendanceBeforeSave();
        if (attErr) {
            throw new Error(attErr);
        }

        const { entitledDays, pendingManagerDays } = evaluateAttendanceSummary();
        const { basicSalary, totalMonthDays, days, amount } = updateDailyAllowancePreview(entitledDays);
        const timesheetEntries = serializeAttendanceEntries();
        const descText =
            pendingManagerDays > 0
                ? `${days} verified days (${pendingManagerDays} pending manager verification)`
                : `${days} verified attendance days`;

        if (existing) {
            if (entitledDays <= 0 && pendingManagerDays <= 0) {
                throw new Error("Daily claim has 0 verified entitled days and 0 pending Missed Punch requests. Complete your Daily Attendance Log or delete the Daily Claim.");
            }
            const { error } = await sb
                .from("claim_daily")
                .update({
                    entitled_days: days,
                    description: toSentenceCase(descText),
                    amount,
                    timesheet_entries: timesheetEntries
                })
                .eq("id", existing.id);
            if (error) throw error;
            await refreshAllClaimData();
        } else if (hasManualWorkdaySelection && (entitledDays > 0 || pendingManagerDays > 0)) {
            const midDate = `${currentClaim.claim_year}-${String(currentClaim.claim_month).padStart(2, "0")}-15`;
            const { error } = await sb.from("claim_daily").insert({
                claim_id: currentClaim.id,
                claim_date: midDate,
                description: toSentenceCase(descText),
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
            await refreshAllClaimData();
        }
        return null;
    }

    async function handleSendForApproval() {
        if (!currentClaim) return;

        if (isClaimOverdue(currentClaim.claim_month, currentClaim.claim_year)) {
            showToast("Claims overdue more than 3 months strictly not allow to send for Approval.", "error");
            return;
        }

        const btn = document.getElementById("btnSendForApproval");
        btn.disabled = true;

        try {
            await syncAttendanceBeforeSubmit();

            const hasPendingManagerAttendance =
                state.daily[0] &&
                Array.isArray(state.daily[0].timesheet_entries) &&
                state.daily[0].timesheet_entries.some((e) => e && e.status === "Missed Punch");

            if (Number(currentClaim.total_amount || 0) <= 0 && !hasPendingManagerAttendance) {
                showToast("Please add at least one valid claim item (or Missed Punch attendance proof) before sending for approval.", "warning");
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

        // Live Clock-In / Clock-Out buttons
        const btnIn = document.getElementById("btnClockIn");
        const btnOut = document.getElementById("btnClockOut");
        if (btnIn) btnIn.addEventListener("click", () => handleLiveClockPunch("in"));
        if (btnOut) btnOut.addEventListener("click", () => handleLiveClockPunch("out"));

        // Daily Claims export, submit & delete
        document.getElementById("btnDailyDownloadTs").addEventListener("click", downloadDailyTimesheetCsv);
        document.getElementById("btnDailySubmit").addEventListener("click", saveDailyClaim);
        document.getElementById("btnDailyDelete").addEventListener("click", async () => {
            if (state.daily[0]) await deleteLineItem("claim_daily", state.daily[0].id);
        });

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
