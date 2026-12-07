/**
 * Shared Formatting, Validation, Overtime (Employment Act 1955), and UI Helpers
 */
(function () {
    const MONTHS = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun",
        "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
    ];

    function escapeHtml(str) {
        if (str === null || str === undefined) return "";
        return String(str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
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

    /**
     * Checks whether a claim month/year is overdue by more than 3 months.
     * Example: If current month is Dec 2026, claims for Aug 2026 (diff=4) are overdue.
     */
    function isClaimOverdue(claimMonth, claimYear) {
        const now = new Date();
        const currentMonth = now.getMonth() + 1;
        const currentYear = now.getFullYear();
        const diffMonths = (currentYear - Number(claimYear)) * 12 + (currentMonth - Number(claimMonth));
        return diffMonths > 3;
    }

    /**
     * Parses 12-hour input { hour, minute, ampm } into minutes from midnight (0..1439).
     */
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
        if (!str) return { hour: 5, minute: 30, ampm: "PM" };
        const m = String(str).trim().match(/^(\d{1,2}):(\d{2})\s*(am|pm)$/i);
        if (!m) return { hour: 5, minute: 30, ampm: "PM" };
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
     * - Normal Day: 1.5 x HRP per hour
     * - Off Day: 1.5 x HRP per hour
     * - Rest Day:
     *     <= 4 hrs: 0.5 x ORP
     *     > 4 and <= 8 hrs: 1.0 x ORP
     *     > 8 hrs: 1.0 x ORP + (hrs - 8) * 2.0 x HRP
     * - Public Holiday:
     *     <= 8 hrs: 2.0 x ORP
     *     > 8 hrs: 2.0 x ORP + (hrs - 8) * 3.0 x HRP
     */
    function calculateOvertime({ fromHour, fromMin, fromAmPm, toHour, toMin, toAmPm, restHours, dayType, basicSalary }) {
        const startMins = toMinutes24(fromHour, fromMin, fromAmPm);
        const endMins = toMinutes24(toHour, toMin, toAmPm);
        if (startMins === null || endMins === null) {
            return { valid: false, hours: 0, hourlyWage: 0, otRatePerHr: 0, total: 0 };
        }

        let diffMins = endMins - startMins;
        if (diffMins <= 0) {
            // Allow overnight shift crossing midnight
            diffMins += 24 * 60;
        }

        const rest = Math.max(0, Number(restHours) || 0);
        const netHours = Math.max(0, round2(diffMins / 60 - rest));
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
            case "Verified/ Viewed":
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
        }, 3800);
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
