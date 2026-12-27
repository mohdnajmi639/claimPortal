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
        return lower.charAt(0).toUpperCase() + lower.slice(1);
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

        const toast = document.createElement("div");
        toast.className = `toast toast-${type}`;
        toast.textContent = message;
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

    window.AppUtils = {
        MONTHS,
        escapeHtml,
        toSentenceCase,
        formatVehicleTypeLabel,
        getPublicHolidayName,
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
        populateYearSelect,
        populateMonthSelect
    };
})();
