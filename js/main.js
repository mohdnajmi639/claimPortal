/**
 * Main Index Page Logic + Intern Daily Attendance Punch In / Out
 */
(function () {
    const {
        escapeHtml,
        toSentenceCase,
        wireLiveSentenceCase,
        updateWallClock,
        getMalaysianDayInfo,
        formatCurrentPunchTime,
        buildMonthAttendanceRows,
        computeAttendanceEntitlement,
        serializeMonthAttendanceRows,
        getTodayISO,
        getDaysInMonth,
        showToast
    } = window.AppUtils;

    function openModal(id) {
        const el = document.getElementById(id);
        if (el) el.classList.add("open");
    }

    function closeModal(id) {
        const el = document.getElementById(id);
        if (el) el.classList.remove("open");
    }

    function applyRoleUserGuide(user) {
        const link = document.getElementById("linkUserGuide");
        const title = document.getElementById("userGuideTitle");
        const body = document.getElementById("userGuideBody");
        if (!link || !title || !body) return;

        if (window.AppAuth.isFinanceRole(user)) {
            link.textContent = "Finance Staff User Guide";
            title.textContent = "Finance Staff User Guide";
            body.innerHTML = `
                <h4 style="margin-top: 0; color: var(--text-link);">Finance Claim Verification &amp; Final Approval Guide</h4>
                <ol style="padding-left: 18px; margin-bottom: 14px;">
                    <li><strong>Step 1 — Open Claims Queue:</strong> Go to <em>Claims Approval/Verify/View</em>. The queue defaults to <strong>All Submitted Claims</strong> (filterable by Year and Status) and displays separate <strong>Approval Manager</strong> and <strong>Finance Staff</strong> tracking columns.</li>
                    <li><strong>Step 2 — Validate Claim Details &amp; Receipts:</strong> Click <strong>View</strong> (or the Claims ID link) to inspect itemized Reimbursement, Daily Allowance, Overtime (Employment Act 1955 rates &amp; requesting Approval Manager), and Mileage figures against attached official receipts.</li>
                    <li><strong>Step 3 — Review Daily Attendance Log:</strong> Click <strong>Attendance</strong> to check the intern's daily <em>Time In / Time Out</em> punches, daily job descriptions, entitled days (Work Days + Weekends/Public Holidays), <em>Day Leave / Medical Leave</em> remarks and attachments, <em>Not Yet Started</em> days, and <em>Absent</em> count.</li>
                    <li><strong>Step 4 — Final Approve, Reject, or Retract:</strong>
                        <ul style="padding-left: 18px; margin-top: 4px;">
                            <li>On claims verified by the Approval Manager (<strong>Verified/Viewed</strong>), click <strong>Approve</strong> to finalize the claim (status becomes <strong>Approved</strong>), or click <strong>Reject</strong> with a reason. Claims still in <em>Pending for Approval</em> show <em>Awaiting Manager</em> until verified by the Approval Manager.</li>
                            <li>If needed, click <strong>Retract Approval</strong> on an <strong>Approved</strong> claim to return it to <strong>Verified/Viewed</strong>, or <strong>Retract Rejection</strong> on a Finance-rejected claim (provided the intern has not created a replacement claim for that month).</li>
                        </ul>
                    </li>
                    <li><strong>Step 5 — Manage Staff &amp; Intern Profiles:</strong> Open <em>Manage Interns &amp; Profiles</em> to add, edit, or delete <strong>Approval Manager</strong> and <strong>Finance Staff</strong> accounts, as well as review or update intern profiles and claim histories.</li>
                </ol>
                <p style="margin-bottom: 4px;"><strong>Important Reminders:</strong></p>
                <ul style="padding-left: 18px; margin-top: 0;">
                    <li>Claims in <strong>Pending for Approval</strong> must first be verified by the Approval Manager before Finance Staff can grant final approval.</li>
                    <li>Finance validates claimed figures against the attached official receipts and supporting documents.</li>
                </ul>`;
        } else if (window.AppAuth.isManagerRole(user)) {
            link.textContent = "Approval Manager User Guide";
            title.textContent = "Approval Manager User Guide";
            body.innerHTML = `
                <h4 style="margin-top: 0; color: var(--text-link);">Approval Manager Review &amp; Intern Management Guide</h4>
                <ol style="padding-left: 18px; margin-bottom: 14px;">
                    <li><strong>Step 1 — Open Claims Queue:</strong> Go to <em>Claims Approval/Verify/View</em>. The queue defaults to <strong>All Submitted Claims</strong> (filterable by Year and Status) with separate <strong>Approval Manager</strong> and <strong>Finance Staff</strong> status columns.</li>
                    <li><strong>Step 2 — Verify Daily Attendance Log:</strong> Click <strong>Attendance</strong> on a claim row to review the intern's daily <em>Time In / Time Out</em> punches, daily job descriptions, entitled days (Work Days + Weekends/Public Holidays), <em>Day Leave / Medical Leave</em> remarks and optional supporting files/images, <em>Not Yet Started</em> days, and <em>Absent</em> count.</li>
                    <li><strong>Step 3 — Inspect Claim Items &amp; Receipts:</strong> Click <strong>View</strong> (or the Claims ID link) to check itemized Reimbursement receipts, Daily Allowance, Overtime calculations (auto-detected day type, Employment Act 1955 rate, and requesting manager), and Mileage entries.</li>
                    <li><strong>Step 4 — Approve, Reject, or Retract:</strong>
                        <ul style="padding-left: 18px; margin-top: 4px;">
                            <li>On claims in <strong>Pending for Approval</strong>, click <strong>Approve</strong> to mark the claim as <strong>Verified/Viewed</strong> for Finance Staff final approval, or click <strong>Reject</strong> with a clear reason.</li>
                            <li>Before Finance finalizes the claim, you can click <strong>Retract Approval</strong> on a <strong>Verified/Viewed</strong> claim to return it to <strong>Pending for Approval</strong>, or <strong>Retract Rejection</strong> on a Manager-rejected claim (provided no replacement claim exists).</li>
                        </ul>
                    </li>
                    <li><strong>Step 5 — Add &amp; Manage Interns:</strong> Open <em>Manage Interns &amp; Profiles</em> to register new interns (you are automatically assigned as their Approval Manager), update internship start/end periods, basic allowance, or bank details, and inspect each intern's claim history.</li>
                </ol>
                <p style="margin-bottom: 4px;"><strong>Important Reminders:</strong></p>
                <ul style="padding-left: 18px; margin-top: 0;">
                    <li>Once Finance Staff gives final approval (<strong>Approved</strong>), the Approval Manager can no longer retract it.</li>
                    <li>The Approval Manager is responsible for confirming the accuracy of the intern's attendance, overtime requests, and claimed amounts.</li>
                </ul>`;
        }
    }

    async function initInternDailyPunch(user) {
        const section = document.getElementById("dailyPunchSection");
        if (!section) return;

        const clockEl = document.getElementById("mainPunchClock");
        const wallClockEl = document.getElementById("mainWallClock");
        const tick = () => {
            const now = new Date();
            if (clockEl) {
                clockEl.textContent = now.toLocaleTimeString("en-MY", {
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit"
                });
            }
            if (wallClockEl) {
                updateWallClock(wallClockEl, now);
            }
        };
        tick();
        setInterval(tick, 1000);

        const sb = await window.AppSupabase.getClient();
        if (!sb) return;

        const todayISO = getTodayISO();
        const [yStr, mStr] = todayISO.split("-");
        const year = Number(yStr);
        const month = Number(mStr);
        const cal = getMalaysianDayInfo(todayISO);

        const dateLabel = document.getElementById("mainPunchDateLabel");
        const dayStatusEl = document.getElementById("mainPunchDayStatus");
        const inValEl = document.getElementById("mainPunchInVal");
        const outValEl = document.getElementById("mainPunchOutVal");
        const modeSel = document.getElementById("mainTodayMode");
        const descInp = document.getElementById("mainPunchDesc");
        const btnIn = document.getElementById("btnMainPunchIn");
        const btnOut = document.getElementById("btnMainPunchOut");
        const btnSaveLeave = document.getElementById("btnMainSaveLeave");
        const leaveAttachRow = document.getElementById("mainLeaveAttachRow");
        const leaveFileInp = document.getElementById("mainLeaveFile");
        const leaveSavedDocEl = document.getElementById("mainLeaveSavedDoc");
        const hintEl = document.getElementById("mainPunchHint");

        wireLiveSentenceCase(descInp);

        let activeClaim = null;
        let dailyRow = null;
        let monthRows = [];

        async function ensureActiveDraftClaim() {
            if (activeClaim) return activeClaim;
            const { data: createdClaim, error: cErr } = await sb
                .from("claims")
                .insert({
                    intern_id: user.id,
                    claim_month: month,
                    claim_year: year,
                    status: "Pending for Submission",
                    date_applied: todayISO
                })
                .select("*")
                .single();
            if (cErr) throw cErr;
            activeClaim = createdClaim;
            return activeClaim;
        }

        async function loadTodayState() {
            const { data: claims } = await sb
                .from("claims")
                .select("*")
                .eq("intern_id", user.id)
                .eq("claim_month", month)
                .eq("claim_year", year)
                .not("status", "in", '("Rejected","Cancelled")')
                .limit(1);

            activeClaim = claims && claims[0] ? claims[0] : null;
            if (activeClaim) {
                const { data: dRows } = await sb
                    .from("claim_daily")
                    .select("*")
                    .eq("claim_id", activeClaim.id)
                    .order("created_at")
                    .limit(1);
                dailyRow = dRows && dRows[0] ? dRows[0] : null;
            } else {
                dailyRow = null;
            }

            monthRows = buildMonthAttendanceRows(month, year, dailyRow?.timesheet_entries, user.start_period);
            renderTodayControls();
        }

        function renderSavedLeaveDoc(todayRow, locked) {
            if (!leaveSavedDocEl) return;
            if (todayRow.docUrl) {
                leaveSavedDocEl.innerHTML =
                    `<a href="${escapeHtml(todayRow.docUrl)}" target="_blank" rel="noopener" class="leave-attach-link">${escapeHtml(todayRow.docName || "View attachment")}</a>` +
                    (locked ? "" : ` <button type="button" class="btn btn-outline btn-xs" id="btnMainRemoveLeaveDoc">Remove</button>`);
                const rmBtn = document.getElementById("btnMainRemoveLeaveDoc");
                if (rmBtn) {
                    rmBtn.addEventListener("click", async () => {
                        todayRow.docName = "";
                        todayRow.docPath = "";
                        todayRow.docUrl = "";
                        if (leaveFileInp) leaveFileInp.value = "";
                        if (dailyRow) {
                            try {
                                await persistTodayAttendance("Leave attachment removed.");
                            } catch (err) {
                                showToast(err.message || "Could not remove attachment.", "error");
                            }
                        } else {
                            renderTodayControls();
                        }
                    });
                }
            } else if (todayRow.docName) {
                leaveSavedDocEl.textContent = `Attached: ${todayRow.docName}`;
            } else {
                leaveSavedDocEl.textContent = "";
            }
        }

        function renderTodayControls() {
            const todayRow = monthRows.find((r) => r.isoDate === todayISO);
            if (!todayRow) return;

            dateLabel.textContent = `Today: ${todayRow.displayDate} (${todayRow.dayName})`;

            const claimLocked = activeClaim && !["New", "Pending for Submission"].includes(activeClaim.status);
            if (claimLocked) {
                dayStatusEl.textContent = `Status: ${todayRow.status || "Absent"} (Claim ${activeClaim.status})`;
                inValEl.textContent = todayRow.checkIn || "--:--";
                outValEl.textContent = todayRow.checkOut || "--:--";
                descInp.value = todayRow.description || "";
                descInp.style.display = "";
                modeSel.disabled = true;
                descInp.disabled = true;
                btnIn.style.display = "inline-flex";
                btnOut.style.display = "inline-flex";
                btnIn.disabled = true;
                btnOut.disabled = true;
                btnSaveLeave.style.display = "none";
                const isLeave = todayRow.status === "Day Leave" || todayRow.status === "Medical Leave";
                leaveAttachRow.style.display = isLeave && (todayRow.docUrl || todayRow.docName) ? "flex" : "none";
                if (leaveFileInp) leaveFileInp.style.display = "none";
                renderSavedLeaveDoc(todayRow, true);
                hintEl.textContent = `This month's claim (${activeClaim.claim_number}) has already been submitted.`;
                return;
            }

            if (cal.isPublicHoliday || cal.isWeekend) {
                const isNotStarted = todayRow.status === "Not Yet Started";
                dayStatusEl.textContent = isNotStarted
                    ? "Status: Not Yet Started"
                    : cal.isPublicHoliday
                    ? `Public Holiday (${cal.holidayName})`
                    : cal.attendanceStatus;
                inValEl.textContent = "-";
                outValEl.textContent = "-";
                descInp.value = todayRow.description || "";
                descInp.style.display = "";
                modeSel.disabled = true;
                descInp.disabled = true;
                btnIn.style.display = "inline-flex";
                btnOut.style.display = "inline-flex";
                btnIn.disabled = true;
                btnOut.disabled = true;
                btnSaveLeave.style.display = "none";
                leaveAttachRow.style.display = "none";
                hintEl.textContent = isNotStarted
                    ? "Your internship has not started yet on this date."
                    : "Today is an auto-detected non-working day.";
                return;
            }

            inValEl.textContent = todayRow.checkIn || "--:--";
            outValEl.textContent = todayRow.checkOut || "--:--";
            descInp.value = todayRow.description || "";

            const currentMode =
                todayRow.status === "Day Leave" ||
                todayRow.status === "Medical Leave" ||
                todayRow.status === "Not Yet Started"
                    ? todayRow.status
                    : "Work Day";
            modeSel.value = currentMode;
            modeSel.disabled = Boolean(todayRow.checkIn);

            if (currentMode === "Not Yet Started") {
                dayStatusEl.textContent = "Status: Not Yet Started";
                btnIn.style.display = "none";
                btnOut.style.display = "none";
                btnSaveLeave.textContent = "Save Status";
                btnSaveLeave.style.display = "inline-flex";
                btnSaveLeave.disabled = false;
                leaveAttachRow.style.display = "none";
                descInp.value = "";
                descInp.disabled = true;
                descInp.style.display = "none";
                hintEl.textContent = "Click Save Status to mark today and all earlier dates in this month as Not Yet Started.";
            } else if (currentMode !== "Work Day") {
                dayStatusEl.textContent = `Status: ${currentMode}`;
                btnIn.style.display = "none";
                btnOut.style.display = "none";
                btnSaveLeave.textContent = "Save Leave";
                btnSaveLeave.style.display = "inline-flex";
                btnSaveLeave.disabled = false;
                leaveAttachRow.style.display = "flex";
                if (leaveFileInp) leaveFileInp.style.display = "";
                renderSavedLeaveDoc(todayRow, false);
                descInp.style.display = "";
                descInp.disabled = false;
                descInp.placeholder = "Enter leave reason...";
                hintEl.textContent = "Enter your leave reason, attach an optional supporting document or image if any, and click Save Leave.";
            } else {
                const displaySt = todayRow.checkIn ? "Work Day" : "Absent";
                dayStatusEl.textContent = `Status: ${displaySt}`;
                btnIn.style.display = "inline-flex";
                btnOut.style.display = "inline-flex";
                btnSaveLeave.style.display = "none";
                leaveAttachRow.style.display = "none";
                btnIn.disabled = Boolean(todayRow.checkIn);
                btnOut.disabled = !todayRow.checkIn || Boolean(todayRow.checkOut);

                if (!todayRow.checkIn) {
                    // Hide job description until Punched In so intern writes it when Punching Out
                    descInp.style.display = "none";
                    hintEl.textContent =
                        "Click Punch In when starting work. You will write today's daily job description when you Punch Out.";
                } else if (!todayRow.checkOut) {
                    descInp.style.display = "";
                    descInp.disabled = false;
                    descInp.placeholder = "Write today's daily job description to Punch Out...";
                    hintEl.textContent =
                        "Write your daily job description above, then click Punch Out before leaving.";
                } else {
                    descInp.style.display = "";
                    descInp.disabled = false;
                    descInp.placeholder = "Today's daily job description...";
                    hintEl.textContent =
                        "Today's Punch In and Punch Out are complete. Any edits to your daily job description save automatically.";
                }
            }
        }

        async function persistTodayAttendance(toastMsg) {
            const totalMonthDays = getDaysInMonth(month, year);
            const basicSalary = Number(user.basic_salary || 1200);

            await ensureActiveDraftClaim();

            const stats = computeAttendanceEntitlement(monthRows, basicSalary, totalMonthDays);
            const entries = serializeMonthAttendanceRows(monthRows);
            const midDate = `${year}-${String(month).padStart(2, "0")}-15`;

            const payload = {
                claim_id: activeClaim.id,
                claim_date: midDate,
                description: toSentenceCase(`${stats.entitledDays} days`),
                request_by: user.staff_id,
                time_from: "9:00 am",
                time_to: "6:00 pm",
                day_type: "Daily Entitled",
                basic_allowance: basicSalary,
                entitled_days: stats.entitledDays,
                total_month_days: totalMonthDays,
                amount: stats.amount,
                timesheet_entries: entries
            };

            if (dailyRow) {
                const { data: upData, error: uErr } = await sb
                    .from("claim_daily")
                    .update(payload)
                    .eq("id", dailyRow.id)
                    .select("*")
                    .single();
                if (uErr) throw uErr;
                dailyRow = upData;
            } else {
                const { data: insData, error: iErr } = await sb
                    .from("claim_daily")
                    .insert(payload)
                    .select("*")
                    .single();
                if (iErr) throw iErr;
                dailyRow = insData;
            }

            if (toastMsg) showToast(toastMsg, "success");
            renderTodayControls();
        }

        modeSel.addEventListener("change", async () => {
            const todayRow = monthRows.find((r) => r.isoDate === todayISO);
            if (!todayRow || todayRow.checkIn) return;
            const prevStatus = todayRow.status;
            if (modeSel.value === "Work Day") {
                todayRow.status = "";
                todayRow.docName = "";
                todayRow.docPath = "";
                todayRow.docUrl = "";
                if (dailyRow && (prevStatus === "Day Leave" || prevStatus === "Medical Leave" || prevStatus === "Not Yet Started")) {
                    try {
                        await persistTodayAttendance("Switched today back to Work Day.");
                        return;
                    } catch (err) {
                        showToast(err.message || "Could not update today's status.", "error");
                    }
                }
            } else {
                todayRow.status = modeSel.value;
            }
            renderTodayControls();
        });

        // Auto-save daily job description on Work Day when edited after punching in
        descInp.addEventListener("change", async () => {
            const todayRow = monthRows.find((r) => r.isoDate === todayISO);
            if (!todayRow || modeSel.value !== "Work Day" || !todayRow.checkIn) return;
            const clean = toSentenceCase(descInp.value);
            if (todayRow.checkOut && !clean) {
                showToast("Daily job description cannot be empty after punching out.", "warning");
                descInp.value = todayRow.description || "";
                return;
            }
            if (clean === (todayRow.description || "")) return;
            todayRow.description = clean;
            try {
                await persistTodayAttendance("Daily job description updated.");
            } catch (err) {
                showToast(err.message || "Failed to save daily job description.", "error");
            }
        });

        btnIn.addEventListener("click", async () => {
            const todayRow = monthRows.find((r) => r.isoDate === todayISO);
            if (!todayRow || todayRow.checkIn) return;
            btnIn.disabled = true;
            try {
                const nowStr = formatCurrentPunchTime();
                todayRow.status = "Work Day";
                todayRow.checkIn = nowStr;
                todayRow.docName = "";
                todayRow.docPath = "";
                todayRow.docUrl = "";
                await persistTodayAttendance(`Punched In at ${nowStr}.`);
            } catch (err) {
                showToast(err.message || "Failed to Punch In.", "error");
                renderTodayControls();
            }
        });

        btnOut.addEventListener("click", async () => {
            const todayRow = monthRows.find((r) => r.isoDate === todayISO);
            if (!todayRow || !todayRow.checkIn || todayRow.checkOut) return;
            const cleanDesc = toSentenceCase(descInp.value);
            if (!cleanDesc) {
                showToast("Please write today's daily job description before punching out.", "warning");
                descInp.focus();
                return;
            }
            btnOut.disabled = true;
            try {
                const nowStr = formatCurrentPunchTime();
                todayRow.status = "Work Day";
                todayRow.checkOut = nowStr;
                todayRow.description = cleanDesc;
                descInp.value = cleanDesc;
                await persistTodayAttendance(`Punched Out at ${nowStr}.`);
            } catch (err) {
                showToast(err.message || "Failed to Punch Out.", "error");
                renderTodayControls();
            }
        });

        btnSaveLeave.addEventListener("click", async () => {
            const todayRow = monthRows.find((r) => r.isoDate === todayISO);
            if (!todayRow || todayRow.checkIn) return;
            const mode = modeSel.value;
            if (mode !== "Day Leave" && mode !== "Medical Leave" && mode !== "Not Yet Started") return;

            if (mode === "Not Yet Started") {
                const earlierWork = monthRows.find(
                    (r) => r.isoDate <= todayISO && (r.checkIn || r.checkOut)
                );
                if (earlierWork) {
                    showToast(
                        `Cannot mark today as Not Yet Started because ${earlierWork.displayDate} already has a punch record.`,
                        "warning"
                    );
                    return;
                }
                btnSaveLeave.disabled = true;
                try {
                    monthRows.forEach((r) => {
                        if (r.isoDate <= todayISO) {
                            r.status = "Not Yet Started";
                            r.locked = false;
                            r.lockReason = null;
                            r.docName = "";
                            r.docPath = "";
                            r.docUrl = "";
                            r.description = "";
                        }
                    });
                    descInp.value = "";
                    await persistTodayAttendance(`Marked ${monthRows[0].displayDate} to ${todayRow.displayDate} as Not Yet Started.`);
                } catch (err) {
                    showToast(err.message || "Failed to save status.", "error");
                    renderTodayControls();
                }
                return;
            }

            const cleanDesc = toSentenceCase(descInp.value || mode);
            const file = leaveFileInp && leaveFileInp.files ? leaveFileInp.files[0] : null;

            btnSaveLeave.disabled = true;
            try {
                await ensureActiveDraftClaim();
                if (file) {
                    const uploaded = await window.AppSupabase.uploadSupportingDocument(file, activeClaim.id, "leave");
                    todayRow.docName = uploaded.name;
                    todayRow.docPath = uploaded.path;
                    todayRow.docUrl = uploaded.url;
                    if (leaveFileInp) leaveFileInp.value = "";
                }
                todayRow.status = mode;
                todayRow.description = cleanDesc;
                descInp.value = cleanDesc;
                await persistTodayAttendance(`${mode} saved for today.`);
            } catch (err) {
                showToast(err.message || "Failed to save leave.", "error");
                renderTodayControls();
            }
        });

        await loadTodayState();
    }

    document.addEventListener("DOMContentLoaded", async () => {
        const user = window.AppAuth.requireAuth();
        if (!user) return;

        window.AppAuth.renderHeaderUser();
        const refreshed = await window.AppAuth.refreshSessionProfile();
        const activeUser = refreshed || user;

        if (window.AppAuth.isStaffRole(activeUser)) {
            document.querySelectorAll(".intern-only-menu").forEach((el) => el.remove());
            const list = document.getElementById("commonFunctionsList");
            const approvalLi = document.getElementById("approvalMenuItem");
            if (approvalLi) {
                approvalLi.innerHTML = `<a href="approval.html">Claims Approval/Verify/View</a>`;
            }
            if (list) {
                const manageLi = document.createElement("li");
                manageLi.innerHTML = `<a href="interns.html">Manage Interns &amp; Profiles</a>`;
                list.appendChild(manageLi);
            }
            applyRoleUserGuide(activeUser);
        } else {
            await initInternDailyPunch(activeUser);
        }

        document.getElementById("linkUserGuide").addEventListener("click", (e) => {
            e.preventDefault();
            openModal("userGuideModal");
        });

        document.querySelectorAll("[data-close-modal]").forEach((btn) => {
            btn.addEventListener("click", () => closeModal(btn.getAttribute("data-close-modal")));
        });
    });
})();
