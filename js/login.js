/**
 * Login Page Logic (MyInternClaim)
 */
(function () {
    const { showToast } = window.AppUtils;

    function openModal(id) {
        const el = document.getElementById(id);
        if (el) el.classList.add("open");
    }

    function closeModal(id) {
        const el = document.getElementById(id);
        if (el) el.classList.remove("open");
    }

    async function checkConnectionBanner() {
        let cfg = null;
        try {
            cfg = await window.AppSupabase.resolveConfig();
        } catch (err) {
            showToast(err.message, "error");
        }
        const banner = document.getElementById("supabaseNotice");
        if (!cfg && banner) {
            banner.style.display = "flex";
        } else if (banner) {
            banner.style.display = "none";
        }
        if (cfg) {
            const urlInput = document.getElementById("cfgSupabaseUrl");
            const keyInput = document.getElementById("cfgSupabaseKey");
            if (urlInput) urlInput.value = cfg.url;
            if (keyInput) keyInput.value = cfg.anonKey;
        }
    }

    async function handleLogin(e) {
        e.preventDefault();
        const name = document.getElementById("loginName").value.trim();
        const ic = document.getElementById("loginIc").value.trim();

        if (!name || !ic) {
            showToast("Please enter both your Name and IC Number.", "warning");
            return;
        }

        const btn = document.getElementById("btnProceed");
        btn.disabled = true;
        btn.textContent = "Verifying...";

        try {
            const sb = await window.AppSupabase.getClient();
            if (!sb) {
                showToast("Supabase is not configured yet. Click Supabase Setup first.", "error");
                openModal("supabaseSetupModal");
                return;
            }

            const { data, error } = await sb.rpc("login_intern", {
                p_name: name,
                p_ic_number: ic
            });

            if (error) {
                if (error.message && error.message.includes("schema cache")) {
                    throw new Error("Supabase database schema is not initialized yet. Run supabase/schema.sql (and seed.sql) in your Supabase SQL Editor, then retry.");
                }
                throw new Error(error.message);
            }

            const profile = Array.isArray(data) ? data[0] : data;
            if (!profile) {
                showToast("No matching record found. Please check your Name and IC Number.", "error");
                return;
            }

            window.AppAuth.setSession(profile);
            window.location.href = "main.html";
        } catch (err) {
            showToast(err.message || "Unable to verify login.", "error");
        } finally {
            btn.disabled = false;
            btn.textContent = "Proceed";
        }
    }

    async function handleRegister(e) {
        e.preventDefault();
        const btn = document.getElementById("btnRegisterSubmit");
        btn.disabled = true;
        btn.textContent = "Registering...";

        try {
            const sb = await window.AppSupabase.getClient();
            if (!sb) {
                showToast("Please configure Supabase connection first.", "error");
                openModal("supabaseSetupModal");
                return;
            }

            const payload = {
                p_full_name: document.getElementById("regName").value.trim(),
                p_ic_number: document.getElementById("regIc").value.trim(),
                p_company: document.getElementById("regCompany").value.trim(),
                p_department_name: document.getElementById("regDepartment").value.trim(),
                p_approval_manager: document.getElementById("regManager").value.trim(),
                p_basic_salary: Number(document.getElementById("regSalary").value) || 1200,
                p_start_period: document.getElementById("regStart").value || null,
                p_end_period: document.getElementById("regEnd").value || null,
                p_bank_name: document.getElementById("regBankName").value.trim(),
                p_bank_account_number: document.getElementById("regBankAcc").value.trim(),
                p_is_former: document.getElementById("regIsFormer").checked
            };

            // First check if already registered
            const { data: existing } = await sb.rpc("login_intern", {
                p_name: payload.p_full_name,
                p_ic_number: payload.p_ic_number
            });
            if (existing && existing.length > 0) {
                window.AppAuth.setSession(existing[0]);
                window.location.href = "main.html";
                return;
            }

            const { data, error } = await sb.rpc("register_intern", payload);
            if (error) throw new Error(error.message);

            const profile = Array.isArray(data) ? data[0] : data;
            if (!profile) throw new Error("Registration failed.");

            window.AppAuth.setSession(profile);
            showToast("Profile registered successfully.", "success");
            window.location.href = "main.html";
        } catch (err) {
            showToast(err.message || "Registration error.", "error");
        } finally {
            btn.disabled = false;
            btn.textContent = "Register & Proceed";
        }
    }

    document.addEventListener("DOMContentLoaded", () => {
        // Redirect if already logged in
        if (window.AppAuth.getSession()) {
            window.location.href = "main.html";
            return;
        }

        checkConnectionBanner();

        document.getElementById("loginForm").addEventListener("submit", handleLogin);
        document.getElementById("registerInternForm").addEventListener("submit", handleRegister);

        const formerBtn = document.getElementById("btnFormerIntern");
        if (formerBtn) {
            formerBtn.addEventListener("click", () => openModal("formerInternModal"));
        }

        document.getElementById("btnOpenSetupBanner").addEventListener("click", () => {
            openModal("supabaseSetupModal");
        });

        document.getElementById("btnDemoIntern").addEventListener("click", () => {
            document.getElementById("loginName").value = "Muhammad Najmi Bin Ismady";
            document.getElementById("loginIc").value = "030514-10-1234";
        });

        document.getElementById("btnDemoManager").addEventListener("click", () => {
            document.getElementById("loginName").value = "Ahmad Faizal Bin Hassan";
            document.getElementById("loginIc").value = "800505-14-9999";
        });

        document.getElementById("btnDemoFinance").addEventListener("click", () => {
            document.getElementById("loginName").value = "Nurul Ain Binti Rahman";
            document.getElementById("loginIc").value = "900312-10-4321";
        });

        document.getElementById("supabaseSetupForm").addEventListener("submit", async (e) => {
            e.preventDefault();
            const url = document.getElementById("cfgSupabaseUrl").value.trim();
            const key = document.getElementById("cfgSupabaseKey").value.trim();
            try {
                window.AppSupabase.saveLocalConfig(url, key);
            } catch (err) {
                showToast(err.message, "error");
                return;
            }
            closeModal("supabaseSetupModal");
            await checkConnectionBanner();
            showToast("Supabase configuration saved.", "success");
        });

        document.getElementById("btnClearSupabaseCfg").addEventListener("click", async () => {
            window.AppSupabase.clearLocalConfig();
            document.getElementById("cfgSupabaseUrl").value = "";
            document.getElementById("cfgSupabaseKey").value = "";
            await checkConnectionBanner();
            showToast("Cleared saved browser Supabase settings.", "info");
        });

        document.querySelectorAll("[data-close-modal]").forEach((btn) => {
            btn.addEventListener("click", () => closeModal(btn.getAttribute("data-close-modal")));
        });
    });
})();
