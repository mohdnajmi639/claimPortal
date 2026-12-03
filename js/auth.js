/**
 * Session & Authentication Helper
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

    function requireAuth() {
        const user = getSession();
        if (!user || !user.id) {
            window.location.href = "index.html";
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
        const roleLabel = user.role === "intern" ? "Intern" : user.role === "approver" ? "Superior" : "Manager";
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
                "id, staff_id, full_name, company, gdd, pl_code, immediate_superior, approval_manager, basic_salary, start_period, end_period, bank_name, bank_account_number, role, is_former"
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
        requireAuth,
        logout,
        renderHeaderUser,
        refreshSessionProfile
    };
})();
