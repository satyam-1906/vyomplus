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
                    <a href="../../onboarding/" style="color:var(--color-accent); font-size:12px;">Complete business setup →</a>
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

        inviteSelect.addEventListener("change", (e) => {
            const selectedRoleId = parseInt(e.target.value);
            const role = catalogRoles.find(r => r.id === selectedRoleId);
            const previewBox = document.getElementById("role-preview-box");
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
        });

        editSelect.addEventListener("change", (e) => {
            const selectedRoleId = parseInt(e.target.value);
            updateEditRolePreview(selectedRoleId);
        });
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
            const isOwner = m.role_name === "Business Owner";
            const badgeClass = isOwner ? "badge-owner" : "badge-role";
            const statusClass = m.status === "active" ? "badge-status-active" : (m.status === "suspended" ? "badge-status-suspended" : (m.status === "revoked" ? "badge-status-revoked" : "badge-status-pending"));

            // Role column:
            // For owner, display Owner badge
            // For other team members, display a role dropdown menu with options to change role
            let roleCellHtml = '';
            if (isOwner) {
                roleCellHtml = `<span class="badge ${badgeClass}"><i class="ti ti-crown"></i> ${escapeHtml(m.role_name)}</span>`;
            } else {
                const roleOptions = catalogRoles.map(r => {
                    const isSelected = r.id === m.role_id ? 'selected' : '';
                    return `<option value="${r.id}" ${isSelected}>${escapeHtml(r.name)}</option>`;
                }).join("");

                roleCellHtml = `
                    <div class="role-select-wrapper">
                        <select class="role-select-menu" data-member-id="${m.id}" data-name="${escapeHtml(m.name)}" data-current-role="${m.role_id}" title="Select to change role">
                            ${roleOptions || `<option value="${m.role_id}" selected>${escapeHtml(m.role_name)}</option>`}
                        </select>
                        <i class="ti ti-chevron-down role-select-chevron"></i>
                    </div>
                `;
            }

            // Actions column:
            // - Button to Change Role (opens modal)
            // - Button to Suspend (which changes to Resume on suspension; clicking resume restores active state)
            // - Button to Revoke
            let actionsHtml = '';
            if (isOwner) {
                actionsHtml = `<span class="owner-pill"><i class="ti ti-shield-check"></i> Primary Owner</span>`;
            } else {
                const isSuspended = m.status === 'suspended';
                const isRevoked = m.status === 'revoked';

                actionsHtml = `
                    <div class="action-buttons">
                        <button type="button" class="btn btn-sm btn-ghost btn-edit-role" data-id="${m.id}" data-name="${escapeHtml(m.name)}" data-role="${m.role_id}" title="Change Role">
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
                        ${!isRevoked ? `
                            <button type="button" class="btn btn-sm btn-revoke btn-revoke-member" data-id="${m.id}" data-name="${escapeHtml(m.name)}" title="Revoke Access">
                                <i class="ti ti-user-x"></i> Revoke
                            </button>
                        ` : ''}
                    </div>
                `;
            }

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
            return `
                <tr>
                    <td><strong>${escapeHtml(inv.invitee_name || 'Invited User')}</strong></td>
                    <td>${escapeHtml(inv.email)}</td>
                    <td><span class="badge badge-role">${escapeHtml(inv.role_name)}</span></td>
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
        // Inline role dropdown menu option on each team mate row
        document.querySelectorAll(".role-select-menu").forEach(select => {
            select.addEventListener("change", async () => {
                const memberId = select.getAttribute("data-member-id");
                const memberName = select.getAttribute("data-name") || "this member";
                const oldRoleId = parseInt(select.getAttribute("data-current-role"));
                const newRoleId = parseInt(select.value);

                if (oldRoleId === newRoleId) return;

                const roleObj = catalogRoles.find(r => r.id === newRoleId);
                const roleName = roleObj ? roleObj.name : "selected role";

                if (!confirm(`Are you sure you want to change the role of ${memberName} to "${roleName}"?`)) {
                    select.value = oldRoleId;
                    return;
                }

                select.disabled = true;
                try {
                    const res = await fetch(`${getApiBase()}/api/v1/organizations/${currentOrgId}/members/${memberId}`, {
                        method: "PATCH",
                        headers: getHeaders({ "Content-Type": "application/json" }),
                        credentials: "include",
                        body: JSON.stringify({ role_id: newRoleId })
                    });
                    const data = await res.json();
                    if (res.ok) {
                        showToast(data.message || `Role updated to ${roleName} for ${memberName}`, "success");
                        select.setAttribute("data-current-role", newRoleId);
                        await fetchOrganizationAndMembers();
                    } else {
                        showToast(data.detail || "Failed to update role", "error");
                        select.value = oldRoleId;
                    }
                } catch (err) {
                    showToast("Network error updating role", "error");
                    select.value = oldRoleId;
                } finally {
                    select.disabled = false;
                }
            });
        });

        // Button to Change Role (opens modal)
        document.querySelectorAll(".btn-edit-role").forEach(btn => {
            btn.addEventListener("click", () => {
                const memberId = btn.getAttribute("data-id");
                const name = btn.getAttribute("data-name");
                const roleId = parseInt(btn.getAttribute("data-role"));

                document.getElementById("edit-member-id").value = memberId;
                document.getElementById("edit-member-info").textContent = `Editing access for ${name}`;
                document.getElementById("edit-role-select").value = roleId;
                updateEditRolePreview(roleId);
                document.getElementById("edit-member-modal").style.display = "flex";
            });
        });

        // Button to Suspend Access
        document.querySelectorAll(".btn-suspend-member").forEach(btn => {
            btn.addEventListener("click", async () => {
                const memberId = btn.getAttribute("data-id");
                const name = btn.getAttribute("data-name") || "this member";
                if (confirm(`Are you sure you want to suspend access for ${name}? Access will be temporarily denied.`)) {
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
                if (confirm(`Are you sure you want to revoke access for ${name}? This will revoke their organization access.`)) {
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
                if (confirm("Revoke this invitation? The invite link will become invalid.")) {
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
        const roleId = parseInt(document.getElementById("invite-role-select").value);

        if (!roleId) {
            showToast("Please choose a role for the invitee", "warning");
            return;
        }

        const submitBtn = document.getElementById("btn-submit-invite");
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<i class="ti ti-loader"></i> Sending...';

        try {
            const res = await fetch(`${getApiBase()}/api/v1/organizations/${currentOrgId}/invitations`, {
                method: "POST",
                headers: getHeaders({ "Content-Type": "application/json" }),
                credentials: "include",
                body: JSON.stringify({ name, email, role_id: roleId })
            });

            const data = await res.json();
            if (res.ok) {
                showToast(data.message || "Invitation sent!", "success");
                inviteModal.style.display = "none";
                document.getElementById("invite-form").reset();
                document.getElementById("role-preview-box").style.display = "none";
                fetchOrganizationAndMembers();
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
        const roleId = parseInt(document.getElementById("edit-role-select").value);

        if (!roleId) {
            showToast("Please choose a role", "warning");
            return;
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
                body: JSON.stringify({ role_id: roleId })
            });

            const data = await res.json();
            if (res.ok) {
                showToast(data.message || "Role updated successfully", "success");
                editModal.style.display = "none";
                fetchOrganizationAndMembers();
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
        } else {
            alert(message);
        }
    }
});
