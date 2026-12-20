'use strict';

// ── API Base Resolution ────────────────────────────────────────────────────────
const API_BASE = (function () {
    if (window.VYOM_API_BASE) return window.VYOM_API_BASE;
    const host = window.location.hostname;
    const port = window.location.port;
    if (host === 'localhost' || host === '127.0.0.1') {
        if (port === '8000') return '';
        return 'http://127.0.0.1:8000';
    }
    if (window.location.protocol === 'file:') {
        return 'http://127.0.0.1:8000';
    }
    return 'https://vyomplus.onrender.com';
})();

// ── User / Unique ID Extraction ─────────────────────────────────────────────────
const urlParams = new URLSearchParams(window.location.search);
let currentUid = urlParams.get('uid') || urlParams.get('unique_id');

if (currentUid) {
    localStorage.setItem('unique_id', currentUid);
    document.cookie = `unique_id=${currentUid}; path=/; max-age=604800; SameSite=Lax`;
} else {
    currentUid = localStorage.getItem('unique_id') || '';
}

function getAuthHeaders() {
    const headers = { 'Content-Type': 'application/json' };
    if (currentUid) {
        headers['X-Unique-ID'] = currentUid;
    }
    const token = localStorage.getItem('session_token');
    if (token) {
        headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
}

// ── State Variables ────────────────────────────────────────────────────────────
let inventoryItems = [];
let allGodowns = [];
let activePdfBlobUrl = null;
let partiesMaster = [];
let gstStatesList = [];
let companyHomeStateCode = null;
let selectedPartyObj = null;
let companyProfileObj = null;

// DOM Elements
const dateInput         = document.getElementById('date');
const voucherNoInput    = document.getElementById('voucher_number');
const companyInput      = document.getElementById('company_name');
const partyInput        = document.getElementById('party');
const partyGstinInput   = document.getElementById('party_gstin');
const posInput          = document.getElementById('place_of_supply');
const gstr1Input        = document.getElementById('gstr1_section');
const itemsContainer    = document.getElementById('items-container');
const addItemBtn        = document.getElementById('add-item-btn');
const generateBillBtn   = document.getElementById('generate-bill-btn');
const btnText           = document.getElementById('btn-text');
const displaySubtotal   = document.getElementById('display-subtotal');
const displayGst        = document.getElementById('display-gst');
const displayGrandTotal = document.getElementById('display-grand-total');
const barGrandTotal     = document.getElementById('bar-grand-total');
const headerCompany     = document.getElementById('header-company-name');
const downloadModal     = document.getElementById('download-modal');
const modalDownloadBtn  = document.getElementById('modal-download-btn');
const modalNewBillBtn   = document.getElementById('modal-new-bill-btn');
const modalInvoiceNo    = document.getElementById('modal-invoice-no');
const modalParty        = document.getElementById('modal-party');
const modalAmount       = document.getElementById('modal-amount');

// ── Initialization ─────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
    // Set default date to today
    const today = new Date().toISOString().split('T')[0];
    if (dateInput) dateInput.value = today;

    // Generate suggested invoice number
    generateSuggestedInvoiceNo();

    // Fetch initial data
    await Promise.all([
        fetchUserProfile(),
        fetchInventory(),
        fetchGodowns(),
        fetchPartiesMaster(),
        fetchPartyStates()
    ]);

    attachMobilePartyDropdown();
    initMobileQuickPartyModal();

    // Check if opened via custom WhatsApp billing draft link
    const draftId = urlParams.get('draft');
    let prefilledCount = 0;
    if (draftId) {
        prefilledCount = await loadBillDraft(draftId);
    }

    // Initial line item row if no draft items were loaded
    if (prefilledCount === 0) {
        createItemRow();
    }

    // Event listeners
    if (addItemBtn) addItemBtn.addEventListener('click', () => createItemRow());
    if (generateBillBtn) generateBillBtn.addEventListener('click', handleGenerateBill);
    if (modalNewBillBtn) modalNewBillBtn.addEventListener('click', resetBillForm);

    // Dismiss custom dropdowns when clicking outside
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.custom-select-wrap')) {
            document.querySelectorAll('.custom-dropdown-list').forEach(list => list.classList.remove('show'));
        }
    });
});

function generateSuggestedInvoiceNo() {
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    const invoiceNo = `INV-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    if (voucherNoInput) voucherNoInput.placeholder = invoiceNo;
    return invoiceNo;
}

// ── Profile and Stock Data Fetchers ────────────────────────────────────────────
function applyCompanyInfo(b) {
    if (!b) return;
    const bizName = b.name || b.display_name || b.trade_name || b.legal_name || '';
    const cityParts = [b.city, b.state].filter(Boolean);
    let cityState = b.city_state || cityParts.join(', ');
    if (!b.city_state && b.pincode) cityState = cityState ? `${cityState} - ${b.pincode}` : b.pincode;
    companyProfileObj = {
        name: bizName,
        address: b.address || b.reg_address || '',
        city_state: cityState || '',
        gstin: b.gstin || '',
        pan: b.pan || '',
        email: b.email || '',
        phone: b.phone || ''
    };
    if (bizName) {
        if (companyInput) companyInput.value = bizName;
        if (headerCompany) headerCompany.textContent = bizName;
    }
    if (!companyHomeStateCode && b.gstin && b.gstin.length >= 2) {
        companyHomeStateCode = b.gstin.slice(0, 2);
    }
}

async function fetchUserProfile() {
    try {
        const res = await fetch(`${API_BASE}/profile/details`, {
            credentials: 'include',
            headers: getAuthHeaders()
        });
        if (res.ok) {
            const data = await res.json();
            if (data?.business) applyCompanyInfo(data.business);
        }
    } catch (e) {
        // Fallback gracefully
    }
}

async function fetchPartiesMaster() {
    try {
        const res = await fetch(`${API_BASE}/parties`, { credentials: 'include', headers: getAuthHeaders() });
        if (res.ok) {
            const data = await res.json();
            partiesMaster = data.parties || [];
        }
    } catch (e) { partiesMaster = []; }
}

async function fetchPartyStates() {
    try {
        const res = await fetch(`${API_BASE}/parties/states`, { credentials: 'include', headers: getAuthHeaders() });
        if (res.ok) {
            const data = await res.json();
            gstStatesList = data.states || [];
            if (data.company_state_code) companyHomeStateCode = data.company_state_code;
            const qpState = document.getElementById('qp-state');
            if (qpState) {
                qpState.innerHTML = '<option value="">Select State</option>' + gstStatesList.map(s =>
                    `<option value="${s.code}" data-name="${s.name}">${s.code} — ${s.name}</option>`
                ).join('');
            }
        }
    } catch (e) {}
}

function deriveStateCode(posVal, gstinVal) {
    const g = String(gstinVal || '').trim().toUpperCase();
    if (/^\d{2}/.test(g)) return g.slice(0, 2);
    const p = String(posVal || '').trim();
    const m = p.match(/\b(\d{2})\b/);
    if (m) return m[1];
    const pLower = p.toLowerCase();
    const found = gstStatesList.find(s => s.name.toLowerCase() === pLower);
    return found ? found.code : null;
}

function updateMobileTaxSplitBadge() {
    const badgeEl = document.getElementById('pos-tax-split-badge');
    if (!badgeEl) return;
    const partySc = (selectedPartyObj && selectedPartyObj.state_code) || deriveStateCode(posInput?.value, partyGstinInput?.value);
    if (!companyHomeStateCode || !partySc) {
        badgeEl.textContent = 'Auto';
        return;
    }
    badgeEl.textContent = partySc === companyHomeStateCode ? 'CGST + SGST' : 'IGST';
}

function attachMobilePartyDropdown() {
    const panel = document.getElementById('party-dropdown-panel');
    const hiddenId = document.getElementById('party_id');
    const noGstinChk = document.getElementById('no_gstin_needed');
    if (!partyInput || !panel) return;

    function renderOptions(q) {
        const ql = (q || '').trim().toLowerCase();
        const filtered = partiesMaster.filter(p => {
            if (p.party_type === 'supplier') return false;
            if (!ql) return true;
            return (p.name || '').toLowerCase().includes(ql) || (p.gstin || '').toLowerCase().includes(ql);
        }).slice(0, 30);

        panel.innerHTML = filtered.map(p => `
            <div class="party-dd-item" data-party-id="${p.id}">
                <div>
                    <div style="font-weight:600;color:var(--text-hi);">${p.name}</div>
                    <div style="font-size:11px;color:var(--text-mid);">${p.gstin || p.registration_type}${p.state_name ? ' • ' + p.state_name : ''}</div>
                </div>
            </div>
        `).join('') + `<div class="party-dd-add" id="m-party-dd-add"><i class="ti ti-plus"></i> Add new party${ql ? ' "' + q.replace(/"/g, '') + '"' : ''}</div>`;
        panel.classList.add('open');
    }

    partyInput.addEventListener('focus', () => renderOptions(partyInput.value));
    partyInput.addEventListener('input', () => {
        if (hiddenId) hiddenId.value = '';
        selectedPartyObj = null;
        renderOptions(partyInput.value);
    });

    panel.addEventListener('mousedown', (e) => {
        if (e.target.closest('#m-party-dd-add')) {
            e.preventDefault();
            panel.classList.remove('open');
            openMobileQuickPartyModal(partyInput.value.trim());
            return;
        }
        const itemEl = e.target.closest('.party-dd-item');
        if (itemEl) {
            e.preventDefault();
            const pid = parseInt(itemEl.getAttribute('data-party-id'), 10);
            const p = partiesMaster.find(x => x.id === pid);
            if (p) selectMobileParty(p);
            panel.classList.remove('open');
        }
    });

    document.addEventListener('click', (e) => {
        if (!panel.contains(e.target) && e.target !== partyInput) panel.classList.remove('open');
    });

    if (noGstinChk) {
        noGstinChk.addEventListener('change', () => {
            const checked = noGstinChk.checked;
            if (partyGstinInput) {
                if (checked) partyGstinInput.value = '';
                partyGstinInput.disabled = checked;
                partyGstinInput.placeholder = checked ? 'No GSTIN needed' : '27BBBBB1111B2Z6';
            }
            if (gstr1Input) {
                if (checked) gstr1Input.value = 'B2C';
                else if (gstr1Input.value === 'B2C') gstr1Input.value = 'B2B';
            }
            updateMobileTaxSplitBadge();
        });
    }

    posInput?.addEventListener('input', updateMobileTaxSplitBadge);
    partyGstinInput?.addEventListener('input', updateMobileTaxSplitBadge);
    updateMobileTaxSplitBadge();
}

function selectMobileParty(p) {
    selectedPartyObj = p;
    const hiddenId = document.getElementById('party_id');
    const noGstinChk = document.getElementById('no_gstin_needed');
    if (partyInput) partyInput.value = p.name || '';
    if (hiddenId) hiddenId.value = String(p.id || '');
    const isReg = Boolean(p.gstin && p.registration_type !== 'unregistered');
    if (noGstinChk) noGstinChk.checked = !isReg;
    if (partyGstinInput) {
        partyGstinInput.value = isReg ? (p.gstin || '') : '';
        partyGstinInput.disabled = !isReg;
    }
    if (posInput) {
        posInput.value = (p.state_code && p.state_name) ? `${p.state_code}-${p.state_name}` : (p.state_name || p.state_code || '');
    }
    if (gstr1Input) gstr1Input.value = isReg ? 'B2B' : 'B2C';
    updateMobileTaxSplitBadge();
}

function initMobileQuickPartyModal() {
    const modal = document.getElementById('quick-party-modal');
    if (!modal) return;
    const close = () => modal.classList.remove('show');
    document.getElementById('qp-close-btn')?.addEventListener('click', close);
    document.getElementById('qp-cancel-btn')?.addEventListener('click', close);

    const qpGstin = document.getElementById('qp-gstin');
    const qpHint = document.getElementById('qp-hint');
    const qpState = document.getElementById('qp-state');
    const qpReg = document.getElementById('qp-reg-type');

    qpGstin?.addEventListener('blur', async () => {
        const val = qpGstin.value.trim().toUpperCase();
        qpGstin.value = val;
        if (!val) { qpHint.textContent = ''; return; }
        try {
            const res = await fetch(`${API_BASE}/parties/validate-gstin?gstin=${encodeURIComponent(val)}`, { credentials: 'include', headers: getAuthHeaders() });
            const d = await res.json();
            if (res.ok && d.valid) {
                qpHint.style.color = 'var(--accent)';
                qpHint.textContent = `Valid GSTIN • ${d.state_code} — ${d.state_name}`;
                if (qpState && d.state_code) qpState.value = d.state_code;
                if (qpReg && qpReg.value === 'unregistered') qpReg.value = 'regular';
            } else {
                qpHint.style.color = '#f87171';
                qpHint.textContent = d.detail || 'Invalid GSTIN';
            }
        } catch (_) {}
    });

    document.getElementById('qp-save-btn')?.addEventListener('click', async () => {
        const name = document.getElementById('qp-name')?.value?.trim();
        if (!name) { showToast('Party name is required.', 'error'); return; }
        const opt = qpState?.options[qpState.selectedIndex];
        const sc = qpState?.value || null;
        const sn = opt && sc ? opt.getAttribute('data-name') : null;
        const payload = {
            name,
            party_type: 'customer',
            registration_type: qpReg?.value || 'unregistered',
            gstin: qpGstin?.value?.trim().toUpperCase() || null,
            state_code: sc,
            state_name: sn,
            phone: document.getElementById('qp-phone')?.value?.trim() || null,
        };
        const btn = document.getElementById('qp-save-btn');
        btn.disabled = true;
        try {
            const res = await fetch(`${API_BASE}/parties`, { method: 'POST', credentials: 'include', headers: getAuthHeaders(), body: JSON.stringify(payload) });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) { showToast(data.detail || 'Failed to add party.', 'error'); return; }
            if (data.party) {
                partiesMaster.push(data.party);
                selectMobileParty(data.party);
                showToast('Party added and selected!', 'success');
                close();
            }
        } catch (_) {
            showToast('Network error adding party.', 'error');
        } finally {
            btn.disabled = false;
        }
    });
}

function openMobileQuickPartyModal(prefillName) {
    const modal = document.getElementById('quick-party-modal');
    if (!modal) return;
    document.getElementById('qp-name').value = prefillName || '';
    document.getElementById('qp-gstin').value = '';
    document.getElementById('qp-phone').value = '';
    document.getElementById('qp-hint').textContent = '';
    modal.classList.add('show');
}

async function fetchInventory() {
    try {
        const res = await fetch(`${API_BASE}/stock`, {
            credentials: 'include',
            headers: getAuthHeaders()
        });
        if (res.ok) {
            inventoryItems = await res.json();
        }
    } catch (e) {
        showToast('Could not load inventory stock.', 'error');
    }
}

async function fetchGodowns() {
    try {
        const res = await fetch(`${API_BASE}/godown`, {
            credentials: 'include',
            headers: getAuthHeaders()
        });
        if (res.ok) {
            allGodowns = await res.json();
        }
    } catch (e) {
        allGodowns = [];
    }
}

function getGodownsForItem(itemName) {
    const stockItem = inventoryItems.find(i => (i.item || '').toLowerCase() === (itemName || '').toLowerCase());
    if (!stockItem || !stockItem.godowns) {
        return allGodowns.map(g => g.name || g);
    }
    const filtered = Object.entries(stockItem.godowns)
        .filter(([, qty]) => qty > 0)
        .map(([name]) => name);
    return filtered.length > 0 ? filtered : allGodowns.map(g => g.name || g);
}

async function loadBillDraft(draftId) {
    try {
        const res = await fetch(`${API_BASE}/whatsapp/bill-draft/${encodeURIComponent(draftId)}`, {
            credentials: 'include',
            headers: getAuthHeaders()
        });
        if (!res.ok) return 0;
        const draft = await res.json();
        if (draft.company) applyCompanyInfo(draft.company);
        const items = Array.isArray(draft.items) ? draft.items : [];
        if (!items.length) return 0;

        items.forEach(entry => createItemRow(entry));
        recalculateTotals();
        showToast(`Loaded ${items.length} confirmed item${items.length === 1 ? '' : 's'} from WhatsApp.`, 'success');
        return items.length;
    } catch (e) {
        return 0;
    }
}

// ── Line Items Rendering ───────────────────────────────────────────────────────
function createItemRow(prefill = null) {
    const row = document.createElement('div');
    row.className = 'item-card';

    const index = itemsContainer.querySelectorAll('.item-card').length + 1;

    row.innerHTML = `
        <div class="item-card-header">
            <span class="item-index-badge">Item #${index}</span>
            <button type="button" class="btn-remove-item" title="Remove item">
                <i class="ti ti-trash"></i>
            </button>
        </div>

        <div class="form-group">
            <label>Stock Item <span class="req">*</span></label>
            <div class="custom-select-wrap">
                <input type="text" class="input-box custom-select-input item-input" placeholder="Select stock item..." readonly>
                <div class="custom-dropdown-list item-dropdown"></div>
            </div>
        </div>

        <div class="form-group">
            <label>Godown Location</label>
            <div class="custom-select-wrap">
                <input type="text" class="input-box custom-select-input godown-input" placeholder="Select item first..." readonly disabled>
                <div class="custom-dropdown-list godown-dropdown"></div>
            </div>
        </div>

        <div class="item-calc-row">
            <div class="form-group">
                <label>Qty <span class="req">*</span></label>
                <input type="number" class="input-box qty-input" value="1" min="1" step="1" placeholder="Enter qty">
            </div>
            <div class="form-group">
                <label>Rate (₹) <span class="req">*</span></label>
                <input type="number" class="input-box rate-input" value="0" min="0" step="any">
            </div>
            <div class="form-group">
                <label>Total</label>
                <div class="line-total-display item-total">₹0.00</div>
            </div>
        </div>
    `;

    // Dropdown Handlers
    const itemInput = row.querySelector('.item-input');
    const itemDropdown = row.querySelector('.item-dropdown');
    const godownInput = row.querySelector('.godown-input');
    const godownDropdown = row.querySelector('.godown-dropdown');
    const qtyInput = row.querySelector('.qty-input');
    const rateInput = row.querySelector('.rate-input');
    const totalDisplay = row.querySelector('.item-total');
    const removeBtn = row.querySelector('.btn-remove-item');

    if (prefill && prefill.item) {
        const stockMatch = inventoryItems.find(
            i => (i.item || '').toLowerCase() === String(prefill.item).toLowerCase()
        );
        itemInput.value = stockMatch ? stockMatch.item : prefill.item;
        const resolvedRate = prefill.rate !== undefined && prefill.rate !== null
            ? Number(prefill.rate)
            : (stockMatch ? Number(stockMatch.sp ?? stockMatch.rate ?? 0) : 0);
        rateInput.value = resolvedRate;

        // Keep qty empty if no quantity was mentioned in the WhatsApp message
        if (prefill.qty === null || prefill.qty === undefined || prefill.qty === '') {
            qtyInput.value = '';
        } else {
            qtyInput.value = prefill.qty;
        }

        activateGodownDropdown(itemInput.value, godownInput, godownDropdown);
        updateRowTotal(qtyInput, rateInput, totalDisplay);
    }

    itemInput.addEventListener('click', (e) => {
        e.stopPropagation();
        document.querySelectorAll('.custom-dropdown-list').forEach(l => {
            if (l !== itemDropdown) l.classList.remove('show');
        });
        populateItemDropdown(itemDropdown, itemInput, godownInput, godownDropdown, rateInput, totalDisplay, qtyInput);
        itemDropdown.classList.toggle('show');
    });

    godownInput.addEventListener('click', (e) => {
        e.stopPropagation();
        if (godownInput.disabled) return;
        document.querySelectorAll('.custom-dropdown-list').forEach(l => {
            if (l !== godownDropdown) l.classList.remove('show');
        });
        godownDropdown.classList.toggle('show');
    });

    qtyInput.addEventListener('input', () => {
        updateRowTotal(qtyInput, rateInput, totalDisplay);
        recalculateTotals();
    });

    rateInput.addEventListener('input', () => {
        updateRowTotal(qtyInput, rateInput, totalDisplay);
        recalculateTotals();
    });

    removeBtn.addEventListener('click', () => {
        if (itemsContainer.querySelectorAll('.item-card').length <= 1) {
            showToast('Invoice must have at least one line item.', 'error');
            return;
        }
        row.remove();
        refreshItemIndexes();
        recalculateTotals();
    });

    itemsContainer.appendChild(row);
    recalculateTotals();
}

function refreshItemIndexes() {
    itemsContainer.querySelectorAll('.item-card').forEach((row, i) => {
        const badge = row.querySelector('.item-index-badge');
        if (badge) badge.textContent = `Item #${i + 1}`;
    });
}

function updateRowTotal(qtyInput, rateInput, totalDisplay) {
    const qty = parseFloat(qtyInput.value) || 0;
    const rate = parseFloat(rateInput.value) || 0;
    const total = qty * rate;
    totalDisplay.textContent = `₹${total.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function populateItemDropdown(menu, itemInput, godownInput, godownDropdown, rateInput, totalDisplay, qtyInput) {
    menu.innerHTML = '';
    if (!inventoryItems.length) {
        menu.innerHTML = '<div class="dropdown-empty">No stock items available</div>';
        return;
    }

    inventoryItems.forEach(item => {
        const opt = document.createElement('div');
        opt.className = 'dropdown-opt';
        const rateNum = Number(item.sp ?? item.rate ?? 0);
        opt.innerHTML = `
            <span>${item.item}</span>
            <span class="opt-price">₹${rateNum.toLocaleString('en-IN')}</span>
        `;
        opt.addEventListener('click', (e) => {
            e.stopPropagation();
            itemInput.value = item.item;
            rateInput.value = rateNum;
            menu.classList.remove('show');

            updateRowTotal(qtyInput, rateInput, totalDisplay);
            recalculateTotals();

            activateGodownDropdown(item.item, godownInput, godownDropdown);
        });
        menu.appendChild(opt);
    });
}

function activateGodownDropdown(itemName, godownInput, godownDropdown) {
    const godownNames = getGodownsForItem(itemName);
    godownInput.value = '';
    godownDropdown.innerHTML = '';

    if (!godownNames.length) {
        godownInput.placeholder = 'No godowns found';
        godownInput.disabled = true;
        return;
    }

    godownInput.placeholder = 'Select godown...';
    godownInput.disabled = false;

    godownNames.forEach(name => {
        const stockItem = inventoryItems.find(i => (i.item || '').toLowerCase() === (itemName || '').toLowerCase());
        const qty = stockItem?.godowns?.[name] ?? 0;
        const opt = document.createElement('div');
        opt.className = 'dropdown-opt';
        opt.innerHTML = `
            <span>${name}</span>
            <span class="opt-price" style="font-size:11.5px;color:var(--accent);">${qty} in stock</span>
        `;
        opt.addEventListener('click', (e) => {
            e.stopPropagation();
            godownInput.value = name;
            godownDropdown.classList.remove('show');
        });
        godownDropdown.appendChild(opt);
    });

    // Auto-select the first godown if available
    if (godownNames.length > 0) {
        godownInput.value = godownNames[0];
    }
}

// ── Totals Recalculation ───────────────────────────────────────────────────────
function recalculateTotals() {
    let subtotal = 0;

    itemsContainer.querySelectorAll('.item-card').forEach(row => {
        const qty = parseFloat(row.querySelector('.qty-input')?.value) || 0;
        const rate = parseFloat(row.querySelector('.rate-input')?.value) || 0;
        subtotal += (qty * rate);
    });

    const gst = subtotal * 0.18;
    const grandTotal = subtotal + gst;

    const fmt = n => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    if (displaySubtotal) displaySubtotal.textContent = fmt(subtotal);
    if (displayGst) displayGst.textContent = fmt(gst);
    if (displayGrandTotal) displayGrandTotal.textContent = fmt(grandTotal);
    if (barGrandTotal) barGrandTotal.textContent = fmt(grandTotal);

    return { subtotal, gst, grandTotal };
}

// ── Bill Generation and Backend Integration ────────────────────────────────────
async function handleGenerateBill() {
    // 1. Validation
    const party = (partyInput?.value || '').trim();
    if (!party) {
        showToast('Please enter the customer / party name.', 'error');
        partyInput.focus();
        return;
    }

    const date = dateInput.value;
    if (!date) {
        showToast('Please select an invoice date.', 'error');
        dateInput.focus();
        return;
    }

    const company = (companyInput?.value || '').trim() || (companyProfileObj && companyProfileObj.name) || 'VYOM+ Business';
    const voucherNoRaw = (voucherNoInput?.value || '').trim();
    const voucherNo = voucherNoRaw || generateSuggestedInvoiceNo();

    const noGstinChecked = document.getElementById('no_gstin_needed')?.checked || false;
    const partyGstin = noGstinChecked ? '' : (partyGstinInput?.value || '').trim();
    const pos = (posInput?.value || '').trim();
    const gstr1Section = gstr1Input?.value || (noGstinChecked ? 'B2C' : 'B2B');

    const partySc = (selectedPartyObj && selectedPartyObj.state_code) || deriveStateCode(pos, partyGstin);
    const isIntraState = Boolean(companyHomeStateCode && partySc && companyHomeStateCode === partySc);

    // Collect line items
    const lineItemsMeta = [];
    const itemsTable = [];
    const syncItems = [];
    let subtotal = 0;

    const rows = itemsContainer.querySelectorAll('.item-card');
    for (const row of rows) {
        const itemInput = row.querySelector('.item-input');
        const godownInput = row.querySelector('.godown-input');
        const qtyInput = row.querySelector('.qty-input');
        const rateInput = row.querySelector('.rate-input');

        const itemName = (itemInput ? itemInput.value : '').trim();
        const godownName = (godownInput ? godownInput.value : '').trim() || null;
        const rawQty = qtyInput ? qtyInput.value.trim() : '';
        const qty = parseFloat(rawQty);
        const rate = parseFloat(rateInput ? rateInput.value : '0') || 0;

        if (!itemName) {
            showToast('Please choose a stock item for all line rows.', 'error');
            itemInput.focus();
            return;
        }
        if (!rawQty || isNaN(qty) || qty <= 0) {
            showToast(`Please enter quantity for "${itemName}".`, 'error');
            if (qtyInput) qtyInput.focus();
            return;
        }

        const lineTaxable = qty * rate;
        const lineTax = lineTaxable * 0.18;
        const cgst = isIntraState ? Math.round((lineTax / 2) * 100) / 100 : 0;
        const sgst = isIntraState ? Math.round((lineTax / 2) * 100) / 100 : 0;
        const igst = isIntraState ? 0 : Math.round(lineTax * 100) / 100;
        subtotal += lineTaxable;

        lineItemsMeta.push({
            item: itemName,
            hsn_sac_code: "9988",
            quantity: qty,
            unit: "pcs",
            rate: rate,
            taxable_value: lineTaxable,
            gst_rate: 18,
            cgst_amount: cgst,
            sgst_amount: sgst,
            igst_amount: igst,
            godown_id: godownName
        });

        itemsTable.push({
            item_name: itemName,
            qty: qty,
            rate: rate,
            godown: godownName
        });

        syncItems.push({
            item_name: itemName,
            qty: qty,
            godown: godownName
        });
    }

    if (lineItemsMeta.length === 0) {
        showToast('Please add at least one line item.', 'error');
        return;
    }

    const gstAmount = subtotal * 0.18;
    const grandTotal = subtotal + gstAmount;

    // Build meta payload
    const totalCgst = lineItemsMeta.reduce((s, x) => s + (x.cgst_amount || 0), 0);
    const totalSgst = lineItemsMeta.reduce((s, x) => s + (x.sgst_amount || 0), 0);
    const totalIgst = lineItemsMeta.reduce((s, x) => s + (x.igst_amount || 0), 0);
    const meta = {
        _system_generated: true,
        _inventory_synced: true,
        voucher_type: "Sales",
        voucher_number: voucherNo,
        date: date,
        company_name: company,
        my_company: companyProfileObj ? Object.assign({}, companyProfileObj, { name: company }) : { name: company },
        party_name: party,
        customer_name: party,
        issued_to: selectedPartyObj ? {
            name: party,
            address: selectedPartyObj.billing_address ? [selectedPartyObj.billing_address] : (selectedPartyObj.city ? [selectedPartyObj.city] : []),
            phone: selectedPartyObj.phone || '',
            email: selectedPartyObj.email || '',
            gstin: partyGstin
        } : { name: party, address: [], phone: '', email: '' },
        invoice_type: noGstinChecked ? "Retail Invoice" : "Tax Invoice",
        no_gstin_needed: noGstinChecked,
        party_gstin: partyGstin,
        place_of_supply: pos,
        gstr1_section: gstr1Section,
        cgst_amount: Math.round(totalCgst * 100) / 100,
        sgst_amount: Math.round(totalSgst * 100) / 100,
        igst_amount: Math.round(totalIgst * 100) / 100,
        tax_split_type: isIntraState ? 'CGST_SGST' : 'IGST',
        irn: "",
        irn_ack_no: "",
        irn_ack_date: date,
        line_items: lineItemsMeta,
        total_taxable_value: subtotal,
        total_tax: gstAmount,
        grand_total: grandTotal
    };

    // UI Loading state
    generateBillBtn.disabled = true;
    btnText.innerHTML = '<i class="ti ti-loader-2 spin-icon"></i> Generating Bill…';

    try {
        // ── 1. Call /generate-invoice to generate and receive PDF blob ─────────────
        const pdfPayload = {
            voucher_type: "Sales",
            company_name: company,
            invoice_no: voucherNo,
            issued_date: date,
            meta: meta
        };

        const pdfRes = await fetch(`${API_BASE}/generate-invoice`, {
            method: 'POST',
            credentials: 'include',
            headers: getAuthHeaders(),
            body: JSON.stringify(pdfPayload)
        });

        if (!pdfRes.ok) {
            throw new Error(`PDF generation failed: ${pdfRes.status}`);
        }

        const pdfBlob = await pdfRes.blob();
        if (activePdfBlobUrl) {
            URL.revokeObjectURL(activePdfBlobUrl);
        }
        activePdfBlobUrl = URL.createObjectURL(pdfBlob);

        // Auto trigger download for mobile browser
        const downloadAnchor = document.createElement('a');
        downloadAnchor.href = activePdfBlobUrl;
        downloadAnchor.download = `Bill_${voucherNo}.pdf`;
        downloadAnchor.target = '_blank';
        downloadAnchor.rel = 'noopener';
        document.body.appendChild(downloadAnchor);
        downloadAnchor.click();
        setTimeout(() => downloadAnchor.remove(), 1000);

        // ── 2. Call /add-voucher to record the Sales Voucher in the ledger ────────
        const parsedPartyId = parseInt(document.getElementById('party_id')?.value || '', 10);
        const voucherPayload = [{
            voucher_type: "Sales",
            date: date,
            voucher_no: voucherNo,
            party: party,
            party_id: !isNaN(parsedPartyId) ? parsedPartyId : null,
            party_name: party,
            party_gstin: partyGstin || null,
            place_of_supply: pos || null,
            items: itemsTable,
            amount: subtotal,
            gst_amount: gstAmount,
            discount: 0,
            status: "accepted",
            meta_type: "Sales",
            meta: meta
        }];

        await fetch(`${API_BASE}/add-voucher`, {
            method: 'POST',
            credentials: 'include',
            headers: getAuthHeaders(),
            body: JSON.stringify(voucherPayload)
        });

        // ── 3. Call /sync-invoice-stock to deduct stock from inventory ───────────
        if (syncItems.length > 0) {
            await fetch(`${API_BASE}/sync-invoice-stock`, {
                method: 'POST',
                credentials: 'include',
                headers: getAuthHeaders(),
                body: JSON.stringify({
                    items: syncItems,
                    revert: false
                })
            });
            // Re-fetch local stock count
            fetchInventory();
        }

        // ── 4. Show Success Modal with Download Button ───────────────────────────
        if (modalInvoiceNo) modalInvoiceNo.textContent = voucherNo;
        if (modalParty) modalParty.textContent = party;
        if (modalAmount) modalAmount.textContent = `₹${grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        if (modalDownloadBtn) {
            modalDownloadBtn.href = activePdfBlobUrl;
            modalDownloadBtn.download = `Bill_${voucherNo}.pdf`;
        }

        if (downloadModal) downloadModal.classList.add('show');
        showToast('Bill generated and inventory updated!', 'success');

    } catch (err) {
        console.error('Bill generation error:', err);
        showToast('Failed to generate bill. Please check connection and try again.', 'error');
    } finally {
        generateBillBtn.disabled = false;
        btnText.innerHTML = 'Generate &amp; Download Bill';
    }
}

function resetBillForm() {
    if (downloadModal) downloadModal.classList.remove('show');
    if (partyInput) partyInput.value = '';
    if (partyGstinInput) partyGstinInput.value = '';
    generateSuggestedInvoiceNo();
    itemsContainer.innerHTML = '';
    createItemRow();
    recalculateTotals();
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ── Toast Notification Helper ──────────────────────────────────────────────────
function showToast(message, type = 'success') {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    const icon = type === 'success' ? 'ti-circle-check' : 'ti-alert-circle';
    toast.innerHTML = `<i class="ti ${icon}"></i><span>${message}</span>`;
    container.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(-10px)';
        toast.style.transition = 'all 0.3s ease';
        setTimeout(() => toast.remove(), 300);
    }, 4000);
}

// Replace native numerical spinners/wheel with explicit + / - buttons
(function initMobileNumberSteppers() {
    function stepInput(input, dir) {
        if (!input || input.disabled || input.readOnly) return;
        const rawStep = parseFloat(input.getAttribute('step'));
        const delta = (!isNaN(rawStep) && rawStep >= 1) ? rawStep : 1;
        const minAttr = input.getAttribute('min');
        const maxAttr = input.getAttribute('max');
        const hasMin = minAttr !== null && minAttr !== '' && !isNaN(parseFloat(minAttr));
        const hasMax = maxAttr !== null && maxAttr !== '' && !isNaN(parseFloat(maxAttr));
        const minVal = hasMin ? parseFloat(minAttr) : -Infinity;
        const maxVal = hasMax ? parseFloat(maxAttr) : Infinity;

        let current = parseFloat(input.value);
        if (isNaN(current)) current = (dir > 0 && hasMin) ? (minVal - delta) : 0;

        let next = Math.round((current + dir * delta) * 1e6) / 1e6;
        if (next < minVal) next = minVal;
        if (next > maxVal) next = maxVal;

        input.value = String(next);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function wrapInput(input) {
        if (!input || input.dataset.stepperInit === '1' || input.closest('.num-stepper')) return;
        input.dataset.stepperInit = '1';
        input.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
        input.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') e.preventDefault();
        });
        const parent = input.parentNode;
        if (!parent) return;

        const wrapper = document.createElement('div');
        wrapper.className = 'num-stepper';

        const decBtn = document.createElement('button');
        decBtn.type = 'button';
        decBtn.className = 'num-stepper-btn num-stepper-dec';
        decBtn.setAttribute('aria-label', 'Decrement');
        decBtn.textContent = '−';

        const incBtn = document.createElement('button');
        incBtn.type = 'button';
        incBtn.className = 'num-stepper-btn num-stepper-inc';
        incBtn.setAttribute('aria-label', 'Increment');
        incBtn.textContent = '+';

        decBtn.addEventListener('click', (e) => { e.preventDefault(); stepInput(input, -1); });
        incBtn.addEventListener('click', (e) => { e.preventDefault(); stepInput(input, 1); });

        parent.insertBefore(wrapper, input);
        wrapper.appendChild(decBtn);
        wrapper.appendChild(input);
        wrapper.appendChild(incBtn);
    }

    function scan(root) {
        if (!root || !root.querySelectorAll) return;
        if (root.matches && root.matches('input[type="number"]')) wrapInput(root);
        root.querySelectorAll('input[type="number"]').forEach(wrapInput);
    }

    const start = () => {
        scan(document);
        if (typeof MutationObserver !== 'undefined' && document.body) {
            new MutationObserver((mutations) => {
                for (const m of mutations) {
                    for (const node of m.addedNodes) {
                        if (node.nodeType === 1) scan(node);
                    }
                }
            }).observe(document.body, { childList: true, subtree: true });
        }
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
    } else {
        start();
    }
})();
