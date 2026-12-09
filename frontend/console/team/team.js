/* ============================================
   Team & Access Control JS
   Pure Vanilla JavaScript
   ============================================ */

document.addEventListener("DOMContentLoaded", () => {
    let currentOrgId = null;
    let catalogRoles = [];
    let catalogPerms = [];
    let hasOrg = false;

    function getApiBase() {
        return window.API_BASE !== undefined ? window.API_BASE : '';
    }

    function getHeaders(extra = {}) {
        const h = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        return Object.assign({}, h, extra);
    }

    // Initialize
    initTeamView();

    async function initTeamView() {
        try {
            await fetchOrganizationAndMembers();
        } catch (e) {
            console.error("Initialization error:", e);
        }
    }

    async function fetchOrganizationAndMembers() {
        const membersBody = document.getElementById("members-table-body");
        const invBody = document.getElementById("invitations-table-body");
        if (window.VyomSkeleton) {
            if (membersBody) membersBody.innerHTML = window.VyomSkeleton.tableHtml(5, 4);
            if (invBody) invBody.innerHTML = window.VyomSkeleton.tableHtml(4, 3);
        }
        const apiBase = getApiBase();
        try {
            // Resolve user details + org id from profile
            const profileRes = await fetch(`${apiBase}/profile/details`, {
                credentials: "include",
                headers: getHeaders()
            });

            if (!profileRes.ok) {
                if (profileRes.status === 401) {
                    window.location.href = "../../loginNAuth/login.html";
                    return false;
                }
                showNoOrgState("Unable to load your profile. Please try again.");
                return false;
            }

            const profileData = await profileRes.json();

            // Validate that the user has a real business profile with an ID
            if (!profileData.business || !profileData.business.id) {
                showNoOrgState("Your account doesn't have a business profile yet. Please complete onboarding first.");
                return false;
            }

            currentOrgId = profileData.business.id;
            hasOrg = true;

            // Fetch roles catalog before rendering so inline row dropdown menus are populated
            await fetchRolesCatalog();

            const orgName = profileData.business.legal_name || profileData.business.trade_name || profileData.business.display_name || "My Business";
            document.getElementById("org-name-display").textContent = orgName;

            // Fetch members and pending invites
            const res = await fetch(`${apiBase}/api/v1/organizations/${currentOrgId}/members`, {
                credentials: "include",
                headers: getHeaders()
            });

            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                if (res.status === 403) {
                    showNoOrgState(errData.detail || "You don't have permission to view team members.");
                } else if (res.status === 404) {
                    showNoOrgState("Organization not found. Please complete your business setup.");
                } else {
                    showToast(errData.detail || "Failed to load organization members", "error");
                }
                return false;
            }

            const data = await res.json();
            if (data.organization_name) {
                document.getElementById("org-name-display").textContent = data.organization_name;
            }

            renderMembersTable(data.members || []);
            renderInvitationsTable(data.invitations || []);

            // Update stats
            document.getElementById("stat-active-count").textContent = (data.members || []).filter(m => m.status === 'active').length;
            document.getElementById("stat-pending-count").textContent = (data.invitations || []).length;

            return true;
        } catch (err) {
            console.error("Error fetching members:", err);
            showToast(err.message || "Failed to load team data.", "error");
            return false;
        }
    }

    async function fetchRolesCatalog() {
        if (!currentOrgId) return;
        const apiBase = getApiBase();
        try {
            const res = await fetch(`${apiBase}/api/v1/organizations/${currentOrgId}/permissions/catalog`, {
                credentials: "include",
                headers: getHeaders()
            });
            if (res.ok) {
                const data = await res.json();
                catalogRoles = data.roles || [];
                catalogPerms = data.permissions || [];
                populateRoleSelectors();
            } else {
                // Non-fatal — silently populate empty selectors
                populateRoleSelectors();
            }
        } catch (e) {
            console.error("Error fetching catalog:", e);
            populateRoleSelectors();
        }
    }

    function showNoOrgState(message) {
        document.getElementById("org-name-display").textContent = "No Organization";
        document.getElementById("stat-active-count").textContent = "—";
        document.getElementById("stat-pending-count").textContent = "—";

        const noOrgHtml = `
            <tr><td colspan="5" class="empty-state">
                <div style="padding:20px 0;">
                    <i class="ti ti-building-off" style="font-size:32px; color:var(--color-text-muted); display:block; margin-bottom:12px;"></i>
                    <strong style="display:block; margin-bottom:6px; color:var(--color-text-secondary);">${escapeHtml(message)}</strong>
                    <a href="../../hub/dashboard.html" style="color:var(--color-accent); font-size:12px;">Create or select a company →</a>
                </div>
            </td></tr>`;

        const membersBody = document.getElementById("members-table-body");
        if (membersBody) membersBody.innerHTML = noOrgHtml;
        const invBody = document.getElementById("invitations-table-body");
        if (invBody) invBody.innerHTML = '<tr><td colspan="5" class="empty-state">No pending invitations.</td></tr>';

        // Disable invite button
        const inviteBtn = document.getElementById("btn-open-invite-modal");
        if (inviteBtn) {
            inviteBtn.disabled = true;
            inviteBtn.title = "Complete business setup to manage team";
        }
    }


    function populateRoleSelectors() {
        const inviteSelect = document.getElementById("invite-role-select");
        const editSelect = document.getElementById("edit-role-select");

        inviteSelect.innerHTML = '<option value="">Select a role...</option>';
        editSelect.innerHTML = '<option value="">Select a role...</option>';

        catalogRoles.forEach(r => {
            const opt1 = document.createElement("option");
            opt1.value = r.id;
            opt1.textContent = r.name;
            inviteSelect.appendChild(opt1);

            const opt2 = document.createElement("option");
            opt2.value = r.id;
            opt2.textContent = r.name;
            editSelect.appendChild(opt2);
        });

        // Add custom role option to invite and edit selects
        const customOpt1 = document.createElement("option");
        customOpt1.value = "custom";
        customOpt1.textContent = "+ Custom Role (Custom Access)...";
        inviteSelect.appendChild(customOpt1);

        const customOpt2 = document.createElement("option");
        customOpt2.value = "custom";
        customOpt2.textContent = "+ Custom Role (Custom Access)...";
        editSelect.appendChild(customOpt2);

        inviteSelect.addEventListener("change", (e) => {
            const val = e.target.value;
            const previewBox = document.getElementById("role-preview-box");
            const customBuilder = document.getElementById("invite-custom-role-builder");

            if (val === "custom") {
                if (previewBox) previewBox.style.display = "none";
                if (customBuilder) {
                    customBuilder.style.display = "block";
                    renderCustomPermissionsList([], "invite-custom-role-permissions-list");
                }
            } else {
                if (customBuilder) customBuilder.style.display = "none";
                const selectedRoleId = val ? parseInt(val) : null;
                const role = catalogRoles.find(r => r.id === selectedRoleId);
                if (role) {
                    previewBox.style.display = "block";
                    document.getElementById("role-desc-text").textContent = role.description || "";
                    const tagsWrap = document.getElementById("role-tags-wrap");
                    tagsWrap.innerHTML = "";
                    (role.permissions || []).slice(0, 15).forEach(p => {
                        const span = document.createElement("span");
                        span.className = "perm-tag";
                        span.textContent = p;
                        tagsWrap.appendChild(span);
                    });
                    if ((role.permissions || []).length > 15) {
                        const more = document.createElement("span");
                        more.className = "perm-tag";
                        more.textContent = `+${role.permissions.length - 15} more`;
                        tagsWrap.appendChild(more);
                    }
                } else {
                    previewBox.style.display = "none";
                }
            }
        });

        editSelect.addEventListener("change", (e) => {
            const val = e.target.value;
            const previewBox = document.getElementById("edit-role-preview-box");
            const customBuilder = document.getElementById("custom-role-builder");

            if (val === "custom") {
                if (previewBox) previewBox.style.display = "none";
                if (customBuilder) {
                    customBuilder.style.display = "block";
                    renderCustomPermissionsList([], "custom-role-permissions-list");
                }
            } else {
                if (customBuilder) customBuilder.style.display = "none";
                const selectedRoleId = val ? parseInt(val) : null;
                updateEditRolePreview(selectedRoleId);
            }
        });

        setupCustomPermissionsControls();
    }

    function renderCustomPermissionsList(selectedPermKeys = [], containerId = "custom-role-permissions-list") {
        const listContainer = document.getElementById(containerId);
        if (!listContainer) return;

        if (!catalogPerms || catalogPerms.length === 0) {
            listContainer.innerHTML = '<div style="color:var(--color-text-muted); font-size:12px; padding:8px;">No permissions catalog loaded.</div>';
            return;
        }

        // Group permissions by module
        const groups = {};
        catalogPerms.forEach(p => {
            const mod = p.module || "General";
            if (!groups[mod]) groups[mod] = [];
            groups[mod].push(p);
        });

        const selectedSet = new Set(selectedPermKeys || []);

        let html = '';
        Object.keys(groups).sort().forEach(mod => {
            const moduleTitle = mod.replace(/_/g, " ").replace(/\b\w/g, l => l.toUpperCase());
            const items = groups[mod];

            html += `
                <div class="custom-perm-module-group" data-module="${escapeHtml(mod.toLowerCase())}">
                    <div class="custom-perm-module-title">
                        <i class="ti ti-folder"></i>
                        <span>${escapeHtml(moduleTitle)} Module</span>
                    </div>
                    <div class="custom-perm-items-grid">
            `;

            items.forEach(p => {
                const isChecked = selectedSet.has(p.key);
                html += `
                    <label class="custom-perm-item ${isChecked ? 'selected' : ''}" data-key="${escapeHtml(p.key)}" data-desc="${escapeHtml(p.description || '')}">
                        <input type="checkbox" value="${escapeHtml(p.key)}" ${isChecked ? 'checked' : ''}>
                        <div class="custom-perm-text">
                            <span class="custom-perm-key">${escapeHtml(p.key)}</span>
                            <span class="custom-perm-desc">${escapeHtml(p.description || p.action || '')}</span>
                        </div>
                    </label>
                `;
            });

            html += `
                    </div>
                </div>
            `;
        });

        listContainer.innerHTML = html;

        // Attach checkbox change event to toggle .selected style
        listContainer.querySelectorAll('.custom-perm-item input[type="checkbox"]').forEach(cb => {
            cb.addEventListener("change", () => {
                const item = cb.closest(".custom-perm-item");
                if (cb.checked) {
                    item.classList.add("selected");
                } else {
                    item.classList.remove("selected");
                }
            });
        });
    }

    let customControlsInitialized = false;
    function setupCustomPermissionsControls() {
        if (customControlsInitialized) return;
        customControlsInitialized = true;

        function bindControls(searchId, selectAllId, clearAllId, containerId) {
            const searchInput = document.getElementById(searchId);
            if (searchInput) {
                searchInput.addEventListener("input", (e) => {
                    const q = e.target.value.toLowerCase().trim();
                    const container = document.getElementById(containerId);
                    if (!container) return;
                    container.querySelectorAll(".custom-perm-item").forEach(item => {
                        const key = (item.getAttribute("data-key") || "").toLowerCase();
                        const desc = (item.getAttribute("data-desc") || "").toLowerCase();
                        const match = !q || key.includes(q) || desc.includes(q);
                        item.style.display = match ? "flex" : "none";
                    });
                    container.querySelectorAll(".custom-perm-module-group").forEach(group => {
                        const visibleItems = group.querySelectorAll('.custom-perm-item:not([style*="display: none"])');
                        group.style.display = visibleItems.length > 0 ? "block" : "none";
                    });
                });
            }

            const selectAllBtn = document.getElementById(selectAllId);
            if (selectAllBtn) {
                selectAllBtn.addEventListener("click", () => {
                    const container = document.getElementById(containerId);
                    if (!container) return;
                    container.querySelectorAll('.custom-perm-item:not([style*="display: none"]) input[type="checkbox"]').forEach(cb => {
                        cb.checked = true;
                        cb.closest(".custom-perm-item").classList.add("selected");
                    });
                });
            }

            const clearAllBtn = document.getElementById(clearAllId);
            if (clearAllBtn) {
                clearAllBtn.addEventListener("click", () => {
                    const container = document.getElementById(containerId);
                    if (!container) return;
                    container.querySelectorAll('input[type="checkbox"]').forEach(cb => {
                        cb.checked = false;
                        cb.closest(".custom-perm-item").classList.remove("selected");
                    });
                });
            }
        }

        // Bind controls for edit modal
        bindControls("custom-perms-search", "btn-select-all-perms", "btn-clear-all-perms", "custom-role-permissions-list");
        // Bind controls for invite modal
        bindControls("invite-custom-perms-search", "btn-invite-select-all-perms", "btn-invite-clear-all-perms", "invite-custom-role-permissions-list");
    }

    function updateEditRolePreview(roleId) {
        const previewBox = document.getElementById("edit-role-preview-box");
        if (!previewBox) return;
        const role = catalogRoles.find(r => r.id === roleId);
        if (role) {
            previewBox.style.display = "block";
            const descEl = document.getElementById("edit-role-desc-text");
            if (descEl) descEl.textContent = role.description || "";
            const tagsWrap = document.getElementById("edit-role-tags-wrap");
            if (tagsWrap) {
                tagsWrap.innerHTML = "";
                (role.permissions || []).slice(0, 15).forEach(p => {
                    const span = document.createElement("span");
                    span.className = "perm-tag";
                    span.textContent = p;
                    tagsWrap.appendChild(span);
                });
                if ((role.permissions || []).length > 15) {
                    const more = document.createElement("span");
                    more.className = "perm-tag";
                    more.textContent = `+${role.permissions.length - 15} more`;
                    tagsWrap.appendChild(more);
                }
            }
        } else {
            previewBox.style.display = "none";
        }
    }

    function renderMembersTable(members) {
        const tbody = document.getElementById("members-table-body");
        if (!members.length) {
            tbody.innerHTML = '<tr><td colspan="5" class="empty-state">No members found. Invite your first colleague above.</td></tr>';
            return;
        }

        tbody.innerHTML = members.map(m => {
            const initials = (m.name || m.email || "?").split(" ").map(w => w[0]).join("").toUpperCase().slice(0, 2);
            const isOwner = m.is_owner || m.role_name === "Business Owner";
            const isCustom = m.is_custom || (!m.role_id && m.role_name !== "Business Owner");
            const badgeClass = isOwner ? "badge-owner" : (isCustom ? "badge-custom" : "badge-role");
            const statusClass = m.status === "active" ? "badge-status-active" : (m.status === "suspended" ? "badge-status-suspended" : (m.status === "revoked" ? "badge-status-revoked" : "badge-status-pending"));

            // Role column:
            // Display role badge under the role column
            const roleCellHtml = `
                <span class="badge ${badgeClass}">
                    <i class="ti ${isOwner ? 'ti-crown' : (isCustom ? 'ti-tools' : 'ti-shield-check')}"></i>
                    ${escapeHtml(m.role_name || (isCustom ? 'Custom Role' : 'Member'))}
                </span>
            `;

            // Actions column:
            const isSuspended = m.status === 'suspended';
            const isRevoked = m.status === 'revoked';

            const actionsHtml = `
                <div class="action-buttons">
                    <button type="button" class="btn btn-sm btn-ghost btn-edit-role"
                        data-id="${m.id}"
                        data-name="${escapeHtml(m.name)}"
                        data-role="${m.role_id || ''}"
                        data-is-custom="${isCustom ? 'true' : 'false'}"
                        data-custom-name="${escapeHtml(m.custom_role_name || (isCustom ? m.role_name : '') || '')}"
                        data-custom-perms='${JSON.stringify(m.custom_permissions || [])}'
                        title="Change Role">
                        <i class="ti ti-user-cog"></i> Change Role
                    </button>
                    ${isSuspended ? `
                        <button type="button" class="btn btn-sm btn-resume btn-resume-member" data-id="${m.id}" data-name="${escapeHtml(m.name)}" title="Resume Access">
                            <i class="ti ti-player-play"></i> Resume
                        </button>
                    ` : (isRevoked ? `
                        <button type="button" class="btn btn-sm btn-resume btn-resume-member" data-id="${m.id}" data-name="${escapeHtml(m.name)}" title="Restore Access">
                            <i class="ti ti-rotate-clockwise"></i> Restore
                        </button>
                    ` : `
                        <button type="button" class="btn btn-sm btn-suspend btn-suspend-member" data-id="${m.id}" data-name="${escapeHtml(m.name)}" title="Suspend Access">
                            <i class="ti ti-player-pause"></i> Suspend
                        </button>
                    `)}
                    <button type="button" class="btn btn-sm btn-revoke btn-revoke-member" data-id="${m.id}" data-name="${escapeHtml(m.name)}" title="Revoke Access">
                        <i class="ti ti-user-x"></i> Revoke
                    </button>
                </div>
            `;

            return `
                <tr data-member-id="${m.id}">
                    <td>
                        <div class="member-cell">
                            <div class="member-avatar">${initials}</div>
                            <div class="member-meta">
                                <h4>${escapeHtml(m.name)}</h4>
                                <p>${escapeHtml(m.email)}</p>
                            </div>
                        </div>
                    </td>
                    <td>${roleCellHtml}</td>
                    <td><span class="badge ${statusClass}">${escapeHtml(m.status)}</span></td>
                    <td><span style="color:var(--color-text-muted); font-size:12px;">${formatDate(m.joined_at)}</span></td>
                    <td style="text-align:right;">${actionsHtml}</td>
                </tr>
            `;
        }).join("");

        attachMemberActionListeners();
    }

    function renderInvitationsTable(invites) {
        const tbody = document.getElementById("invitations-table-body");
        if (!invites.length) {
            tbody.innerHTML = '<tr><td colspan="5" class="empty-state">No pending invitations.</td></tr>';
            return;
        }

        tbody.innerHTML = invites.map(inv => {
            const isOwner = inv.role_name === "Business Owner";
            const badgeClass = isOwner ? "badge-owner" : "badge-role";
            return `
                <tr>
                    <td><strong>${escapeHtml(inv.invitee_name || 'Invited User')}</strong></td>
                    <td>${escapeHtml(inv.email)}</td>
                    <td><span class="badge ${badgeClass}"><i class="ti ${isOwner ? 'ti-crown' : 'ti-shield-check'}"></i> ${escapeHtml(inv.role_name || 'Member')}</span></td>
                    <td><span style="color:var(--color-warning); font-size:12px;">${formatExpiry(inv.expires_at)}</span></td>
                    <td style="text-align:right;">
                        <div class="action-buttons">
                            <button class="btn-icon btn-resend-invite" data-id="${inv.id}" title="Resend Invite"><i class="ti ti-rotate-clockwise"></i></button>
                            <button class="btn-icon btn-icon-danger btn-revoke-invite" data-id="${inv.id}" title="Revoke Invite"><i class="ti ti-x"></i></button>
                        </div>
                    </td>
                </tr>
            `;
        }).join("");

        attachInvitationActionListeners();
    }

    function attachMemberActionListeners() {
        // Button to Change Role (opens modal)
        document.querySelectorAll(".btn-edit-role").forEach(btn => {
            btn.addEventListener("click", () => {
                const memberId = btn.getAttribute("data-id");
                const name = btn.getAttribute("data-name");
                const roleIdRaw = btn.getAttribute("data-role");
                const roleId = roleIdRaw ? parseInt(roleIdRaw) : null;
                const isCustom = btn.getAttribute("data-is-custom") === "true";
                const customName = btn.getAttribute("data-custom-name") || "";
                let customPerms = [];
                try {
                    customPerms = JSON.parse(btn.getAttribute("data-custom-perms") || "[]");
                } catch(e) {}

                document.getElementById("edit-member-id").value = memberId;
                document.getElementById("edit-member-info").textContent = `Editing access for ${name}`;

                const editSelect = document.getElementById("edit-role-select");
                const previewBox = document.getElementById("edit-role-preview-box");
                const customBuilder = document.getElementById("custom-role-builder");

                if (isCustom || !roleId) {
                    editSelect.value = "custom";
                    if (previewBox) previewBox.style.display = "none";
                    if (customBuilder) customBuilder.style.display = "block";
                    document.getElementById("custom-role-name").value = customName;
                    document.getElementById("custom-save-role-checkbox").checked = false;
                    renderCustomPermissionsList(customPerms);
                } else {
                    editSelect.value = roleId;
                    if (customBuilder) customBuilder.style.display = "none";
                    updateEditRolePreview(roleId);
                }
                document.getElementById("edit-member-modal").style.display = "flex";
            });
        });

        // Button to Suspend Access
        document.querySelectorAll(".btn-suspend-member").forEach(btn => {
            btn.addEventListener("click", async () => {
                const memberId = btn.getAttribute("data-id");
                const name = btn.getAttribute("data-name") || "this member";
                const confirmed = window.VyomPrompt ? await window.VyomPrompt.confirm(
                    `Are you sure you want to suspend access for ${name}? Access will be temporarily denied.`,
                    { title: 'Suspend Member', confirmText: 'Suspend Access', type: 'warning' }
                ) : confirm(`Are you sure you want to suspend access for ${name}? Access will be temporarily denied.`);
                if (confirmed) {
                    btn.disabled = true;
                    btn.innerHTML = '<i class="ti ti-loader"></i> Suspending...';
                    await sendMemberAction(memberId, "suspend");
                }
            });
        });

        // Button to Resume Access (when suspended)
        document.querySelectorAll(".btn-resume-member").forEach(btn => {
            btn.addEventListener("click", async () => {
                const memberId = btn.getAttribute("data-id");
                const name = btn.getAttribute("data-name") || "this member";
                btn.disabled = true;
                btn.innerHTML = '<i class="ti ti-loader"></i> Resuming...';
                await sendMemberAction(memberId, "reactivate");
            });
        });

        // Button to Revoke Access
        document.querySelectorAll(".btn-revoke-member").forEach(btn => {
            btn.addEventListener("click", async () => {
                const memberId = btn.getAttribute("data-id");
                const name = btn.getAttribute("data-name") || "this member";
                const confirmed = window.VyomPrompt ? await window.VyomPrompt.confirm(
                    `Are you sure you want to revoke access for ${name}? This will revoke their organization access.`,
                    { title: 'Revoke Access', confirmText: 'Revoke Access', type: 'danger' }
                ) : confirm(`Are you sure you want to revoke access for ${name}? This will revoke their organization access.`);
                if (confirmed) {
                    btn.disabled = true;
                    btn.innerHTML = '<i class="ti ti-loader"></i> Revoking...';
                    try {
                        const res = await fetch(`${getApiBase()}/api/v1/organizations/${currentOrgId}/members/${memberId}`, {
                            method: "DELETE",
                            credentials: "include",
                            headers: getHeaders()
                        });
                        const data = await res.json();
                        if (res.ok) {
                            showToast(data.message || `Access revoked for ${name}`, "success");
                            await fetchOrganizationAndMembers();
                        } else {
                            showToast(data.detail || "Failed to revoke access", "error");
                            btn.disabled = false;
                            btn.innerHTML = '<i class="ti ti-user-x"></i> Revoke';
                        }
                    } catch (e) {
                        showToast("Network error revoking member access", "error");
                        btn.disabled = false;
                        btn.innerHTML = '<i class="ti ti-user-x"></i> Revoke';
                    }
                }
            });
        });
    }

    function attachInvitationActionListeners() {
        document.querySelectorAll(".btn-resend-invite").forEach(btn => {
            btn.addEventListener("click", async () => {
                const inviteId = btn.getAttribute("data-id");
                try {
                    const res = await fetch(`${getApiBase()}/api/v1/organizations/${currentOrgId}/invitations/${inviteId}/resend`, {
                        method: "POST",
                        credentials: "include",
                        headers: getHeaders()
                    });
                    const data = await res.json();
                    if (res.ok) {
                        showToast("Invitation resent successfully!", "success");
                        fetchOrganizationAndMembers();
                    } else {
                        showToast(data.detail || "Failed to resend invite", "error");
                    }
                } catch (e) {
                    showToast("Network error resending invite", "error");
                }
            });
        });

        document.querySelectorAll(".btn-revoke-invite").forEach(btn => {
            btn.addEventListener("click", async () => {
                const inviteId = btn.getAttribute("data-id");
                const confirmed = window.VyomPrompt ? await window.VyomPrompt.confirm(
                    "Revoke this invitation? The invite link will become invalid.",
                    { title: 'Revoke Invitation', confirmText: 'Revoke Invite', type: 'danger' }
                ) : confirm("Revoke this invitation? The invite link will become invalid.");
                if (confirmed) {
                    try {
                        const res = await fetch(`${getApiBase()}/api/v1/organizations/${currentOrgId}/invitations/${inviteId}`, {
                            method: "DELETE",
                            credentials: "include",
                            headers: getHeaders()
                        });
                        const data = await res.json();
                        if (res.ok) {
                            showToast("Invitation revoked", "success");
                            fetchOrganizationAndMembers();
                        } else {
                            showToast(data.detail || "Failed to revoke invite", "error");
                        }
                    } catch (e) {
                        showToast("Network error revoking invite", "error");
                    }
                }
            });
        });
    }

    async function sendMemberAction(memberId, action) {
        try {
            const res = await fetch(`${getApiBase()}/api/v1/organizations/${currentOrgId}/members/${memberId}/${action}`, {
                method: "POST",
                credentials: "include",
                headers: getHeaders()
            });
            const data = await res.json();
            if (res.ok) {
                const successMsg = action === "suspend"
                    ? (data.message || "Access suspended successfully")
                    : (action === "reactivate" ? (data.message || "Access resumed – normal state restored") : (data.message || `Member ${action}ed`));
                showToast(successMsg, "success");
                fetchOrganizationAndMembers();
            } else {
                showToast(data.detail || `Failed to ${action} member`, "error");
                fetchOrganizationAndMembers();
            }
        } catch (e) {
            showToast(`Error performing ${action}`, "error");
            fetchOrganizationAndMembers();
        }
    }

    // Modal Events
    const inviteModal = document.getElementById("invite-modal");
    document.getElementById("btn-open-invite-modal").addEventListener("click", () => {
        inviteModal.style.display = "flex";
    });
    document.getElementById("btn-close-invite-modal").addEventListener("click", () => {
        inviteModal.style.display = "none";
    });
    document.getElementById("btn-cancel-invite").addEventListener("click", () => {
        inviteModal.style.display = "none";
    });

    const editModal = document.getElementById("edit-member-modal");
    document.getElementById("btn-close-edit-modal").addEventListener("click", () => {
        editModal.style.display = "none";
    });
    document.getElementById("btn-cancel-edit").addEventListener("click", () => {
        editModal.style.display = "none";
    });

    // Form Submissions
    document.getElementById("invite-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const name = document.getElementById("invite-name").value.trim();
        const email = document.getElementById("invite-email").value.trim();
        const roleVal = document.getElementById("invite-role-select").value;

        if (!roleVal) {
            showToast("Please choose a role or select Custom Role for the invitee", "warning");
            return;
        }

        const isCustom = roleVal === "custom";
        let payload = {};

        if (isCustom) {
            const customName = document.getElementById("invite-custom-role-name").value.trim();
            const checkedPerms = Array.from(document.querySelectorAll('#invite-custom-role-permissions-list input[type="checkbox"]:checked')).map(cb => cb.value);

            if (checkedPerms.length === 0) {
                showToast("Please select at least one permission for the custom role", "warning");
                return;
            }

            const saveRole = document.getElementById("invite-custom-save-role-checkbox").checked;
            payload = {
                name,
                email,
                role_id: null,
                role_name: customName || "Custom Role",
                custom_permissions: checkedPerms,
                save_role: saveRole
            };
        } else {
            payload = {
                name,
                email,
                role_id: parseInt(roleVal),
                save_role: false
            };
        }

        const submitBtn = document.getElementById("btn-submit-invite");
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<i class="ti ti-loader"></i> Sending...';

        try {
            const res = await fetch(`${getApiBase()}/api/v1/organizations/${currentOrgId}/invitations`, {
                method: "POST",
                headers: getHeaders({ "Content-Type": "application/json" }),
                credentials: "include",
                body: JSON.stringify(payload)
            });

            const data = await res.json();
            if (res.ok) {
                showToast(data.message || "Invitation sent!", "success");
                inviteModal.style.display = "none";
                document.getElementById("invite-form").reset();
                document.getElementById("role-preview-box").style.display = "none";
                const inviteBuilder = document.getElementById("invite-custom-role-builder");
                if (inviteBuilder) inviteBuilder.style.display = "none";
                await fetchOrganizationAndMembers();
                if (payload.save_role) {
                    await fetchRolesCatalog();
                }
            } else {
                showToast(data.detail || "Failed to send invitation", "error");
            }
        } catch (err) {
            showToast("Network error while sending invitation", "error");
        } finally {
            submitBtn.disabled = false;
            submitBtn.innerHTML = '<i class="ti ti-send"></i> Send Invitation';
        }
    });

    document.getElementById("edit-member-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const memberId = document.getElementById("edit-member-id").value;
        const editSelectVal = document.getElementById("edit-role-select").value;

        if (!editSelectVal) {
            showToast("Please choose a role or select Custom Role", "warning");
            return;
        }

        const isCustom = editSelectVal === "custom";
        let payload = {};

        if (isCustom) {
            const customName = document.getElementById("custom-role-name").value.trim();
            const checkedPerms = Array.from(document.querySelectorAll('#custom-role-permissions-list input[type="checkbox"]:checked')).map(cb => cb.value);

            if (checkedPerms.length === 0) {
                showToast("Please select at least one permission for the custom role", "warning");
                return;
            }

            const saveRole = document.getElementById("custom-save-role-checkbox").checked;
            payload = {
                role_id: null,
                role_name: customName || "Custom Role",
                custom_permissions: checkedPerms,
                save_role: saveRole
            };
        } else {
            payload = {
                role_id: parseInt(editSelectVal),
                save_role: false
            };
        }

        const saveBtn = document.getElementById("btn-save-member-role");
        if (saveBtn) {
            saveBtn.disabled = true;
            saveBtn.innerHTML = '<i class="ti ti-loader"></i> Saving...';
        }

        try {
            const res = await fetch(`${getApiBase()}/api/v1/organizations/${currentOrgId}/members/${memberId}`, {
                method: "PATCH",
                headers: getHeaders({ "Content-Type": "application/json" }),
                credentials: "include",
                body: JSON.stringify(payload)
            });

            const data = await res.json();
            if (res.ok) {
                showToast(data.message || "Role updated successfully", "success");
                editModal.style.display = "none";
                await fetchOrganizationAndMembers();
                if (payload.save_role) {
                    await fetchRolesCatalog();
                }
            } else {
                showToast(data.detail || "Failed to update role", "error");
            }
        } catch (err) {
            showToast("Network error updating member", "error");
        } finally {
            if (saveBtn) {
                saveBtn.disabled = false;
                saveBtn.innerHTML = '<i class="ti ti-check"></i> Save Changes';
            }
        }
    });


    document.getElementById("btn-refresh-team").addEventListener("click", () => {
        fetchOrganizationAndMembers();
        showToast("Team list refreshed", "info");
    });

    // Helper functions
    function formatDate(dateStr) {
        if (!dateStr) return "-";
        const d = new Date(dateStr);
        return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
    }

    function formatExpiry(dateStr) {
        if (!dateStr) return "-";
        const diff = new Date(dateStr) - new Date();
        const hours = Math.round(diff / (1000 * 60 * 60));
        return hours > 0 ? `${hours} hrs left` : "Expired";
    }

    function escapeHtml(text) {
        if (!text) return "";
        return text.replace(/[&<>"']/g, m => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
        }[m]));
    }

    function showToast(message, type = "info") {
        if (window.showToast) {
            window.showToast(message, type);
        } else if (window.VyomPrompt) {
            window.VyomPrompt.alert(message, { title: 'Notification', type: type === 'danger' || type === 'error' ? 'danger' : 'info' });
        } else {
            alert(message);
        }
    }
});
