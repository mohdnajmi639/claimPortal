/**
 * Session & Authentication Helper
 * Roles:
 *  - intern: Can apply, edit/cancel, and view own claims
 *  - manager (or legacy approver/admin): Can manage interns and verify/approve intern claims
 *  - finance: Can manage interns and give final finance approval after Verified/ Viewed
 */
(function () {
    const SESSION_KEY = "claimPortal_user_session";

    function getSession() {
        try {
            const raw = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch (e) {
            return null;
        }
    }

    function setSession(userProfile) {
        const json = JSON.stringify(userProfile);
        sessionStorage.setItem(SESSION_KEY, json);
        localStorage.setItem(SESSION_KEY, json);
    }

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
