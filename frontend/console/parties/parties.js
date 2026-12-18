(function () {
    let partiesList = [];
    let statesList = [];
    let searchTimer = null;

    const tbody = document.getElementById('parties-tbody');
    const searchInput = document.getElementById('parties-search');
    const typeFilter = document.getElementById('parties-type-filter');
    const includeInactiveChk = document.getElementById('parties-include-inactive');
    const countLabel = document.getElementById('parties-count-label');

    const modal = document.getElementById('party-modal');
    const form = document.getElementById('party-form');
    const gstinInput = document.getElementById('pm-gstin');
    const gstinHint = document.getElementById('pm-gstin-hint');
    const regTypeSelect = document.getElementById('pm-reg-type');
    const stateSelect = document.getElementById('pm-state');
    const panInput = document.getElementById('pm-pan');

    function esc(str) {
        return String(str || '').replace(/[&<>"']/g, s => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[s]));
    }

    function authHeaders(extra) {
        const h = Object.assign({}, window.VyomUser ? window.VyomUser.getAuthHeaders() : {});
        if (extra) Object.assign(h, extra);
        return h;
    }

    async function loadStates() {
        try {
            const res = await fetch(`${window.API_BASE}/parties/states`, { credentials: 'include', headers: authHeaders() });
            if (!res.ok) return;
            const data = await res.json();
            statesList = data.states || [];
            if (stateSelect) {
                stateSelect.innerHTML = '<option value="">Select State</option>' + statesList.map(s =>
                    `<option value="${esc(s.code)}" data-name="${esc(s.name)}">${esc(s.code)} — ${esc(s.name)}</option>`
                ).join('');
            }
        } catch (err) {
            console.error('Failed to load GST states:', err);
        }
    }

    async function loadParties() {
        const params = new URLSearchParams();
        if (searchInput?.value.trim()) params.set('search', searchInput.value.trim());
        if (typeFilter?.value) params.set('type', typeFilter.value);
        if (includeInactiveChk?.checked) params.set('include_inactive', 'true');

        try {
            const res = await fetch(`${window.API_BASE}/parties?${params.toString()}`, {
                credentials: 'include',
                headers: authHeaders()
            });
            if (!res.ok) throw new Error('Server error ' + res.status);
            const data = await res.json();
            partiesList = data.parties || [];
            renderParties();
        } catch (err) {
            console.error('Error loading parties:', err);
            tbody.innerHTML = '<tr><td colspan="8" style="padding:24px;text-align:center;color:#f87171;">Failed to load parties.</td></tr>';
        }
    }

    function renderParties() {
        countLabel.textContent = `${partiesList.length} part${partiesList.length === 1 ? 'y' : 'ies'}`;
        if (!partiesList.length) {
            tbody.innerHTML = '<tr><td colspan="8" style="padding:28px;text-align:center;color:var(--color-text-muted);">No parties found. Click <strong>Add Party</strong> to create one.</td></tr>';
            return;
        }

        tbody.innerHTML = partiesList.map(p => {
            const posText = p.state_code && p.state_name
                ? `${p.state_code} — ${p.state_name}`
                : (p.state_name || p.state_code || '—');
            const gstText = p.gstin
                ? `<div style="font-family:monospace;font-weight:600;">${esc(p.gstin)}</div><div style="font-size:11px;color:var(--color-text-muted);">${esc(p.registration_type)}</div>`
                : `<span style="color:var(--color-text-muted);text-transform:capitalize;">${esc(p.registration_type)}</span>`;
            const contactParts = [p.phone, p.email].filter(Boolean).map(esc).join('<br>');
            const statusHtml = p.is_active
                ? '<span class="party-pill both">Active</span>'
                : '<span class="party-pill inactive">Inactive</span>';

            return `
                <tr>
                    <td>
                        <div style="font-weight:600;">${esc(p.name)}</div>
                        ${p.city ? `<div style="font-size:11.5px;color:var(--color-text-muted);">${esc(p.city)}</div>` : ''}
                    </td>
                    <td><span class="party-pill ${esc(p.party_type)}">${esc(p.party_type)}</span></td>
                    <td>${gstText}</td>
                    <td>${esc(posText)}</td>
                    <td style="font-size:12px;color:var(--color-text-secondary);">${contactParts || '—'}</td>
                    <td style="text-align:right;font-variant-numeric:tabular-nums;">${p.voucher_count || 0}</td>
                    <td>${statusHtml}</td>
                    <td style="text-align:right;white-space:nowrap;">
                        <button type="button" class="btn-icon edit-party-btn" data-id="${p.id}" title="Edit"><i class="ti ti-edit"></i></button>
                        ${p.is_active
                            ? `<button type="button" class="btn-icon danger deact-party-btn" data-id="${p.id}" title="Deactivate"><i class="ti ti-ban"></i></button>`
                            : `<button type="button" class="btn-icon react-party-btn" data-id="${p.id}" title="Reactivate"><i class="ti ti-refresh"></i></button>`}
                    </td>
                </tr>
            `;
        }).join('');
    }

    function openPartyModal(party = null) {
        form.reset();
        gstinHint.textContent = '';
        gstinHint.className = 'gstin-status-hint';
        document.getElementById('pm-id').value = party ? party.id : '';
        document.getElementById('party-modal-title').textContent = party ? 'Edit Party' : 'Add Party';
        if (party) {
            document.getElementById('pm-name').value = party.name || '';
            document.getElementById('pm-type').value = party.party_type || 'customer';
            regTypeSelect.value = party.registration_type || 'unregistered';
            gstinInput.value = party.gstin || '';
            stateSelect.value = party.state_code || '';
            panInput.value = party.pan || '';
            document.getElementById('pm-credit-days').value = party.credit_days || 0;
            document.getElementById('pm-contact-name').value = party.contact_name || '';
            document.getElementById('pm-phone').value = party.phone || '';
            document.getElementById('pm-email').value = party.email || '';
            document.getElementById('pm-city').value = party.city || '';
            document.getElementById('pm-pincode').value = party.pincode || '';
            document.getElementById('pm-billing-addr').value = party.billing_address || '';
            document.getElementById('pm-shipping-addr').value = party.shipping_address || '';
        }
        modal.classList.add('show');
    }

    function closePartyModal() {
        modal.classList.remove('show');
    }

    gstinInput.addEventListener('blur', async () => {
        const val = gstinInput.value.trim().toUpperCase();
        gstinInput.value = val;
        if (!val) {
            gstinHint.textContent = '';
            gstinHint.className = 'gstin-status-hint';
            return;
        }
        try {
            const res = await fetch(`${window.API_BASE}/parties/validate-gstin?gstin=${encodeURIComponent(val)}`, {
                credentials: 'include',
                headers: authHeaders()
            });
            const data = await res.json();
            if (res.ok && data.valid) {
                gstinHint.textContent = `Valid GSTIN • ${data.state_code} — ${data.state_name}`;
                gstinHint.className = 'gstin-status-hint ok';
                if (data.state_code) stateSelect.value = data.state_code;
                if (data.pan && !panInput.value) panInput.value = data.pan;
                if (regTypeSelect.value === 'unregistered') regTypeSelect.value = 'regular';
            } else {
                gstinHint.textContent = data.detail || 'Invalid GSTIN';
                gstinHint.className = 'gstin-status-hint err';
            }
        } catch (_) {
            gstinHint.textContent = '';
        }
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = document.getElementById('pm-id').value;
        const selectedOpt = stateSelect.options[stateSelect.selectedIndex];
        const stateCode = stateSelect.value || null;
        const stateName = selectedOpt && stateCode ? (selectedOpt.getAttribute('data-name') || null) : null;

        const payload = {
            name: document.getElementById('pm-name').value.trim(),
            party_type: document.getElementById('pm-type').value,
            registration_type: regTypeSelect.value,
            gstin: gstinInput.value.trim().toUpperCase() || null,
            pan: panInput.value.trim().toUpperCase() || null,
            state_code: stateCode,
            state_name: stateName,
            credit_days: parseInt(document.getElementById('pm-credit-days').value, 10) || 0,
            contact_name: document.getElementById('pm-contact-name').value.trim() || null,
            phone: document.getElementById('pm-phone').value.trim() || null,
            email: document.getElementById('pm-email').value.trim() || null,
            city: document.getElementById('pm-city').value.trim() || null,
            pincode: document.getElementById('pm-pincode').value.trim() || null,
            billing_address: document.getElementById('pm-billing-addr').value.trim() || null,
            shipping_address: document.getElementById('pm-shipping-addr').value.trim() || null,
        };

        const saveBtn = document.getElementById('party-save-btn');
        saveBtn.disabled = true;
        try {
            const url = id ? `${window.API_BASE}/parties/${id}` : `${window.API_BASE}/parties`;
            const res = await fetch(url, {
                method: id ? 'PUT' : 'POST',
                credentials: 'include',
                headers: authHeaders({ 'Content-Type': 'application/json' }),
                body: JSON.stringify(payload)
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                if (window.showToast) window.showToast(data.detail || 'Failed to save party.', 'error');
                return;
            }
            if (data.warning && window.showToast) {
                window.showToast(data.warning, 'warning');
            } else if (window.showToast) {
                window.showToast(id ? 'Party updated (applies to future invoices).' : 'Party created!', 'success');
            }
            closePartyModal();
            loadParties();
        } catch (err) {
            if (window.showToast) window.showToast('Network error saving party.', 'error');
        } finally {
            saveBtn.disabled = false;
        }
    });

    tbody.addEventListener('click', async (e) => {
        const editBtn = e.target.closest('.edit-party-btn');
        if (editBtn) {
            const p = partiesList.find(x => String(x.id) === editBtn.getAttribute('data-id'));
            if (p) openPartyModal(p);
            return;
        }

        const deactBtn = e.target.closest('.deact-party-btn');
        if (deactBtn) {
            const id = deactBtn.getAttribute('data-id');
            if (!confirm('Deactivate this party? Existing vouchers will remain intact.')) return;
            const res = await fetch(`${window.API_BASE}/parties/${id}`, {
                method: 'DELETE',
                credentials: 'include',
                headers: authHeaders()
            });
            if (res.ok) {
                if (window.showToast) window.showToast('Party deactivated.', 'info');
                loadParties();
            }
            return;
        }

        const reactBtn = e.target.closest('.react-party-btn');
        if (reactBtn) {
            const id = reactBtn.getAttribute('data-id');
            const res = await fetch(`${window.API_BASE}/parties/${id}`, {
                method: 'PUT',
                credentials: 'include',
                headers: authHeaders({ 'Content-Type': 'application/json' }),
                body: JSON.stringify({ is_active: true })
            });
            if (res.ok) {
                if (window.showToast) window.showToast('Party reactivated.', 'success');
                loadParties();
            }
        }
    });

    document.getElementById('add-party-btn').addEventListener('click', () => openPartyModal());
    document.getElementById('party-modal-close').addEventListener('click', closePartyModal);
    document.getElementById('party-modal-cancel').addEventListener('click', closePartyModal);
    searchInput.addEventListener('input', () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(loadParties, 250);
    });
    typeFilter.addEventListener('change', loadParties);
    includeInactiveChk.addEventListener('change', loadParties);

    loadStates();
    loadParties();
})();
