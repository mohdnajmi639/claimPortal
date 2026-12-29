/**
 * Intern Management Page Logic (Approval Manager & Finance Staff)
 */
(function () {
    const {
        escapeHtml,
        formatCurrency,
        formatDateMY,
        getMonthName,
        getStatusClass,
        showToast
    } = window.AppUtils;

    let sb = null;
    let currentUser = null;
    let isManager = false;
    let isFinance = false;
    let allInterns = [];
    let allManagers = [];
    let allFinanceStaff = [];

    function openModal(id) {
        const el = document.getElementById(id);
        if (el) el.classList.add("open");
    }

    function closeModal(id) {
        const el = document.getElementById(id);
        if (el) el.classList.remove("open");
    }

    async function loadInterns() {
        const { data, error } = await sb
            .from("interns")
            .select(
                "id, staff_id, full_name, company, department_name, approval_manager, basic_salary, start_period, end_period, bank_name, bank_account_number, role, is_former"
            )
            .eq("role", "intern")
            .order("full_name", { ascending: true });

        if (error) {
            showToast(error.message, "error");
            return;
        }
        allInterns = data || [];
        renderInternsTable();
    }

    function renderInternsTable() {
        const query = document.getElementById("internSearch").value.trim().toLowerCase();
        const typeFilter = document.getElementById("internTypeFilter").value;
        const tbody = document.getElementById("internsTableBody");

        const filtered = allInterns.filter((i) => {
            if (typeFilter === "CURRENT" && i.is_former) return false;
            if (typeFilter === "FORMER" && !i.is_former) return false;
            if (query) {
                const hay = `${i.staff_id} ${i.full_name} ${i.approval_manager} ${i.department_name}`.toLowerCase();
                if (!hay.includes(query)) return false;
            }
            return true;
        });

        if (filtered.length === 0) {
            tbody.innerHTML = `<tr><td colspan="10" class="empty-row">- No matching interns found -</td></tr>`;
            return;
        }

        tbody.innerHTML = filtered
            .map((i, idx) => {
                const period = `${formatDateMY(i.start_period)} - ${formatDateMY(i.end_period)}`;
                const bank = i.bank_name ? `${escapeHtml(i.bank_name)}<br><small>${escapeHtml(i.bank_account_number || "-")}</small>` : "-";
                return `
                    <tr>
                        <td>${idx + 1}.</td>
                        <td><strong>${escapeHtml(i.staff_id)}</strong></td>
                        <td>${escapeHtml(i.full_name)}</td>
                        <td>${escapeHtml(i.department_name || "-")}</td>
                        <td>${escapeHtml(i.approval_manager || "-")}</td>
                        <td class="text-right">${formatCurrency(i.basic_salary)}</td>
                        <td>${period}</td>
                        <td>${bank}</td>
                        <td>${i.is_former ? '<span class="status-text-pending">Former</span>' : '<span class="status-text-approved">Active</span>'}</td>
                        <td style="white-space: nowrap;">
                            <button type="button" class="btn btn-outline btn-xs" data-claims-id="${i.id}" data-intern-name="${escapeHtml(i.full_name)}">Claims</button>
                            <button type="button" class="btn btn-primary btn-xs" data-edit-intern="${i.id}">Edit</button>
                            <button type="button" class="btn btn-danger btn-xs" data-del-intern="${i.id}" data-intern-name="${escapeHtml(i.full_name)}">Delete</button>
                        </td>
                    </tr>`;
            })
            .join("");

        tbody.querySelectorAll("[data-edit-intern]").forEach((btn) => {
            btn.addEventListener("click", () => openEditIntern(btn.dataset.editIntern));
        });

        tbody.querySelectorAll("[data-claims-id]").forEach((btn) => {
            btn.addEventListener("click", () => viewInternClaims(btn.dataset.claimsId, btn.dataset.internName));
        });

        tbody.querySelectorAll("[data-del-intern]").forEach((btn) => {
            btn.addEventListener("click", () => deleteIntern(btn.dataset.delIntern, btn.dataset.internName));
        });
    }

    function openAddIntern() {
        if (!isManager) {
            showToast("Only Approval Managers can add interns.", "error");
            return;
        }
        document.getElementById("internModalTitle").textContent = "Add New Intern";
        document.getElementById("editInternId").value = "";
        document.getElementById("mStaffId").value = "";
        document.getElementById("mFullName").value = "";
        document.getElementById("mIcNumber").value = "";
        document.getElementById("mIcNumber").required = true;
        document.getElementById("mIcLabel").textContent = "IC Number *";
        document.getElementById("mCompany").value = "";
        document.getElementById("mDepartment").value = currentUser.department_name || "Information Technology";
        const mgrInput = document.getElementById("mManager");
        mgrInput.value = currentUser.full_name;
        mgrInput.readOnly = true;
        mgrInput.style.backgroundColor = "#f3f4f6";
        document.getElementById("mSalary").value = "1200.00";
        document.getElementById("mStart").value = "";
        document.getElementById("mEnd").value = "";
        document.getElementById("mBankName").value = "";
        document.getElementById("mBankAcc").value = "";
        document.getElementById("mIsFormer").checked = false;
        openModal("internFormModal");
    }

    function openEditIntern(internId) {
        const intern = allInterns.find((i) => i.id === internId);
        if (!intern) return;

        document.getElementById("internModalTitle").textContent = `Edit Intern (${intern.staff_id})`;
        document.getElementById("editInternId").value = intern.id;
        document.getElementById("mStaffId").value = intern.staff_id || "";
        document.getElementById("mFullName").value = intern.full_name || "";
        document.getElementById("mIcNumber").value = "";
        document.getElementById("mIcNumber").required = false;
        document.getElementById("mIcLabel").textContent = "New IC Number (leave blank to keep existing)";
        document.getElementById("mCompany").value = intern.company || "";
        document.getElementById("mDepartment").value = intern.department_name || "";
        const mgrInput = document.getElementById("mManager");
        mgrInput.value = intern.approval_manager || "";
        mgrInput.readOnly = false;
        mgrInput.style.backgroundColor = "";
        document.getElementById("mSalary").value = Number(intern.basic_salary || 1200).toFixed(2);
        document.getElementById("mStart").value = intern.start_period || "";
        document.getElementById("mEnd").value = intern.end_period || "";
        document.getElementById("mBankName").value = intern.bank_name || "";
        document.getElementById("mBankAcc").value = intern.bank_account_number || "";
        document.getElementById("mIsFormer").checked = Boolean(intern.is_former);
        openModal("internFormModal");
    }

    async function handleSaveIntern(e) {
        e.preventDefault();
        const id = document.getElementById("editInternId").value || null;
        if (!id && !isManager) {
            showToast("Only Approval Managers can add interns.", "error");
            return;
        }
        const btn = document.getElementById("btnSaveIntern");
        btn.disabled = true;

        try {
            const approvalManager = !id && isManager
                ? currentUser.full_name
                : document.getElementById("mManager").value.trim();

            const baseInternParams = {
                p_id: id,
                p_staff_id: document.getElementById("mStaffId").value.trim() || null,
                p_full_name: document.getElementById("mFullName").value.trim(),
                p_ic_number: document.getElementById("mIcNumber").value.trim() || null,
                p_company: document.getElementById("mCompany").value.trim(),
                p_department_name: document.getElementById("mDepartment").value.trim(),
                p_approval_manager: approvalManager,
                p_basic_salary: Number(document.getElementById("mSalary").value) || 1200,
                p_start_period: document.getElementById("mStart").value || null,
                p_end_period: document.getElementById("mEnd").value || null,
                p_bank_name: document.getElementById("mBankName").value.trim(),
                p_bank_account_number: document.getElementById("mBankAcc").value.trim(),
                p_is_former: document.getElementById("mIsFormer").checked
            };

            let { error } = await sb.rpc("staff_upsert_intern", {
                ...baseInternParams,
                p_actor_id: currentUser.id
            });

            if (error && (error.code === "PGRST202" || String(error.message || "").includes("p_actor_id"))) {
                const retry = await sb.rpc("staff_upsert_intern", baseInternParams);
                error = retry.error;
            }

            if (error) throw new Error(error.message);

            closeModal("internFormModal");
            showToast(id ? "Intern profile updated." : "New intern added.", "success");
            await loadInterns();
        } catch (err) {
            showToast(err.message || "Failed to save intern.", "error");
        } finally {
            btn.disabled = false;
        }
    }

    async function loadManagers() {
        if (!isFinance) return;
        const { data, error } = await sb
            .from("interns")
            .select("id, staff_id, full_name, company, department_name, role")
            .in("role", ["manager", "approver", "finance"])
            .order("full_name", { ascending: true });

        if (error) {
            showToast(error.message, "error");
            return;
        }
        const rows = data || [];
        allManagers = rows.filter((r) => r.role === "manager" || r.role === "approver");
        allFinanceStaff = rows.filter((r) => r.role === "finance");
        renderManagersTable();
        renderFinanceTable();
    }

    function renderManagersTable() {
        const tbody = document.getElementById("managersTableBody");
        if (!tbody) return;

        if (allManagers.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" class="empty-row">- No managers found -</td></tr>`;
            return;
        }

        tbody.innerHTML = allManagers
            .map((m, idx) => `
                <tr>
                    <td>${idx + 1}.</td>
                    <td><strong>${escapeHtml(m.staff_id)}</strong></td>
                    <td>${escapeHtml(m.full_name)}</td>
                    <td>${escapeHtml(m.department_name || "-")}</td>
                    <td>${escapeHtml(window.AppAuth.getRoleLabel(m.role))}</td>
                    <td style="white-space: nowrap;">
                        <button type="button" class="btn btn-primary btn-xs" data-edit-staff="${m.id}">Edit</button>
                        <button type="button" class="btn btn-danger btn-xs" data-del-staff="${m.id}" data-staff-role="manager" data-staff-name="${escapeHtml(m.full_name)}">Delete</button>
                    </td>
                </tr>`)
            .join("");

        tbody.querySelectorAll("[data-edit-staff]").forEach((btn) => {
            btn.addEventListener("click", () => openEditStaff(btn.dataset.editStaff));
        });
        tbody.querySelectorAll("[data-del-staff]").forEach((btn) => {
            btn.addEventListener("click", () => deleteStaffProfile(btn.dataset.delStaff, btn.dataset.staffName, btn.dataset.staffRole));
        });
    }

    function renderFinanceTable() {
        const tbody = document.getElementById("financeTableBody");
        if (!tbody) return;

        if (allFinanceStaff.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" class="empty-row">- No finance staff found -</td></tr>`;
            return;
        }

        tbody.innerHTML = allFinanceStaff
            .map((f, idx) => {
                const isSelf = currentUser && f.id === currentUser.id;
                const deleteBtnHtml = isSelf
                    ? `<span style="font-size: 11px; color: #64748b; margin-left: 4px;">(Current User)</span>`
                    : `<button type="button" class="btn btn-danger btn-xs" data-del-staff="${f.id}" data-staff-role="finance" data-staff-name="${escapeHtml(f.full_name)}">Delete</button>`;
                return `
                <tr>
                    <td>${idx + 1}.</td>
                    <td><strong>${escapeHtml(f.staff_id)}</strong></td>
                    <td>${escapeHtml(f.full_name)}</td>
                    <td>${escapeHtml(f.department_name || "-")}</td>
                    <td>${escapeHtml(window.AppAuth.getRoleLabel(f.role))}</td>
                    <td style="white-space: nowrap;">
                        <button type="button" class="btn btn-primary btn-xs" data-edit-staff="${f.id}">Edit</button>
                        ${deleteBtnHtml}
                    </td>
                </tr>`;
            })
            .join("");

        tbody.querySelectorAll("[data-edit-staff]").forEach((btn) => {
            btn.addEventListener("click", () => openEditStaff(btn.dataset.editStaff));
        });
        tbody.querySelectorAll("[data-del-staff]").forEach((btn) => {
            btn.addEventListener("click", () => deleteStaffProfile(btn.dataset.delStaff, btn.dataset.staffName, btn.dataset.staffRole));
        });
    }

    function openAddStaff(targetRole) {
        if (!isFinance) {
            showToast("Only Finance Staff can add staff profiles.", "error");
            return;
        }
        const isFinRole = targetRole === "finance";
        document.getElementById("managerModalTitle").textContent = isFinRole ? "Add New Finance Staff" : "Add New Manager";
        document.getElementById("editManagerId").value = "";
        document.getElementById("editStaffRole").value = isFinRole ? "finance" : "manager";
        const staffIdInput = document.getElementById("mgrStaffId");
        staffIdInput.value = "";
        staffIdInput.placeholder = isFinRole ? "e.g. F0205" : "e.g. M0512";
        document.getElementById("mgrFullName").value = "";
        document.getElementById("mgrIcNumber").value = "";
        document.getElementById("mgrIcNumber").required = true;
        document.getElementById("mgrIcLabel").textContent = "IC Number *";
        document.getElementById("mgrCompany").value = "";
        document.getElementById("mgrDepartment").value = isFinRole ? "Finance" : "Information Technology";
        document.getElementById("btnSaveManager").textContent = isFinRole ? "Save Finance Staff" : "Save Manager";
        openModal("managerFormModal");
    }

    function openEditStaff(staffId) {
        const staff = [...allManagers, ...allFinanceStaff].find((s) => s.id === staffId);
        if (!staff) return;

        const isFinRole = staff.role === "finance";
        document.getElementById("managerModalTitle").textContent = isFinRole
            ? `Edit Finance Staff (${staff.staff_id})`
            : `Edit Manager (${staff.staff_id})`;
        document.getElementById("editManagerId").value = staff.id;
        document.getElementById("editStaffRole").value = isFinRole ? "finance" : "manager";
        document.getElementById("mgrStaffId").value = staff.staff_id || "";
        document.getElementById("mgrFullName").value = staff.full_name || "";
        document.getElementById("mgrIcNumber").value = "";
        document.getElementById("mgrIcNumber").required = false;
        document.getElementById("mgrIcLabel").textContent = "New IC Number (leave blank to keep existing)";
        document.getElementById("mgrCompany").value = staff.company || "";
        document.getElementById("mgrDepartment").value = staff.department_name || (isFinRole ? "Finance" : "");
        document.getElementById("btnSaveManager").textContent = isFinRole ? "Save Finance Staff" : "Save Manager";
        openModal("managerFormModal");
    }

    async function handleSaveManager(e) {
        e.preventDefault();
        if (!isFinance) {
            showToast("Only Finance Staff can manage staff profiles.", "error");
            return;
        }
        const id = document.getElementById("editManagerId").value || null;
        const staffRole = document.getElementById("editStaffRole").value === "finance" ? "finance" : "manager";
        const isFinRole = staffRole === "finance";
        const label = isFinRole ? "Finance Staff" : "Manager";
        const btn = document.getElementById("btnSaveManager");
        btn.disabled = true;

        const baseParams = {
            p_id: id,
            p_staff_id: document.getElementById("mgrStaffId").value.trim() || null,
            p_full_name: document.getElementById("mgrFullName").value.trim(),
            p_ic_number: document.getElementById("mgrIcNumber").value.trim() || null,
            p_company: document.getElementById("mgrCompany").value.trim(),
            p_department_name: document.getElementById("mgrDepartment").value.trim() || (isFinRole ? "Finance" : "Information Technology")
        };

        try {
            let { error } = await sb.rpc("staff_upsert_manager", {
                ...baseParams,
                p_role: staffRole,
                p_actor_id: currentUser.id
            });

            if (error && (error.code === "PGRST202" || String(error.message || "").includes("p_actor_id") || String(error.message || "").includes("p_role"))) {
                if (!isFinRole) {
                    const retry = await sb.rpc("staff_upsert_manager", baseParams);
                    error = retry.error;
                } else {
                    throw new Error(
                        "Please run the updated supabase/schema.sql in your Supabase SQL Editor first."
                    );
                }
            }

            if (error) throw new Error(error.message);

            closeModal("managerFormModal");
            showToast(id ? `${label} profile updated.` : `New ${label} added.`, "success");
            await loadManagers();
        } catch (err) {
            showToast(err.message || `Failed to save ${label}.`, "error");
        } finally {
            btn.disabled = false;
        }
    }

    async function deleteStaffProfile(staffId, staffName, staffRole) {
        if (!isFinance) return;
        if (currentUser && staffId === currentUser.id) {
            showToast("You cannot delete your own active Finance Staff account.", "warning");
            return;
        }
        const isFinRole = staffRole === "finance";
        const label = isFinRole ? "Finance Staff" : "Manager";
        if (!confirm(`Delete ${label} profile "${staffName}"?`)) return;

        const { data: rpcOk, error: rpcErr } = await sb.rpc("staff_delete_profile", {
            p_actor_id: currentUser.id,
            p_target_id: staffId
        });

        if (rpcErr && (rpcErr.code === "PGRST202" || String(rpcErr.message || "").includes("staff_delete_profile"))) {
            const rolesAllowed = isFinRole ? ["finance"] : ["manager", "approver"];
            const { data, error } = await sb
                .from("interns")
                .delete()
                .eq("id", staffId)
                .in("role", rolesAllowed)
                .select("id");
            if (error) {
                showToast(error.message, "error");
                return;
            }
            if (!data || data.length === 0) {
                showToast("Could not delete this profile. Run updated supabase/schema.sql in Supabase SQL Editor.", "warning");
                return;
            }
        } else if (rpcErr) {
            showToast(rpcErr.message, "error");
            return;
        } else if (!rpcOk) {
            showToast("Profile was not found.", "warning");
            return;
        }

        showToast(`${label} profile deleted.`, "success");
        await loadManagers();
    }

    async function viewInternClaims(internId, internName) {
        document.getElementById("internClaimsTitle").textContent = `Claims History — ${internName}`;
        const tbody = document.getElementById("internClaimsModalBody");
        tbody.innerHTML = `<tr><td colspan="6" class="empty-row">Loading...</td></tr>`;
        openModal("internClaimsModal");

        const { data, error } = await sb
            .from("claims")
            .select("*")
            .eq("intern_id", internId)
            .order("claim_year", { ascending: false })
            .order("claim_month", { ascending: false });

        if (error) {
            tbody.innerHTML = `<tr><td colspan="6" class="empty-row">${escapeHtml(error.message)}</td></tr>`;
            return;
        }
        if (!data || data.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" class="empty-row">No claims submitted yet.</td></tr>`;
            return;
        }

        tbody.innerHTML = data
            .map(
                (c) => `
            <tr>
                <td>${escapeHtml(c.claim_number)}</td>
                <td>${getMonthName(c.claim_month)} ${c.claim_year}</td>
                <td>${formatDateMY(c.date_applied)}</td>
                <td class="text-right">${formatCurrency(c.total_amount)}</td>
                <td><span class="${getStatusClass(c.status)}">${escapeHtml(c.status)}</span></td>
                <td><a href="profile-details.html?id=${encodeURIComponent(c.id)}" class="btn btn-outline btn-xs">View</a></td>
            </tr>`
            )
            .join("");
    }

    async function deleteIntern(internId, internName) {
        if (!confirm(`Delete intern profile "${internName}" and all their claim records?`)) return;

        const { data: rpcOk, error: rpcErr } = await sb.rpc("staff_delete_profile", {
            p_actor_id: currentUser.id,
            p_target_id: internId
        });

        if (rpcErr && (rpcErr.code === "PGRST202" || String(rpcErr.message || "").includes("staff_delete_profile"))) {
            const { error } = await sb.from("interns").delete().eq("id", internId).eq("role", "intern");
            if (error) {
                showToast(error.message, "error");
                return;
            }
        } else if (rpcErr) {
            showToast(rpcErr.message, "error");
            return;
        } else if (!rpcOk) {
            showToast("Intern profile not found.", "warning");
            return;
        }

        showToast("Intern profile deleted.", "success");
        await loadInterns();
    }

    document.addEventListener("DOMContentLoaded", async () => {
        currentUser = window.AppAuth.requireStaff();
        if (!currentUser) return;
        window.AppAuth.renderHeaderUser();

        isManager = window.AppAuth.isManagerRole(currentUser);
        isFinance = window.AppAuth.isFinanceRole(currentUser);

        sb = await window.AppSupabase.getClient();
        if (!sb) {
            window.location.href = "index.html";
            return;
        }

        const btnAddIntern = document.getElementById("btnAddIntern");
        const btnAddManager = document.getElementById("btnAddManager");
        const btnAddFinance = document.getElementById("btnAddFinance");
        const managersSection = document.getElementById("managersSection");
        const financeSection = document.getElementById("financeSection");

        if (isManager && btnAddIntern) {
            btnAddIntern.style.display = "";
            btnAddIntern.addEventListener("click", openAddIntern);
        }
        if (isFinance) {
            if (btnAddManager) {
                btnAddManager.style.display = "";
                btnAddManager.addEventListener("click", () => openAddStaff("manager"));
            }
            if (btnAddFinance) {
                btnAddFinance.style.display = "";
                btnAddFinance.addEventListener("click", () => openAddStaff("finance"));
            }
            if (managersSection) {
                managersSection.style.display = "";
            }
            if (financeSection) {
                financeSection.style.display = "";
            }
        }

        document.getElementById("internSearch").addEventListener("input", renderInternsTable);
        document.getElementById("internTypeFilter").addEventListener("change", renderInternsTable);
        document.getElementById("internManageForm").addEventListener("submit", handleSaveIntern);
        document.getElementById("managerManageForm").addEventListener("submit", handleSaveManager);
        document.querySelectorAll("[data-close-modal]").forEach((btn) => {
            btn.addEventListener("click", () => closeModal(btn.getAttribute("data-close-modal")));
        });

        await loadInterns();
        if (isFinance) {
            await loadManagers();
        }
    });
})();
