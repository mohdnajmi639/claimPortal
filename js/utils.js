/**
 * Shared Formatting, Validation, Malaysian Calendar, Overtime (Employment Act 1955), and UI Helpers
 */
(function () {
    const MONTHS = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun",
        "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
    ];

    const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

    // Fixed annual Malaysian Federal public holidays (MM-DD)
    const FIXED_PUBLIC_HOLIDAYS = {
        "01-01": "New Year's Day",
        "05-01": "Labour Day",
        "08-31": "Merdeka Day",
        "09-16": "Malaysia Day",
        "12-25": "Christmas Day"
    };

    // Moveable Malaysian Federal public holidays (2025 - 2028)
    const YEARLY_PUBLIC_HOLIDAYS = {
        // 2025
        "2025-01-29": "Chinese New Year",
        "2025-01-30": "Chinese New Year (Day 2)",
        "2025-02-11": "Thaipusam",
        "2025-03-18": "Nuzul Al-Quran",
        "2025-03-31": "Hari Raya Aidilfitri",
        "2025-04-01": "Hari Raya Aidilfitri (Day 2)",
        "2025-05-12": "Wesak Day",
        "2025-06-02": "Agong's Birthday",
        "2025-06-07": "Hari Raya Haji",
        "2025-06-27": "Awal Muharram",
        "2025-09-05": "Maulidur Rasul",
        "2025-10-20": "Deepavali",

        // 2026
        "2026-02-01": "Thaipusam",
        "2026-02-02": "Thaipusam (Observed)",
        "2026-02-17": "Chinese New Year",
        "2026-02-18": "Chinese New Year (Day 2)",
        "2026-03-07": "Nuzul Al-Quran",
        "2026-03-21": "Hari Raya Aidilfitri",
        "2026-03-22": "Hari Raya Aidilfitri (Day 2)",
        "2026-03-23": "Hari Raya Aidilfitri (Observed)",
        "2026-05-27": "Hari Raya Haji",
        "2026-05-31": "Wesak Day",
        "2026-06-01": "Agong's Birthday",
        "2026-06-02": "Wesak Day (Observed)",
        "2026-06-17": "Awal Muharram",
        "2026-08-25": "Maulidur Rasul",
        "2026-11-08": "Deepavali",
        "2026-11-09": "Deepavali (Observed)",

        // 2027
        "2027-01-22": "Thaipusam",
        "2027-02-06": "Chinese New Year",
        "2027-02-07": "Chinese New Year (Day 2)",
        "2027-02-08": "Chinese New Year (Observed)",
        "2027-02-24": "Nuzul Al-Quran",
        "2027-03-10": "Hari Raya Aidilfitri",
        "2027-03-11": "Hari Raya Aidilfitri (Day 2)",
        "2027-05-17": "Hari Raya Haji",
        "2027-05-20": "Wesak Day",
        "2027-06-06": "Awal Muharram",
        "2027-06-07": "Agong's Birthday",
        "2027-08-15": "Maulidur Rasul",
        "2027-08-16": "Maulidur Rasul (Observed)",
        "2027-10-28": "Deepavali",

        // 2028
        "2028-01-26": "Chinese New Year",
        "2028-01-27": "Chinese New Year (Day 2)",
        "2028-02-26": "Hari Raya Aidilfitri",
        "2028-02-27": "Hari Raya Aidilfitri (Day 2)",
        "2028-02-28": "Hari Raya Aidilfitri (Observed)",
        "2028-05-05": "Hari Raya Haji",
        "2028-05-09": "Wesak Day",
        "2028-05-26": "Awal Muharram",
        "2028-06-05": "Agong's Birthday",
        "2028-08-03": "Maulidur Rasul",
        "2028-10-17": "Deepavali"
    };

    function escapeHtml(str) {
        if (str === null || str === undefined) return "";
        return String(str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    /**
     * Enforces balanced sentence casing: first letter capitalized, all remaining letters lowercase.
     */
    function toSentenceCase(str) {
        const cleaned = String(str === null || str === undefined ? "" : str)
            .trim()
            .replace(/\s+/g, " ");
        if (!cleaned) return "";
        const lower = cleaned.toLowerCase();
        const firstLetterIdx = lower.search(/[a-z]/);
        if (firstLetterIdx === -1) return lower;
        return (
            lower.slice(0, firstLetterIdx) +
            lower.charAt(firstLetterIdx).toUpperCase() +
            lower.slice(firstLetterIdx + 1)
        );
    }

    /**
     * Live typing version of sentence casing: preserves spaces and exact character positions
     * while capitalizing the first letter and lowercasing all remaining letters.
     */
    function liveSentenceCase(str) {
        if (str === null || str === undefined) return "";
        const s = String(str);
        if (!s) return "";
        const lower = s.toLowerCase();
        const firstLetterIdx = lower.search(/[a-z]/);
        if (firstLetterIdx === -1) return lower;
        return (
            lower.slice(0, firstLetterIdx) +
            lower.charAt(firstLetterIdx).toUpperCase() +
            lower.slice(firstLetterIdx + 1)
        );
    }

    /**
     * Wires an input/textarea to apply sentence casing live while typing and clean trimming on blur.
     */
    function wireLiveSentenceCase(inputEl, onValueChange) {
        if (!inputEl) return;
        inputEl.addEventListener("input", () => {
            const start = inputEl.selectionStart;
            const end = inputEl.selectionEnd;
            const next = liveSentenceCase(inputEl.value);
            if (next !== inputEl.value) {
                inputEl.value = next;
                if (typeof start === "number" && typeof end === "number") {
                    try {
                        inputEl.setSelectionRange(start, end);
                    } catch (_) {
                        // Ignore inputs that do not support selection ranges
                    }
                }
            }
            if (typeof onValueChange === "function") {
                onValueChange(inputEl.value);
            }
        });
        inputEl.addEventListener("blur", () => {
            const cleaned = toSentenceCase(inputEl.value);
            if (cleaned !== inputEl.value) {
                inputEl.value = cleaned;
            }
            if (typeof onValueChange === "function") {
                onValueChange(inputEl.value);
            }
        });
    }

    /**
     * Builds a large, high-clarity analog wall clock SVG (all 12 numerals + 60 minute ticks)
     * and updates its hands in real time.
     */
    function createWallClockSvg(size = 112) {
        const ticks = [];
        for (let i = 0; i < 60; i++) {
            const deg = i * 6;
            const isHour = i % 5 === 0;
            const isQuarter = i % 15 === 0;
            const y1 = 9.5;
            const y2 = isQuarter ? 17.5 : isHour ? 16 : 13;
            const width = isQuarter ? 2.4 : isHour ? 1.8 : 0.9;
            const color = isHour ? "#1b3a63" : "#94a3b8";
            ticks.push(
                `<line x1="60" y1="${y1}" x2="60" y2="${y2}" stroke="${color}" stroke-width="${width}" stroke-linecap="round" transform="rotate(${deg} 60 60)"/>`
            );
        }

        const numerals = [];
        const rNum = 35.5;
        for (let n = 1; n <= 12; n++) {
            const rad = ((n * 30 - 90) * Math.PI) / 180;
            const x = (60 + rNum * Math.cos(rad)).toFixed(2);
            const y = (60 + rNum * Math.sin(rad) + 3.6).toFixed(2);
            const weight = n % 3 === 0 ? "700" : "600";
            numerals.push(
                `<text x="${x}" y="${y}" text-anchor="middle" font-size="10.5" font-weight="${weight}" fill="#102033" font-family="Segoe UI, Arial, sans-serif">${n}</text>`
            );
        }

        return `
            <svg class="wall-clock-svg" width="${size}" height="${size}" viewBox="0 0 120 120" role="img" aria-label="Real-time analog wall clock">
                <circle cx="60" cy="60" r="56" fill="#ffffff" stroke="#1b3a63" stroke-width="4"/>
                <circle cx="60" cy="60" r="51.5" fill="none" stroke="#dce3ec" stroke-width="1"/>
                ${ticks.join("")}
                ${numerals.join("")}
                <line class="wc-hour" x1="60" y1="65" x2="60" y2="33" stroke="#102033" stroke-width="3.8" stroke-linecap="round"/>
                <line class="wc-min" x1="60" y1="67" x2="60" y2="20" stroke="#1b3a63" stroke-width="2.6" stroke-linecap="round"/>
                <line class="wc-sec" x1="60" y1="70" x2="60" y2="16" stroke="#b91c1c" stroke-width="1.4" stroke-linecap="round"/>
                <circle cx="60" cy="60" r="3.8" fill="#1b3a63"/>
                <circle cx="60" cy="60" r="1.5" fill="#ffffff"/>
            </svg>`;
    }

    function updateWallClock(containerEl, date = new Date()) {
        if (!containerEl) return;
        if (!containerEl.querySelector("svg")) {
            const size = Number(containerEl.dataset.clockSize) || 112;
            containerEl.innerHTML = createWallClockSvg(size);
        }
        const sec = date.getSeconds();
        const min = date.getMinutes() + sec / 60;
        const hr = (date.getHours() % 12) + min / 60;

        const hrHand = containerEl.querySelector(".wc-hour");
        const minHand = containerEl.querySelector(".wc-min");
        const secHand = containerEl.querySelector(".wc-sec");

        if (hrHand) hrHand.setAttribute("transform", `rotate(${(hr * 30).toFixed(2)} 60 60)`);
        if (minHand) minHand.setAttribute("transform", `rotate(${(min * 6).toFixed(2)} 60 60)`);
        if (secHand) secHand.setAttribute("transform", `rotate(${sec * 6} 60 60)`);
    }

    /**
     * Maps stored DB vehicle_type enum ('Car RM0.80', 'Motorcycle RM0.50', 'Public Transport')
     * to clean display labels without rates embedded in the vehicle name.
     */
    function formatVehicleTypeLabel(vehicleType) {
        const v = String(vehicleType || "").trim();
        if (v.startsWith("Car")) return "Car";
        if (v.startsWith("Motorcycle")) return "Motorcycle";
        if (v === "Public Transport") return "Public Transport";
        return v || "-";
    }

    function getPublicHolidayName(isoDate) {
        if (!isoDate || String(isoDate).length < 10) return null;
        const clean = String(isoDate).slice(0, 10);
        if (YEARLY_PUBLIC_HOLIDAYS[clean]) {
            return YEARLY_PUBLIC_HOLIDAYS[clean];
        }
        const mmdd = clean.slice(5, 10);
        if (FIXED_PUBLIC_HOLIDAYS[mmdd]) {
            return FIXED_PUBLIC_HOLIDAYS[mmdd];
        }
        // Check if Monday is an observed replacement for a fixed holiday falling on Sunday
        const parts = clean.split("-").map(Number);
        if (parts.length === 3) {
            const dt = new Date(parts[0], parts[1] - 1, parts[2]);
            if (dt.getDay() === 1) {
                const prev = new Date(parts[0], parts[1] - 1, parts[2] - 1);
                const prevMmDd = `${String(prev.getMonth() + 1).padStart(2, "0")}-${String(prev.getDate()).padStart(2, "0")}`;
                if (FIXED_PUBLIC_HOLIDAYS[prevMmDd]) {
                    return `${FIXED_PUBLIC_HOLIDAYS[prevMmDd]} (Observed)`;
                }
            }
        }
        return null;
    }

    /**
     * Automatically classifies a calendar date (YYYY-MM-DD) for both Daily Attendance and Overtime Claims.
     */
    function getMalaysianDayInfo(isoDate) {
        if (!isoDate || String(isoDate).length < 10) {
            return {
                valid: false,
                isoDate: "",
                dayOfWeek: -1,
                dayName: "-",
                isWeekend: false,
                isPublicHoliday: false,
                holidayName: null,
                attendanceStatus: "Work Day",
                otDayType: "Normal Day",
                otRateSummary: "1.5x HRP / hr"
            };
        }
        const clean = String(isoDate).slice(0, 10);
        const [y, m, d] = clean.split("-").map(Number);
        const dt = new Date(y, m - 1, d);
        const dow = dt.getDay();
        const dayName = DAY_NAMES[dow] || "-";
        const holidayName = getPublicHolidayName(clean);

        if (holidayName) {
            return {
                valid: true,
                isoDate: clean,
                dayOfWeek: dow,
                dayName,
                isWeekend: dow === 0 || dow === 6,
                isPublicHoliday: true,
                holidayName,
                attendanceStatus: "Public Holiday",
                otDayType: "Public Holiday",
                otRateSummary: `Public Holiday (${holidayName}) — 2.0x ORP (≤8 hrs), 3.0x HRP (>8 hrs)`
            };
        }

        if (dow === 0) {
            return {
                valid: true,
                isoDate: clean,
                dayOfWeek: dow,
                dayName,
                isWeekend: true,
                isPublicHoliday: false,
                holidayName: null,
                attendanceStatus: "Rest Day (Sunday)",
                otDayType: "Rest Day",
                otRateSummary: "Rest Day (Sunday) — 0.5x ORP (≤4 hrs), 1.0x ORP (4–8 hrs), 2.0x HRP (>8 hrs)"
            };
        }

        if (dow === 6) {
            return {
                valid: true,
                isoDate: clean,
                dayOfWeek: dow,
                dayName,
                isWeekend: true,
                isPublicHoliday: false,
                holidayName: null,
                attendanceStatus: "Off Day (Saturday)",
                otDayType: "Off Day",
                otRateSummary: "Off Day (Saturday) — 1.5x HRP / hr"
            };
        }

        return {
            valid: true,
            isoDate: clean,
            dayOfWeek: dow,
            dayName,
            isWeekend: false,
            isPublicHoliday: false,
            holidayName: null,
            attendanceStatus: "Work Day",
            otDayType: "Normal Day",
            otRateSummary: "Normal Working Day — 1.5x HRP / hr (outside 9:00 AM – 6:00 PM)"
        };
    }

    function formatCurrency(value) {
        const num = Number(value) || 0;
        return num.toLocaleString("en-MY", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        });
    }

    function round2(value) {
        return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
    }

    function formatDateMY(isoDate) {
        if (!isoDate) return "-";
        const clean = String(isoDate).slice(0, 10);
        const parts = clean.split("-");
        if (parts.length !== 3) return clean;
        return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }

    function getTodayISO() {
        const d = new Date();
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        const dd = String(d.getDate()).padStart(2, "0");
        return `${yyyy}-${mm}-${dd}`;
    }

    function getMonthName(monthNumber) {
        const idx = Number(monthNumber) - 1;
        return MONTHS[idx] || String(monthNumber);
    }

    function getDaysInMonth(monthNumber, yearNumber) {
        return new Date(Number(yearNumber), Number(monthNumber), 0).getDate();
    }

    function isClaimOverdue(claimMonth, claimYear) {
        const now = new Date();
        const currentMonth = now.getMonth() + 1;
        const currentYear = now.getFullYear();
        const diffMonths = (currentYear - Number(claimYear)) * 12 + (currentMonth - Number(claimMonth));
        return diffMonths > 3;
    }

    function toMinutes24(hour, minute, ampm) {
        let h = parseInt(hour, 10);
        const m = parseInt(minute, 10) || 0;
        if (isNaN(h) || h < 1 || h > 12 || m < 0 || m > 59) return null;
        if (ampm === "AM") {
            if (h === 12) h = 0;
        } else {
            if (h !== 12) h += 12;
        }
        return h * 60 + m;
    }

    function format12Hour(hour, minute, ampm) {
        const h = parseInt(hour, 10);
        const m = String(parseInt(minute, 10) || 0).padStart(2, "0");
        return `${h}:${m} ${ampm.toLowerCase()}`;
    }

    function parse12HourString(str) {
        if (!str) return { hour: 6, minute: 0, ampm: "PM" };
        const m = String(str).trim().match(/^(\d{1,2}):(\d{2})\s*(am|pm)$/i);
        if (!m) return { hour: 6, minute: 0, ampm: "PM" };
        return {
            hour: parseInt(m[1], 10),
            minute: parseInt(m[2], 10),
            ampm: m[3].toUpperCase()
        };
    }

    /**
     * Employment Act 1955 Overtime Calculation (Non-shift Employee)
     * ORP = Basic Salary / 26
     * HRP = ORP / 8
     * Overtime excludes rest time.
     */
    function calculateOvertime({ fromHour, fromMin, fromAmPm, toHour, toMin, toAmPm, restHours, dayType, basicSalary }) {
        const startMins = toMinutes24(fromHour, fromMin, fromAmPm);
        const endMins = toMinutes24(toHour, toMin, toAmPm);
        if (startMins === null || endMins === null || startMins === endMins) {
            return { valid: false, hours: 0, rawHours: 0, startMins, endMins, hourlyWage: 0, otRatePerHr: 0, total: 0 };
        }

        let diffMins = endMins - startMins;
        if (diffMins < 0) {
            // Allow overnight shift crossing midnight
            diffMins += 24 * 60;
        }

        const rawHours = round2(diffMins / 60);
        const rest = Math.max(0, Number(restHours) || 0);
        if (rest >= rawHours) {
            return { valid: false, hours: 0, rawHours, startMins, endMins, hourlyWage: 0, otRatePerHr: 0, total: 0 };
        }

        const netHours = Math.max(0, round2(rawHours - rest));
        const salary = Math.max(0, Number(basicSalary) || 0);
        const orp = salary / 26;
        const hrp = orp / 8;
        const hourlyWage = round2(hrp);

        let total = 0;
        let otRatePerHr = 0;

        if (netHours > 0 && salary > 0) {
            switch (dayType) {
                case "Normal Day":
                case "Off Day":
                    otRatePerHr = round2(hrp * 1.5);
                    total = round2(netHours * (hrp * 1.5));
                    break;
                case "Rest Day":
                    if (netHours <= 4) {
                        total = round2(0.5 * orp);
                    } else if (netHours <= 8) {
                        total = round2(1.0 * orp);
                    } else {
                        total = round2(1.0 * orp + (netHours - 8) * (2.0 * hrp));
                    }
                    otRatePerHr = round2(total / netHours);
                    break;
                case "Public Holiday":
                    if (netHours <= 8) {
                        total = round2(2.0 * orp);
                    } else {
                        total = round2(2.0 * orp + (netHours - 8) * (3.0 * hrp));
                    }
                    otRatePerHr = round2(total / netHours);
                    break;
                default:
                    otRatePerHr = round2(hrp * 1.5);
                    total = round2(netHours * (hrp * 1.5));
            }
        }

        return {
            valid: true,
            hours: netHours,
            rawHours,
            startMins,
            endMins,
            hourlyWage,
            otRatePerHr,
            total
        };
    }

    function getStatusClass(status) {
        switch (status) {
            case "New":
                return "status-text-new";
            case "Pending for Submission":
                return "status-text-pending";
            case "Pending for Approval":
                return "status-text-approval";
            case "Verified/Viewed":
                return "status-text-verified";
            case "Approved":
                return "status-text-approved";
            case "Rejected":
            case "Cancelled":
                return "status-text-rejected";
            default:
                return "";
        }
    }

    function showToast(message, type = "info") {
        let container = document.getElementById("toastContainer");
        if (!container) {
            container = document.createElement("div");
            container.id = "toastContainer";
            container.className = "toast-container";
            document.body.appendChild(container);
        }

        const isAlert = type === "error" || type === "warning";
        const isSuccess = type === "success";
        const toast = document.createElement("div");
        toast.className = `toast toast-${isAlert ? "error" : type}`;

        if (isAlert) {
            const icon = document.createElement("span");
            icon.className = "toast-alert-icon";
            icon.setAttribute("aria-hidden", "true");
            icon.textContent = "!";
            toast.appendChild(icon);
        } else if (isSuccess) {
            const icon = document.createElement("span");
            icon.className = "toast-success-icon";
            icon.setAttribute("aria-hidden", "true");
            icon.innerHTML = `<svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M3 8.5L6.5 12L13 4.5" stroke="#15803d" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
            toast.appendChild(icon);
        }

        const msgSpan = document.createElement("span");
        msgSpan.className = "toast-message";
        msgSpan.textContent = message;
        toast.appendChild(msgSpan);

        container.appendChild(toast);

        setTimeout(() => {
            toast.remove();
        }, 4200);
    }

    function populateYearSelect(selectEl, selectedYear) {
        if (!selectEl) return;
        const currentYear = new Date().getFullYear();
        const maxYear = Math.max(currentYear + 4, Number(selectedYear) || currentYear);
        const minYear = Math.min(2020, Number(selectedYear) || 2020);
        const years = [];
        for (let y = maxYear; y >= minYear; y--) {
            years.push(y);
        }
        selectEl.innerHTML = years
            .map((y) => `<option value="${y}" ${Number(selectedYear) === y ? "selected" : ""}>${y}</option>`)
            .join("");
    }

    function populateMonthSelect(selectEl, selectedMonth) {
        if (!selectEl) return;
        selectEl.innerHTML = MONTHS.map(
            (name, idx) => `<option value="${idx + 1}" ${Number(selectedMonth) === idx + 1 ? "selected" : ""}>${name}</option>`
        ).join("");
    }

    function formatCurrentPunchTime() {
        const d = new Date();
        let h = d.getHours();
        const m = String(d.getMinutes()).padStart(2, "0");
        const ampm = h >= 12 ? "PM" : "AM";
        h = h % 12 || 12;
        return `${String(h).padStart(2, "0")}:${m} ${ampm}`;
    }

    function buildMonthAttendanceRows(month, year, savedEntries, internStartPeriod) {
        const m = Number(month);
        const y = Number(year);
        const mmStr = String(m).padStart(2, "0");
        const totalDays = getDaysInMonth(m, y);
        const todayISO = getTodayISO();
        const monthStartISO = `${y}-${mmStr}-01`;
        const monthEndISO = `${y}-${mmStr}-${String(totalDays).padStart(2, "0")}`;
        const cleanStartPeriod = internStartPeriod ? String(internStartPeriod).slice(0, 10) : "";

        const savedMap = new Map();
        let maxSavedNotStartedISO = "";
        let earliestActiveWorkISO = "";

        if (Array.isArray(savedEntries)) {
            savedEntries.forEach((e) => {
                if (!e || !e.isoDate) return;
                savedMap.set(e.isoDate, e);
                if (e.status === "Not Yet Started" && e.isoDate > maxSavedNotStartedISO) {
                    maxSavedNotStartedISO = e.isoDate;
                }
                if ((e.checkIn || e.checkOut || e.status === "Day Leave" || e.status === "Medical Leave") &&
                    (!earliestActiveWorkISO || e.isoDate < earliestActiveWorkISO)) {
                    earliestActiveWorkISO = e.isoDate;
                }
            });
        }

        // Auto-detect late-month start from intern's start_period when no saved record contradicts it
        let autoNotStartedBeforeISO = "";
        if (cleanStartPeriod && cleanStartPeriod > monthStartISO && cleanStartPeriod <= monthEndISO) {
            if (savedMap.size === 0 && (!earliestActiveWorkISO || cleanStartPeriod <= earliestActiveWorkISO)) {
                autoNotStartedBeforeISO = cleanStartPeriod;
            }
        }

        const rows = [];
        for (let d = 1; d <= totalDays; d++) {
            const isoDate = `${y}-${mmStr}-${String(d).padStart(2, "0")}`;
            const displayDate = `${String(d).padStart(2, "0")}/${mmStr}/${y}`;
            const cal = getMalaysianDayInfo(isoDate);
            const saved = savedMap.get(isoDate) || {};
            const isFuture = isoDate > todayISO;
            const isToday = isoDate === todayISO;
            const isCalendarOffDay = Boolean(cal.isPublicHoliday || cal.isWeekend);
            const defaultCalendarDesc = cal.isPublicHoliday
                ? toSentenceCase(cal.holidayName || "Public holiday")
                : cal.isWeekend
                ? toSentenceCase(cal.attendanceStatus)
                : "";

            if (isFuture) {
                rows.push({
                    isoDate,
                    displayDate,
                    dayName: cal.dayName,
                    isToday: false,
                    isCalendarOffDay,
                    isPublicHoliday: cal.isPublicHoliday,
                    isWeekend: cal.isWeekend,
                    holidayName: cal.holidayName,
                    calendarStatus: cal.attendanceStatus,
                    defaultCalendarDesc,
                    locked: true,
                    lockReason: "future",
                    status: "Upcoming",
                    checkIn: "",
                    checkOut: "",
                    description: cal.isPublicHoliday ? toSentenceCase(`Public holiday - ${cal.holidayName}`) : "",
                    docName: "",
                    docPath: "",
                    docUrl: ""
                });
                continue;
            }

            const hasPunchIn = Boolean(saved.checkIn);
            const hasPunchOut = Boolean(saved.checkOut);
            const rawSt = saved.status || "";

            const shouldBeNotStarted =
                !hasPunchIn &&
                !hasPunchOut &&
                (rawSt === "Not Yet Started" ||
                    (maxSavedNotStartedISO && isoDate <= maxSavedNotStartedISO && (!earliestActiveWorkISO || isoDate < earliestActiveWorkISO)) ||
                    (autoNotStartedBeforeISO && isoDate < autoNotStartedBeforeISO));

            if (shouldBeNotStarted) {
                rows.push({
                    isoDate,
                    displayDate,
                    dayName: cal.dayName,
                    isToday,
                    isCalendarOffDay,
                    isPublicHoliday: cal.isPublicHoliday,
                    isWeekend: cal.isWeekend,
                    holidayName: cal.holidayName,
                    calendarStatus: cal.attendanceStatus,
                    defaultCalendarDesc,
                    locked: false,
                    lockReason: null,
                    status: "Not Yet Started",
                    checkIn: "",
                    checkOut: "",
                    description: saved.description ? toSentenceCase(saved.description) : "",
                    docName: "",
                    docPath: "",
                    docUrl: ""
                });
                continue;
            }

            if (cal.isPublicHoliday) {
                rows.push({
                    isoDate,
                    displayDate,
                    dayName: cal.dayName,
                    isToday,
                    isCalendarOffDay: true,
                    isPublicHoliday: true,
                    isWeekend: cal.isWeekend,
                    holidayName: cal.holidayName,
                    calendarStatus: "Public Holiday",
                    defaultCalendarDesc,
                    locked: true,
                    lockReason: "holiday",
                    status: "Public Holiday",
                    checkIn: "",
                    checkOut: "",
                    description: defaultCalendarDesc,
                    docName: "",
                    docPath: "",
                    docUrl: ""
                });
                continue;
            }

            if (cal.isWeekend) {
                rows.push({
                    isoDate,
                    displayDate,
                    dayName: cal.dayName,
                    isToday,
                    isCalendarOffDay: true,
                    isPublicHoliday: false,
                    isWeekend: true,
                    holidayName: null,
                    calendarStatus: cal.attendanceStatus,
                    defaultCalendarDesc,
                    locked: true,
                    lockReason: "weekend",
                    status: cal.attendanceStatus,
                    checkIn: "",
                    checkOut: "",
                    description: defaultCalendarDesc,
                    docName: "",
                    docPath: "",
                    docUrl: ""
                });
                continue;
            }

            // Weekday (Mon-Fri, non-Public Holiday, <= today)
            let status = "";
            if (hasPunchIn || hasPunchOut) {
                status = "Work Day";
            } else if (rawSt === "Day Leave" || rawSt === "Take Leave") {
                status = "Day Leave";
            } else if (rawSt === "Medical Leave") {
                status = "Medical Leave";
            }

            const isLeave = status === "Day Leave" || status === "Medical Leave";

            rows.push({
                isoDate,
                displayDate,
                dayName: cal.dayName,
                isToday,
                isCalendarOffDay: false,
                isPublicHoliday: false,
                isWeekend: false,
                holidayName: null,
                calendarStatus: "Work Day",
                defaultCalendarDesc: "",
                locked: !isToday && Boolean(hasPunchIn && hasPunchOut),
                lockReason: !isToday && Boolean(hasPunchIn && hasPunchOut) ? "workday_complete" : null,
                status,
                checkIn: hasPunchIn ? saved.checkIn : "",
                checkOut: hasPunchOut ? saved.checkOut : "",
                description: saved.description ? toSentenceCase(saved.description) : "",
                docName: isLeave ? (saved.docName || "") : "",
                docPath: isLeave ? (saved.docPath || "") : "",
                docUrl: isLeave ? (saved.docUrl || "") : ""
            });
        }

        return rows;
    }

    function computeAttendanceEntitlement(rows, basicSalary, totalMonthDays) {
        let workDays = 0;
        let inProgressDays = 0;
        let calendarOffDays = 0;
        let dayLeaveCount = 0;
        let medicalLeaveCount = 0;
        let notStartedDays = 0;
        let absentDays = 0;

        rows.forEach((r) => {
            if (r.lockReason === "future") return;
            if (r.status === "Not Yet Started") {
                notStartedDays += 1;
                return;
            }
            if (r.lockReason === "holiday" || r.lockReason === "weekend" ||
                r.status === "Public Holiday" || r.status === "Off Day (Saturday)" || r.status === "Rest Day (Sunday)") {
                calendarOffDays += 1;
                return;
            }
            if (r.status === "Work Day") {
                if (r.checkIn && r.checkOut) {
                    workDays += 1;
                } else {
                    inProgressDays += 1;
                }
            } else if (r.status === "Day Leave") {
                dayLeaveCount += 1;
            } else if (r.status === "Medical Leave") {
                medicalLeaveCount += 1;
            } else {
                absentDays += 1;
            }
        });

        const entitledCalendarDays = workDays > 0 ? calendarOffDays : 0;
        const entitledDays = Math.min(workDays + entitledCalendarDays, totalMonthDays);
        const salary = Math.max(0, Number(basicSalary) || 0);
        const amount =
            entitledDays === totalMonthDays
                ? round2(salary)
                : round2((salary * entitledDays) / totalMonthDays);

        return {
            entitledDays,
            workDays,
            inProgressDays,
            entitledCalendarDays,
            dayLeaveCount,
            medicalLeaveCount,
            notStartedDays,
            absentDays,
            amount
        };
    }

    function serializeMonthAttendanceRows(rows) {
        return rows
            .filter((r) => r.lockReason !== "future")
            .map((r) => {
                const isLeave = r.status === "Day Leave" || r.status === "Medical Leave";
                return {
                    isoDate: r.isoDate,
                    displayDate: r.displayDate,
                    dayName: r.dayName,
                    status: r.status || "",
                    checkIn: r.checkIn || "",
                    checkOut: r.checkOut || "",
                    description: toSentenceCase(r.description || ""),
                    docName: isLeave ? (r.docName || "") : "",
                    docPath: isLeave ? (r.docPath || "") : "",
                    docUrl: isLeave ? (r.docUrl || "") : ""
                };
            });
    }

    // Global CSP-safe navigation handler (replaces inline onclick="history.back()")
    document.addEventListener("DOMContentLoaded", () => {
        document.querySelectorAll("[data-history-back]").forEach((btn) => {
            btn.addEventListener("click", () => {
                if (window.history.length > 1) {
                    window.history.back();
                } else {
                    window.location.href = "main.html";
                }
            });
        });
    });

    window.AppUtils = {
        MONTHS,
        escapeHtml,
        toSentenceCase,
        liveSentenceCase,
        wireLiveSentenceCase,
        createWallClockSvg,
        updateWallClock,
        formatVehicleTypeLabel,
        getPublicHolidayName,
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
        populateYearSelect,
        populateMonthSelect
    };
})();
