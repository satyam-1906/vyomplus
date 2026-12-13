// window.API_BASE resolved via window.API_BASE

// Live vouchers cache – populated from the API
let vouchers = [];
let extractedRecords = [];
let editingVoucherId = null;
let ocrTriggered = false;
let currentFilteredVouchers = [];
const selectedVoucherIds = new Set();
let vouchersPage = 1;
let vouchersLimit = 20;
let vouchersTotal = 0;
let vouchersTotalPages = 1;
let vouchersMetrics = null;

const statusColor = { verified: '#10B981', pending: '#F59E0B', cleared: '#2563EB' };
const tbody = document.getElementById('voucher-tbody');

// Metric card element references (matched by order in the HTML grid)
const metricCards = document.querySelectorAll('.glass-card');

/* ------------------------------------------------------------------ */
/*  Helpers                                                             */
/* ------------------------------------------------------------------ */
function getCookie(name) {
    const value = `; ${document.cookie}`;
    const parts = value.split(`; ${name}=`);
    if (parts.length === 2) return parts.pop().split(';').shift();
    return null;
}

function getUniqueId() {
    return getCookie('unique_id') || localStorage.getItem('unique_id') || '';
}

function formatCurrency(num) {
    return '\u20B9' + Number(num).toLocaleString('en-IN');
}

function normaliseType(raw) {
    raw = (raw || '').trim().toLowerCase();
    const map = { sales: 'Sales', purchase: 'Purchase', journal: 'Journal', payment: 'Payment', receipt: 'Receipt' };
    return map[raw] || 'Sales';
}

function normaliseStatus(raw) {
    raw = (raw || '').trim().toLowerCase();
    const map = { pending: 'pending', verified: 'verified', cleared: 'cleared' };
    return map[raw] || 'pending';
}

function toInputDate(raw) {
    if (!raw || raw === 'NA') return new Date().toISOString().slice(0, 10);
    const d = new Date(raw);
    if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);
    return new Date().toISOString().slice(0, 10);
}

/** Pretty-print a stored date string for display in the table */
function displayDate(raw) {
    if (!raw) return '\u2014';
    const d = new Date(raw);
    if (!isNaN(d.getTime())) return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    return raw; // already formatted
}

/* ------------------------------------------------------------------ */
/*  Metrics                                                             */
/* ------------------------------------------------------------------ */
function updateMetrics() {
    const total    = vouchersMetrics ? vouchersMetrics.total : vouchers.length;
    const purchase = vouchersMetrics ? vouchersMetrics.purchase_count : vouchers.filter(v => (v.voucher_type || '').toLowerCase() === 'purchase').length;
    const sales    = vouchersMetrics ? vouchersMetrics.sales_count : vouchers.filter(v => (v.voucher_type || '').toLowerCase() === 'sales').length;
    const pending  = vouchersMetrics ? vouchersMetrics.pending_count : vouchers.filter(v => (v.status || '').toLowerCase() === 'pending').length;

    // The four stat cards are the first 4 .glass-card elements in the page
    const cards = document.querySelectorAll('.console-content > div:first-child .glass-card');
    if (cards.length >= 4) {
        cards[0].querySelector('div:nth-child(2)').textContent = total.toLocaleString('en-IN');
        cards[1].querySelector('div:nth-child(2)').textContent = purchase.toLocaleString('en-IN');
        cards[2].querySelector('div:nth-child(2)').textContent = sales.toLocaleString('en-IN');
        cards[3].querySelector('div:nth-child(2)').textContent = pending.toLocaleString('en-IN');
        // update pending card colour
        cards[3].querySelector('div:nth-child(2)').style.color = pending > 0 ? '#F59E0B' : '#f8fafc';
    }
}

/* ------------------------------------------------------------------ */
/*  View switcher & HTML escape helper                                */
/* ------------------------------------------------------------------ */
function escHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

let currentViewMode = localStorage.getItem('voucher_view_mode') || 'ledger';

function setViewMode(mode) {
    currentViewMode = mode;
    try {
        localStorage.setItem('voucher_view_mode', mode);
    } catch (_) {}

    const ledgerBtn = document.getElementById('view-ledger-btn');
    const galleryBtn = document.getElementById('view-gallery-btn');
    const ledgerContainer = document.getElementById('ledger-view-container');
    const galleryContainer = document.getElementById('gallery-view-container');

    if (mode === 'gallery') {
        if (ledgerBtn) ledgerBtn.classList.remove('active');
        if (galleryBtn) galleryBtn.classList.add('active');
        if (ledgerContainer) ledgerContainer.style.display = 'none';
        if (galleryContainer) galleryContainer.style.display = 'block';
    } else {
        if (ledgerBtn) ledgerBtn.classList.add('active');
        if (galleryBtn) galleryBtn.classList.remove('active');
        if (ledgerContainer) ledgerContainer.style.display = 'block';
        if (galleryContainer) galleryContainer.style.display = 'none';
    }
    renderVouchers();
}

/* ------------------------------------------------------------------ */
/*  Render dispatcher                                                 */
/* ------------------------------------------------------------------ */
function getFilteredVouchers() {
    const query      = (document.getElementById('search-input')?.value ?? '').toLowerCase().trim();
    const typeFilter = document.getElementById('filter-type')?.value ?? 'All Types';

    return vouchers.filter(function(v) {
        const matchesType  = typeFilter === 'All Types' || (v.voucher_type && v.voucher_type.toLowerCase() === typeFilter.toLowerCase());
        const searchTarget = ((v.voucher_no || '') + (v.party || '') + (v.amount || '') + (v.gst_amount || '')).toLowerCase();
        return matchesType && searchTarget.includes(query);
    });
}

function syncSelectionUI() {
    const validIds = new Set(vouchers.map(v => String(v.id || v.voucher_no)));
    Array.from(selectedVoucherIds).forEach(id => {
        if (!validIds.has(id)) selectedVoucherIds.delete(id);
    });

    const count = selectedVoucherIds.size;
    const defaultControls = document.getElementById('ledger-header-default-controls');
    const bulkControls = document.getElementById('ledger-header-bulk-controls');
    const countPill = document.getElementById('bulk-selected-count');

    if (defaultControls && bulkControls) {
        if (count > 0) {
            defaultControls.style.display = 'none';
            bulkControls.style.display = 'flex';
        } else {
            defaultControls.style.display = 'flex';
            bulkControls.style.display = 'none';
            document.getElementById('bulk-status-dropdown')?.classList.remove('show');
        }
    }
    if (countPill) countPill.textContent = `${count} selected`;

    const visibleIds = currentFilteredVouchers.map(v => String(v.id || v.voucher_no));
    const visibleSelectedCount = visibleIds.filter(id => selectedVoucherIds.has(id)).length;
    const allVisibleSelected = visibleIds.length > 0 && visibleSelectedCount === visibleIds.length;
    const someVisibleSelected = visibleSelectedCount > 0 && visibleSelectedCount < visibleIds.length;

    ['select-all-vouchers', 'select-all-vouchers-gallery'].forEach(cbId => {
        const cb = document.getElementById(cbId);
        if (cb) {
            cb.checked = allVisibleSelected;
            cb.indeterminate = someVisibleSelected;
        }
    });
}

function toggleRecordSelection(recordId, isSelected) {
    const key = String(recordId);
    if (isSelected) selectedVoucherIds.add(key);
    else selectedVoucherIds.delete(key);

    document.querySelectorAll(`.row-select-cb[data-id="${CSS.escape(key)}"]`).forEach(cb => {
        cb.checked = isSelected;
        const row = cb.closest('.voucher-row');
        if (row) row.classList.toggle('selected', isSelected);
        const card = cb.closest('.gallery-card');
        if (card) card.classList.toggle('selected', isSelected);
    });
    syncSelectionUI();
}

function toggleSelectAllVisible(isSelected) {
    currentFilteredVouchers.forEach(v => {
        const key = String(v.id || v.voucher_no);
        if (isSelected) selectedVoucherIds.add(key);
        else selectedVoucherIds.delete(key);
    });
    renderVouchers();
}

function renderVouchers() {
    const filtered = vouchers;
    currentFilteredVouchers = filtered;

    if (currentViewMode === 'gallery') {
        renderGalleryView(filtered);
    } else {
        renderLedgerView(filtered);
    }
    syncSelectionUI();

    if (window.VyomPagination) {
        window.VyomPagination.render('vouchers-pagination', {
            page: vouchersPage,
            limit: vouchersLimit,
            total: vouchersTotal,
            totalPages: vouchersTotalPages,
            itemLabel: 'vouchers',
            onPageChange: (nextPage) => loadVouchers(nextPage),
            onLimitChange: (nextLimit) => {
                vouchersLimit = nextLimit;
                loadVouchers(1);
            },
        });
    }
}

/* ------------------------------------------------------------------ */
/*  Render Ledger (Table) View                                        */
/* ------------------------------------------------------------------ */
function renderLedgerView(filtered) {
    tbody.innerHTML = '';

    if (filtered.length === 0) {
        const tr = document.createElement('tr');
        tr.innerHTML = '<td colspan="9" style="padding:24px;text-align:center;color:var(--color-text-muted);">No vouchers found.</td>';
        tbody.appendChild(tr);
        return;
    }

    filtered.forEach(function(v) {
        const recordId = v.id || v.voucher_no;
        const isSelected = selectedVoucherIds.has(String(recordId));
        const tr = document.createElement('tr');
        tr.className = 'voucher-row' + (isSelected ? ' selected' : '');
        tr.style.cssText = 'border-bottom:1px solid var(--color-border);transition:background .2s;';
        tr.onmouseenter = function() { tr.style.background = 'rgba(118,159,205,0.07)'; };
        tr.onmouseleave = function() { tr.style.background = ''; };
        tr.innerHTML =
            '<td class="checkbox-cell" style="padding:14px 12px 14px 20px;width:44px;">' +
                '<input type="checkbox" class="voucher-checkbox row-select-cb" data-id="' + escHtml(recordId) + '" ' + (isSelected ? 'checked' : '') + ' aria-label="Select voucher ' + escHtml(v.voucher_no || '') + '">' +
            '</td>' +
            '<td style="padding:14px 20px;color:#2563EB;font-weight:600;font-family:monospace;">' +
                '<span class="expansion-chevron" id="chevron-' + recordId + '" style="margin-right:8px;"><i class="ti ti-chevron-right"></i></span>' +
                escHtml(v.voucher_no) +
            '</td>' +
            '<td style="padding:14px 20px;color:var(--color-text-secondary);">' + displayDate(v.date) + '</td>' +
            '<td style="padding:14px 20px;"><span style="background:rgba(37,99,235,.1);color:#2563EB;border-radius:6px;padding:3px 10px;font-size:12px;font-weight:600;">' + escHtml(v.voucher_type) + '</span></td>' +
            '<td style="padding:14px 20px;color:var(--color-text-primary);">' + escHtml(v.party) + '</td>' +
            '<td style="padding:14px 20px;text-align:right;font-weight:700;color:var(--color-text-primary);">' + formatCurrency(v.amount) + '</td>' +
            '<td style="padding:14px 20px;text-align:right;color:var(--color-text-secondary);">' + formatCurrency(v.gst_amount) + '</td>' +
            '<td style="padding:14px 20px;"><span style="color:' + (statusColor[(v.status || '').toLowerCase()] || '#94a3b8') + ';font-weight:600;font-size:12px;text-transform:capitalize;">' + escHtml(v.status) + '</span></td>' +
            '<td style="padding:14px 20px;text-align:right;position:relative;">' +
                '<button class="action-btn" style="background:none;border:none;color:var(--color-text-secondary);cursor:pointer;font-size:16px;padding:4px;" onclick="event.stopPropagation(); toggleDropdown(event, \'' + recordId + '\')"><i class="ti ti-dots-vertical"></i></button>' +
                '<div class="action-dropdown" id="dropdown-' + recordId + '">' +
                    '<div class="action-dropdown-item" onclick="event.stopPropagation(); triggerEditVoucher(\'' + recordId + '\')"><i class="ti ti-edit"></i> Edit</div>' +
                    '<div class="action-dropdown-item remove" onclick="event.stopPropagation(); triggerRemoveVoucher(\'' + recordId + '\')"><i class="ti ti-trash"></i> Remove</div>' +
                '</div>' +
            '</td>';

        const detailTr = document.createElement('tr');
        detailTr.id = 'details-' + recordId;
        detailTr.className = 'detail-row';
        detailTr.style.display = 'none';

        let itemsHtml = '';
        if (Array.isArray(v.items) && v.items.length > 0) {
            itemsHtml = v.items.map(item => {
                const itemName = item.item_name || item.name || item.itemName || 'Item';
                const qty = item.qty !== undefined ? item.qty : (item.quantity || 1);
                const rate = item.rate !== undefined ? item.rate : (item.price || 0);
                const godownCell = item.godown
                    ? `<td style="color:#2563EB;padding:8px 12px;text-align:left;">${escHtml(item.godown)}</td>`
                    : `<td style="color:var(--color-text-muted);padding:8px 12px;text-align:left;">—</td>`;
                return `
                    <tr>
                        <td style="color:var(--color-text-secondary);padding:8px 12px;text-align:left;">${escHtml(itemName)}</td>
                        ${godownCell}
                        <td style="color:var(--color-text-secondary);padding:8px 12px;text-align:right;">${qty}</td>
                        <td style="color:var(--color-text-secondary);padding:8px 12px;text-align:right;">${formatCurrency(rate)}</td>
                        <td style="color:var(--color-text-primary);padding:8px 12px;text-align:right;font-weight:600;">${formatCurrency(qty * rate)}</td>
                    </tr>
                `;
            }).join('');
        } else {
            itemsHtml = '<tr><td colspan="4" style="color:var(--color-text-muted);text-align:center;padding:16px;">No items found in this voucher.</td></tr>';
        }

        const discountAmount = parseFloat(v.discount) || 0;
        const discountText = discountAmount > 0 ? `Discount Applied: ${formatCurrency(discountAmount)}` : 'No discount applied';

        const fileUrl = v.file_key ? `${window.API_BASE}/get-file?file_key=${encodeURIComponent(v.file_key)}` : '#';
        const thumbHtml = v.thumbnail
            ? `<div style="flex-shrink:0; display:flex; flex-direction:column; align-items:center; gap:8px; width:150px; padding-left:12px; border-left:1px solid rgba(255,255,255,0.08);">
                <div style="font-weight:600; font-size:11px; color:var(--color-text-muted); text-transform:uppercase; letter-spacing:0.04em;">Document</div>
                <a href="${fileUrl}" target="_blank" title="Click to view full document" style="display:block; text-decoration:none;">
                    <img src="${v.thumbnail}" alt="Voucher thumbnail" style="width:130px; height:98px; object-fit:cover; border-radius:6px; border:1px solid rgba(255,255,255,0.15); box-shadow:0 4px 12px rgba(0,0,0,0.3); transition:transform 0.2s, border-color 0.2s; cursor:pointer;" onmouseenter="this.style.transform='scale(1.04)'; this.style.borderColor='#2563EB';" onmouseleave="this.style.transform='scale(1)'; this.style.borderColor='rgba(255,255,255,0.15)';">
                </a>
                <a href="${fileUrl}" target="_blank" style="font-size:11px; color:#2563EB; text-decoration:none; display:flex; align-items:center; gap:4px; font-weight:600;">
                    <i class="ti ti-external-link"></i> Full View
                </a>
               </div>`
            : (v.file_key ? `
               <div style="flex-shrink:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:6px; width:130px; padding:12px; border:1px dashed rgba(255,255,255,0.15); border-radius:6px;">
                <i class="ti ti-file-text" style="font-size:24px; color:var(--color-text-muted);"></i>
                <a href="${fileUrl}" target="_blank" style="font-size:11px; color:#2563EB; text-decoration:none; display:flex; align-items:center; gap:4px; font-weight:600;">
                    <i class="ti ti-download"></i> View File
                </a>
               </div>` : '');

        detailTr.innerHTML = `
            <td colspan="9" style="padding:0;">
                <div class="detail-wrapper">
                    <div class="detail-content" style="background: rgba(15, 23, 42, 0.45); border-left: 3px solid #2563EB; border-radius: 4px; padding: 16px 20px;">
                        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:20px;">
                            <div style="flex:1; min-width:0;">
                                <div style="font-weight: 700; color: var(--color-text-primary); margin-bottom: 8px; font-size: 13px;">Voucher Itemization</div>
                                <table class="detail-items-table" style="width:100%; border-collapse: collapse; font-size: 12px; color: var(--color-text-primary);">
                                    <thead>
                                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.08); text-align: left;">
                                            <th style="text-align:left;color:var(--color-text-muted);padding:6px 12px;font-size:11px;">Item Description</th>
                                            <th style="text-align:left;color:var(--color-text-muted);padding:6px 12px;font-size:11px;">Godown</th>
                                            <th style="text-align:right;color:var(--color-text-muted);padding:6px 12px;font-size:11px;width:80px;">Qty</th>
                                            <th style="text-align:right;color:var(--color-text-muted);padding:6px 12px;font-size:11px;width:120px;">Rate</th>
                                            <th style="text-align:right;color:var(--color-text-muted);padding:6px 12px;font-size:11px;width:120px;">Total</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        ${itemsHtml}
                                    </tbody>
                                </table>
                                <div class="detail-discount" style="display:flex; justify-content:space-between; align-items:center; margin-top:14px; padding-top:10px; border-top:1px solid rgba(255,255,255,0.08); font-size:12px;">
                                    <span style="color:var(--color-text-muted);">* Prices are exclusive of GST</span>
                                    <span style="font-weight:700; color:#10B981; font-size:13px;">${discountText}</span>
                                </div>
                            </div>
                            ${thumbHtml}
                        </div>
                    </div>
                </div>
            </td>
        `;

        const rowCb = tr.querySelector('.row-select-cb');
        if (rowCb) {
            rowCb.addEventListener('click', (e) => e.stopPropagation());
            rowCb.addEventListener('change', (e) => toggleRecordSelection(recordId, e.target.checked));
        }
        tr.querySelector('.checkbox-cell')?.addEventListener('click', (e) => {
            if (e.target === rowCb) return;
            e.stopPropagation();
            if (rowCb) {
                rowCb.checked = !rowCb.checked;
                toggleRecordSelection(recordId, rowCb.checked);
            }
        });

        tr.addEventListener('click', function(e) {
            if (e.target.closest('.action-btn') || e.target.closest('.action-dropdown') || e.target.closest('.checkbox-cell')) return;
            const isClosed = !detailTr.classList.contains('open');
            const chevron = document.getElementById('chevron-' + recordId);
            
            if (isClosed) {
                detailTr.style.display = 'table-row';
                detailTr.offsetHeight;
                detailTr.classList.add('open');
                if (chevron) chevron.style.transform = 'rotate(90deg)';
            } else {
                detailTr.classList.remove('open');
                if (chevron) chevron.style.transform = 'rotate(0deg)';
                setTimeout(() => {
                    if (!detailTr.classList.contains('open')) {
                        detailTr.style.display = 'none';
                    }
                }, 350);
            }
        });

        tbody.appendChild(tr);
        tbody.appendChild(detailTr);
    });
}

/* ------------------------------------------------------------------ */
/*  Render Gallery (Cards) View                                       */
/* ------------------------------------------------------------------ */
function renderGalleryView(filtered) {
    const grid = document.getElementById('voucher-gallery-grid');
    if (!grid) return;
    grid.innerHTML = '';

    if (filtered.length === 0) {
        grid.innerHTML = `
            <div style="grid-column: 1 / -1; padding: 48px 20px; text-align: center; color: var(--color-text-muted);">
                <i class="ti ti-file-search" style="font-size: 36px; display: block; margin-bottom: 10px; opacity: 0.6;"></i>
                <div style="font-size: 14px; font-weight: 600; color: var(--color-text-secondary);">No vouchers found</div>
                <div style="font-size: 12px; margin-top: 4px;">Try adjusting your search terms or filter criteria.</div>
            </div>`;
        return;
    }

    filtered.forEach(function(v) {
        const recordId = v.id || v.voucher_no;
        const isSelected = selectedVoucherIds.has(String(recordId));
        const card = document.createElement('div');
        card.className = 'gallery-card' + (isSelected ? ' selected' : '');
        card.setAttribute('data-id', recordId);

        const statusLower = (v.status || 'pending').toLowerCase();
        const statColor = statusColor[statusLower] || '#94a3b8';

        // Thumbnail or fallback
        const thumbContent = v.thumbnail
            ? `<img src="${v.thumbnail}" alt="Voucher ${escHtml(v.voucher_no || '')}" class="gallery-card-thumb" loading="lazy">`
            : `<div class="gallery-card-fallback-icon">
                <i class="ti ti-receipt-2" style="font-size: 38px; color: rgba(118,159,205,0.45);"></i>
                <span style="font-size: 10.5px; font-weight: 600; color: var(--color-text-muted); text-transform: uppercase; letter-spacing: 0.05em;">${escHtml(v.voucher_type || 'Voucher')}</span>
               </div>`;

        const itemCount = Array.isArray(v.items) ? v.items.length : 0;
        const itemText = itemCount > 0 ? `${itemCount} item${itemCount > 1 ? 's' : ''}` : 'No items';

        card.innerHTML = `
            <div class="gallery-card-thumb-wrap">
                ${thumbContent}
                <div class="gallery-card-badges">
                    <div style="display:flex;align-items:center;gap:8px;pointer-events:auto;">
                        <label class="gallery-card-checkbox-wrap" onclick="event.stopPropagation();" title="Select voucher">
                            <input type="checkbox" class="voucher-checkbox row-select-cb" data-id="${escHtml(recordId)}" ${isSelected ? 'checked' : ''} aria-label="Select voucher ${escHtml(v.voucher_no || '')}">
                        </label>
                        <span class="gallery-type-pill">${escHtml(v.voucher_type || 'Sales')}</span>
                    </div>
                    <span class="gallery-status-pill" style="color: ${statColor};">
                        <span style="width:6px; height:6px; border-radius:50%; background:${statColor}; display:inline-block;"></span>
                        ${escHtml(v.status || 'pending')}
                    </span>
                </div>
                <div class="gallery-card-overlay-hint">
                    <i class="ti ti-maximize"></i> Details
                </div>
            </div>
            <div class="gallery-card-body">
                <div class="gallery-card-meta-row">
                    <span class="gallery-card-vno">${escHtml(v.voucher_no || '—')}</span>
                    <span class="gallery-card-date">${displayDate(v.date)}</span>
                </div>
                <div class="gallery-card-party" title="${escHtml(v.party || '—')}">${escHtml(v.party || '—')}</div>
                <div class="gallery-card-footer">
                    <div>
                        <div class="gallery-card-amount">${formatCurrency(v.amount)}</div>
                        <div class="gallery-card-sub">${itemText} · GST ${formatCurrency(v.gst_amount)}</div>
                    </div>
                    <div style="position:relative;">
                        <button class="action-btn" style="background:none;border:none;color:var(--color-text-secondary);cursor:pointer;font-size:16px;padding:4px;" onclick="event.stopPropagation(); toggleDropdown(event, 'gal-${recordId}')" title="More options">
                            <i class="ti ti-dots-vertical"></i>
                        </button>
                        <div class="action-dropdown" id="dropdown-gal-${recordId}">
                            <div class="action-dropdown-item" onclick="event.stopPropagation(); triggerEditVoucher('${recordId}')"><i class="ti ti-edit"></i> Edit</div>
                            <div class="action-dropdown-item remove" onclick="event.stopPropagation(); triggerRemoveVoucher('${recordId}')"><i class="ti ti-trash"></i> Remove</div>
                        </div>
                    </div>
                </div>
            </div>
        `;

        const cardCb = card.querySelector('.row-select-cb');
        if (cardCb) {
            cardCb.addEventListener('click', (e) => e.stopPropagation());
            cardCb.addEventListener('change', (e) => toggleRecordSelection(recordId, e.target.checked));
        }

        card.addEventListener('click', function(e) {
            if (e.target.closest('.action-btn') || e.target.closest('.action-dropdown') || e.target.closest('.gallery-card-checkbox-wrap')) return;
            openGalleryDetailModal(recordId);
        });

        grid.appendChild(card);
    });
}

/* ------------------------------------------------------------------ */
/*  Gallery Detail Modal                                              */
/* ------------------------------------------------------------------ */
let currentDetailVoucherId = null;

function openGalleryDetailModal(id) {
    const v = vouchers.find(item => (item.id || item.voucher_no) == id);
    if (!v) return;

    currentDetailVoucherId = v.id || v.voucher_no;

    const modal = document.getElementById('voucher-detail-modal');
    if (!modal) return;

    // Header info
    const vnoEl = document.getElementById('modal-detail-vno');
    const typeEl = document.getElementById('modal-detail-type');
    const statusEl = document.getElementById('modal-detail-status');

    if (vnoEl) vnoEl.innerHTML = `<i class="ti ti-receipt-2" style="color:#2563EB;"></i> ${escHtml(v.voucher_no || 'Voucher')}`;
    if (typeEl) {
        typeEl.textContent = v.voucher_type || 'Sales';
    }
    if (statusEl) {
        const statLower = (v.status || 'pending').toLowerCase();
        const statColor = statusColor[statLower] || '#94a3b8';
        statusEl.innerHTML = `<span style="width:6px;height:6px;border-radius:50%;background:${statColor};display:inline-block;"></span> ${escHtml(v.status || 'pending')}`;
        statusEl.style.color = statColor;
    }

    // Thumbnail / File Preview Box
    const thumbBox = document.getElementById('modal-detail-thumb-container');
    const actionsBox = document.getElementById('modal-detail-file-actions');
    const fileUrl = v.file_key ? `${window.API_BASE}/get-file?file_key=${encodeURIComponent(v.file_key)}` : null;

    if (thumbBox) {
        if (v.thumbnail) {
            thumbBox.innerHTML = `
                <a href="${fileUrl || v.thumbnail}" target="_blank" style="display:block;width:100%;height:100%;" title="Click to view full resolution document">
                    <img src="${v.thumbnail}" alt="Thumbnail" class="detail-modal-img" style="cursor:zoom-in;">
                </a>`;
        } else {
            thumbBox.innerHTML = `
                <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;color:var(--color-text-muted);">
                    <i class="ti ti-file-invoice" style="font-size:48px;opacity:0.4;"></i>
                    <span style="font-size:11px;">No document preview available</span>
                </div>`;
        }
    }

    if (actionsBox) {
        if (fileUrl) {
            actionsBox.innerHTML = `
                <a href="${fileUrl}" target="_blank" class="btn-modal-submit" style="text-decoration:none;display:flex;align-items:center;justify-content:center;gap:6px;padding:8px 12px;font-size:12px;border-radius:7px;">
                    <i class="ti ti-external-link"></i> View Full Document
                </a>`;
        } else if (v.thumbnail) {
            actionsBox.innerHTML = `
                <a href="${v.thumbnail}" target="_blank" class="btn-modal-submit" style="text-decoration:none;display:flex;align-items:center;justify-content:center;gap:6px;padding:8px 12px;font-size:12px;border-radius:7px;">
                    <i class="ti ti-external-link"></i> View CDN Image
                </a>`;
        } else {
            actionsBox.innerHTML = '';
        }
    }

    // Meta details
    const dateEl = document.getElementById('modal-detail-date');
    const partyEl = document.getElementById('modal-detail-party');
    const amountEl = document.getElementById('modal-detail-amount');
    const gstEl = document.getElementById('modal-detail-gst');
    const discountEl = document.getElementById('modal-detail-discount');

    if (dateEl) dateEl.textContent = displayDate(v.date);
    if (partyEl) partyEl.textContent = v.party || '—';
    if (amountEl) amountEl.textContent = formatCurrency(v.amount);
    if (gstEl) gstEl.textContent = formatCurrency(v.gst_amount);

    const discountAmount = parseFloat(v.discount) || 0;
    if (discountEl) {
        discountEl.textContent = discountAmount > 0 ? `Discount Applied: ${formatCurrency(discountAmount)}` : 'No discount applied';
    }

    // Line items table
    const itemsTbody = document.getElementById('modal-detail-items-tbody');
    if (itemsTbody) {
        if (Array.isArray(v.items) && v.items.length > 0) {
            itemsTbody.innerHTML = v.items.map(item => {
                const itemName = item.item_name || item.name || item.itemName || 'Item';
                const qty = item.qty !== undefined ? item.qty : (item.quantity || 1);
                const rate = item.rate !== undefined ? item.rate : (item.price || 0);
                const godownCell = item.godown
                    ? `<td style="color:#2563EB;padding:8px 10px;">${escHtml(item.godown)}</td>`
                    : `<td style="color:var(--color-text-muted);padding:8px 10px;">—</td>`;
                return `
                    <tr style="border-bottom:1px solid rgba(255,255,255,0.04);">
                        <td style="color:var(--color-text-secondary);padding:8px 10px;">${escHtml(itemName)}</td>
                        ${godownCell}
                        <td style="color:var(--color-text-secondary);padding:8px 10px;text-align:right;">${qty}</td>
                        <td style="color:var(--color-text-secondary);padding:8px 10px;text-align:right;">${formatCurrency(rate)}</td>
                        <td style="color:var(--color-text-primary);padding:8px 10px;text-align:right;font-weight:600;">${formatCurrency(qty * rate)}</td>
                    </tr>`;
            }).join('');
        } else {
            itemsTbody.innerHTML = '<tr><td colspan="5" style="color:var(--color-text-muted);text-align:center;padding:16px;">No items itemized in this voucher.</td></tr>';
        }
    }

    // Edit & Delete buttons inside modal
    const editBtn = document.getElementById('modal-detail-edit-btn');
    if (editBtn) {
        editBtn.onclick = () => {
            closeGalleryDetailModal();
            triggerEditVoucher(currentDetailVoucherId);
        };
    }
    const delBtn = document.getElementById('modal-detail-delete-btn');
    if (delBtn) {
        delBtn.onclick = () => {
            closeGalleryDetailModal();
            triggerRemoveVoucher(currentDetailVoucherId);
        };
    }

    modal.classList.add('show');
    document.body.style.overflow = 'hidden';
}

function closeGalleryDetailModal() {
    const modal = document.getElementById('voucher-detail-modal');
    if (modal) {
        modal.classList.remove('show');
    }
    document.body.style.overflow = '';
}

/* ------------------------------------------------------------------ */
/*  Fetch vouchers from the API on load                                 */
/* ------------------------------------------------------------------ */
async function loadVouchers(pageOverride = null) {
    if (pageOverride !== null) vouchersPage = pageOverride;
    if (window.VyomSkeleton) {
        tbody.innerHTML = window.VyomSkeleton.tableHtml(9, 6);
        const grid = document.getElementById('voucher-gallery-grid');
        if (grid) grid.innerHTML = window.VyomSkeleton.galleryHtml(8);
    } else {
        tbody.innerHTML = '<tr><td colspan="9" style="padding:24px;text-align:center;color:var(--color-text-muted);">Loading vouchers…</td></tr>';
    }
    try {
        const query = (document.getElementById('search-input')?.value ?? '').trim();
        const typeFilter = document.getElementById('filter-type')?.value ?? 'All Types';
        const params = new URLSearchParams({
            page: String(vouchersPage),
            limit: String(vouchersLimit),
        });
        if (query) params.set('search', query);
        if (typeFilter && typeFilter !== 'All Types') params.set('voucher_type', typeFilter);

        const headers = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        const res = await fetch(`${window.API_BASE}/vouchers?${params.toString()}`, {
            credentials: 'include',
            headers: headers
        });
        if (!res.ok) throw new Error('Server returned ' + res.status);
        const data = await res.json();
        if (Array.isArray(data)) {
            vouchers = data;
            vouchersTotal = data.length;
            vouchersTotalPages = 1;
            vouchersMetrics = null;
        } else {
            vouchers = Array.isArray(data.items) ? data.items : [];
            vouchersTotal = Number(data.total ?? vouchers.length);
            vouchersPage = Number(data.page ?? vouchersPage);
            vouchersLimit = Number(data.limit ?? vouchersLimit);
            vouchersTotalPages = Number(data.total_pages ?? 1);
            vouchersMetrics = data.metrics || null;
        }
    } catch (err) {
        console.error('[Vouchers] Load failed:', err);
        const grid = document.getElementById('voucher-gallery-grid');
        tbody.innerHTML = '<tr><td colspan="9" style="padding:24px;text-align:center;color:#f87171;">Failed to load vouchers. Is the backend running?</td></tr>';
        if (grid) {
            grid.innerHTML = '<div style="grid-column: 1 / -1; padding: 48px 20px; text-align: center; color: #f87171;">Failed to load vouchers. Is the backend running?</div>';
        }
        vouchersTotal = 0;
        vouchersTotalPages = 1;
        vouchersMetrics = null;
        updateMetrics();
        if (window.VyomPagination) window.VyomPagination.render('vouchers-pagination', { total: 0 });
        return;
    }
    renderVouchers();
    updateMetrics();
}

// View toggle listeners
const viewLedgerBtn = document.getElementById('view-ledger-btn');
const viewGalleryBtn = document.getElementById('view-gallery-btn');
if (viewLedgerBtn) viewLedgerBtn.addEventListener('click', () => setViewMode('ledger'));
if (viewGalleryBtn) viewGalleryBtn.addEventListener('click', () => setViewMode('gallery'));

// Detail modal close listeners
const modalDetailCloseBtn = document.getElementById('modal-detail-close-btn');
const modalDetailCloseFooterBtn = document.getElementById('modal-detail-close-footer-btn');
const voucherDetailModal = document.getElementById('voucher-detail-modal');

if (modalDetailCloseBtn) modalDetailCloseBtn.addEventListener('click', closeGalleryDetailModal);
if (modalDetailCloseFooterBtn) modalDetailCloseFooterBtn.addEventListener('click', closeGalleryDetailModal);
if (voucherDetailModal) {
    voucherDetailModal.addEventListener('click', function(e) {
        if (e.target === voucherDetailModal) closeGalleryDetailModal();
    });
}
document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape') closeGalleryDetailModal();
});

// Initialize view mode state
setViewMode(currentViewMode);

loadVouchers(1);
let _vchSearchTimer = null;
document.getElementById('search-input')?.addEventListener('input', () => {
    clearTimeout(_vchSearchTimer);
    _vchSearchTimer = setTimeout(() => loadVouchers(1), 250);
});
document.getElementById('filter-type')?.addEventListener('change', () => loadVouchers(1));

// ── Bulk Selection & Header Actions ─────────────────────────────────────────
['select-all-vouchers', 'select-all-vouchers-gallery'].forEach(cbId => {
    document.getElementById(cbId)?.addEventListener('change', (e) => {
        toggleSelectAllVisible(e.target.checked);
    });
});

const bulkStatusBtn = document.getElementById('bulk-status-btn');
const bulkStatusDropdown = document.getElementById('bulk-status-dropdown');
if (bulkStatusBtn && bulkStatusDropdown) {
    bulkStatusBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        bulkStatusDropdown.classList.toggle('show');
    });
    document.addEventListener('click', (e) => {
        if (!e.target.closest('#bulk-status-wrap')) {
            bulkStatusDropdown.classList.remove('show');
        }
    });
    bulkStatusDropdown.querySelectorAll('.bulk-status-option').forEach(opt => {
        opt.addEventListener('click', async () => {
            const newStatus = opt.dataset.status;
            bulkStatusDropdown.classList.remove('show');
            if (!newStatus || selectedVoucherIds.size === 0) return;

            const selectedKeys = Array.from(selectedVoucherIds);
            const numericIds = selectedKeys.map(k => parseInt(k, 10)).filter(n => !Number.isNaN(n));
            const headers = Object.assign({ 'Content-Type': 'application/json' }, window.VyomUser ? window.VyomUser.getAuthHeaders() : {});

            try {
                if (numericIds.length > 0) {
                    const res = await fetch(window.API_BASE + '/vouchers/bulk-status', {
                        method: 'POST',
                        credentials: 'include',
                        headers,
                        body: JSON.stringify({ voucher_ids: numericIds, status: newStatus }),
                    });
                    if (!res.ok) throw new Error('Server returned ' + res.status);
                }
                vouchers.forEach(v => {
                    if (selectedVoucherIds.has(String(v.id || v.voucher_no))) {
                        v.status = newStatus;
                    }
                });
                selectedVoucherIds.clear();
                renderVouchers();
                updateMetrics();
                if (typeof showToast === 'function') {
                    showToast(`Updated status to "${newStatus}" for ${selectedKeys.length} voucher(s).`, 'success');
                }
            } catch (err) {
                console.error('[Bulk Status] Failed:', err);
                notify('Failed to update selected voucher statuses.', 'error');
            }
        });
    });
}

const bulkDeleteModal = document.getElementById('bulk-delete-modal');
const bulkDeleteBtn = document.getElementById('bulk-delete-btn');
const bulkDeleteCloseBtn = document.getElementById('bulk-delete-close-btn');
const bulkDeleteCancelBtn = document.getElementById('bulk-delete-cancel-btn');
const bulkDeleteConfirmBtn = document.getElementById('bulk-delete-confirm-btn');
const bulkDeleteMsg = document.getElementById('bulk-delete-message');

function closeBulkDeleteModal() {
    if (bulkDeleteModal) bulkDeleteModal.classList.remove('show');
}

if (bulkDeleteBtn && bulkDeleteModal) {
    bulkDeleteBtn.addEventListener('click', () => {
        const count = selectedVoucherIds.size;
        if (count === 0) return;
        if (bulkDeleteMsg) {
            bulkDeleteMsg.textContent = `Are you sure you want to delete ${count} selected voucher${count === 1 ? '' : 's'}? Any linked reconciliations and inventory changes caused by ${count === 1 ? 'this voucher' : 'these vouchers'} will also be reversed.`;
        }
        bulkDeleteModal.classList.add('show');
    });
    bulkDeleteCloseBtn?.addEventListener('click', closeBulkDeleteModal);
    bulkDeleteCancelBtn?.addEventListener('click', closeBulkDeleteModal);
    bulkDeleteModal.addEventListener('click', (e) => {
        if (e.target === bulkDeleteModal) closeBulkDeleteModal();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && bulkDeleteModal.classList.contains('show')) {
            closeBulkDeleteModal();
        }
    });
}

if (bulkDeleteConfirmBtn) {
    bulkDeleteConfirmBtn.addEventListener('click', async () => {
        if (selectedVoucherIds.size === 0) return;
        const selectedKeys = Array.from(selectedVoucherIds);
        const numericIds = selectedKeys.map(k => parseInt(k, 10)).filter(n => !Number.isNaN(n));
        const headers = Object.assign({ 'Content-Type': 'application/json' }, window.VyomUser ? window.VyomUser.getAuthHeaders() : {});

        const vb = window.VyomButton;
        if (vb) vb.setLoading(bulkDeleteConfirmBtn, 'Deleting…');
        else bulkDeleteConfirmBtn.disabled = true;

        try {
            if (numericIds.length > 0) {
                const res = await fetch(window.API_BASE + '/vouchers/bulk-delete', {
                    method: 'POST',
                    credentials: 'include',
                    headers,
                    body: JSON.stringify({ voucher_ids: numericIds }),
                });
                if (!res.ok) throw new Error('Server returned ' + res.status);
            }
            vouchers = vouchers.filter(v => !selectedVoucherIds.has(String(v.id || v.voucher_no)));
            selectedVoucherIds.clear();
            closeBulkDeleteModal();
            renderVouchers();
            updateMetrics();
            if (typeof showToast === 'function') {
                showToast(`Deleted ${selectedKeys.length} voucher(s) and reversed inventory changes.`, 'success');
            }
        } catch (err) {
            console.error('[Bulk Delete] Failed:', err);
            notify('Failed to delete selected vouchers.', 'error');
        } finally {
            if (vb) vb.reset(bulkDeleteConfirmBtn);
            else bulkDeleteConfirmBtn.disabled = false;
        }
    });
}

/* ------------------------------------------------------------------ */
/*  Item row helpers for VoucherSchema alignment                      */
/* ------------------------------------------------------------------ */
function addItemRow(item = { item_name: '', qty: 1, unit: '', rate: 0, hsn_code: '', gst_rate: '' }) {
    const container = document.getElementById('items-container');
    if (!container) return;
    const rawUnit = item.unit ?? item.uom ?? '';
    const cleanUnit = String(rawUnit).toUpperCase() === 'NA' ? '' : String(rawUnit);
    const rawHsn = item.hsn_code ?? item.hsn ?? item.hsn_sac_code ?? '';
    const cleanHsn = String(rawHsn).toUpperCase() === 'NA' ? '' : String(rawHsn);
    const rawGst = item.gst_rate ?? item.tax_rate ?? '';
    const cleanGst = (rawGst === '' || rawGst === null || rawGst === undefined || String(rawGst).toUpperCase() === 'NA') ? '' : rawGst;
    const row = document.createElement('div');
    row.className = 'item-row';
    row.style.cssText = 'display: flex; gap: 6px; align-items: center; flex-wrap: nowrap;';
    row.innerHTML = `
        <input type="text" class="v-item-name" placeholder="Item Name" value="${String(item.item_name || '').replace(/"/g, '&quot;')}" style="flex: 2.2; min-width: 110px; background: var(--color-bg-input); border: 1px solid var(--color-border); border-radius: 8px; padding: 6px 8px; font-size: 12px; color: var(--color-text-primary); outline: none;">
        <input type="number" class="v-item-qty" placeholder="Qty" min="0.01" step="any" value="${item.qty !== undefined ? item.qty : 1}" style="flex: 0.7; min-width: 52px; background: var(--color-bg-input); border: 1px solid var(--color-border); border-radius: 8px; padding: 6px 8px; font-size: 12px; color: var(--color-text-primary); outline: none;">
        <input type="text" class="v-item-unit" placeholder="Unit" value="${cleanUnit.replace(/"/g, '&quot;')}" style="flex: 0.7; min-width: 52px; background: var(--color-bg-input); border: 1px solid var(--color-border); border-radius: 8px; padding: 6px 8px; font-size: 12px; color: var(--color-text-primary); outline: none;">
        <input type="number" class="v-item-rate" placeholder="Rate" min="0" step="0.01" value="${item.rate !== undefined ? item.rate : 0}" style="flex: 0.9; min-width: 64px; background: var(--color-bg-input); border: 1px solid var(--color-border); border-radius: 8px; padding: 6px 8px; font-size: 12px; color: var(--color-text-primary); outline: none;">
        <input type="text" class="v-item-hsn" placeholder="HSN" value="${cleanHsn.replace(/"/g, '&quot;')}" style="flex: 0.9; min-width: 64px; background: var(--color-bg-input); border: 1px solid var(--color-border); border-radius: 8px; padding: 6px 8px; font-size: 12px; color: var(--color-text-primary); outline: none;">
        <input type="number" class="v-item-gst" placeholder="GST%" min="0" step="0.01" value="${cleanGst}" style="flex: 0.7; min-width: 52px; background: var(--color-bg-input); border: 1px solid var(--color-border); border-radius: 8px; padding: 6px 8px; font-size: 12px; color: var(--color-text-primary); outline: none;">
        <button type="button" class="remove-item-btn" style="background: rgba(248, 113, 113, 0.15); color: #f87171; border: 1px solid rgba(248, 113, 113, 0.3); border-radius: 6px; padding: 6px 8px; cursor: pointer; display: flex; align-items: center; justify-content: center;"><i class="ti ti-trash"></i></button>
    `;
    row.querySelector('.remove-item-btn').addEventListener('click', () => {
        row.remove();
    });
    container.appendChild(row);
}

function getItemsFromForm() {
    const container = document.getElementById('items-container');
    if (!container) return [];
    const rows = container.querySelectorAll('.item-row');
    const items = [];
    rows.forEach(row => {
        const name = row.querySelector('.v-item-name')?.value?.trim() || 'Item';
        const qty = parseFloat(row.querySelector('.v-item-qty')?.value) || 1;
        const rate = parseFloat(row.querySelector('.v-item-rate')?.value) || 0;
        const itemObj = { item_name: name, qty: qty, rate: rate };
        const unitVal = row.querySelector('.v-item-unit')?.value?.trim();
        if (unitVal) itemObj.unit = unitVal;
        const hsnVal = row.querySelector('.v-item-hsn')?.value?.trim();
        if (hsnVal) itemObj.hsn_code = hsnVal;
        const gstRaw = row.querySelector('.v-item-gst')?.value?.trim();
        if (gstRaw !== undefined && gstRaw !== '' && !isNaN(parseFloat(gstRaw))) {
            itemObj.gst_rate = parseFloat(gstRaw);
        }
        items.push(itemObj);
    });
    return items;
}

function setItemsInForm(items) {
    const container = document.getElementById('items-container');
    if (!container) return;
    container.innerHTML = '';
    if (Array.isArray(items) && items.length > 0) {
        items.forEach(i => addItemRow({
            item_name: i.item_name || i.name || i.itemName || '',
            qty: i.qty !== undefined ? i.qty : (i.quantity || 1),
            unit: i.unit ?? i.uom ?? '',
            rate: i.rate !== undefined ? i.rate : (i.price || 0),
            hsn_code: i.hsn_code ?? i.hsn ?? i.hsn_sac_code ?? '',
            gst_rate: i.gst_rate ?? i.tax_rate ?? ''
        }));
    } else {
        addItemRow();
    }
}

document.getElementById('add-item-btn')?.addEventListener('click', () => addItemRow());

/* ------------------------------------------------------------------ */
/*  Modal open / close                                                  */
/* ------------------------------------------------------------------ */
const newVoucherBtn  = document.getElementById('new-voucher-btn');
const modalOverlay   = document.getElementById('new-voucher-modal');
const modalCloseBtn  = document.getElementById('modal-close-btn');
const btnModalCancel = document.getElementById('btn-modal-cancel');
const newVoucherForm = document.getElementById('new-voucher-form');

document.getElementById('v-date').valueAsDate = new Date();

function openModal(record = null) {
    modalOverlay.classList.add('show');
    const modalTitle = modalOverlay.querySelector('.modal-header h3');
    const submitBtn = modalOverlay.querySelector('.btn-modal-submit');
    const manualFields = document.getElementById('manual-fields-container');
    const ocrSection = document.getElementById('ocr-section-container');
    const checkboxContainer = document.getElementById('ocr-checkbox-container');
    const multipleRecordsCheckbox = document.getElementById('v-multiple-records');
    const requiredInputs = document.querySelectorAll('#manual-fields-container [data-required]');

    if (record) {
        editingVoucherId = record.id || record.voucher_no;
        if (modalTitle) modalTitle.innerHTML = '<i class="ti ti-receipt-2"></i> Edit Voucher Entry';
        if (submitBtn) submitBtn.textContent = 'Save Changes';

        if (manualFields) manualFields.style.display = 'block';
        if (ocrSection) ocrSection.style.display = 'none';
        if (checkboxContainer) checkboxContainer.style.display = 'none';
        requiredInputs.forEach(input => input.setAttribute('required', ''));

        // Prefill fields
        document.getElementById('v-type').value = record.voucher_type || 'Sales';
        document.getElementById('v-date').value = toInputDate(record.date);
        document.getElementById('v-no').value = record.voucher_no || '';
        document.getElementById('v-party').value = record.party || '';
        document.getElementById('v-amount').value = record.amount || '';
        document.getElementById('v-gst').value = record.gst_amount || '';
        document.getElementById('v-discount').value = (record.discount !== undefined && record.discount !== null) ? record.discount : 0;
        document.getElementById('v-status').value = record.status || 'pending';
        setItemsInForm(record.items);
    } else {
        editingVoucherId = null;
        ocrTriggered = false;
        if (modalTitle) modalTitle.innerHTML = '<i class="ti ti-receipt-2"></i> Add Voucher';
        if (submitBtn) submitBtn.textContent = 'Create Voucher';

        if (ocrSection) ocrSection.style.display = 'block';
        if (checkboxContainer) checkboxContainer.style.display = 'flex';
        
        if (multipleRecordsCheckbox) {
            multipleRecordsCheckbox.checked = false;
        }
        if (manualFields) manualFields.style.display = 'block';
        requiredInputs.forEach(input => input.setAttribute('required', ''));

        newVoucherForm.reset();
        document.getElementById('v-date').valueAsDate = new Date();
        document.getElementById('v-discount').value = 0;
        setItemsInForm([]);
        extractedRecords = [];
        renderOCRRecordsPreview();
    }
}

function closeModal() {
    modalOverlay.classList.remove('show');
    newVoucherForm.reset();
    editingVoucherId = null;
    extractedRecords = [];
    renderOCRRecordsPreview();
    resetOCRState();
}

newVoucherBtn.addEventListener('click', () => openModal(null));
modalCloseBtn.addEventListener('click', closeModal);
btnModalCancel.addEventListener('click', closeModal);
modalOverlay.addEventListener('click', function(e) {
    if (e.target === modalOverlay) closeModal();
});

const multipleRecordsCheckbox = document.getElementById('v-multiple-records');
if (multipleRecordsCheckbox) {
    multipleRecordsCheckbox.addEventListener('change', function() {
        const manualFields = document.getElementById('manual-fields-container');
        const preview = document.getElementById('ocr-records-preview');
        const requiredInputs = document.querySelectorAll('#manual-fields-container [data-required]');
        if (this.checked) {
            if (manualFields) manualFields.style.display = 'none';
            if (preview) preview.style.display = extractedRecords.length > 0 ? 'flex' : 'none';
            requiredInputs.forEach(input => input.removeAttribute('required'));
        } else {
            if (manualFields) manualFields.style.display = 'block';
            if (preview) preview.style.display = 'none';
            requiredInputs.forEach(input => input.setAttribute('required', ''));
        }
    });
}

/* ------------------------------------------------------------------ */
/*  OCR â€“ element references                                            */
/* ------------------------------------------------------------------ */
const ocrDropArea      = document.getElementById('ocr-drop-area');
const ocrFileInput     = document.getElementById('ocr-file-input');
const ocrUploadTrigger = document.getElementById('ocr-upload-trigger');
const ocrDropTitle     = document.getElementById('ocr-drop-title');
const ocrDropDesc      = document.getElementById('ocr-drop-desc');
const ocrFileInfo      = document.getElementById('ocr-file-info');
const ocrFilename      = document.getElementById('ocr-filename');
const ocrLoader        = document.getElementById('ocr-loader');

// "Upload File" button triggers hidden file input
ocrUploadTrigger.addEventListener('click', function(e) {
    e.stopPropagation();
    ocrFileInput.click();
});

// Clicking the drop area (outside the button) also opens file picker
ocrDropArea.addEventListener('click', function(e) {
    if (e.target !== ocrUploadTrigger && !ocrUploadTrigger.contains(e.target)) {
        ocrFileInput.click();
    }
});

// File selected via picker (supports single or multiple files)
ocrFileInput.addEventListener('change', function(e) {
    if (e.target.files && e.target.files.length > 0) {
        handleOCRFiles(e.target.files);
    }
});

// Drag highlight
['dragenter', 'dragover'].forEach(function(evt) {
    ocrDropArea.addEventListener(evt, function(e) {
        e.preventDefault();
        e.stopPropagation();
        ocrDropArea.classList.add('dragover');
    }, false);
});

['dragleave', 'drop'].forEach(function(evt) {
    ocrDropArea.addEventListener(evt, function(e) {
        e.preventDefault();
        e.stopPropagation();
        ocrDropArea.classList.remove('dragover');
    }, false);
});

// Drop event (supports dropping single or multiple files)
ocrDropArea.addEventListener('drop', function(e) {
    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
        handleOCRFiles(files);
    }
});

function resetOCRState() {
    ocrDropTitle.style.display = 'block';
    ocrDropDesc.style.display  = 'block';
    ocrDropDesc.textContent    = 'Supports PDF, PNG, JPG (Select or drop multiple files)';
    ocrDropDesc.style.color    = '#64748b';
    ocrFileInfo.style.display  = 'none';
    ocrLoader.style.display    = 'none';
    ocrFileInput.value         = '';
    extractedRecords           = [];
    ocrTriggered               = false;

    const queueStatus = document.getElementById('ocr-queue-status');
    const progressWrap = document.getElementById('ocr-progress-wrap');
    const progressBar = document.getElementById('ocr-progress-bar');
    if (queueStatus) queueStatus.style.display = 'none';
    if (progressWrap) progressWrap.style.display = 'none';
    if (progressBar) progressBar.style.width = '0%';

    const submitBtn = newVoucherForm.querySelector('.btn-modal-submit');
    if (submitBtn && editingVoucherId === null) {
        submitBtn.textContent = 'Create Voucher';
    }
}

function renderOCRRecordsPreview() {
    const preview = document.getElementById('ocr-records-preview');
    if (!preview) return;
    
    if (extractedRecords.length === 0) {
        preview.style.display = 'none';
        preview.innerHTML = '';
        const submitBtn = newVoucherForm.querySelector('.btn-modal-submit');
        if (submitBtn && editingVoucherId === null) {
            submitBtn.textContent = 'Create Voucher';
        }
        return;
    }
    
    preview.style.display = 'flex';

    let totalAmt = 0;
    extractedRecords.forEach(r => { totalAmt += (parseFloat(r.amount) || 0); });

    let headerHtml = `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; border-bottom:1px solid rgba(255,255,255,0.08); padding-bottom:6px;">
            <div style="font-size:11px; font-weight:700; color:var(--color-text-secondary); text-transform:uppercase; letter-spacing:0.05em; display:flex; align-items:center; gap:6px;">
                <i class="ti ti-checklist" style="color:var(--color-accent,#7cd5b1);"></i>
                Extracted Records (${extractedRecords.length})
            </div>
            <div style="font-size:12px; font-weight:700; color:var(--color-accent,#7cd5b1);">
                Total: ${formatCurrency(totalAmt)}
            </div>
        </div>
    `;

    let itemsHtml = '';
    extractedRecords.forEach((rec, idx) => {
        const dateStr = displayDate(rec.date || rec.voucher_date);
        const partyStr = rec.party || 'Unknown Party';
        const amountStr = formatCurrency(rec.amount || 0);
        const vchNo = (rec.voucher_no && rec.voucher_no !== 'NA') ? rec.voucher_no : ('Rec #' + (idx + 1));
        const srcFile = rec._sourceFile ? `<span style="font-size:10px; color:var(--color-text-muted); background:rgba(255,255,255,0.06); padding:1px 6px; border-radius:4px; max-width:140px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escHtml(rec._sourceFile)}"><i class="ti ti-file" style="font-size:10px;"></i> ${escHtml(rec._sourceFile)}</span>` : '';

        itemsHtml += `
            <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 12px; background:rgba(15, 23, 42, 0.45); border-radius:8px; border:1px solid rgba(255, 255, 255, 0.06); gap:10px;">
                <div style="display:flex; flex-direction:column; gap:2px; min-width:0; flex:1;">
                    <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                        <span style="font-weight:700; color:var(--color-text-primary); font-size:13px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escHtml(partyStr)}</span>
                        ${srcFile}
                    </div>
                    <div style="font-size:11px; color:var(--color-text-muted); font-family:monospace;">
                        ${escHtml(vchNo)} · ${dateStr} · Type: ${rec.voucher_type || 'Sales'}
                    </div>
                </div>
                <div style="display:flex; align-items:center; gap:10px; flex-shrink:0;">
                    <span style="font-weight:700; color:var(--color-accent,#7cd5b1); font-size:13px;">${amountStr}</span>
                    <button type="button" class="ocr-remove-rec-btn" onclick="removeExtractedRecord(${idx})" title="Remove this record">
                        <i class="ti ti-trash"></i>
                    </button>
                </div>
            </div>
        `;
    });

    preview.innerHTML = headerHtml + itemsHtml;

    // Update submit button text with record count
    const submitBtn = newVoucherForm.querySelector('.btn-modal-submit');
    if (submitBtn && editingVoucherId === null) {
        submitBtn.textContent = `Accept & Create ${extractedRecords.length} Voucher${extractedRecords.length === 1 ? '' : 's'}`;
    }
}

function removeExtractedRecord(idx) {
    if (idx >= 0 && idx < extractedRecords.length) {
        extractedRecords.splice(idx, 1);
        renderOCRRecordsPreview();
        if (extractedRecords.length === 0) {
            resetOCRState();
        }
    }
}
window.removeExtractedRecord = removeExtractedRecord;

function showOCRLoader() {
    ocrDropTitle.style.display = 'none';
    ocrDropDesc.style.display  = 'none';
    ocrFileInfo.style.display  = 'none';
    ocrLoader.style.display    = 'flex';
}

function showOCRQueueLoader(totalFiles) {
    ocrDropTitle.style.display = 'none';
    ocrDropDesc.style.display  = 'none';
    ocrFileInfo.style.display  = 'none';
    ocrLoader.style.display    = 'flex';

    const queueStatus = document.getElementById('ocr-queue-status');
    const queueLabel = document.getElementById('ocr-queue-label');
    const queueCount = document.getElementById('ocr-queue-count');
    const progressWrap = document.getElementById('ocr-progress-wrap');
    const progressBar = document.getElementById('ocr-progress-bar');

    if (queueStatus) queueStatus.style.display = 'flex';
    if (progressWrap) progressWrap.style.display = 'block';
    if (queueLabel) queueLabel.textContent = `Forming queue for ${totalFiles} file${totalFiles === 1 ? '' : 's'}...`;
    if (queueCount) queueCount.textContent = `0 / ${totalFiles}`;
    if (progressBar) progressBar.style.width = '0%';
}

function updateOCRQueueProgress(currentIdx, totalFiles, fileName) {
    const queueLabel = document.getElementById('ocr-queue-label');
    const queueCount = document.getElementById('ocr-queue-count');
    const progressBar = document.getElementById('ocr-progress-bar');

    if (queueLabel) queueLabel.textContent = `Scanning (${currentIdx}/${totalFiles}): ${fileName}`;
    if (queueCount) queueCount.textContent = `${currentIdx} / ${totalFiles}`;
    if (progressBar) {
        const pct = Math.round((currentIdx / totalFiles) * 100);
        progressBar.style.width = `${pct}%`;
    }
}

function showOCRSuccess(filename) {
    ocrLoader.style.display   = 'none';
    ocrFileInfo.style.display = 'flex';
    ocrFilename.textContent   = filename;
}

function showOCRError(msg) {
    ocrLoader.style.display    = 'none';
    ocrDropTitle.style.display = 'block';
    ocrDropDesc.style.display  = 'block';
    ocrDropDesc.textContent    = '\u26a0 ' + msg;
    ocrDropDesc.style.color    = '#f87171';
}

/* ------------------------------------------------------------------ */
/*  OCR – Single File Fallback (autofills manual form fields)         */
/* ------------------------------------------------------------------ */
async function handleSingleOCRFile(file) {
    showOCRLoader();

    try {
        const arrayBuffer = await file.arrayBuffer();
        const authHeaders = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        const response = await fetch(window.API_BASE + '/extract-OCR', {
            method: 'POST',
            credentials: 'include',
            headers: Object.assign({ 'Content-Type': file.type || 'application/pdf', 'Schema': 'voucher' }, authHeaders),
            body: arrayBuffer,
        });

        if (!response.ok) {
            const errText = await response.text();
            throw new Error('Server error ' + response.status + ': ' + errText);
        }

        const raw = await response.json();
        let reportList = null;

        if (raw && Array.isArray(raw.reports)) {
            reportList = raw;
        } else if (raw && typeof raw.text === 'string') {
            reportList = JSON.parse(raw.text);
        } else if (raw && raw.candidates && raw.candidates.length > 0) {
            const textContent = raw.candidates[0]?.content?.parts?.[0]?.text;
            if (textContent) reportList = JSON.parse(textContent);
        } else {
            throw new Error('Unexpected response shape from /extract-OCR.');
        }

        const reports = reportList && reportList.reports;
        if (!reports || reports.length === 0) {
            throw new Error('OCR returned no data. Try a clearer or higher-quality document.');
        }

        ocrTriggered = true;
        extractedRecords = [];
        autofillForm(reports[0]);
        showOCRSuccess(file.name);

    } catch (err) {
        console.error('[OCR Single] Error:', err);
        showOCRError(err.message || 'OCR processing failed. Please try again.');
    }
}

/* ------------------------------------------------------------------ */
/*  OCR – Batch Queue Processor: processes files one after the other  */
/* ------------------------------------------------------------------ */
async function handleOCRFiles(filesList) {
    if (!filesList || filesList.length === 0) return;
    const files = Array.from(filesList);

    const allowed = ['application/pdf', 'image/jpeg', 'image/png', 'image/jpg'];
    const MAX_BYTES = 10 * 1024 * 1024;

    const validFiles = [];
    for (const f of files) {
        if (!allowed.includes(f.type) && !/\.(pdf|jpe?g|png)$/i.test(f.name)) {
            console.warn(`[OCR] Skipping ${f.name}: unsupported type ${f.type}`);
            continue;
        }
        if (f.size > MAX_BYTES) {
            console.warn(`[OCR] Skipping ${f.name}: file exceeds 10MB`);
            continue;
        }
        validFiles.push(f);
    }

    if (validFiles.length === 0) {
        showOCRError('No valid PDF, JPG or PNG files selected (max 10MB each).');
        return;
    }

    const multipleRecordsCheckbox = document.getElementById('v-multiple-records');
    const isMultipleMode = (validFiles.length > 1) || (multipleRecordsCheckbox && multipleRecordsCheckbox.checked);

    if (isMultipleMode && multipleRecordsCheckbox && !multipleRecordsCheckbox.checked) {
        multipleRecordsCheckbox.checked = true;
        const changeEvt = new Event('change');
        multipleRecordsCheckbox.dispatchEvent(changeEvt);
    }

    // If single file and multiple records not checked: use direct form autofill
    if (validFiles.length === 1 && !isMultipleMode) {
        handleSingleOCRFile(validFiles[0]);
        return;
    }

    // Queue execution: process all files sequentially one after the other
    showOCRQueueLoader(validFiles.length);

    let processedCount = 0;
    let failedCount = 0;

    for (let i = 0; i < validFiles.length; i++) {
        const file = validFiles[i];
        updateOCRQueueProgress(i + 1, validFiles.length, file.name);

        try {
            const arrayBuffer = await file.arrayBuffer();
            const authHeaders = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};

            const response = await fetch(window.API_BASE + '/extract-OCR', {
                method: 'POST',
                credentials: 'include',
                headers: Object.assign({ 'Content-Type': file.type || 'application/pdf', 'Schema': 'voucher' }, authHeaders),
                body: arrayBuffer,
            });

            if (!response.ok) {
                const errText = await response.text();
                throw new Error('Server error ' + response.status + ': ' + errText);
            }

            const raw = await response.json();
            let reportList = null;

            if (raw && Array.isArray(raw.reports)) {
                reportList = raw;
            } else if (raw && typeof raw.text === 'string') {
                reportList = JSON.parse(raw.text);
            } else if (raw && raw.candidates && raw.candidates.length > 0) {
                const textContent = raw.candidates[0]?.content?.parts?.[0]?.text;
                if (textContent) reportList = JSON.parse(textContent);
            }

            const reports = reportList && reportList.reports;
            if (reports && reports.length > 0) {
                // Upload to AWS S3 to obtain file_key for records in this file
                let s3Key = null;
                try {
                    const upRes = await fetch(window.API_BASE + '/upload-to-AWS', {
                        method: 'POST',
                        credentials: 'include',
                        headers: Object.assign({ 'Schema': 'voucher' }, authHeaders)
                    });
                    if (upRes.ok) {
                        const upData = await upRes.json().catch(() => ({}));
                        s3Key = upData?.file_key || null;
                    }
                } catch (e) {
                    console.warn('[OCR] Optional S3 upload failed:', e);
                }

                reports.forEach(rec => {
                    rec._sourceFile = file.name;
                    if (s3Key) rec.file_key = s3Key;
                    extractedRecords.push(rec);
                });

                processedCount++;
                ocrTriggered = true;
                // Live render so results display as files are scanned
                renderOCRRecordsPreview();
            } else {
                failedCount++;
            }
        } catch (err) {
            console.error(`[OCR Queue] Error processing ${file.name}:`, err);
            failedCount++;
        }
    }

    ocrLoader.style.display = 'none';

    if (extractedRecords.length > 0) {
        showOCRSuccess(`${processedCount} file(s) scanned (${extractedRecords.length} records ready)${failedCount > 0 ? ` · ${failedCount} failed` : ''}`);
        renderOCRRecordsPreview();
        const preview = document.getElementById('ocr-records-preview');
        if (preview) preview.style.display = 'flex';
    } else {
        showOCRError('OCR returned no data from the selected file(s). Try clearer documents.');
    }
}

function handleOCRFile(file) {
    handleOCRFiles([file]);
}

/* ------------------------------------------------------------------ */
/*  Autofill form fields from an ExtractionSchema record               */
/* ------------------------------------------------------------------ */
function autofillForm(record) {
    const typeEl     = document.getElementById('v-type');
    const dateEl     = document.getElementById('v-date');
    const noEl       = document.getElementById('v-no');
    const partyEl    = document.getElementById('v-party');
    const amountEl   = document.getElementById('v-amount');
    const gstEl      = document.getElementById('v-gst');
    const discountEl = document.getElementById('v-discount');
    const statusEl   = document.getElementById('v-status');

    typeEl.value     = normaliseType(record.voucher_type);
    dateEl.value     = toInputDate(record.date);
    noEl.value       = (record.voucher_no && record.voucher_no !== 'NA') ? record.voucher_no : '';
    partyEl.value    = (record.party && record.party !== 'NA') ? record.party : '';
    amountEl.value   = (record.amount  !== undefined && record.amount  !== 0) ? record.amount  : '';
    gstEl.value      = (record.gst_amount !== undefined && record.gst_amount !== 0) ? record.gst_amount : '';
    if (discountEl) discountEl.value = (record.discount !== undefined && record.discount !== 'None' && record.discount !== null) ? record.discount : 0;
    statusEl.value   = normaliseStatus(record.status);
    setItemsInForm(record.items);

    var fields = [typeEl, dateEl, noEl, partyEl, amountEl, gstEl, discountEl, statusEl].filter(Boolean);
    fields.forEach(function(el) {
        el.style.transition  = 'box-shadow 0.3s ease, border-color 0.3s ease';
        el.style.borderColor = '#10B981';
        el.style.boxShadow   = '0 0 0 2px rgba(16, 185, 129, 0.3)';
        setTimeout(function() {
            el.style.borderColor = '';
            el.style.boxShadow   = '';
        }, 2000);
    });
}

function buildPayloadFromForm() {
    let items = getItemsFromForm();
    if (!items || items.length === 0) {
        items = [{ item_name: 'General Item', qty: 1, rate: parseFloat(document.getElementById('v-amount').value) || 0 }];
    }
    const discountVal = parseFloat(document.getElementById('v-discount')?.value) || 0;
    return {
        voucher_type: document.getElementById('v-type').value,
        date:         document.getElementById('v-date').value,
        voucher_no:   document.getElementById('v-no').value,
        party:        document.getElementById('v-party').value,
        items:        items,
        amount:       parseFloat(document.getElementById('v-amount').value) || 0,
        gst_amount:   parseFloat(document.getElementById('v-gst').value) || 0,
        discount:     discountVal,
        status:       document.getElementById('v-status').value,
    };
}

function buildPayload(rec) {
    let items = [];
    if (Array.isArray(rec.items) && rec.items.length > 0) {
        items = rec.items.map(i => {
            const mapped = {
                item_name: String(i.item_name || i.name || i.itemName || 'Item'),
                qty: parseInt(i.qty !== undefined ? i.qty : (i.quantity || 1), 10) || 1,
                rate: parseFloat(i.rate !== undefined ? i.rate : (i.price || 0)) || 0
            };
            const hsnVal = i.hsn_code ?? i.hsn ?? i.hsn_sac_code;
            if (hsnVal !== undefined && hsnVal !== null && String(hsnVal).trim() !== '' && String(hsnVal).trim().toUpperCase() !== 'NA') {
                mapped.hsn_code = String(hsnVal).trim();
            }
            const gstVal = i.gst_rate ?? i.tax_rate;
            if (gstVal !== undefined && gstVal !== null && !isNaN(parseFloat(gstVal))) {
                mapped.gst_rate = parseFloat(gstVal);
            }
            const unitVal = i.unit ?? i.uom;
            if (unitVal !== undefined && unitVal !== null && String(unitVal).trim() !== '' && String(unitVal).trim().toUpperCase() !== 'NA') {
                mapped.unit = String(unitVal).trim();
            }
            if (i.godown) mapped.godown = i.godown;
            return mapped;
        });
    } else {
        items = [{ item_name: 'General Item', qty: 1, rate: (rec.amount !== undefined) ? parseFloat(rec.amount) : 0 }];
    }

    let disc = 0;
    if (rec.discount !== undefined && rec.discount !== "None" && rec.discount !== null) {
        disc = typeof rec.discount === 'number' ? rec.discount : (parseFloat(rec.discount) || 0);
    }

    return {
        voucher_type: normaliseType(rec.voucher_type),
        date:         toInputDate(rec.date),
        voucher_no:   (rec.voucher_no && rec.voucher_no !== 'NA') ? rec.voucher_no : ('VCH-' + Date.now()),
        party:        (rec.party && rec.party !== 'NA') ? rec.party : 'NA',
        items:        items,
        amount:       (rec.amount !== undefined) ? parseFloat(rec.amount) : 0,
        gst_amount:   (rec.gst_amount !== undefined) ? parseFloat(rec.gst_amount) : 0,
        discount:     disc,
        status:       normaliseStatus(rec.status),
        file_key:     rec.file_key || null,
        meta_type:    rec.meta_type || null,
        meta:         rec.meta || null,
    };
}

/* ------------------------------------------------------------------ */
/*  Duplicate Voucher Keyword & Fuzzy Check                           */
/* ------------------------------------------------------------------ */
function _normVchText(str) {
    return String(str || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function _vchTokens(str) {
    const stop = new Set(['pvt', 'ltd', 'llp', 'inc', 'co', 'corp', 'the', 'and', 'of', 'for', 'na', 'general', 'item']);
    return new Set(_normVchText(str).split(/\s+/).filter(t => t.length >= 2 && !stop.has(t)));
}

function _tokenJaccard(a, b) {
    const ta = _vchTokens(a);
    const tb = _vchTokens(b);
    if (ta.size === 0 || tb.size === 0) return 0;
    let inter = 0;
    ta.forEach(t => { if (tb.has(t)) inter++; });
    return inter / (ta.size + tb.size - inter);
}

function _bigramSimilarity(a, b) {
    const sa = _normVchText(a).replace(/\s+/g, '');
    const sb = _normVchText(b).replace(/\s+/g, '');
    if (!sa || !sb) return 0;
    if (sa === sb) return 1;
    if (sa.length < 2 || sb.length < 2) return sa === sb ? 1 : 0;

    const mapA = new Map();
    for (let i = 0; i < sa.length - 1; i++) {
        const bg = sa.slice(i, i + 2);
        mapA.set(bg, (mapA.get(bg) || 0) + 1);
    }
    let inter = 0;
    for (let i = 0; i < sb.length - 1; i++) {
        const bg = sb.slice(i, i + 2);
        const cnt = mapA.get(bg) || 0;
        if (cnt > 0) {
            inter++;
            mapA.set(bg, cnt - 1);
        }
    }
    return (2 * inter) / ((sa.length - 1) + (sb.length - 1));
}

function _itemsKeywordOverlap(itemsA, itemsB) {
    const textA = (Array.isArray(itemsA) ? itemsA : []).map(i => i.item_name || i.name || i.itemName || '').join(' ');
    const textB = (Array.isArray(itemsB) ? itemsB : []).map(i => i.item_name || i.name || i.itemName || '').join(' ');
    return _tokenJaccard(textA, textB);
}

function findDuplicateVouchers(candidates, existingList) {
    const matches = [];
    if (!Array.isArray(candidates) || !Array.isArray(existingList) || existingList.length === 0) {
        return matches;
    }

    candidates.forEach(cand => {
        const candNo = _normVchText(cand.voucher_no);
        const candParty = cand.party || '';
        const candDate = toInputDate(cand.date);
        const candAmt = parseFloat(cand.amount) || 0;
        const candType = (cand.voucher_type || '').trim().toLowerCase();

        let bestMatch = null;
        let bestReason = '';

        for (const ex of existingList) {
            const exNo = _normVchText(ex.voucher_no);
            const exParty = ex.party || '';
            const exDate = toInputDate(ex.date);
            const exAmt = parseFloat(ex.amount) || 0;
            const exType = (ex.voucher_type || '').trim().toLowerCase();

            // 1. Exact normalized voucher number match
            if (candNo && exNo && candNo === exNo) {
                bestMatch = ex;
                bestReason = `Exact Voucher No. match (${ex.voucher_no})`;
                break;
            }

            const vnoSim = (candNo && exNo) ? _bigramSimilarity(candNo, exNo) : 0;
            const partySim = Math.max(_bigramSimilarity(candParty, exParty), _tokenJaccard(candParty, exParty));
            const maxAmt = Math.max(candAmt, exAmt, 1);
            const sameAmt = Math.abs(candAmt - exAmt) <= Math.max(1, 0.02 * maxAmt);
            const sameDate = Boolean(candDate && exDate && candDate === exDate);
            const sameType = !candType || !exType || candType === exType;
            const itemOverlap = _itemsKeywordOverlap(cand.items, ex.items);

            if (vnoSim >= 0.85 && (partySim >= 0.6 || sameAmt)) {
                bestMatch = ex;
                bestReason = `Similar Voucher No. (${ex.voucher_no})`;
                break;
            }

            if (sameType && partySim >= 0.72 && sameAmt && (sameDate || itemOverlap >= 0.5 || partySim >= 0.88)) {
                bestMatch = ex;
                bestReason = sameDate
                    ? 'Matching party, amount & date'
                    : (itemOverlap >= 0.5 ? 'Matching party, amount & line items' : 'Matching party & amount');
                break;
            }
        }

        if (bestMatch) {
            matches.push({ candidate: cand, matched: bestMatch, reason: bestReason });
        }
    });

    return matches;
}

function confirmDuplicateVoucherModal(duplicates) {
    return new Promise((resolve) => {
        const modal = document.getElementById('duplicate-voucher-modal');
        const msgEl = document.getElementById('dup-voucher-message');
        const listEl = document.getElementById('dup-voucher-matches');
        const closeBtn = document.getElementById('dup-voucher-close-btn');
        const cancelBtn = document.getElementById('dup-voucher-cancel-btn');
        const proceedBtn = document.getElementById('dup-voucher-proceed-btn');

        if (!modal || !proceedBtn || !cancelBtn) {
            resolve(true);
            return;
        }

        if (msgEl) {
            msgEl.textContent = duplicates.length === 1
                ? 'A similar voucher already exists in your ledger. Would you still like to proceed with adding this voucher?'
                : `${duplicates.length} vouchers match existing records in your ledger. Would you still like to proceed?`;
        }

        if (listEl) {
            listEl.innerHTML = duplicates.slice(0, 5).map(({ matched, reason }) => `
                <div style="padding:10px 12px;border-radius:8px;background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.28);display:flex;justify-content:space-between;align-items:center;gap:10px;">
                    <div style="min-width:0;">
                        <div style="font-size:12.5px;font-weight:700;color:var(--color-text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                            ${escHtml(matched.voucher_no || 'Voucher')} · ${escHtml(matched.party || 'Unknown Party')}
                        </div>
                        <div style="font-size:11px;color:var(--color-text-muted);margin-top:2px;">
                            ${escHtml(reason)} · ${displayDate(matched.date)} · ${escHtml(matched.voucher_type || '')}
                        </div>
                    </div>
                    <div style="font-size:12.5px;font-weight:700;color:#F59E0B;flex-shrink:0;">
                        ${formatCurrency(matched.amount || 0)}
                    </div>
                </div>
            `).join('');
        }

        const cleanup = (result) => {
            modal.classList.remove('show');
            closeBtn?.removeEventListener('click', onCancel);
            cancelBtn.removeEventListener('click', onCancel);
            proceedBtn.removeEventListener('click', onProceed);
            modal.removeEventListener('click', onOverlayClick);
            document.removeEventListener('keydown', onKeyDown);
            resolve(result);
        };

        const onCancel = () => cleanup(false);
        const onProceed = () => cleanup(true);
        const onOverlayClick = (e) => { if (e.target === modal) cleanup(false); };
        const onKeyDown = (e) => { if (e.key === 'Escape') cleanup(false); };

        closeBtn?.addEventListener('click', onCancel);
        cancelBtn.addEventListener('click', onCancel);
        proceedBtn.addEventListener('click', onProceed);
        modal.addEventListener('click', onOverlayClick);
        document.addEventListener('keydown', onKeyDown);

        modal.classList.add('show');
    });
}

/* ------------------------------------------------------------------ */
/*  Form submission → POST /add-voucher → refresh table                 */
/* ------------------------------------------------------------------ */
newVoucherForm.addEventListener('submit', async function(e) {
    e.preventDefault();

    const submitBtn = newVoucherForm.querySelector('.btn-modal-submit');
    const isMultiple = document.getElementById('v-multiple-records')?.checked;

    if (editingVoucherId === null) {
        if (isMultiple && extractedRecords.length === 0) {
            showToast('Please upload a document for OCR first.', 'warning');
            return;
        }
        const candidates = isMultiple ? extractedRecords.map(buildPayload) : [buildPayloadFromForm()];
        const duplicates = findDuplicateVouchers(candidates, vouchers);
        if (duplicates.length > 0) {
            const shouldProceed = await confirmDuplicateVoucherModal(duplicates);
            if (!shouldProceed) return;
        }
    }

    const _vb = window.VyomButton;
    if (_vb) {
        _vb.setLoading(submitBtn, 'Saving…');
    } else {
        submitBtn.disabled    = true;
        submitBtn.textContent = 'Saving…';
    }

    if (editingVoucherId !== null) {
        const payload = buildPayloadFromForm();

        try {
            const authHeaders = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
            const res = await fetch(window.API_BASE + '/vouchers/' + editingVoucherId, {
                method:  'PUT',
                credentials: 'include',
                headers: Object.assign({ 'Content-Type': 'application/json' }, authHeaders),
                body:    JSON.stringify(payload),
            });

            if (!res.ok) {
                const errText = await res.text();
                throw new Error('Server error ' + res.status + ': ' + errText);
            }

            const saved = await res.json();
            const idx = vouchers.findIndex(v => (v.id || v.voucher_no) == editingVoucherId);
            if (idx !== -1) {
                vouchers[idx] = saved;
            }

            renderVouchers();
            updateMetrics();
            closeModal();
        } catch (err) {
            console.error('[EditVoucher] Error:', err);
            notify('Failed to update voucher: ' + (err.message || 'Unknown error'), 'error');
        } finally {
            if (window.VyomButton) window.VyomButton.reset(submitBtn);
            else {
                submitBtn.disabled    = false;
                submitBtn.textContent = 'Create Voucher';
            }
        }
        return;
    }

    if (isMultiple) {
        if (extractedRecords.length === 0) {
            showToast('Please upload a document for OCR first.', 'warning');
            submitBtn.disabled    = false;
            submitBtn.textContent = 'Create Voucher';
            return;
        }

        try {
            submitBtn.textContent = `Adding ${extractedRecords.length} Voucher(s)...`;

            const payloads = extractedRecords.map(buildPayload);
            const addAuthHeaders = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
            const res = await fetch(window.API_BASE + '/add-voucher', {
                method:  'POST',
                credentials: 'include',
                headers: Object.assign({ 'Content-Type': 'application/json' }, addAuthHeaders),
                body:    JSON.stringify(payloads),
            });

            if (!res.ok) {
                const errText = await res.text();
                throw new Error('Server error ' + res.status + ': ' + errText);
            }

            const savedList = await res.json();
            if (Array.isArray(savedList)) {
                savedList.forEach(saved => vouchers.unshift(saved));
            } else if (savedList && typeof savedList === 'object') {
                vouchers.unshift(savedList);
            }

            renderVouchers();
            updateMetrics();
            closeModal();

            const countAdded = Array.isArray(savedList) ? savedList.length : payloads.length;
            if (window.VyomPrompt) {
                window.VyomPrompt.alert(`Successfully created and appended ${countAdded} vouchers!`, { title: 'Batch Vouchers Added', type: 'success' });
            } else {
                showToast(`Successfully added ${countAdded} vouchers!`, 'success');
            }

        } catch (err) {
            console.error('[AddVoucher] Error:', err);
            // Fallback local prepend so user doesn't lose data
            extractedRecords.forEach((rec, idx) => {
                vouchers.unshift({ ...buildPayload(rec), id: Date.now() + idx });
            });
            renderVouchers();
            updateMetrics();
            closeModal();
            showToast(`Vouchers created: ${extractedRecords.length} added.`, 'info');
        } finally {
            if (window.VyomButton) window.VyomButton.reset(submitBtn);
            else {
                submitBtn.disabled    = false;
                submitBtn.textContent = 'Create Voucher';
            }
        }
        return;
    }

    const payload = buildPayloadFromForm();

    if (ocrTriggered) {
        try {
            const uploadAuthHeaders2 = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
            const response = await fetch(window.API_BASE + '/upload-to-AWS', {
                method: 'POST',
                credentials: 'include',
                headers: Object.assign({ 'Schema': 'voucher' }, uploadAuthHeaders2)
            });
            
            if (!response.ok) {
                const errText = await response.text();
                throw new Error('Server error ' + response.status + ': ' + errText);
            }

            const addAuthHeaders2 = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
            const res = await fetch(window.API_BASE + '/add-voucher', {
                method:  'POST',
                credentials: 'include',
                headers: Object.assign({ 'Content-Type': 'application/json' }, addAuthHeaders2),
                body:    JSON.stringify([payload]),
            });

            if (!res.ok) {
                const errText = await res.text();
                throw new Error('Server error ' + res.status + ': ' + errText);
            }

            const savedList = await res.json();
            const saved = Array.isArray(savedList) ? savedList[0] : savedList;
            vouchers.unshift(saved);
            renderVouchers();
            updateMetrics();
            closeModal();

        } catch (err) {
            console.error('[AddVoucher] Error:', err);
            vouchers.unshift({ ...payload, id: Date.now() });
            renderVouchers();
            updateMetrics();
            closeModal();
        } finally {
            if (window.VyomButton) window.VyomButton.reset(submitBtn);
            else {
                submitBtn.disabled    = false;
                submitBtn.textContent = 'Create Voucher';
            }
        }
    } else {
        try {
            const addAuthHeaders3 = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
            const res = await fetch(window.API_BASE + '/add-voucher', {
                method:  'POST',
                credentials: 'include',
                headers: Object.assign({ 'Content-Type': 'application/json' }, addAuthHeaders3),
                body:    JSON.stringify([payload]),
            });

            if (!res.ok) {
                const errText = await res.text();
                throw new Error('Server error ' + res.status + ': ' + errText);
            }

            const savedList = await res.json();
            const saved = Array.isArray(savedList) ? savedList[0] : savedList;
            vouchers.unshift(saved);
            renderVouchers();
            updateMetrics();
            closeModal();

        } catch (err) {
            console.error('[AddVoucher] Error:', err);
            vouchers.unshift({ ...payload, id: Date.now() });
            renderVouchers();
            updateMetrics();
            closeModal();
        } finally {
            if (window.VyomButton) window.VyomButton.reset(submitBtn);
            else {
                submitBtn.disabled    = false;
                submitBtn.textContent = 'Create Voucher';
            }
        }
    }
});

/* ------------------------------------------------------------------ */
/*  Record Actions & Dropdown Controls                                */
/* ------------------------------------------------------------------ */
function closeAllActionDropdowns(exceptId) {
    document.querySelectorAll('.action-dropdown').forEach(d => {
        if (!exceptId || d.id !== 'dropdown-' + exceptId) {
            d.classList.remove('show');
        }
    });
    document.querySelectorAll('.gallery-card.dropdown-open').forEach(card => {
        if (!exceptId || !card.querySelector('#dropdown-' + exceptId + '.show')) {
            card.classList.remove('dropdown-open');
        }
    });
}

window.toggleDropdown = function(event, id) {
    event.stopPropagation();
    const dropdown = document.getElementById('dropdown-' + id);
    const willOpen = dropdown ? !dropdown.classList.contains('show') : false;
    closeAllActionDropdowns(willOpen ? id : null);
    if (dropdown) {
        dropdown.classList.toggle('show', willOpen);
        const card = dropdown.closest('.gallery-card');
        if (card) card.classList.toggle('dropdown-open', willOpen);
    }
};

window.triggerEditVoucher = function(id) {
    const record = vouchers.find(v => (v.id || v.voucher_no) == id);
    if (record) {
        openModal(record);
    }
    closeAllActionDropdowns();
};

async function showReconciliationConfirm(message, onConfirm) {
    if (window.VyomPrompt) {
        const ok = await window.VyomPrompt.confirm(message, {
            title: 'Reconciliation Linked',
            confirmText: 'Proceed & Delete',
            type: 'danger'
        });
        if (ok) onConfirm();
        return;
    }
    const overlay = document.createElement('div');
    overlay.style.cssText = `
        position: fixed;
        top: 0; left: 0;
        width: 100vw; height: 100vh;
        background: rgba(8, 12, 24, 0.75);
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 9999;
        opacity: 0;
        transition: opacity 0.25s cubic-bezier(0.16, 1, 0.3, 1);
    `;
    
    const card = document.createElement('div');
    card.style.cssText = `
        background: var(--color-bg-card, rgba(30, 41, 59, 0.55));
        border: 1px solid rgba(255,255,255,0.1);
        border-radius: 16px;
        box-shadow: 0 24px 60px rgba(0,0,0,0.45);
        width: 420px;
        max-width: 90%;
        padding: 24px;
        color: var(--color-text-primary, #f8fafc);
        transform: scale(0.92) translateY(10px);
        transition: transform 0.25s cubic-bezier(0.16, 1, 0.3, 1);
        display: flex;
        flex-direction: column;
        gap: 16px;
    `;
    
    card.innerHTML = `
        <h3 style="font-size: 16px; font-weight: 700; display: flex; align-items: center; gap: 8px; color: var(--color-text-primary, #f8fafc); margin: 0;">
            <i class="ti ti-alert-triangle" style="color: #EF4444; font-size: 20px;"></i> Reconciled Record Deletion
        </h3>
        <p style="font-size: 13px; color: var(--color-text-secondary, #94a3b8); line-height: 1.5; margin: 0;">
            ${message}
        </p>
        <div style="display: flex; justify-content: flex-end; gap: 12px; margin-top: 8px;">
            <button id="cancel-recon-btn" style="padding: 8px 16px; font-size: 13px; cursor: pointer; border-radius: 8px; font-weight: 600; background: transparent; border: 1px solid rgba(255,255,255,0.15); color: var(--color-text-secondary);">Cancel</button>
            <button id="confirm-recon-btn" style="padding: 8px 16px; font-size: 13px; cursor: pointer; border-radius: 8px; font-weight: 600; background: #EF4444; border: none; color: #fff;">Delete Reconciled Record</button>
        </div>
    `;
    
    overlay.appendChild(card);
    document.body.appendChild(overlay);
    
    requestAnimationFrame(() => {
        overlay.style.opacity = '1';
        card.style.transform = 'scale(1) translateY(0)';
    });
    
    const close = () => {
        overlay.style.opacity = '0';
        card.style.transform = 'scale(0.92) translateY(10px)';
        setTimeout(() => overlay.remove(), 250);
    };
    
    overlay.querySelector('#cancel-recon-btn').addEventListener('click', close);
    overlay.querySelector('#confirm-recon-btn').addEventListener('click', () => {
        close();
        onConfirm();
    });
}

window.triggerRemoveVoucher = async function(id) {
    const record = vouchers.find(v => (v.id || v.voucher_no) == id);
    if (!record) return;

    try {
        const brsAuthHeaders = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        const brsRes = await fetch(window.API_BASE + '/BRS', { credentials: 'include', headers: brsAuthHeaders });
        let matchedBrs = null;
        if (brsRes.ok) {
            const brsRecords = await brsRes.json();
            matchedBrs = brsRecords.find(r => r.voucher_no === record.voucher_no);
        }

        const deleteAction = async () => {
            if (matchedBrs) {
                try {
                    await fetch(window.API_BASE + '/BRS/' + matchedBrs.id, { method: 'DELETE', credentials: 'include', headers: brsAuthHeaders });
                } catch (e) {
                    console.error('Failed to delete BRS record:', e);
                }
            }
            fetch(window.API_BASE + '/vouchers/' + id, {
                method: 'DELETE',
                credentials: 'include',
                headers: brsAuthHeaders
            }).then(res => {
                if (res.ok) {
                    vouchers = vouchers.filter(v => (v.id || v.voucher_no) != id);
                    renderVouchers();
                    updateMetrics();
                    if (typeof showToast === 'function') {
                        showToast('Voucher and associated reconciliation records deleted successfully', 'success');
                    }
                } else {
                    notify('Failed to delete voucher from database.', 'error');
                }
            }).catch(err => {
                console.error('Delete failed:', err);
                vouchers = vouchers.filter(v => (v.id || v.voucher_no) != id);
                renderVouchers();
                updateMetrics();
            });
        };

        if (matchedBrs) {
            const confirmed = window.VyomPrompt ? await window.VyomPrompt.confirm(
                `This voucher is reconciled under BRS entry #${matchedBrs.transaction_id}. Deleting it will automatically delete the corresponding bank reconciliation. Do you want to proceed?`,
                { title: 'Reconciled Voucher', confirmText: 'Proceed & Delete', type: 'danger' }
            ) : confirm(`This voucher is reconciled under BRS entry #${matchedBrs.transaction_id}. Deleting it will automatically delete the corresponding bank reconciliation. Do you want to proceed?`);
            if (confirmed) deleteAction();
        } else {
            const confirmed = window.VyomPrompt ? await window.VyomPrompt.confirm(
                'Are you sure you want to remove this voucher record?',
                { title: 'Delete Voucher', confirmText: 'Delete Record', type: 'danger' }
            ) : confirm('Are you sure you want to remove this voucher record?');
            if (confirmed) {
                deleteAction();
            }
        }
    } catch (err) {
        console.error('Check BRS failed:', err);
        const confirmed = window.VyomPrompt ? await window.VyomPrompt.confirm(
            'Are you sure you want to remove this voucher record?',
            { title: 'Delete Voucher', confirmText: 'Delete Record', type: 'danger' }
        ) : confirm('Are you sure you want to remove this voucher record?');
        if (confirmed) {
            const fallbackAuthHeaders = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
            fetch(window.API_BASE + '/vouchers/' + id, { method: 'DELETE', credentials: 'include', headers: fallbackAuthHeaders }).then(res => {
                if (res.ok) {
                    vouchers = vouchers.filter(v => (v.id || v.voucher_no) != id);
                    renderVouchers();
                    updateMetrics();
                }
            });
        }
    }
    closeAllActionDropdowns();
};

document.addEventListener('click', function() {
    closeAllActionDropdowns();
});

/* ================================================================== */
/*  Voucher Export Feature (CSV & PDF with multi-field filtering)     */
/* ================================================================== */

let selectedExportFormat = 'csv';

const exportModal = document.getElementById('export-vouchers-modal');
const exportBtn = document.getElementById('export-vouchers-btn');
const exportCloseBtn = document.getElementById('export-modal-close-btn');
const exportCancelBtn = document.getElementById('export-modal-cancel-btn');
const exportConfirmBtn = document.getElementById('export-modal-confirm-btn');
const exportResetBtn = document.getElementById('export-reset-filters-btn');

const formatCardCsv = document.getElementById('format-card-csv');
const formatCardPdf = document.getElementById('format-card-pdf');
const exportFormatBadge = document.getElementById('export-format-badge');

const exportFilterDateFrom = document.getElementById('export-filter-date-from');
const exportFilterDateTo = document.getElementById('export-filter-date-to');
const exportFilterParty = document.getElementById('export-filter-party');
const exportFilterMin = document.getElementById('export-filter-amount-min');
const exportFilterMax = document.getElementById('export-filter-amount-max');
const exportFilterType = document.getElementById('export-filter-type');
const exportFilterStatus = document.getElementById('export-filter-status');

function setExportFormat(format) {
    selectedExportFormat = format;
    if (format === 'csv') {
        if (formatCardCsv) {
            formatCardCsv.classList.add('active');
            const radio = formatCardCsv.querySelector('.export-format-radio');
            if (radio) radio.innerHTML = '<i class="ti ti-circle-check-filled"></i>';
        }
        if (formatCardPdf) {
            formatCardPdf.classList.remove('active');
            const radio = formatCardPdf.querySelector('.export-format-radio');
            if (radio) radio.innerHTML = '<i class="ti ti-circle"></i>';
        }
        if (exportFormatBadge) {
            exportFormatBadge.textContent = 'CSV';
            exportFormatBadge.style.background = 'rgba(37, 99, 235, 0.2)';
            exportFormatBadge.style.color = '#2563EB';
        }
    } else {
        if (formatCardPdf) {
            formatCardPdf.classList.add('active');
            const radio = formatCardPdf.querySelector('.export-format-radio');
            if (radio) radio.innerHTML = '<i class="ti ti-circle-check-filled"></i>';
        }
        if (formatCardCsv) {
            formatCardCsv.classList.remove('active');
            const radio = formatCardCsv.querySelector('.export-format-radio');
            if (radio) radio.innerHTML = '<i class="ti ti-circle"></i>';
        }
        if (exportFormatBadge) {
            exportFormatBadge.textContent = 'PDF';
            exportFormatBadge.style.background = 'rgba(239, 68, 68, 0.2)';
            exportFormatBadge.style.color = '#EF4444';
        }
    }
}

if (formatCardCsv) {
    formatCardCsv.addEventListener('click', () => setExportFormat('csv'));
}
if (formatCardPdf) {
    formatCardPdf.addEventListener('click', () => setExportFormat('pdf'));
}

function getFilteredExportRecords() {
    const dateFrom = exportFilterDateFrom ? exportFilterDateFrom.value : '';
    const dateTo = exportFilterDateTo ? exportFilterDateTo.value : '';
    const partyQuery = exportFilterParty ? (exportFilterParty.value || '').trim().toLowerCase() : '';
    const minVal = exportFilterMin ? exportFilterMin.value.trim() : '';
    const maxVal = exportFilterMax ? exportFilterMax.value.trim() : '';
    const typeVal = exportFilterType ? exportFilterType.value : 'All';
    const statusVal = exportFilterStatus ? exportFilterStatus.value : 'All';

    return vouchers.filter(function(v) {
        // Date range
        const rowDate = toInputDate(v.date);
        if (dateFrom && rowDate < dateFrom) return false;
        if (dateTo && rowDate > dateTo) return false;

        // Party / Voucher No / Search Target
        if (partyQuery) {
            const target = ((v.party || '') + ' ' + (v.voucher_no || '')).toLowerCase();
            if (!target.includes(partyQuery)) return false;
        }

        // Price / Amount Range
        const amt = parseFloat(v.amount) || 0;
        if (minVal !== '' && !isNaN(minVal) && amt < parseFloat(minVal)) return false;
        if (maxVal !== '' && !isNaN(maxVal) && amt > parseFloat(maxVal)) return false;

        // Type
        if (typeVal && typeVal !== 'All') {
            if ((v.voucher_type || '').toLowerCase() !== typeVal.toLowerCase()) return false;
        }

        // Status
        if (statusVal && statusVal !== 'All') {
            if ((v.status || '').toLowerCase() !== statusVal.toLowerCase()) return false;
        }

        return true;
    });
}

function updateExportPreview() {
    const filtered = getFilteredExportRecords();
    const countEl = document.getElementById('export-preview-count');
    const amountEl = document.getElementById('export-preview-amount');

    const totalVal = filtered.reduce((acc, v) => {
        return acc + (parseFloat(v.amount) || 0) + (parseFloat(v.gst_amount) || 0);
    }, 0);

    if (countEl) {
        countEl.textContent = `${filtered.length} voucher${filtered.length === 1 ? '' : 's'} selected`;
    }
    if (amountEl) {
        amountEl.textContent = `Total Value: ${formatCurrency(totalVal)}`;
    }

    if (exportConfirmBtn) {
        if (filtered.length === 0) {
            exportConfirmBtn.disabled = true;
            exportConfirmBtn.style.opacity = '0.5';
            exportConfirmBtn.style.cursor = 'not-allowed';
        } else {
            exportConfirmBtn.disabled = false;
            exportConfirmBtn.style.opacity = '1';
            exportConfirmBtn.style.cursor = 'pointer';
        }
    }
}

function getAppliedFilterSummary() {
    const parts = [];
    const dateFrom = exportFilterDateFrom?.value;
    const dateTo = exportFilterDateTo?.value;
    const party = exportFilterParty?.value?.trim();
    const minVal = exportFilterMin?.value?.trim();
    const maxVal = exportFilterMax?.value?.trim();
    const typeVal = exportFilterType?.value;
    const statusVal = exportFilterStatus?.value;

    if (dateFrom || dateTo) parts.push(`Date: ${dateFrom || 'Start'} to ${dateTo || 'Present'}`);
    if (party) parts.push(`Search: "${party}"`);
    if (minVal !== '' || maxVal !== '') parts.push(`Amount: ₹${minVal || '0'} – ₹${maxVal || '∞'}`);
    if (typeVal && typeVal !== 'All') parts.push(`Type: ${typeVal}`);
    if (statusVal && statusVal !== 'All') parts.push(`Status: ${statusVal}`);

    return parts.length > 0 ? parts.join(' | ') : 'All Vouchers';
}

function openExportModal() {
    if (!exportModal) return;

    // Pre-populate with current table filters if active
    const currentSearch = (document.getElementById('search-input')?.value || '').trim();
    const currentType = document.getElementById('filter-type')?.value || 'All Types';

    if (exportFilterParty && currentSearch) {
        exportFilterParty.value = currentSearch;
    }
    if (exportFilterType && currentType !== 'All Types') {
        exportFilterType.value = currentType;
    }

    updateExportPreview();
    exportModal.classList.add('show');
}

function closeExportModal() {
    if (exportModal) exportModal.classList.remove('show');
}

function resetExportFilters() {
    if (exportFilterDateFrom) exportFilterDateFrom.value = '';
    if (exportFilterDateTo) exportFilterDateTo.value = '';
    if (exportFilterParty) exportFilterParty.value = '';
    if (exportFilterMin) exportFilterMin.value = '';
    if (exportFilterMax) exportFilterMax.value = '';
    if (exportFilterType) exportFilterType.value = 'All';
    if (exportFilterStatus) exportFilterStatus.value = 'All';
    updateExportPreview();
}

// Bind input change events for live preview
[
    exportFilterDateFrom,
    exportFilterDateTo,
    exportFilterParty,
    exportFilterMin,
    exportFilterMax,
    exportFilterType,
    exportFilterStatus
].forEach(input => {
    if (input) {
        input.addEventListener('input', updateExportPreview);
        input.addEventListener('change', updateExportPreview);
    }
});

if (exportBtn) exportBtn.addEventListener('click', openExportModal);
if (exportCloseBtn) exportCloseBtn.addEventListener('click', closeExportModal);
if (exportCancelBtn) exportCancelBtn.addEventListener('click', closeExportModal);
if (exportResetBtn) exportResetBtn.addEventListener('click', resetExportFilters);

if (exportModal) {
    exportModal.addEventListener('click', function(e) {
        if (e.target === exportModal) closeExportModal();
    });
}

document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape' && exportModal && exportModal.classList.contains('show')) {
        closeExportModal();
    }
});

/* ------------------------------------------------------------------ */
/*  Export Generators (CSV & PDF with automatic download)              */
/* ------------------------------------------------------------------ */

function triggerBrowserDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.style.display = 'none';
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportVouchersToCSV(records, filterSummary) {
    const escapeCsv = (val) => {
        if (val === null || val === undefined) return '""';
        const s = String(val);
        if (s.includes('"') || s.includes(',') || s.includes('\n') || s.includes('\r')) {
            return `"${s.replace(/"/g, '""')}"`;
        }
        return `"${s}"`;
    };

    const headers = [
        'Voucher No',
        'Date',
        'Type',
        'Party Name',
        'Base Amount (INR)',
        'GST Amount (INR)',
        'Discount (INR)',
        'Total Amount (INR)',
        'Status',
        'Items Detail'
    ];

    const lines = [];
    lines.push(escapeCsv('VYOM+ VOUCHERS LEDGER EXPORT'));
    lines.push(escapeCsv('Generated: ' + new Date().toLocaleString('en-IN') + ' | ' + filterSummary));
    lines.push('');
    lines.push(headers.map(escapeCsv).join(','));

    let totalBase = 0;
    let totalGst = 0;
    let totalDiscount = 0;
    let totalOverall = 0;

    records.forEach(v => {
        const base = parseFloat(v.amount) || 0;
        const gst = parseFloat(v.gst_amount) || 0;
        const disc = parseFloat(v.discount) || 0;
        const total = base + gst;

        totalBase += base;
        totalGst += gst;
        totalDiscount += disc;
        totalOverall += total;

        let itemsSummary = '';
        if (Array.isArray(v.items) && v.items.length > 0) {
            itemsSummary = v.items.map(it => {
                const name = it.item_name || it.name || 'Item';
                const qty = it.qty !== undefined ? it.qty : (it.quantity || 1);
                const rate = it.rate !== undefined ? it.rate : (it.price || 0);
                return `${name} (Qty ${qty} @ ${rate})`;
            }).join('; ');
        }

        lines.push([
            escapeCsv(v.voucher_no || ''),
            escapeCsv(v.date || ''),
            escapeCsv(v.voucher_type || ''),
            escapeCsv(v.party || ''),
            escapeCsv(base.toFixed(2)),
            escapeCsv(gst.toFixed(2)),
            escapeCsv(disc.toFixed(2)),
            escapeCsv(total.toFixed(2)),
            escapeCsv(v.status || ''),
            escapeCsv(itemsSummary)
        ].join(','));
    });

    // Total row
    lines.push([
        escapeCsv(`Total (${records.length} vouchers)`),
        escapeCsv(''),
        escapeCsv(''),
        escapeCsv(''),
        escapeCsv(totalBase.toFixed(2)),
        escapeCsv(totalGst.toFixed(2)),
        escapeCsv(totalDiscount.toFixed(2)),
        escapeCsv(totalOverall.toFixed(2)),
        escapeCsv(''),
        escapeCsv('')
    ].join(','));

    const csvContent = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const nowStr = new Date().toISOString().slice(0, 10);
    triggerBrowserDownload(blob, `vouchers_export_${nowStr}.csv`);
}

function exportVouchersToPDF(records, filterSummary) {
    try {
        if (!window.jspdf || !window.jspdf.jsPDF) {
            throw new Error('jsPDF library is not loaded');
        }
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF({
            orientation: 'landscape',
            unit: 'mm',
            format: 'a4'
        });

        const tableCols = [
            { header: 'Voucher No', dataKey: 'no' },
            { header: 'Date', dataKey: 'date' },
            { header: 'Type', dataKey: 'type' },
            { header: 'Party Name', dataKey: 'party' },
            { header: 'Status', dataKey: 'status' },
            { header: 'Amount (INR)', dataKey: 'amount' },
            { header: 'GST (INR)', dataKey: 'gst' },
            { header: 'Total (INR)', dataKey: 'total' }
        ];

        let sumBase = 0;
        let sumGst = 0;
        let sumTotal = 0;

        const tableRows = records.map(v => {
            const b = parseFloat(v.amount) || 0;
            const g = parseFloat(v.gst_amount) || 0;
            const t = b + g;
            sumBase += b;
            sumGst += g;
            sumTotal += t;

            return {
                no: v.voucher_no || '—',
                date: displayDate(v.date),
                type: v.voucher_type || '—',
                party: v.party || '—',
                status: (v.status || 'pending').toUpperCase(),
                amount: b.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
                gst: g.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
                total: t.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
            };
        });

        // Document Title & Metadata
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(16);
        doc.setTextColor(37, 99, 235);
        doc.text('VYOM+ VOUCHERS LEDGER REPORT', 14, 15);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(100, 116, 139);
        const genTime = new Date().toLocaleString('en-IN');
        doc.text(`Generated: ${genTime} | Total Records: ${records.length}`, 14, 21);
        doc.text(`Applied Filters: ${filterSummary}`, 14, 26);

        // Render Table via autoTable
        doc.autoTable({
            columns: tableCols,
            body: tableRows,
            startY: 30,
            theme: 'grid',
            styles: {
                fontSize: 8.5,
                cellPadding: 2.8,
                overflow: 'linebreak',
                lineColor: [226, 232, 240],
                lineWidth: 0.1
            },
            headStyles: {
                fillColor: [37, 99, 235],
                textColor: [255, 255, 255],
                fontStyle: 'bold',
                fontSize: 9
            },
            alternateRowStyles: {
                fillColor: [248, 250, 252]
            },
            columnStyles: {
                no: { fontStyle: 'bold', textColor: [37, 99, 235], cellWidth: 35 },
                date: { cellWidth: 26 },
                type: { cellWidth: 24 },
                party: { cellWidth: 'auto' },
                status: { cellWidth: 24, halign: 'center' },
                amount: { halign: 'right', cellWidth: 32 },
                gst: { halign: 'right', cellWidth: 28 },
                total: { halign: 'right', fontStyle: 'bold', cellWidth: 34 }
            },
            foot: [[
                `Total (${records.length} vouchers)`,
                '',
                '',
                '',
                '',
                sumBase.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
                sumGst.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
                sumTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
            ]],
            footStyles: {
                fillColor: [15, 23, 42],
                textColor: [255, 255, 255],
                fontStyle: 'bold',
                fontSize: 9
            },
            didDrawPage: function(data) {
                const pageCount = doc.internal.getNumberOfPages();
                doc.setFontSize(8);
                doc.setTextColor(148, 163, 184);
                doc.text(
                    `Page ${data.pageNumber} of ${pageCount} — VYOM+ Enterprise Accounting`,
                    doc.internal.pageSize.width / 2,
                    doc.internal.pageSize.height - 8,
                    { align: 'center' }
                );
            }
        });

        const nowStr = new Date().toISOString().slice(0, 10);
        doc.save(`vouchers_export_${nowStr}.pdf`);
    } catch (err) {
        console.error('PDF export failed with jsPDF, attempting fallback:', err);
        fallbackPrintableReport(records, filterSummary);
    }
}

function fallbackPrintableReport(records, filterSummary) {
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
        (window.VyomPrompt ? window.VyomPrompt.alert('Please allow popups to download or print the PDF report.', { title: 'Popup Blocked', type: 'warning' }) : alert('Please allow popups to download or print the PDF report.'));
        return;
    }

    let rowsHtml = '';
    let sumBase = 0, sumGst = 0, sumTotal = 0;

    records.forEach(v => {
        const b = parseFloat(v.amount) || 0;
        const g = parseFloat(v.gst_amount) || 0;
        const t = b + g;
        sumBase += b; sumGst += g; sumTotal += t;
        rowsHtml += `
            <tr>
                <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:600;color:#2563EB;">${v.voucher_no || '—'}</td>
                <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;">${displayDate(v.date)}</td>
                <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;">${v.voucher_type || '—'}</td>
                <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;">${v.party || '—'}</td>
                <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;">₹${b.toLocaleString('en-IN', {minimumFractionDigits:2})}</td>
                <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;">₹${g.toLocaleString('en-IN', {minimumFractionDigits:2})}</td>
                <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:600;">₹${t.toLocaleString('en-IN', {minimumFractionDigits:2})}</td>
                <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:center;text-transform:capitalize;">${v.status || 'pending'}</td>
            </tr>
        `;
    });

    const html = `
        <!DOCTYPE html>
        <html>
        <head>
            <title>VYOM+ Vouchers Ledger Report</title>
            <style>
                body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; padding: 24px; color: #1e293b; }
                table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 13px; }
                th { background: #2563EB; color: white; padding: 10px; text-align: left; font-size: 11px; text-transform: uppercase; }
                tfoot tr { background: #0f172a; color: white; font-weight: bold; }
                tfoot td { padding: 10px; }
                @media print { button { display: none; } }
            </style>
        </head>
        <body>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
                <div>
                    <h2 style="color:#2563EB;margin:0 0 4px 0;">VYOM+ VOUCHERS LEDGER REPORT</h2>
                    <div style="font-size:12px;color:#64748b;">Generated: ${new Date().toLocaleString('en-IN')} | Filters: ${filterSummary}</div>
                </div>
                <button onclick="window.print()" style="background:#2563EB;color:white;border:none;padding:8px 16px;border-radius:6px;cursor:pointer;font-weight:600;">Print / Save as PDF</button>
            </div>
            <table>
                <thead>
                    <tr>
                        <th>Voucher No</th>
                        <th>Date</th>
                        <th>Type</th>
                        <th>Party</th>
                        <th style="text-align:right;">Amount</th>
                        <th style="text-align:right;">GST</th>
                        <th style="text-align:right;">Total</th>
                        <th style="text-align:center;">Status</th>
                    </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
                <tfoot>
                    <tr>
                        <td colspan="4">Total (${records.length} vouchers)</td>
                        <td style="text-align:right;">₹${sumBase.toLocaleString('en-IN', {minimumFractionDigits:2})}</td>
                        <td style="text-align:right;">₹${sumGst.toLocaleString('en-IN', {minimumFractionDigits:2})}</td>
                        <td style="text-align:right;">₹${sumTotal.toLocaleString('en-IN', {minimumFractionDigits:2})}</td>
                        <td></td>
                    </tr>
                </tfoot>
            </table>
        </body>
        </html>
    `;

    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
    setTimeout(() => {
        printWindow.print();
    }, 500);
}

if (exportConfirmBtn) {
    exportConfirmBtn.addEventListener('click', function() {
        const records = getFilteredExportRecords();
        if (records.length === 0) {
            if (typeof showToast === 'function') {
                showToast('No vouchers match the selected export filters.', 'warning');
            } else {
                (window.VyomPrompt ? window.VyomPrompt.alert('No vouchers match the selected export filters.', { title: 'No Matching Vouchers', type: 'info' }) : alert('No vouchers match the selected export filters.'));
            }
            return;
        }

        const filterSummary = getAppliedFilterSummary();

        if (selectedExportFormat === 'csv') {
            exportVouchersToCSV(records, filterSummary);
            if (typeof showToast === 'function') {
                showToast(`Exported ${records.length} voucher${records.length === 1 ? '' : 's'} as CSV`, 'success');
            }
        } else {
            exportVouchersToPDF(records, filterSummary);
            if (typeof showToast === 'function') {
                showToast(`Exported ${records.length} voucher${records.length === 1 ? '' : 's'} as PDF`, 'success');
            }
        }

        closeExportModal();
    });
}

