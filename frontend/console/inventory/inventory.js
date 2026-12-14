// window.API_BASE resolved via window.API_BASE
const tabs = document.querySelectorAll('.module-tab');
const panels = document.querySelectorAll('.console-content');
const titleEl = document.getElementById('page-title');
let availableUnits = [];
let availableStockItems = [];

function activateTab(key){
    const targetTab = document.querySelector('.module-tab[data-tab="'+key+'"]');
    if (!targetTab) key = 'dashboard';
    tabs.forEach(t => t.classList.toggle('active', t.dataset.tab === key));
    panels.forEach(p => p.classList.toggle('active', p.id === 'tab-' + key));
    const activeTabEl = document.querySelector('.module-tab[data-tab="'+key+'"]');
    const label = activeTabEl ? activeTabEl.textContent.trim() : 'Dashboard';
    titleEl.textContent = 'Inventory • ' + label;
    if (key === 'godowns') {
        fetchGodowns();
    }
    // Save tab selection to localStorage
    localStorage.setItem('activeInventoryTab', key);
    window.scrollTo({top:0,behavior:'smooth'});
}

tabs.forEach(t => t.addEventListener('click', () => activateTab(t.dataset.tab)));
document.querySelectorAll('[data-goto]').forEach(el => el.addEventListener('click', (e)=>{ e.preventDefault(); activateTab(el.dataset.goto); }));

const godownForm = document.getElementById('godown-form');
const godownItems = document.getElementById('godown-items');
const addGodownItem = document.getElementById('add-godown-item');
const godownReset = document.getElementById('godown-reset');
const godownsTbody = document.getElementById('godowns-tbody');
const unitForm = document.getElementById('unit-form');
const unitTypeButtons = document.querySelectorAll('.tag[data-unit-type]');
const unitSymbolInput = document.getElementById('unit-symbol');
const unitNameInput = document.getElementById('unit-name');
const unitConversionBase = document.getElementById('unit-conversion-base');
const unitConversionQty = document.getElementById('unit-conversion-qty');
const unitDecimalsInput = document.getElementById('unit-decimals');
const unitReset = document.getElementById('unit-reset');
const unitsTbody = document.getElementById('units-tbody');
const stockForm = document.getElementById('stock-form');
const stockItemName = document.getElementById('stock-item-name');
const stockItemQuantity = document.getElementById('stock-item-quantity');
const stockItemUnit = document.getElementById('stock-item-unit');
const stockItemRate = document.getElementById('stock-item-rate');
const stockGodownRows = document.getElementById('stock-godown-rows');
const addStockGodownButton = document.getElementById('add-stock-godown');
const stockQuantityStatus = document.getElementById('stock-quantity-status');
const stockGstRate = document.getElementById('stock-gst-rate');
const stockHsnCode = document.getElementById('stock-hsn-code');
const stockItemCp = document.getElementById('stock-item-cp');
const stockItemSp = document.getElementById('stock-item-sp');
const stockReset = document.getElementById('stock-reset');
const stockItemsTbody = document.getElementById('stock-items-tbody');
let selectedUnitType = 'simple';
let availableGodowns = [];
let stockPage = 1;
let stockLimit = 15;
let stockTotal = 0;
let stockTotalPages = 1;
let stockMetrics = null;
let unitsPage = 1;
let unitsLimit = 15;
let unitsTotal = 0;
let unitsTotalPages = 1;
let godownsPage = 1;
let godownsLimit = 15;
let godownsTotal = 0;
let godownsTotalPages = 1;

let activeDropdownId = null;

function openRowDropdown(id, event) {
    event.stopPropagation();
    const el = document.getElementById(id);
    if (!el) return;
    const isOpen = el.classList.contains('show');
    // Close any currently open dropdown
    if (activeDropdownId && activeDropdownId !== id) {
        const prev = document.getElementById(activeDropdownId);
        if (prev) prev.classList.remove('show');
    }
    el.classList.toggle('show', !isOpen);
    activeDropdownId = !isOpen ? id : null;
}

document.addEventListener('click', () => {
    if (activeDropdownId) {
        const el = document.getElementById(activeDropdownId);
        if (el) el.classList.remove('show');
        activeDropdownId = null;
    }
});

// ---- Godown delete / edit ----
async function deleteGodown(name) {
    const confirmed = window.VyomPrompt ? await window.VyomPrompt.confirm(
        `Delete godown "${name}"? This will deduct its quantities from all stock items.`,
        { title: 'Delete Godown', confirmText: 'Delete Godown', type: 'danger' }
    ) : confirm(`Delete godown "${name}"? This will deduct its quantities from all stock items.`);
    if (!confirmed) return;
    try {
        const authHeaders = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        const res = await fetch(`${window.API_BASE}/godown/${encodeURIComponent(name)}`, { method: 'DELETE', credentials: 'include', headers: authHeaders });
        if (!res.ok) {
            const err = await res.json().catch(() => null);
            throw new Error(err?.detail || `Server returned ${res.status}`);
        }
        notify(`Godown "${name}" deleted.`, 'success');
        await Promise.all([fetchGodowns(), fetchStockItems()]);
    } catch (err) {
        console.error(err);
        notify('Unable to delete godown. ' + (err.message || 'Please try again.'), 'error');
    }
}

async function openGodownEditModal(name) {
    try {
        const gdAuthHeaders = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        const res = await fetch(`${window.API_BASE}/godown/${encodeURIComponent(name)}`, { credentials: 'include', headers: gdAuthHeaders });
        if (!res.ok) throw new Error(`Server returned ${res.status}`);
        const data = await res.json();

        // Populate the form
        const nameInput = document.getElementById('godown-name');
        const locationInput = document.getElementById('godown-location');
        nameInput.value = data.godown_name || '';
        locationInput.value = data.location || '';

        // Rebuild item rows
        godownItems.innerHTML = '';
        const normalized = normalizeGodownItems(data.items);
        if (normalized.length > 0) {
            normalized.forEach(({ itemName, quantity, unit }) => {
                godownItems.appendChild(createItemRow(itemName, quantity, unit));
            });
        } else {
            godownItems.appendChild(createItemRow());
        }

        // Switch submit to PUT
        godownForm._editingName = name;

        // Scroll to form
        nameInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
        nameInput.focus();
    } catch (err) {
        console.error(err);
        showToast('Unable to load godown details. ' + (err.message || 'Please try again.'), 'error');
    }
}

// ---- Stock delete / edit ----
async function deleteStockItem(itemName) {
    const confirmed = window.VyomPrompt ? await window.VyomPrompt.confirm(
        `Delete stock item "${itemName}"? This will remove it from all godowns.`,
        { title: 'Delete Stock Item', confirmText: 'Delete Item', type: 'danger' }
    ) : confirm(`Delete stock item "${itemName}"? This will remove it from all godowns.`);
    if (!confirmed) return;
    try {
        const stAuthHeaders = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        const res = await fetch(`${window.API_BASE}/stock/${encodeURIComponent(itemName)}`, { method: 'DELETE', credentials: 'include', headers: stAuthHeaders });
        if (!res.ok) {
            const err = await res.json().catch(() => null);
            throw new Error(err?.detail || `Server returned ${res.status}`);
        }
        notify(`Stock item "${itemName}" deleted.`, 'success');
        await Promise.all([fetchStockItems(), fetchGodowns()]);
    } catch (err) {
        console.error(err);
        notify('Unable to delete stock item. ' + (err.message || 'Please try again.'), 'error');
    }
}

async function openStockEditModal(record) {
    // Populate New Stock Item form (clear placeholder 0s on incomplete auto-created items)
    const missingSet = new Set(Array.isArray(record.missing_fields) ? record.missing_fields : []);
    stockItemName.value = record.item || '';
    stockItemQuantity.value = record.quantity ?? '';
    stockItemUnit.value = record.unit || '';
    stockItemRate.value = (record.is_incomplete && missingSet.has('Rate') && !record.rate) ? '' : (record.rate ?? '');
    stockGstRate.value = (record.is_incomplete && missingSet.has('GST Rate') && !record.gst_rate) ? '' : (record.gst_rate ?? '');
    stockHsnCode.value = (record.is_incomplete && missingSet.has('HSN Code') && !record.hsn_code) ? '' : (record.hsn_code ?? '');

    const editRate = Number(stockItemRate.value || 0);
    const editGst = Number(stockGstRate.value || 0);
    const computedCp = computeStockCp(editRate, editGst);
    const cpVal = record.cp !== undefined && record.cp !== null ? Number(record.cp) : computedCp;
    const spVal = record.sp !== undefined && record.sp !== null ? Number(record.sp) : computeDefaultSp(cpVal);
    if (stockItemCp) stockItemCp.value = cpVal.toFixed(2);
    if (stockItemSp) {
        stockItemSp.value = spVal.toFixed(2);
        stockItemSp.dataset.manualOverride = '1';
    }

    // Rebuild godown rows
    stockGodownRows.innerHTML = '';
    const godownsDict = record.godowns || {};
    if (Object.keys(godownsDict).length > 0) {
        Object.entries(godownsDict).forEach(([gdName, gdQty]) => {
            stockGodownRows.appendChild(createStockGodownRow(gdName, gdQty));
        });
    } else {
        stockGodownRows.appendChild(createStockGodownRow());
    }
    validateStockQuantities();

    // Tag this form as editing
    stockForm._editingName = record.item;

    // Scroll to form
    stockItemName.scrollIntoView({ behavior: 'smooth', block: 'center' });
    stockItemName.focus();
}

function buildUnitOptions(selectedUnit = '') {
    const options = ['<option value="">Select unit</option>'];
    availableUnits.forEach((unit) => {
        const value = unit.symbol || '';
        const label = unit.name ? `${unit.symbol} (${unit.name})` : unit.symbol;
        const isSelected = value && value === selectedUnit;
        options.push(`<option value="${value}" ${isSelected ? 'selected' : ''}>${label}</option>`);
    });
    return options.join('');
}

function populateSimpleUnitOptions() {
    if (!unitConversionBase) return;
    const simpleUnits = availableUnits.filter((unit) => unit.type === 'simple');
    unitConversionBase.innerHTML = '<option value="">Select base unit</option>' + simpleUnits.map((unit) => {
        const value = unit.symbol || '';
        const label = unit.name ? `${unit.symbol} (${unit.name})` : unit.symbol;
        return `<option value="${value}">${label}</option>`;
    }).join('');
}

function setUnitType(type) {
    selectedUnitType = type;
    unitTypeButtons.forEach((button) => {
        button.classList.toggle('selected', button.dataset.unitType === type);
    });

    const conversionDisabled = type !== 'compound';
    document.querySelectorAll('.unit-conversion-field').forEach((field) => {
        field.disabled = conversionDisabled;
        if (conversionDisabled) {
            field.value = '';
        }
    });
}

function resetUnitForm() {
    if (!unitForm) return;
    unitForm.reset();
    if (unitDecimalsInput) unitDecimalsInput.value = '0';
    setUnitType('simple');
}

function populateStockUnitOptions() {
    if (!stockItemUnit) return;
    stockItemUnit.innerHTML = '<option value="">Select unit</option>' + availableUnits.map((unit) => {
        const value = unit.symbol || '';
        const label = unit.name ? `${unit.symbol} (${unit.name})` : unit.symbol;
        return `<option value="${value}">${label}</option>`;
    }).join('');
}

function createStockGodownRow(godownName = '', qty = '') {
    const row = document.createElement('div');
    row.className = 'stock-godown-row';
    row.innerHTML = `
        <div class="form-group">
            <label>Godown</label>
            <select class="stock-godown-name" required>
                <option value="">Select godown</option>
                ${availableGodowns.map((godown) => `<option value="${godown.godown_name}" ${godown.godown_name === godownName ? 'selected' : ''}>${godown.godown_name}</option>`).join('')}
            </select>
        </div>
        <div class="form-group">
            <label>Quantity</label>
            <input type="number" class="stock-godown-qty" min="0" step="0.01" value="${qty}" placeholder="0" required>
        </div>
        <button type="button" class="mini-btn remove-item" title="Remove godown"><i class="ti ti-minus"></i></button>
    `;

    row.querySelector('.remove-item').addEventListener('click', () => {
        stockGodownRows.removeChild(row);
        validateStockQuantities();
    });

    return row;
}

function computeStockCp(rate, gstRate) {
    const r = Number(rate) || 0;
    const g = Number(gstRate) || 0;
    return Math.round((r + (r * g / 100)) * 100) / 100;
}

function computeDefaultSp(cp) {
    const c = Number(cp) || 0;
    return Math.round((1.15 * c) * 100) / 100;
}

function syncStockCpAndSp() {
    if (!stockItemCp || !stockItemSp) return;
    const rate = Number(stockItemRate?.value) || 0;
    const gstRate = Number(stockGstRate?.value) || 0;
    const cp = computeStockCp(rate, gstRate);
    stockItemCp.value = cp.toFixed(2);
    if (stockItemSp.dataset.manualOverride !== '1') {
        stockItemSp.value = computeDefaultSp(cp).toFixed(2);
    }
}

if (stockItemRate) stockItemRate.addEventListener('input', syncStockCpAndSp);
if (stockGstRate) stockGstRate.addEventListener('input', syncStockCpAndSp);
if (stockItemSp) {
    stockItemSp.addEventListener('input', () => {
        stockItemSp.dataset.manualOverride = stockItemSp.value.trim() === '' ? '0' : '1';
    });
}

function resetStockForm() {
    if (!stockForm) return;
    stockForm._editingName = null;
    stockForm.reset();
    if (stockItemCp) stockItemCp.value = '';
    if (stockItemSp) {
        stockItemSp.value = '';
        stockItemSp.dataset.manualOverride = '0';
    }
    stockGodownRows.innerHTML = '';
    stockGodownRows.appendChild(createStockGodownRow());
    if (stockQuantityStatus) {
        stockQuantityStatus.textContent = 'Enter the total quantity and distribute it across godowns.';
        stockQuantityStatus.className = 'stock-quantity-status';
    }
}

function validateStockQuantities() {
    if (!stockItemQuantity || !stockQuantityStatus) return;
    const totalQty = Number(stockItemQuantity.value);
    const rows = Array.from(stockGodownRows.querySelectorAll('.stock-godown-row'));
    const sum = rows.reduce((acc, row) => {
        const qtyValue = Number(row.querySelector('.stock-godown-qty').value);
        return acc + (Number.isNaN(qtyValue) ? 0 : qtyValue);
    }, 0);

    if (Number.isNaN(totalQty) || totalQty <= 0) {
        stockQuantityStatus.textContent = 'Enter a valid total quantity first.';
        stockQuantityStatus.className = 'stock-quantity-status error';
        return;
    }

    if (Math.abs(sum - totalQty) < 0.000001) {
        stockQuantityStatus.textContent = 'Godown quantities match the total item quantity.';
        stockQuantityStatus.className = 'stock-quantity-status success';
    } else {
        stockQuantityStatus.textContent = `Godown quantities must total ${totalQty}.`;
        stockQuantityStatus.className = 'stock-quantity-status error';
    }
}

function formatConversion(conversion) {
    if (!conversion || typeof conversion !== 'object') return '—';
    const entries = Object.entries(conversion);
    if (entries.length === 0) return '—';
    return entries.map(([baseUnit, qty]) => `1 ${baseUnit} = ${qty}`).join('<br>');
}

function renderUnits(records) {
    if (!unitsTbody) return;
    unitsTbody.innerHTML = '';
    if (!records || records.length === 0) {
        unitsTbody.innerHTML = '<tr><td colspan="6" style="padding:24px;text-align:center;color:var(--color-text-muted);">No units found.</td></tr>';
        return;
    }

    records.forEach((record) => {
        const row = document.createElement('tr');
        const conversionText = record.type === 'compound' ? formatConversion(record.conversion) : '—';
        row.innerHTML = `
            <td class="mono">${record.symbol || ''}</td>
            <td>${record.name || ''}</td>
            <td>${record.type === 'compound' ? '<span class="badge badge-purple">Compound</span>' : '<span class="badge badge-blue">Simple</span>'}</td>
            <td>${conversionText}</td>
            <td>${record.decimals ?? 0}</td>
            <td>${record.used ?? 0}</td>
        `;
        unitsTbody.appendChild(row);
    });
}

function normalizeGodownItems(items) {
    if (!Array.isArray(items)) return [];

    return items
        .filter(Boolean)
        .map((entry) => ({
            itemName: entry.itemName || '',
            quantity: entry.quantity ?? '',
            unit: entry.unit || ''
        }))
        .filter((entry) => entry.itemName || entry.quantity !== '' || entry.unit);
}

function getItemCount(items) {
    return normalizeGodownItems(items).length;
}

function buildStockItemOptions(selectedName = '') {
    const options = ['<option value="">Select stock item</option>'];
    availableStockItems.forEach((itemObj) => {
        const name = itemObj.item || '';
        const isSelected = name && name === selectedName;
        options.push(`<option value="${name}" ${isSelected ? 'selected' : ''}>${name}</option>`);
    });
    return options.join('');
}

function createItemRow(name = '', qty = '', unit = '') {
    const row = document.createElement('div');
    row.className = 'item-row';
    row.innerHTML = `
        <div class="form-group">
            <label>Item Name</label>
            <select class="item-name" required>${buildStockItemOptions(name)}</select>
        </div>
        <div class="form-group">
            <label>Quantity</label>
            <input type="number" class="item-qty" placeholder="0" min="0" value="${qty}" required>
        </div>
        <div class="form-group">
            <label>Unit</label>
            <select class="item-unit">${buildUnitOptions(unit)}</select>
        </div>
        <button type="button" class="mini-btn remove-item" title="Remove item"><i class="ti ti-minus"></i></button>
    `;

    row.querySelector('.remove-item').addEventListener('click', () => {
        godownItems.removeChild(row);
    });

    return row;
}

function resetGodownForm() {
    if (!godownForm || !godownItems) return;
    godownForm._editingName = null;
    godownForm.reset();
    godownItems.innerHTML = '';
    godownItems.appendChild(createItemRow());
}

addGodownItem.addEventListener('click', () => {
    godownItems.appendChild(createItemRow());
});

godownReset.addEventListener('click', () => {
    resetGodownForm();
});

async function fetchUnits(pageOverride = null) {
    if (pageOverride !== null) unitsPage = pageOverride;
    try {
        const headers = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        const params = new URLSearchParams({ page: String(unitsPage), limit: String(unitsLimit) });
        const response = await fetch(`${window.API_BASE}/units?${params.toString()}`, { credentials: 'include', headers: headers });
        if (!response.ok) {
            throw new Error(`Server returned ${response.status}`);
        }
        const data = await response.json();
        let pageItems = [];
        if (Array.isArray(data)) {
            pageItems = data;
            unitsTotal = data.length;
            unitsTotalPages = 1;
            availableUnits = data;
        } else {
            pageItems = Array.isArray(data.items) ? data.items : [];
            unitsTotal = Number(data.total ?? pageItems.length);
            unitsPage = Number(data.page ?? unitsPage);
            unitsLimit = Number(data.limit ?? unitsLimit);
            unitsTotalPages = Number(data.total_pages ?? 1);
            if (unitsTotal <= pageItems.length) {
                availableUnits = pageItems;
            } else {
                const fullRes = await fetch(`${window.API_BASE}/units`, { credentials: 'include', headers: headers }).catch(() => null);
                availableUnits = (fullRes && fullRes.ok) ? await fullRes.json() : pageItems;
            }
        }
        populateSimpleUnitOptions();
        populateStockUnitOptions();
        renderUnits(pageItems);
        if (window.VyomPagination) {
            window.VyomPagination.render('units-pagination', {
                page: unitsPage,
                limit: unitsLimit,
                total: unitsTotal,
                totalPages: unitsTotalPages,
                itemLabel: 'units',
                onPageChange: (p) => fetchUnits(p),
                onLimitChange: (l) => { unitsLimit = l; fetchUnits(1); },
            });
        }
    } catch (err) {
        console.error('[Inventory] Failed to load units', err);
        availableUnits = [];
        unitsTotal = 0;
        unitsTotalPages = 1;
        populateSimpleUnitOptions();
        populateStockUnitOptions();
        renderUnits([]);
        if (window.VyomPagination) window.VyomPagination.render('units-pagination', { total: 0 });
    }
}

async function fetchGodownsList() {
    try {
        const headers = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        const response = await fetch(window.API_BASE + '/godown', { credentials: 'include', headers: headers });
        if (!response.ok) {
            throw new Error(`Server returned ${response.status}`);
        }
        const data = await response.json();
        availableGodowns = Array.isArray(data) ? data : [];
    } catch (err) {
        console.error('[Inventory] Failed to load godowns list', err);
        availableGodowns = [];
    }
}

async function createStockItemDetailsRow(godownsDict, unitSymbol) {
    const detailRow = document.createElement('tr');
    detailRow.className = 'godown-details-row hidden';
    const detailCell = document.createElement('td');
    detailCell.colSpan = 5;
    const panel = document.createElement('div');
    panel.className = 'godown-detail-panel';

    const entriesList = Object.entries(godownsDict || {});

    if (entriesList.length === 0) {
        panel.innerHTML = '<div class="detail-empty">No godown details available.</div>';
    } else {
        const list = document.createElement('div');
        list.className = 'detail-list';
        const conversion = unitSymbol ? await getUnitConversion(unitSymbol) : null;
        
        const entries = await Promise.all(entriesList.map(async ([godownName, quantity]) => {
            const entry = document.createElement('div');
            entry.className = 'detail-entry';
            const qtyValue = Number(quantity);
            const displayText = conversion && !Number.isNaN(qtyValue)
                ? `${quantity} ${unitSymbol} → ${qtyValue * conversion.factor} ${conversion.baseUnit}`
                : `${quantity}${unitSymbol ? ` ${unitSymbol}` : ''}`;
            entry.innerHTML = `<span class="detail-name">${godownName}</span><span class="detail-qty">${displayText}</span>`;
            return entry;
        }));
        entries.forEach((entry) => list.appendChild(entry));
        panel.appendChild(list);
    }

    detailCell.appendChild(panel);
    detailRow.appendChild(detailCell);
    return detailRow;
}

function escapeHtmlAttr(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function buildIncompleteAlertBadge(record) {
    if (!record || !record.is_incomplete) return '';
    const missing = Array.isArray(record.missing_fields) ? record.missing_fields.filter(Boolean) : [];
    const detailText = missing.length > 0
        ? `Item information is incomplete. Missing: ${missing.join(', ')}.`
        : 'Item information is incomplete.';
    return `<span class="incomplete-alert-badge" data-incomplete-missing="${escapeHtmlAttr(missing.join(', '))}" title="${escapeHtmlAttr(detailText)}" aria-label="${escapeHtmlAttr(detailText)}"><i class="ti ti-alert-triangle"></i></span>`;
}

function buildNegativeQtyBadge(record) {
    if (!record || Number(record.quantity) >= 0) return '';
    const qtyVal = Number(record.quantity);
    const detailText = `Negative stock quantity (${qtyVal}). A purchase voucher for this item may be missing.`;
    return `<span class="negative-qty-badge" data-negative-qty="${escapeHtmlAttr(qtyVal)}" title="${escapeHtmlAttr(detailText)}" aria-label="${escapeHtmlAttr(detailText)}"><i class="ti ti-alert-circle"></i></span>`;
}

function initInventoryHoverTooltip() {
    let tooltipEl = document.getElementById('inventory-hover-tooltip');
    if (!tooltipEl) {
        tooltipEl = document.createElement('div');
        tooltipEl.id = 'inventory-hover-tooltip';
        tooltipEl.className = 'inventory-hover-tooltip';
        tooltipEl.setAttribute('role', 'tooltip');
        document.body.appendChild(tooltipEl);
    }

    document.addEventListener('mouseover', (e) => {
        const negBadge = e.target.closest('.negative-qty-badge');
        if (negBadge) {
            const negQty = negBadge.getAttribute('data-negative-qty') || '';
            tooltipEl.innerHTML = `<strong style="color:#f87171;">Negative stock quantity (${escapeHtmlAttr(negQty)})</strong>A purchase voucher for this item may be missing.`;
            const rect = negBadge.getBoundingClientRect();
            tooltipEl.classList.add('visible');
            const tipRect = tooltipEl.getBoundingClientRect();
            const left = Math.min(window.innerWidth - tipRect.width - 12, Math.max(12, rect.left + rect.width / 2 - tipRect.width / 2));
            const top = rect.top - tipRect.height - 8 >= 12 ? (rect.top - tipRect.height - 8) : (rect.bottom + 8);
            tooltipEl.style.left = `${left}px`;
            tooltipEl.style.top = `${top}px`;
            return;
        }

        const badge = e.target.closest('.incomplete-alert-badge');
        if (!badge) return;
        const missing = badge.getAttribute('data-incomplete-missing') || '';
        tooltipEl.innerHTML = missing
            ? `<strong>Item information is incomplete</strong>Missing: ${escapeHtmlAttr(missing)}`
            : `<strong>Item information is incomplete</strong>Click Edit to complete item details.`;

        const rect = badge.getBoundingClientRect();
        tooltipEl.classList.add('visible');
        const tipRect = tooltipEl.getBoundingClientRect();
        const left = Math.min(window.innerWidth - tipRect.width - 12, Math.max(12, rect.left + rect.width / 2 - tipRect.width / 2));
        const top = rect.top - tipRect.height - 8 >= 12 ? (rect.top - tipRect.height - 8) : (rect.bottom + 8);
        tooltipEl.style.left = `${left}px`;
        tooltipEl.style.top = `${top}px`;
    });

    document.addEventListener('mouseout', (e) => {
        if (e.target.closest('.incomplete-alert-badge') || e.target.closest('.negative-qty-badge')) {
            tooltipEl.classList.remove('visible');
        }
    });
}
initInventoryHoverTooltip();

async function renderStockItems(records) {
    if (!stockItemsTbody) return;
    stockItemsTbody.innerHTML = '';
    if (!records || records.length === 0) {
        stockItemsTbody.innerHTML = '<tr><td colspan="8" style="padding:24px;text-align:center;color:var(--color-text-muted);">No stock items found.</td></tr>';
        return;
    }

    const fragment = document.createDocumentFragment();

    for (const record of records) {
        const dropId = `si-drop-${record.id || record.item.replace(/\s+/g, '-')}`;
        const alertBadge = buildIncompleteAlertBadge(record);
        const negBadge = buildNegativeQtyBadge(record);
        const isNegQty = Number(record.quantity) < 0;
        const unitText = (record.unit || '').trim() || '—';
        const hsnText = (record.hsn_code !== null && record.hsn_code !== undefined && Number(record.hsn_code) > 0) ? record.hsn_code : '—';
        const rateNum = Number(record.rate || 0);
        const gstNum = Number(record.gst_rate || 0);
        const cpNum = (record.cp !== null && record.cp !== undefined) ? Number(record.cp) : computeStockCp(rateNum, gstNum);
        const spNum = (record.sp !== null && record.sp !== undefined) ? Number(record.sp) : computeDefaultSp(cpNum);
        const row = document.createElement('tr');
        row.className = 'godown-row';
        row.innerHTML = `
            <td><div class="item-name-cell" style="display:flex; flex-direction:row; align-items:center; gap:10px;"><span class="expand-toggle">+</span><span style="font-weight:600;">${escapeHtmlAttr(record.item || '')}</span>${negBadge}${alertBadge}</div></td>
            <td>${escapeHtmlAttr(unitText)}</td>
            <td style="text-align:right;">₹${rateNum.toLocaleString('en-IN')}</td>
            <td style="text-align:right;">₹${cpNum.toLocaleString('en-IN')}</td>
            <td style="text-align:right;">₹${spNum.toLocaleString('en-IN')}</td>
            <td style="text-align:right;" class="${isNegQty ? 'negative-qty-val' : ''}">${record.quantity ?? 0}</td>
            <td>${escapeHtmlAttr(hsnText)}</td>
            <td class="row-action-cell">
                <button class="row-action-btn" title="Actions" onclick="openRowDropdown('${dropId}', event)"><i class="ti ti-dots-vertical"></i></button>
                <div class="row-dropdown" id="${dropId}">
                    <div class="row-dropdown-item" id="edit-si-${dropId}"><i class="ti ti-edit"></i> Edit</div>
                    <div class="row-dropdown-item danger" id="del-si-${dropId}"><i class="ti ti-trash"></i> Delete</div>
                </div>
            </td>
        `;

        const detailRow = await createStockItemDetailsRow(record.godowns, record.unit);
        detailRow.querySelector('td').colSpan = 8;

        // Attach edit/delete listeners after inserting into DOM to capture record
        row.querySelector(`#edit-si-${dropId}`).addEventListener('click', (e) => {
            e.stopPropagation();
            openStockEditModal(record);
        });
        row.querySelector(`#del-si-${dropId}`).addEventListener('click', (e) => {
            e.stopPropagation();
            deleteStockItem(record.item);
        });

        row.addEventListener('click', (e) => {
            if (e.target.closest('.row-action-cell')) return;
            const toggle = row.querySelector('.expand-toggle');
            const isHidden = detailRow.classList.contains('hidden');
            detailRow.classList.toggle('hidden', !isHidden);
            toggle.textContent = isHidden ? '−' : '+';
        });

        fragment.appendChild(row);
        fragment.appendChild(detailRow);
    }

    stockItemsTbody.appendChild(fragment);
}

async function fetchStockItems(pageOverride = null) {
    if (pageOverride !== null) stockPage = pageOverride;
    if (stockItemsTbody && window.VyomSkeleton) {
        stockItemsTbody.innerHTML = window.VyomSkeleton.tableHtml(7, 5);
    }
    try {
        const headers = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        const params = new URLSearchParams({ page: String(stockPage), limit: String(stockLimit) });
        const response = await fetch(`${window.API_BASE}/stock?${params.toString()}`, { credentials: 'include', headers: headers });
        if (!response.ok) {
            throw new Error(`Server returned ${response.status}`);
        }
        const data = await response.json();
        let pageItems = [];
        if (Array.isArray(data)) {
            pageItems = data;
            stockTotal = data.length;
            stockTotalPages = 1;
            stockMetrics = null;
            availableStockItems = data;
        } else {
            pageItems = Array.isArray(data.items) ? data.items : [];
            stockTotal = Number(data.total ?? pageItems.length);
            stockPage = Number(data.page ?? stockPage);
            stockLimit = Number(data.limit ?? stockLimit);
            stockTotalPages = Number(data.total_pages ?? 1);
            stockMetrics = data.metrics || null;
            if (stockTotal <= pageItems.length) {
                availableStockItems = pageItems;
            } else {
                const fullRes = await fetch(`${window.API_BASE}/stock`, { credentials: 'include', headers: headers }).catch(() => null);
                availableStockItems = (fullRes && fullRes.ok) ? await fullRes.json() : pageItems;
            }
        }
        await renderStockItems(pageItems);
        updateDashboardMetrics(pageItems, availableGodowns);

        const pagConfig = {
            page: stockPage,
            limit: stockLimit,
            total: stockTotal,
            totalPages: stockTotalPages,
            itemLabel: 'stock items',
            onPageChange: (p) => fetchStockItems(p),
            onLimitChange: (l) => { stockLimit = l; fetchStockItems(1); },
        };
        if (window.VyomPagination) {
            window.VyomPagination.render('stock-items-pagination', pagConfig);
            window.VyomPagination.render('dash-stock-pagination', pagConfig);
        }
    } catch (err) {
        console.error('[Inventory] Failed to load stock items', err);
        availableStockItems = [];
        stockTotal = 0;
        stockTotalPages = 1;
        stockMetrics = null;
        await renderStockItems([]);
        updateDashboardMetrics([], availableGodowns);
        if (window.VyomPagination) {
            window.VyomPagination.render('stock-items-pagination', { total: 0 });
            window.VyomPagination.render('dash-stock-pagination', { total: 0 });
        }
    }
}

function updateDashboardMetrics(stockItems, godowns) {
    const totalValEl = document.getElementById('dash-stock-val');
    const totalSkusEl = document.getElementById('dash-skus-count');
    const lowStockEl = document.getElementById('dash-low-stock');
    const outStockEl = document.getElementById('dash-out-stock');
    const dashTbody = document.getElementById('dash-stock-tbody');

    const items = stockItems || [];
    let totalVal = 0;
    let totalSkus = items.length;
    let lowCount = 0;
    let outCount = 0;

    if (stockMetrics) {
        totalVal = Number(stockMetrics.total_value || 0);
        totalSkus = Number(stockMetrics.total_skus || 0);
        lowCount = Number(stockMetrics.low_stock || 0);
        outCount = Number(stockMetrics.out_of_stock || 0);
    } else {
        items.forEach(it => {
            const qty = Number(it.quantity) || 0;
            const rate = Number(it.rate) || 0;
            totalVal += (qty * rate);
            if (qty <= 0) outCount++;
            else if (qty <= 5) lowCount++;
        });
    }

    if (totalValEl) totalValEl.textContent = '₹' + Math.round(totalVal).toLocaleString('en-IN');
    if (totalSkusEl) totalSkusEl.textContent = totalSkus.toString();
    if (lowStockEl) lowStockEl.textContent = lowCount.toString();
    if (outStockEl) outStockEl.textContent = outCount.toString();

    // Render Dashboard Stock Items Preview
    if (dashTbody) {
        if (items.length === 0) {
            dashTbody.innerHTML = '<tr><td colspan="6"><div class="vyom-empty-state" style="padding:28px 16px;text-align:center;"><i class="ti ti-box" style="font-size:28px;color:var(--color-text-muted);display:block;margin-bottom:6px;"></i><h4 style="margin:0 0 4px;font-size:13.5px;color:var(--color-text-primary);">No Stock Items in Inventory</h4><p style="margin:0;font-size:12px;color:var(--color-text-muted);">Add your first stock item in the Stock Items tab or record a purchase voucher.</p></div></td></tr>';
        } else {
            dashTbody.innerHTML = items.slice(0, 10).map(it => {
                const qty = Number(it.quantity) || 0;
                const rate = Number(it.rate) || 0;
                const val = qty * rate;
                let godownNames = 'Unassigned';
                if (Array.isArray(it.godowns) && it.godowns.length > 0) {
                    godownNames = it.godowns.map(g => g.godown_name || g.name || 'Warehouse').join(', ');
                } else if (it.godowns && typeof it.godowns === 'object' && Object.keys(it.godowns).length > 0) {
                    godownNames = Object.keys(it.godowns).join(', ');
                }
                const alertBadge = buildIncompleteAlertBadge(it);
                const statusBadge = qty <= 0
                    ? '<span class="badge badge-red">Out of Stock</span>'
                    : (qty <= 5 ? '<span class="badge badge-amber">Low Stock</span>' : '<span class="badge badge-green">In Stock</span>');
                const levelPct = Math.min(100, Math.max(8, Math.round((qty / 50) * 100)));
                const barColor = qty <= 0 ? 'var(--red)' : (qty <= 5 ? 'var(--amber)' : 'var(--green)');

                return `
                    <tr>
                        <td style="font-weight:600;"><div style="display:flex;align-items:center;gap:8px;"><span>${escapeHtmlAttr(it.item || '')}</span>${alertBadge}</div></td>
                        <td style="font-size:12px;color:var(--color-text-muted);">${escapeHtmlAttr(godownNames)}</td>
                        <td style="text-align:right;font-weight:600;">${qty} ${it.unit || ''}</td>
                        <td>
                            <div style="width:80px;height:5px;background:rgba(255,255,255,0.08);border-radius:3px;overflow:hidden;">
                                <div style="width:${levelPct}%;height:100%;background:${barColor};border-radius:3px;"></div>
                            </div>
                        </td>
                        <td style="text-align:right;">₹${Math.round(val).toLocaleString('en-IN')}</td>
                        <td>${statusBadge}</td>
                    </tr>
                `;
            }).join('');
        }
    }
}

function renderDashboardGodowns(godowns) {
    const listEl = document.getElementById('dash-godowns-list');
    if (!listEl) return;
    const gds = godowns || [];
    if (gds.length === 0) {
        listEl.innerHTML = '<div class="vyom-empty-state" style="padding:24px 16px;text-align:center;"><i class="ti ti-building-warehouse" style="font-size:26px;color:var(--color-text-muted);display:block;margin-bottom:6px;"></i><h4 style="margin:0 0 4px;font-size:13px;color:var(--color-text-primary);">No Godowns Created</h4><p style="margin:0;font-size:12px;color:var(--color-text-muted);">Create warehouse storage facilities in the Godowns tab to monitor location-based stock.</p></div>';
        return;
    }
    listEl.innerHTML = gds.map(g => {
        const itemCount = getItemCount(g.items);
        return `
            <div class="row-item" style="display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border-bottom:1px solid rgba(255,255,255,0.04);">
                <div style="display:flex;align-items:center;gap:10px;">
                    <div style="width:32px;height:32px;border-radius:8px;background:rgba(37,99,235,0.12);color:var(--blue-light);display:flex;align-items:center;justify-content:center;font-size:16px;">
                        <i class="ti ti-building-warehouse"></i>
                    </div>
                    <div>
                        <div style="font-weight:600;font-size:13px;">${g.godown_name || ''}</div>
                        <div style="font-size:11.5px;color:var(--color-text-muted);">${g.location || 'Primary Location'}</div>
                    </div>
                </div>
                <div style="font-size:12.5px;font-weight:600;color:var(--color-text-primary);">${itemCount} SKU${itemCount === 1 ? '' : 's'}</div>
            </div>
        `;
    }).join('');
}

async function fetchRecentMovements() {
    const listEl = document.getElementById('dash-movements-list');
    if (!listEl) return;
    try {
        const headers = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        const res = await fetch(window.API_BASE + '/vouchers', { credentials: 'include', headers });
        if (!res.ok) throw new Error('Failed to load vouchers');
        const vouchers = await res.json();
        const movements = (Array.isArray(vouchers) ? vouchers : []).filter(v => {
            const t = (v.voucher_type || '').toLowerCase();
            return t.includes('purchase') || t.includes('sale') || t.includes('material') || t.includes('journal');
        }).slice(0, 5);

        if (movements.length === 0) {
            listEl.innerHTML = '<div class="vyom-empty-state" style="padding:24px 16px;text-align:center;"><i class="ti ti-arrows-transfer-down" style="font-size:26px;color:var(--color-text-muted);display:block;margin-bottom:6px;"></i><h4 style="margin:0 0 4px;font-size:13px;color:var(--color-text-primary);">No Recent Stock Movements</h4><p style="margin:0;font-size:12px;color:var(--color-text-muted);">Real-time inventory transactions are recorded when purchase or sales vouchers are approved.</p></div>';
            return;
        }

        listEl.innerHTML = movements.map(v => {
            const isPurchase = (v.voucher_type || '').toLowerCase().includes('purchase');
            const icon = isPurchase ? 'ti ti-arrow-down-left' : 'ti ti-arrow-up-right';
            const color = isPurchase ? 'var(--green)' : 'var(--blue-light)';
            const bg = isPurchase ? 'rgba(16,185,129,0.12)' : 'rgba(37,99,235,0.12)';
            const party = v.party_name || v.supplier || v.customer || 'Party';
            const date = v.date || v.voucher_date || '';
            const amount = Number(v.total_amount || v.amount || 0);

            return `
                <div class="row-item" style="display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border-bottom:1px solid rgba(255,255,255,0.04);">
                    <div style="display:flex;align-items:center;gap:10px;">
                        <div style="width:32px;height:32px;border-radius:8px;background:${bg};color:${color};display:flex;align-items:center;justify-content:center;font-size:16px;">
                            <i class="${icon}"></i>
                        </div>
                        <div>
                            <div style="font-weight:600;font-size:13px;">${v.voucher_number || v.voucher_type}</div>
                            <div style="font-size:11.5px;color:var(--color-text-muted);">${party} &middot; ${date}</div>
                        </div>
                    </div>
                    <div style="font-size:12.5px;font-weight:600;color:var(--color-text-primary);">₹${Math.round(amount).toLocaleString('en-IN')}</div>
                </div>
            `;
        }).join('');
    } catch (e) {
        listEl.innerHTML = '<div class="vyom-empty-state" style="padding:24px 16px;text-align:center;"><i class="ti ti-arrows-transfer-down" style="font-size:26px;color:var(--color-text-muted);display:block;margin-bottom:6px;"></i><h4 style="margin:0 0 4px;font-size:13px;color:var(--color-text-primary);">No Movements Recorded</h4><p style="margin:0;font-size:12px;color:var(--color-text-muted);">Stock transactions will appear here when inventory vouchers are posted.</p></div>';
    }
}

async function getUnitConversion(unitSymbol) {
    if (!unitSymbol) return null;
    const unitDef = availableUnits.find((unit) => (unit.symbol || '').toLowerCase() === unitSymbol.toLowerCase());
    if (!unitDef || unitDef.type !== 'compound') return null;

    try {
        const unitAuthHeaders = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        const response = await fetch(`${window.API_BASE}/units/${encodeURIComponent(unitSymbol)}`, { credentials: 'include', headers: unitAuthHeaders });
        if (!response.ok) {
            throw new Error(`Server returned ${response.status}`);
        }
        const conversion = await response.json();
        const entries = Object.entries(conversion || {});
        if (!entries.length) return null;

        const [[baseUnit, factor]] = entries;
        const numericFactor = Number(factor);
        if (Number.isNaN(numericFactor) || numericFactor <= 0) return null;

        return { baseUnit, factor: numericFactor };
    } catch (err) {
        console.error('[Inventory] Failed to resolve unit conversion', err);
        return null;
    }
}

async function createDetailsRow(items) {
    const detailRow = document.createElement('tr');
    detailRow.className = 'godown-details-row hidden';
    const detailCell = document.createElement('td');
    detailCell.colSpan = 3;
    const panel = document.createElement('div');
    panel.className = 'godown-detail-panel';
    const normalizedItems = normalizeGodownItems(items);

    if (normalizedItems.length === 0) {
        panel.innerHTML = '<div class="detail-empty">No item details available.</div>';
    } else {
        const list = document.createElement('div');
        list.className = 'detail-list';
        const entries = await Promise.all(normalizedItems.map(async ({ itemName, quantity, unit }) => {
            const entry = document.createElement('div');
            entry.className = 'detail-entry';
            const conversion = unit ? await getUnitConversion(unit) : null;
            const qtyValue = Number(quantity);
            const displayText = conversion && !Number.isNaN(qtyValue)
                ? `${quantity} ${unit} → ${qtyValue * conversion.factor} ${conversion.baseUnit}`
                : `${quantity}${unit ? ` ${unit}` : ''}`;
            entry.innerHTML = `<span class="detail-name">${itemName}</span><span class="detail-qty">${displayText}</span>`;
            return entry;
        }));
        entries.forEach((entry) => list.appendChild(entry));
        panel.appendChild(list);
    }

    detailCell.appendChild(panel);
    detailRow.appendChild(detailCell);
    return detailRow;
}

async function renderGodowns(records) {
    if (!records || records.length === 0) {
        godownsTbody.innerHTML = '';
        const tr = document.createElement('tr');
        tr.innerHTML = '<td colspan="3" style="padding:24px;text-align:center;color:var(--color-text-muted);">No godowns found.</td>';
        godownsTbody.appendChild(tr);
        return;
    }

    // Build rows in a document fragment and append once all details are prepared
    const fragment = document.createDocumentFragment();

    for (const record of records) {
        const row = document.createElement('tr');
        row.className = 'godown-row';
        const itemCount = getItemCount(record.items);
        const dropId = `gd-drop-${record.godown_name.replace(/\s+/g, '-')}`;
        row.innerHTML = `
            <td><span class="expand-toggle">+</span> ${record.godown_name}</td>
            <td>${record.location || ''}</td>
            <td>${itemCount}</td>
            <td class="row-action-cell">
                <button class="row-action-btn" title="Actions" onclick="openRowDropdown('${dropId}', event)"><i class="ti ti-dots-vertical"></i></button>
                <div class="row-dropdown" id="${dropId}">
                    <div class="row-dropdown-item" onclick="event.stopPropagation(); openGodownEditModal('${record.godown_name}')"><i class="ti ti-edit"></i> Edit</div>
                    <div class="row-dropdown-item danger" onclick="event.stopPropagation(); deleteGodown('${record.godown_name}')"><i class="ti ti-trash"></i> Delete</div>
                </div>
            </td>
        `;

        const detailRow = await createDetailsRow(record.items);
        detailRow.querySelector('td').colSpan = 4;

        row.addEventListener('click', (e) => {
            if (e.target.closest('.row-action-cell')) return;
            const toggle = row.querySelector('.expand-toggle');
            const isHidden = detailRow.classList.contains('hidden');
            detailRow.classList.toggle('hidden', !isHidden);
            toggle.textContent = isHidden ? '−' : '+';
        });

        fragment.appendChild(row);
        fragment.appendChild(detailRow);
    }

    // replace spinner (or previous content) with the built fragment atomically
    godownsTbody.innerHTML = '';
    godownsTbody.appendChild(fragment);
}

async function fetchGodowns(pageOverride = null) {
    if (pageOverride !== null) godownsPage = pageOverride;
    if (!godownsTbody) return;
    if (window.VyomSkeleton) {
        godownsTbody.innerHTML = window.VyomSkeleton.tableHtml(4, 5);
    } else {
        godownsTbody.innerHTML = '<tr class="loading-row"><td colspan="4" style="padding:24px;text-align:center;color:var(--color-text-muted);">Loading godowns...</td></tr>';
    }
    try {
        const headers = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        const params = new URLSearchParams({ page: String(godownsPage), limit: String(godownsLimit) });
        const response = await fetch(`${window.API_BASE}/godown?${params.toString()}`, { credentials: 'include', headers: headers });
        if (!response.ok) {
            throw new Error(`Server returned ${response.status}`);
        }
        const data = await response.json();
        let pageItems = [];
        if (Array.isArray(data)) {
            pageItems = data;
            godownsTotal = data.length;
            godownsTotalPages = 1;
            availableGodowns = data;
        } else {
            pageItems = Array.isArray(data.items) ? data.items : [];
            godownsTotal = Number(data.total ?? pageItems.length);
            godownsPage = Number(data.page ?? godownsPage);
            godownsLimit = Number(data.limit ?? godownsLimit);
            godownsTotalPages = Number(data.total_pages ?? 1);
            if (godownsTotal <= pageItems.length) {
                availableGodowns = pageItems;
            } else {
                const fullRes = await fetch(`${window.API_BASE}/godown`, { credentials: 'include', headers: headers }).catch(() => null);
                availableGodowns = (fullRes && fullRes.ok) ? await fullRes.json() : pageItems;
            }
        }
        await renderGodowns(pageItems);
        renderDashboardGodowns(availableGodowns);
        if (window.VyomPagination) {
            window.VyomPagination.render('godowns-pagination', {
                page: godownsPage,
                limit: godownsLimit,
                total: godownsTotal,
                totalPages: godownsTotalPages,
                itemLabel: 'godowns',
                onPageChange: (p) => fetchGodowns(p),
                onLimitChange: (l) => { godownsLimit = l; fetchGodowns(1); },
            });
        }
    } catch (err) {
        console.error('[Inventory] Failed to load godowns', err);
        availableGodowns = [];
        godownsTotal = 0;
        godownsTotalPages = 1;
        godownsTbody.innerHTML = '<tr><td colspan="4" style="padding:24px;text-align:center;color:var(--color-text-muted);">Unable to load godowns.</td></tr>';
        renderDashboardGodowns([]);
        if (window.VyomPagination) window.VyomPagination.render('godowns-pagination', { total: 0 });
    }
}

godownForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = document.getElementById('godown-name').value.trim();
    const location = document.getElementById('godown-location').value.trim();
    const items = [];
    const rows = Array.from(godownItems.querySelectorAll('.item-row'));

    for (const row of rows) {
        const itemName = row.querySelector('.item-name').value.trim();
        const qtyValue = row.querySelector('.item-qty').value;
        const unit = row.querySelector('.item-unit').value.trim();
        const qty = Number(qtyValue);
        if (!itemName) continue;
        if (Number.isNaN(qty)) continue;
        if (!unit) {
            showToast('Please select a unit for each item.', 'warning');
            return;
        }
        items.push({ itemName, quantity: qty, unit });
    }

    if (!name || !location) {
        showToast('Please provide godown name and location.', 'warning');
        return;
    }

    // If no items were provided, send `items: null` so backend will create an empty godown
    const payloadItems = items.length > 0 ? items : null;

    try {
        const isEditing = !!godownForm._editingName;
        const url = isEditing
            ? `${window.API_BASE}/godown/${encodeURIComponent(godownForm._editingName)}`
            : `${window.API_BASE}/godown`;
        const method = isEditing ? 'PUT' : 'POST';

        const gdSaveHeaders = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        const response = await fetch(url, {
            method,
            credentials: 'include',
            headers: Object.assign({ 'Content-Type': 'application/json' }, gdSaveHeaders),
            body: JSON.stringify({ godown_name: name, location, items: payloadItems })
        });

        if (!response.ok) {
            const error = await response.json().catch(() => null);
            throw new Error(error?.detail || `Server returned ${response.status}`);
        }

        notify(isEditing ? 'Godown updated successfully' : 'Godown created successfully', 'success');
        godownForm._editingName = null;
        resetGodownForm();
        await Promise.all([fetchGodowns(), fetchStockItems()]);
    } catch (err) {
        console.error(err);
        notify('Unable to save godown. ' + (err.message || 'Please try again.'), 'error');
    }
});

unitTypeButtons.forEach((button) => {
    button.addEventListener('click', () => setUnitType(button.dataset.unitType));
});

if (addStockGodownButton) {
    addStockGodownButton.addEventListener('click', () => {
        stockGodownRows.appendChild(createStockGodownRow());
        validateStockQuantities();
    });
}

[stockItemQuantity, stockItemRate, stockGstRate, stockHsnCode].forEach((element) => {
    if (element) {
        element.addEventListener('input', validateStockQuantities);
    }
});

stockGodownRows.addEventListener('input', (event) => {
    if (event.target.classList.contains('stock-godown-qty')) {
        validateStockQuantities();
    }
});

stockForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const itemName = stockItemName.value.trim();
    const quantity = Number(stockItemQuantity.value);
    const unit = stockItemUnit.value.trim();
    const rate = Number(stockItemRate.value);
    const gstRate = Number(stockGstRate.value);
    const hsnCode = Number(stockHsnCode.value);
    const cp = computeStockCp(rate, gstRate);
    const sp = (stockItemSp && stockItemSp.value.trim() !== '') ? Number(stockItemSp.value) : computeDefaultSp(cp);
    const godowns = {};
    const rows = Array.from(stockGodownRows.querySelectorAll('.stock-godown-row'));

    for (const row of rows) {
        const godownName = row.querySelector('.stock-godown-name').value.trim();
        const godownQty = Number(row.querySelector('.stock-godown-qty').value);
        if (!godownName) continue;
        if (Number.isNaN(godownQty) || godownQty < 0) {
            showToast('Please enter valid quantities for each godown.', 'warning');
            return;
        }
        godowns[godownName] = godownQty;
    }

    const totalGodownQty = Object.values(godowns).reduce((sum, value) => sum + Number(value), 0);
    if (!itemName || Number.isNaN(quantity) || quantity <= 0 || !unit || Number.isNaN(rate) || rate < 0 || Number.isNaN(gstRate) || Number.isNaN(hsnCode) || Object.keys(godowns).length === 0 || Math.abs(totalGodownQty - quantity) > 0.000001) {
        showToast('Please provide a valid item, unit, rate, GST rate, HSN code, and matching godown quantities.', 'warning');
        return;
    }

    try {
        const isEditing = !!stockForm._editingName;
        const url = isEditing
            ? `${window.API_BASE}/stock/${encodeURIComponent(stockForm._editingName)}`
            : `${window.API_BASE}/stock`;
        const method = isEditing ? 'PUT' : 'POST';

        const stSaveHeaders = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        const response = await fetch(url, {
            method,
            credentials: 'include',
            headers: Object.assign({ 'Content-Type': 'application/json' }, stSaveHeaders),
            body: JSON.stringify({ item: itemName, quantity, unit, rate, godowns, gst_rate: gstRate, hsn_code: hsnCode, cp, sp })
        });

        if (!response.ok) {
            const error = await response.json().catch(() => null);
            throw new Error(error?.detail || `Server returned ${response.status}`);
        }

        notify(isEditing ? 'Stock item updated successfully' : 'Stock item created successfully', 'success');
        stockForm._editingName = null;
        resetStockForm();
        await Promise.all([fetchStockItems(), fetchGodowns()]);
    } catch (err) {
        console.error(err);
        notify('Unable to save stock item. ' + (err.message || 'Please try again.'), 'error');
    }
});

stockReset.addEventListener('click', resetStockForm);

unitForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const symbol = unitSymbolInput.value.trim();
    const name = unitNameInput.value.trim();
    const decimals = Number(unitDecimalsInput.value);
    const payload = {
        symbol,
        name,
        conversion: {},
        decimals: Number.isNaN(decimals) ? 0 : decimals,
        type: selectedUnitType,
        used: 0
    };

    if (!symbol || !name) {
        showToast('Please provide a unit symbol and name.', 'warning');
        return;
    }

    if (selectedUnitType === 'compound') {
        const baseUnit = unitConversionBase.value.trim();
        const conversionQty = Number(unitConversionQty.value);
        if (!baseUnit || Number.isNaN(conversionQty) || conversionQty <= 0) {
            showToast('Please select a base unit and enter a valid conversion quantity for compound units.', 'warning');
            return;
        }
        payload.conversion = { [baseUnit]: conversionQty };
    }

    try {
        const unitSaveHeaders = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        const response = await fetch(window.API_BASE + '/units', {
            method: 'POST',
            credentials: 'include',
            headers: Object.assign({ 'Content-Type': 'application/json' }, unitSaveHeaders),
            body: JSON.stringify(payload)
        });

        if (!response.ok) {
            const error = await response.json().catch(() => null);
            throw new Error(error?.detail || `Server returned ${response.status}`);
        }

        notify('Unit created successfully', 'success');
        resetUnitForm();
        fetchUnits();
    } catch (err) {
        console.error(err);
        notify('Unable to create unit. ' + (err.message || 'Please try again.'), 'error');
    }
});

unitReset.addEventListener('click', resetUnitForm);

Promise.all([fetchUnits(), fetchGodownsList()]).then(() => {
    resetGodownForm();
    resetUnitForm();
    resetStockForm();
    fetchStockItems();
    fetchGodowns();
    fetchRecentMovements();
    
    // Restore tab from localStorage or default to dashboard
    const savedTab = localStorage.getItem('activeInventoryTab') || 'dashboard';
    activateTab(savedTab);
});

// ambient particle background
const canvas = document.getElementById('bg-canvas');
const ctx = canvas.getContext('2d');
function resize(){ canvas.width = innerWidth; canvas.height = innerHeight; }
resize();
addEventListener('resize', resize);
const dots = Array.from({length:50}, () => ({
    x: Math.random()*innerWidth, y: Math.random()*innerHeight,
    r: Math.random()*1.4+0.3, vx:(Math.random()-0.5)*0.15, vy:(Math.random()-0.5)*0.15
}));
function frame(){
    ctx.clearRect(0,0,canvas.width,canvas.height);
    dots.forEach(d=>{
        d.x+=d.vx; d.y+=d.vy;
        if(d.x<0||d.x>canvas.width) d.vx*=-1;
        if(d.y<0||d.y>canvas.height) d.vy*=-1;
        ctx.beginPath(); ctx.arc(d.x,d.y,d.r,0,Math.PI*2);
        ctx.fillStyle='rgba(148,163,184,0.35)'; ctx.fill();
    });
    requestAnimationFrame(frame);
}
frame();
