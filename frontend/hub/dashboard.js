(function () {
    const token = window.VyomUser ? window.VyomUser.getToken() : localStorage.getItem('session_token');
    if (!token) {
        window.location.href = '../loginNAuth/login.html';
        return;
    }

    let companies = [];
    let currentUser = null;
    let currentPhase = 1;
    let selectedRegType = 'registered';

    const companiesGrid = document.getElementById('companies-grid');
    const searchInput = document.getElementById('company-search-input');
    const sidebarSearch = document.getElementById('sidebar-quick-search');
    const modal = document.getElementById('create-company-modal');

    function showToast(msg) {
        const toast = document.getElementById('hub-toast');
        if (!toast) return;
        toast.textContent = msg;
        toast.style.display = 'block';
        setTimeout(() => { toast.style.display = 'none'; }, 3000);
    }

    function escHtml(str) {
        return String(str || '').replace(/[&<>"']/g, s => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[s]));
    }

    function getAuthHeaders(extra) {
        const headers = Object.assign({}, window.VyomUser ? window.VyomUser.getAuthHeaders() : {});
        if (extra) Object.assign(headers, extra);
        return headers;
    }

    // ── Navigation between Hub Panels (Sidebar + Mobile Pills) ───────────────
    document.querySelectorAll('.hub-nav-item[data-panel]').forEach(btn => {
        btn.addEventListener('click', () => {
            const target = btn.getAttribute('data-panel');
            document.querySelectorAll('.hub-nav-item[data-panel]').forEach(b => {
                b.classList.toggle('active', b.getAttribute('data-panel') === target);
            });
            document.querySelectorAll('.hub-panel').forEach(p => p.classList.remove('active'));
            const panel = document.getElementById('panel-' + target);
            if (panel) panel.classList.add('active');
            const titleEl = document.getElementById('hub-topbar-title');
            if (titleEl) {
                titleEl.textContent = target === 'companies' ? 'Overview' : (target === 'profile' ? 'Account Profile' : 'Settings');
            }
        });
    });

    // ── Skeleton Loaders ───────────────────────────────────────────────────
    function renderCompaniesSkeleton() {
        const statIds = ['stat-total-companies', 'stat-registered-companies', 'stat-unregistered-companies'];
        statIds.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.innerHTML = '<span class="skeleton skeleton-text" style="width:28px;height:15px;"></span>';
        });
        const countLabel = document.getElementById('companies-count-label');
        if (countLabel) countLabel.innerHTML = '<span class="skeleton skeleton-text" style="width:78px;height:12px;"></span>';

        if (!companiesGrid) return;
        const cardSkel = `
            <div class="hub-skeleton-card liquid-glass">
                <div class="hub-skeleton-row">
                    <div class="hub-skeleton-identity">
                        <span class="skeleton" style="width:42px;height:42px;border-radius:12px;flex-shrink:0;"></span>
                        <div class="hub-skeleton-lines">
                            <span class="skeleton skeleton-text" style="width:70%;height:14px;"></span>
                            <span class="skeleton skeleton-text-sm" style="width:50%;"></span>
                        </div>
                    </div>
                    <span class="skeleton skeleton-badge" style="width:68px;"></span>
                </div>
                <div class="hub-skeleton-lines"><span class="skeleton skeleton-text-sm" style="width:44%;"></span></div>
                <div class="hub-skeleton-footer">
                    <span class="skeleton skeleton-text" style="width:92px;height:12px;"></span>
                    <span class="skeleton" style="width:28px;height:28px;border-radius:999px;"></span>
                </div>
            </div>
        `;
        companiesGrid.innerHTML = cardSkel.repeat(3);
    }

    function setUserSkeleton(isLoading) {
        const avatarEl = document.getElementById('hub-user-avatar');
        if (avatarEl) {
            avatarEl.classList.toggle('skeleton', isLoading);
            avatarEl.classList.toggle('is-loading', isLoading);
        }
        document.querySelectorAll('#panel-profile .form-field').forEach(f => {
            f.classList.toggle('is-loading', isLoading);
        });
    }

    function showErrorBanner(msg) {
        const banner = document.getElementById('hub-error-banner');
        const textEl = document.getElementById('hub-error-text');
        if (textEl && msg) textEl.textContent = msg;
        if (banner) banner.style.display = 'flex';
    }

    function hideErrorBanner() {
        const banner = document.getElementById('hub-error-banner');
        if (banner) banner.style.display = 'none';
    }

    const retryBtn = document.getElementById('hub-retry-btn');
    if (retryBtn) retryBtn.addEventListener('click', loadHubData);

    // ── Load User & Companies ──────────────────────────────────────────────
    async function loadHubData() {
        hideErrorBanner();
        setUserSkeleton(true);
        renderCompaniesSkeleton();
        try {
            const [profRes, compRes] = await Promise.all([
                fetch(window.API_BASE + '/profile/details', { credentials: 'include', headers: getAuthHeaders() }),
                fetch(window.API_BASE + '/companies', { credentials: 'include', headers: getAuthHeaders() })
            ]);

            if (profRes.status === 401 || compRes.status === 401) {
                if (window.VyomUser) window.VyomUser.clear();
                window.location.href = '../loginNAuth/login.html';
                return;
            }

            if (profRes.ok) {
                const profData = await profRes.json();
                currentUser = profData.user || {};
                if (window.VyomUser) window.VyomUser.set(currentUser);
                populateUserUI(currentUser);
            } else {
                setUserSkeleton(false);
            }

            if (compRes.ok) {
                const compData = await compRes.json();
                companies = Array.isArray(compData.companies) ? compData.companies : [];
                renderCompanies();
            } else {
                showErrorBanner('Unable to load your companies (server returned ' + compRes.status + ').');
                renderCompanies();
            }
        } catch (err) {
            console.error('Failed to load hub data:', err);
            setUserSkeleton(false);
            showErrorBanner('Network error while loading your companies. Check your connection and retry.');
            renderCompanies();
        }
    }

    function populateUserUI(user) {
        setUserSkeleton(false);
        const name = user.full_name || user.username || 'User';
        const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || 'U';
        const wsName = document.getElementById('hub-workspace-name');
        const avatarEl = document.getElementById('hub-user-avatar');
        const nameEl = document.getElementById('hub-user-name');
        const emailEl = document.getElementById('hub-user-email');
        const uidEl = document.getElementById('settings-user-uid');

        if (wsName) wsName.textContent = name.split(' ')[0] + "'s Hub";
        if (avatarEl) avatarEl.textContent = initials;
        if (nameEl) nameEl.textContent = name;
        if (emailEl) emailEl.textContent = user.email || '';
        if (uidEl) uidEl.textContent = user.unique_id || '—';

        const pfName = document.getElementById('prof-full-name');
        const pfEmail = document.getElementById('prof-email');
        const pfMobile = document.getElementById('prof-mobile');
        const pfRec = document.getElementById('prof-recovery-email');
        if (pfName) pfName.value = user.full_name || '';
        if (pfEmail) pfEmail.value = user.email || '';
        if (pfMobile) pfMobile.value = user.mobile || '';
        if (pfRec) pfRec.value = user.recovery_email || '';
    }

    function renderCompanies() {
        const q = (searchInput?.value || sidebarSearch?.value || '').trim().toLowerCase();
        const filtered = companies.filter(c => {
            if (!q) return true;
            const hay = [c.legal_name, c.trade_name, c.display_name, c.gstin, c.email, c.unique_id].join(' ').toLowerCase();
            return hay.includes(q);
        });

        const regCount = companies.filter(c => (c.entity_type || '').toLowerCase() !== 'unregistered').length;
        const unregCount = companies.length - regCount;
        document.getElementById('stat-total-companies').textContent = String(companies.length);
        document.getElementById('stat-registered-companies').textContent = String(regCount);
        document.getElementById('stat-unregistered-companies').textContent = String(unregCount);
        document.getElementById('companies-count-label').textContent = `${filtered.length} compan${filtered.length === 1 ? 'y' : 'ies'}`;

        const cardsHtml = filtered.map(c => {
            const name = c.display_name || c.trade_name || c.legal_name || 'Untitled Company';
            const isUnreg = (c.entity_type || '').toLowerCase() === 'unregistered';
            const badgeClass = isUnreg ? 'unregistered' : 'registered';
            const badgeText = isUnreg ? 'Unregistered' : 'Registered';
            const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || 'C';
            const uidShort = c.unique_id ? c.unique_id.slice(0, 8) + '…' : '—';
            const subLine = isUnreg ? (c.email || c.phone || 'Unregistered Business') : (c.gstin || c.entity_type || 'Registered Business');

            return `
                <div class="company-card liquid-glass" data-company-uid="${escHtml(c.unique_id)}" tabindex="0" role="button" aria-label="Open ${escHtml(name)} console">
                    <div class="company-card-top">
                        <div class="company-card-identity">
                            <div class="company-icon-box">${escHtml(initials)}</div>
                            <div style="min-width:0;">
                                <div class="company-title" title="${escHtml(name)}">${escHtml(name)}</div>
                                <div class="company-subtitle">${escHtml(subLine)}</div>
                            </div>
                        </div>
                        <span class="company-badge ${badgeClass}">${badgeText}</span>
                    </div>
                    <div class="company-card-meta">
                        ${c.legal_name && c.legal_name !== name ? `<div>Legal: ${escHtml(c.legal_name)}</div>` : ''}
                        <div>UID: <span class="tabular-nums" style="font-family:monospace;">${escHtml(uidShort)}</span></div>
                    </div>
                    <div class="company-card-footer">
                        <span class="company-open-pill">Open Console <i class="ti ti-arrow-right" aria-hidden="true"></i></span>
                        <button type="button" class="company-delete-btn" data-delete-uid="${escHtml(c.unique_id)}" title="Delete Company" aria-label="Delete ${escHtml(name)}">
                            <i class="ti ti-trash"></i>
                        </button>
                    </div>
                </div>
            `;
        }).join('');

        const emptySearchHtml = (q && filtered.length === 0) ? `
            <div class="hub-stat-card liquid-glass" style="grid-column: 1 / -1; text-align:center; padding:26px;">
                <div style="font-weight:700; font-size:14.5px; margin-bottom:6px;">No companies match "${escHtml(q)}"</div>
                <div style="font-size:12.5px; color:var(--color-text-muted); margin-bottom:14px;">Try another name, GSTIN, or UID.</div>
                <button type="button" class="btn-secondary" id="clear-company-search-btn"><i class="ti ti-x" aria-hidden="true"></i> Clear Search</button>
            </div>
        ` : '';

        const createCardHtml = `
            <div class="create-company-card" id="inline-create-company-card" tabindex="0" role="button" aria-label="Create New Company">
                <div class="create-company-plus"><i class="ti ti-building-plus" aria-hidden="true"></i></div>
                <div style="font-weight:700; font-size:14.5px; color:var(--color-text-primary);">Create New Company</div>
                <div style="font-size:12px; color:var(--color-text-muted); max-width:210px;">
                    ${companies.length === 0 ? 'Get started by creating your first isolated company workspace.' : 'Add another registered or unregistered company.'}
                </div>
            </div>
        `;

        companiesGrid.innerHTML = emptySearchHtml + cardsHtml + createCardHtml;
    }

    if (companiesGrid && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        companiesGrid.addEventListener('pointermove', (e) => {
            const card = e.target.closest('.company-card');
            if (!card) return;
            const rect = card.getBoundingClientRect();
            card.style.setProperty('--mx', (e.clientX - rect.left) + 'px');
            card.style.setProperty('--my', (e.clientY - rect.top) + 'px');
        });
    }

    companiesGrid.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const card = e.target.closest('.company-card[data-company-uid], #inline-create-company-card');
        if (card && !e.target.closest('.company-delete-btn')) {
            e.preventDefault();
            card.click();
        }
    });

    companiesGrid.addEventListener('click', async (e) => {
        const clearBtn = e.target.closest('#clear-company-search-btn');
        if (clearBtn) {
            if (searchInput) searchInput.value = '';
            if (sidebarSearch) sidebarSearch.value = '';
            renderCompanies();
            return;
        }

        const delBtn = e.target.closest('.company-delete-btn');
        if (delBtn) {
            e.stopPropagation();
            const uid = delBtn.getAttribute('data-delete-uid');
            if (!uid) return;
            if (!confirm('Delete this company from your dashboard?')) return;
            try {
                const res = await fetch(`${window.API_BASE}/companies/${encodeURIComponent(uid)}`, {
                    method: 'DELETE',
                    credentials: 'include',
                    headers: getAuthHeaders()
                });
                if (res.ok) {
                    if (localStorage.getItem('active_company_uid') === uid && window.VyomUser) {
                        window.VyomUser.clearActiveCompany();
                    }
                    companies = companies.filter(c => c.unique_id !== uid);
                    renderCompanies();
                    showToast('Company deleted.');
                } else {
                    const err = await res.json().catch(() => ({}));
                    showToast(err.detail || 'Failed to delete company.');
                }
            } catch (err) {
                showToast('Network error deleting company.');
            }
            return;
        }

        const createCard = e.target.closest('#inline-create-company-card');
        if (createCard) {
            openCreateModal();
            return;
        }

        const card = e.target.closest('.company-card[data-company-uid]');
        if (card) {
            const uid = card.getAttribute('data-company-uid');
            const company = companies.find(c => c.unique_id === uid);
            if (company && window.VyomUser) {
                window.VyomUser.setActiveCompany(company);
                window.location.href = '../console/overview/overview.html';
            }
        }
    });

    if (searchInput) searchInput.addEventListener('input', renderCompanies);
    if (sidebarSearch) sidebarSearch.addEventListener('input', () => {
        if (searchInput) searchInput.value = sidebarSearch.value;
        renderCompanies();
    });

    function syncRegisteredGstFieldState() {
        const statusEl = document.getElementById('reg-gst-status');
        const gstinEl = document.getElementById('reg-gstin');
        const labelEl = document.getElementById('reg-gstin-label');
        if (!statusEl || !gstinEl) return;

        const status = statusEl.value;
        if (status === 'Pending') {
            gstinEl.disabled = true;
            gstinEl.value = '';
            gstinEl.placeholder = 'Not required while Pending';
            if (labelEl) labelEl.textContent = 'GSTIN';
        } else {
            gstinEl.disabled = false;
            gstinEl.placeholder = '15-character GSTIN';
            if (labelEl) labelEl.textContent = status === 'Active' ? 'GSTIN *' : 'GSTIN';
        }
    }

    const regGstStatusSelect = document.getElementById('reg-gst-status');
    if (regGstStatusSelect) {
        regGstStatusSelect.addEventListener('change', syncRegisteredGstFieldState);
    }

    // ── Multi-Phase Create Company Modal ───────────────────────────────────
    function openCreateModal() {
        currentPhase = 1;
        selectedRegType = 'registered';
        document.getElementById('create-company-form').reset();
        document.querySelectorAll('.reg-type-card').forEach(c => {
            c.classList.toggle('selected', c.getAttribute('data-reg-type') === 'registered');
        });
        syncRegisteredGstFieldState();
        updateModalPhaseUI();
        modal.classList.add('show');
    }

    function closeCreateModal() {
        modal.classList.remove('show');
    }

    function updateModalPhaseUI() {
        const p1 = document.getElementById('phase-1');
        const p2Reg = document.getElementById('phase-2-registered');
        const p3Reg = document.getElementById('phase-3-registered');
        const p2Unreg = document.getElementById('phase-2-unregistered');
        const pill3 = document.getElementById('phase-pill-3');
        const backBtn = document.getElementById('modal-back-btn');
        const nextBtn = document.getElementById('modal-next-btn');
        const submitBtn = document.getElementById('modal-submit-btn');

        p1.style.display = 'none';
        p2Reg.style.display = 'none';
        p3Reg.style.display = 'none';
        p2Unreg.style.display = 'none';

        pill3.style.display = selectedRegType === 'registered' ? 'block' : 'none';

        document.querySelectorAll('.phase-step-pill').forEach(pill => {
            const step = parseInt(pill.getAttribute('data-step'), 10);
            pill.classList.remove('active', 'done');
            if (step === currentPhase) pill.classList.add('active');
            else if (step < currentPhase) pill.classList.add('done');
        });

        backBtn.style.visibility = currentPhase > 1 ? 'visible' : 'hidden';

        if (currentPhase === 1) {
            p1.style.display = 'block';
            nextBtn.style.display = 'inline-flex';
            submitBtn.style.display = 'none';
        } else if (currentPhase === 2 && selectedRegType === 'registered') {
            p2Reg.style.display = 'block';
            nextBtn.style.display = 'inline-flex';
            submitBtn.style.display = 'none';
        } else if (currentPhase === 2 && selectedRegType === 'unregistered') {
            p2Unreg.style.display = 'block';
            nextBtn.style.display = 'none';
            submitBtn.style.display = 'inline-flex';
        } else if (currentPhase === 3 && selectedRegType === 'registered') {
            p3Reg.style.display = 'block';
            nextBtn.style.display = 'none';
            submitBtn.style.display = 'inline-flex';
        }
    }

    document.querySelectorAll('.reg-type-card').forEach(card => {
        const selectType = () => {
            selectedRegType = card.getAttribute('data-reg-type') || 'registered';
            document.querySelectorAll('.reg-type-card').forEach(c => c.classList.remove('selected'));
            card.classList.add('selected');
            updateModalPhaseUI();
        };
        card.addEventListener('click', selectType);
        card.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                selectType();
            }
        });
    });

    document.getElementById('open-create-company-btn').addEventListener('click', openCreateModal);
    document.getElementById('close-company-modal').addEventListener('click', closeCreateModal);
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && modal && modal.classList.contains('show')) {
            closeCreateModal();
        }
    });

    document.getElementById('modal-back-btn').addEventListener('click', () => {
        if (currentPhase > 1) {
            currentPhase -= 1;
            updateModalPhaseUI();
        }
    });

    function validateRegisteredPhase2() {
        const legal = document.getElementById('reg-legal-name').value.trim();
        const email = document.getElementById('reg-email').value.trim();
        const phone = document.getElementById('reg-phone').value.trim();
        const city = document.getElementById('reg-city').value.trim();
        const state = document.getElementById('reg-state').value.trim();

        if (!legal) { showToast('Please enter Legal Business Name.'); return false; }
        if (!email) { showToast('Please enter Company Email.'); return false; }
        if (!phone) { showToast('Please enter Company Phone.'); return false; }
        if (!city) { showToast('Please enter City.'); return false; }
        if (!state) { showToast('Please enter State.'); return false; }
        return true;
    }

    document.getElementById('modal-next-btn').addEventListener('click', () => {
        if (currentPhase === 2 && selectedRegType === 'registered') {
            if (!validateRegisteredPhase2()) return;
        }
        currentPhase += 1;
        updateModalPhaseUI();
    });

    document.getElementById('create-company-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        let payload;
        if (selectedRegType === 'unregistered') {
            const name = document.getElementById('unreg-name').value.trim();
            if (!name) {
                showToast('Please enter Company Name.');
                return;
            }
            payload = {
                registration_type: 'unregistered',
                entity_type: 'Unregistered',
                legal_name: name,
                trade_name: name,
                display_name: name,
                email: document.getElementById('unreg-email').value.trim() || null,
                phone: document.getElementById('unreg-phone').value.trim() || null,
                city: document.getElementById('unreg-city').value.trim() || null,
                state: document.getElementById('unreg-state').value.trim() || null,
            };
        } else {
            if (!validateRegisteredPhase2()) return;
            const legal = document.getElementById('reg-legal-name').value.trim();
            const trade = document.getElementById('reg-trade-name').value.trim();
            const email = document.getElementById('reg-email').value.trim();
            const phone = document.getElementById('reg-phone').value.trim();
            const city = document.getElementById('reg-city').value.trim();
            const state = document.getElementById('reg-state').value.trim();
            const gstStatus = document.getElementById('reg-gst-status').value;
            const gstin = gstStatus === 'Pending' ? null : (document.getElementById('reg-gstin').value.trim().toUpperCase() || null);
            const pan = document.getElementById('reg-pan').value.trim().toUpperCase();
            const panHolder = document.getElementById('reg-pan-holder').value.trim();

            if (gstStatus === 'Active' && !gstin) {
                showToast('Please enter GSTIN when GST Status is Active.');
                return;
            }
            if (!pan) {
                showToast('Please enter PAN Number.');
                return;
            }
            if (!panHolder) {
                showToast('Please enter PAN Holder Name.');
                return;
            }

            payload = {
                registration_type: 'registered',
                entity_type: document.getElementById('reg-entity-type').value,
                legal_name: legal,
                trade_name: trade || legal,
                display_name: trade || legal,
                email: email,
                phone: phone,
                city: city,
                state: state,
                gstin: gstin,
                gst_status: gstStatus,
                pan: pan,
                pan_holder_name: panHolder,
                financial_year: document.getElementById('reg-fy').value,
            };
        }

        const submitBtn = document.getElementById('modal-submit-btn');
        submitBtn.disabled = true;
        try {
            const res = await fetch(window.API_BASE + '/companies', {
                method: 'POST',
                credentials: 'include',
                headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
                body: JSON.stringify(payload)
            });
            const data = await res.json();
            if (res.ok && data.company) {
                companies.push(data.company);
                renderCompanies();
                closeCreateModal();
                showToast('Company created successfully!');
            } else {
                showToast(data.detail || 'Failed to create company.');
            }
        } catch (err) {
            showToast('Network error creating company.');
        } finally {
            submitBtn.disabled = false;
        }
    });

    // ── Personal Profile Save ──────────────────────────────────────────────
    document.getElementById('save-personal-btn').addEventListener('click', async () => {
        const body = {
            full_name: document.getElementById('prof-full-name').value.trim(),
            mobile: document.getElementById('prof-mobile').value.trim(),
            recovery_email: document.getElementById('prof-recovery-email').value.trim(),
        };
        try {
            const res = await fetch(window.API_BASE + '/profile/personal', {
                method: 'PUT',
                credentials: 'include',
                headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
                body: JSON.stringify(body)
            });
            if (res.ok) {
                const data = await res.json();
                if (data.user) populateUserUI(data.user);
                showToast('Personal profile updated.');
            } else {
                showToast('Failed to update profile.');
            }
        } catch (err) {
            showToast('Network error updating profile.');
        }
    });

    loadHubData();
})();
