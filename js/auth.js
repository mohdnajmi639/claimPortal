/**
 * Session & Authentication Helper
 * Roles:
 *  - intern: Can apply, edit/cancel, and view own claims
 *  - manager (or legacy approver/admin): Can manage interns and verify/approve intern claims
 *  - finance: Can manage interns and give final finance approval after Verified/Viewed
 */
(function () {
    const SESSION_KEY = "claimPortal_user_session";
    const IDLE_TIMEOUT_MS = 30 * 60 * 1000;      // 30 minutes inactivity timeout
    const MAX_SESSION_AGE_MS = 8 * 60 * 60 * 1000; // 8 hours maximum session lifetime
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const VALID_ROLES = new Set(["intern", "manager", "finance", "approver", "admin"]);

    // Anti-clickjacking frame-busting defense
    if (window.top !== window.self) {
        try {
            window.top.location = window.self.location;
        } catch (_) {
            document.documentElement.style.display = "none";
        }
    }

    function isValidProfileShape(obj) {
        return Boolean(
            obj &&
            typeof obj === "object" &&
            typeof obj.id === "string" &&
            UUID_RE.test(obj.id) &&
            typeof obj.full_name === "string" &&
            VALID_ROLES.has(obj.role)
        );
    }

    function getSession() {
        try {
            const raw = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (!isValidProfileShape(parsed)) {
                clearSession();
                return null;
            }

            const now = Date.now();
            const loginAt = Number(parsed._loginAt) || now;
            const lastActiveAt = Number(parsed._lastActiveAt) || now;

            if (now - loginAt > MAX_SESSION_AGE_MS || now - lastActiveAt > IDLE_TIMEOUT_MS) {
                clearSession();
                return null;
            }

            if (!parsed._loginAt || !parsed._lastActiveAt) {
                parsed._loginAt = loginAt;
                parsed._lastActiveAt = now;
                const json = JSON.stringify(parsed);
                sessionStorage.setItem(SESSION_KEY, json);
                localStorage.setItem(SESSION_KEY, json);
            }

            return parsed;
        } catch (e) {
            clearSession();
            return null;
        }
    }

    function setSession(userProfile) {
        if (!isValidProfileShape(userProfile)) return;
        const now = Date.now();
        let existingLoginAt = now;
        try {
            const prevRaw = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
            if (prevRaw) {
                const prev = JSON.parse(prevRaw);
                if (prev && prev.id === userProfile.id && Number(prev._loginAt)) {
                    existingLoginAt = Number(prev._loginAt);
                }
            }
        } catch (_) {}

        const payload = {
            ...userProfile,
            _loginAt: existingLoginAt,
            _lastActiveAt: now
        };
        const json = JSON.stringify(payload);
        sessionStorage.setItem(SESSION_KEY, json);
        localStorage.setItem(SESSION_KEY, json);
    }

    function touchActivity() {
        try {
            const raw = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
            if (!raw) return;
            const parsed = JSON.parse(raw);
            if (!isValidProfileShape(parsed)) return;
            const now = Date.now();
            if (now - (Number(parsed._lastActiveAt) || 0) < 30000) return;
            parsed._lastActiveAt = now;
            const json = JSON.stringify(parsed);
            sessionStorage.setItem(SESSION_KEY, json);
            localStorage.setItem(SESSION_KEY, json);
        } catch (_) {}
    }

    // Monitor user activity and auto-logout unattended sessions
    ["click", "keydown", "mousemove", "touchstart"].forEach((evt) => {
        window.addEventListener(evt, touchActivity, { passive: true });
    });

    setInterval(() => {
        const path = (window.location.pathname || "").toLowerCase();
        if (path.endsWith("/index.html") || path === "/" || path === "") return;
        const raw = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
        if (raw && !getSession()) {
            window.location.href = "index.html";
        }
    }, 30000);

    function clearSession() {
        sessionStorage.removeItem(SESSION_KEY);
        localStorage.removeItem(SESSION_KEY);
    }

    function isStaffRole(user) {
        if (!user) return false;
        return ["manager", "finance", "approver", "admin"].includes(user.role);
    }

    function isManagerRole(user) {
        if (!user) return false;
        return ["manager", "approver", "admin"].includes(user.role);
    }

    function isFinanceRole(user) {
        if (!user) return false;
        return user.role === "finance" || user.role === "admin";
    }

    function getRoleLabel(role) {
        switch (role) {
            case "intern":
                return "Intern";
            case "manager":
            case "approver":
                return "Approval Manager";
            case "finance":
                return "Finance Staff";
            case "admin":
                return "Admin";
            default:
                return role || "User";
        }
    }

    function requireAuth() {
        const user = getSession();
        if (!user || !user.id) {
            window.location.href = "index.html";
            return null;
        }
        return user;
    }

    function requireIntern() {
        const user = requireAuth();
        if (!user) return null;
        if (user.role !== "intern") {
            window.AppUtils.showToast("Staff members cannot submit personal intern claims.", "warning");
            window.location.href = "main.html";
            return null;
        }
        return user;
    }

    function requireStaff() {
        const user = requireAuth();
        if (!user) return null;
        if (!isStaffRole(user)) {
            window.AppUtils.showToast("Access restricted to Approval Manager or Finance Staff.", "error");
            window.location.href = "main.html";
            return null;
        }
        return user;
    }

    function logout() {
        clearSession();
        window.location.href = "index.html";
    }

    function renderHeaderUser(containerId = "headerUserActions") {
        const container = document.getElementById(containerId);
        const user = getSession();
        if (!container || !user) return;
        const roleLabel = getRoleLabel(user.role);
        container.innerHTML = `
            <span class="user-pill">${window.AppUtils.escapeHtml(user.full_name)} (${window.AppUtils.escapeHtml(user.staff_id)}) • ${roleLabel}</span>
            <button type="button" class="btn btn-outline btn-sm" id="btnLogout">Logout</button>
        `;
        const btn = document.getElementById("btnLogout");
        if (btn) btn.addEventListener("click", logout);
    }

    async function refreshSessionProfile() {
        const current = getSession();
        if (!current || !current.id) return null;
        const sb = await window.AppSupabase.getClient();
        if (!sb) return current;

        const { data, error } = await sb
            .from("interns")
            .select(
                "id, staff_id, full_name, company, department_name, approval_manager, basic_salary, start_period, end_period, bank_name, bank_account_number, role, is_former"
            )
            .eq("id", current.id)
            .single();

        if (!error && data) {
            setSession(data);
            return data;
        }
        return current;
    }

    window.AppAuth = {
        getSession,
        setSession,
        clearSession,
        isStaffRole,
        isManagerRole,
        isFinanceRole,
        getRoleLabel,
        requireAuth,
        requireIntern,
        requireStaff,
        logout,
        renderHeaderUser,
        refreshSessionProfile
    };
})();
