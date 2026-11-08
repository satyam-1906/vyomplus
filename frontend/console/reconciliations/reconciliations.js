// window.API_BASE resolved via window.API_BASE

// BRS live data from database
let brsRecords = [];
let activeTab = 'bank';

/* ------------------------------------------------------------------ */
/*  Helpers & Formatting                                                */
/* ------------------------------------------------------------------ */
function formatCurrency(num) {
    return '₹' + Number(num || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

function displayDate(raw) {
    if (!raw) return '\u2014';
    const d = new Date(raw);
    if (!isNaN(d.getTime())) return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    return raw;
}

function getStatusBadge(status) {
    let color = '#94a3b8';
    let text = status || '\u2014';
    const clean = (status || '').trim().toLowerCase();
    if (clean === 'cleared' || clean === 'matched' || clean === 'reconciled') { color = '#10B981'; text = '\u2713 ' + status; }
    else if (clean === 'outstanding' || clean === 'mismatch' || clean === 'unreconciled' || clean === 'pending') { color = '#F59E0B'; text = '\u26a0 ' + status; }
    else if (clean === 'adjustment required' || clean === 'missing in books' || clean === 'ineligible') { color = '#EF4444'; text = '\u2717 ' + status; }
    else if (clean === 'in transit' || clean === 'only in 2b' || clean === 'only in gstr-2b') { color = '#2563EB'; text = '\u{1F552} ' + status; }
    else if (clean === 'only in books' || clean === 'books only' || clean === 'reversed') { color = '#F97316'; text = '\u{1F4D6} ' + status; }
    return '<span style="color:' + color + '; font-weight:600; font-size:12px;">' + text + '</span>';
}

/* ------------------------------------------------------------------ */
/*  Dropdown helpers                                                    */
/* ------------------------------------------------------------------ */
function toggleBRSDropdown(event, id) {
    event.stopPropagation();
    document.querySelectorAll('.brs-dropdown').forEach(function(d) {
        if (d.id !== 'brs-dd-' + id) d.classList.remove('show');
    });
    const dd = document.getElementById('brs-dd-' + id);
    if (dd) dd.classList.toggle('show');
}

document.addEventListener('click', function() {
    document.querySelectorAll('.brs-dropdown').forEach(function(d) { d.classList.remove('show'); });
});

window.toggleBRSDropdown = toggleBRSDropdown;

/* ------------------------------------------------------------------ */
/*  Load BRS from API                                                   */
/* ------------------------------------------------------------------ */
async function loadBRS() {
    const tbody = document.getElementById('recon-table-tbody');
    if (tbody) {
        if (window.VyomSkeleton) {
            tbody.innerHTML = window.VyomSkeleton.tableHtml(8, 5);
        } else {
            tbody.innerHTML = '<tr><td colspan="8" style="padding:28px;text-align:center;color:var(--color-text-muted);">Loading BRS records&hellip;</td></tr>';
        }
    }
    try {
        const headers = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        const res = await fetch(window.API_BASE + '/BRS', { credentials: 'include', headers: headers });
        if (!res.ok) throw new Error('Server returned ' + res.status);
        brsRecords = await res.json();
    } catch (err) {
        console.warn('[Reconciliations] Could not fetch BRS records:', err.message);
        brsRecords = [];
    }
    if (activeTab === 'bank') {
        renderTable();
        renderMetrics();
    }
}

/* ------------------------------------------------------------------ */
/*  Metric cards update                                                 */
/* ------------------------------------------------------------------ */
function renderMetrics() {
    const leftTitle  = document.getElementById('recon-metric-left-title');
    const leftValue  = document.getElementById('recon-metric-left-val');
    const leftDesc   = document.getElementById('recon-metric-left-sub');
    const leftIcon   = document.getElementById('recon-metric-left-icon');
    const midTitle   = document.getElementById('recon-metric-mid-title');
    const midValue   = document.getElementById('recon-metric-mid-val');
    const midDesc    = document.getElementById('recon-metric-mid-sub');
    const midIcon    = document.getElementById('recon-metric-mid-icon');
    const rightTitle = document.getElementById('recon-metric-right-title');
    const rightValue = document.getElementById('recon-metric-right-val');
    const rightDesc  = document.getElementById('recon-metric-right-sub');
    const rightIcon  = document.getElementById('recon-metric-right-icon');

    if (!leftTitle) return;

    if (activeTab === 'bank') {
        const totalAmt = brsRecords.reduce(function(s, r) { return s + Number(r.amount || 0); }, 0);
        const totalGst = brsRecords.reduce(function(s, r) { return s + Number(r.gst_amount || 0); }, 0);
        const count    = brsRecords.length;
        leftTitle.textContent = 'Cleared Statement Amount'; leftValue.textContent = formatCurrency(totalAmt); leftValue.style.color = '#10B981';
        leftDesc.textContent  = count + ' reconciled transaction' + (count !== 1 ? 's' : ''); leftIcon.className = 'ti ti-checkbox'; leftIcon.style.color = '#10B981';
        midTitle.textContent  = 'Total GST Cleared'; midValue.textContent = formatCurrency(totalGst); midValue.style.color = '#2563EB';
        midDesc.textContent   = 'GST component of reconciled vouchers'; midIcon.className = 'ti ti-receipt-tax'; midIcon.style.color = '#2563EB';
        rightTitle.textContent = 'Total BRS Entries'; rightValue.textContent = count.toString(); rightValue.style.color = 'var(--color-text-primary)';
        rightDesc.textContent  = 'Bank reconciliation records'; rightIcon.className = 'ti ti-database'; rightIcon.style.color = '#2563EB';

    } else if (activeTab === 'vendor') {
        leftTitle.textContent = 'Reconciled AP Volume'; leftValue.textContent = formatCurrency(0); leftValue.style.color = '#10B981';
        leftDesc.textContent = 'Awaiting vendor statement upload'; leftIcon.className = 'ti ti-discount-check'; leftIcon.style.color = '#10B981';
        midTitle.textContent = 'Variance Discrepancies'; midValue.textContent = formatCurrency(0); midValue.style.color = 'var(--color-text-muted)';
        midDesc.textContent = 'No rate or invoice variances recorded'; midIcon.className = 'ti ti-alert-triangle'; midIcon.style.color = 'var(--color-text-muted)';
        rightTitle.textContent = 'Suppliers Reconciled'; rightValue.textContent = '0'; rightValue.style.color = 'var(--color-text-primary)';
        rightDesc.textContent = 'External statement files pending'; rightIcon.className = 'ti ti-truck'; rightIcon.style.color = '#2563EB';

    } else if (activeTab === 'customer') {
        leftTitle.textContent = 'Matched Receivables'; leftValue.textContent = formatCurrency(0); leftValue.style.color = '#10B981';
        leftDesc.textContent = 'Awaiting client statement upload'; leftIcon.className = 'ti ti-users-group'; leftIcon.style.color = '#10B981';
        midTitle.textContent = 'Outstanding Variance'; midValue.textContent = formatCurrency(0); midValue.style.color = 'var(--color-text-muted)';
        midDesc.textContent = 'No active balance discrepancies'; midIcon.className = 'ti ti-report-money'; midIcon.style.color = 'var(--color-text-muted)';
        rightTitle.textContent = 'Audited Debtors'; rightValue.textContent = '0'; rightValue.style.color = 'var(--color-text-primary)';
        rightDesc.textContent = 'Client confirmations pending'; rightIcon.className = 'ti ti-briefcase'; rightIcon.style.color = '#2563EB';

    } else if (activeTab === 'gst') {
        leftTitle.textContent = 'Matched ITC Eligible'; leftValue.textContent = formatCurrency(0); leftValue.style.color = '#10B981';
        leftDesc.textContent = 'GSTR-2B vs internal register'; leftIcon.className = 'ti ti-circle-check'; leftIcon.style.color = '#10B981';
        midTitle.textContent = 'ITC Discrepancies'; midValue.textContent = formatCurrency(0); midValue.style.color = 'var(--color-text-muted)';
        midDesc.textContent = 'Zero active portal variances'; midIcon.className = 'ti ti-search-off'; midIcon.style.color = 'var(--color-text-muted)';
        rightTitle.textContent = 'Registered Suppliers'; rightValue.textContent = '0'; rightValue.style.color = 'var(--color-text-primary)';
        rightDesc.textContent = 'Awaiting GSTR-2B return sync'; rightIcon.className = 'ti ti-file-analytics'; rightIcon.style.color = '#2563EB';

    } else if (activeTab === 'ledger') {
        leftTitle.textContent = 'Control Accounts Matching'; leftValue.textContent = formatCurrency(0); leftValue.style.color = '#10B981';
        leftDesc.textContent = 'Primary general ledger aligned'; leftIcon.className = 'ti ti-scale'; leftIcon.style.color = '#10B981';
        midTitle.textContent = 'Subledger Variance'; midValue.textContent = formatCurrency(0); midValue.style.color = 'var(--color-text-muted)';
        midDesc.textContent = 'No unposted control entries'; midIcon.className = 'ti ti-git-compare'; midIcon.style.color = 'var(--color-text-muted)';
        rightTitle.textContent = 'Subledgers Reconciled'; rightValue.textContent = '0'; rightValue.style.color = 'var(--color-text-primary)';
        rightDesc.textContent = 'Direct GL posting mode active'; rightIcon.className = 'ti ti-layers-difference'; rightIcon.style.color = '#2563EB';
    }
}

/* ------------------------------------------------------------------ */
/*  Table rendering                                                     */
/* ------------------------------------------------------------------ */
var TH_S  = 'padding:14px 20px;text-align:left;font-weight:600;color:var(--color-text-muted);font-size:11px;text-transform:uppercase;letter-spacing:.06em;';
var THR_S = 'padding:14px 20px;text-align:right;font-weight:600;color:var(--color-text-muted);font-size:11px;text-transform:uppercase;letter-spacing:.06em;';
var TD_S  = 'padding:14px 20px;';

function renderTable() {
    const titleEl = document.getElementById('recon-table-title');
    const thead   = document.getElementById('recon-table-thead');
    const tbody   = document.getElementById('recon-table-tbody');
    thead.innerHTML = '';
    tbody.innerHTML = '';

    /* -- BRS tab: live DB data -- */
    if (activeTab === 'bank') {
        titleEl.innerHTML = '<i class="ti ti-building-bank"></i> Bank Reconciliation Statement (BRS) \u2013 Cleared Transactions';
        thead.innerHTML = '<tr style="border-bottom:1px solid var(--color-border);">' +
            '<th style="' + TH_S + '">Txn ID</th>' +
            '<th style="' + TH_S + '">Voucher No.</th>' +
            '<th style="' + TH_S + '">Description</th>' +
            '<th style="' + THR_S + '">Statement Amount</th>' +
            '<th style="' + THR_S + '">GST Amount</th>' +
            '<th style="' + THR_S + '">Total Cleared</th>' +
            '<th style="' + TH_S + '">Status</th>' +
            '<th style="' + TH_S + '">Actions</th>' +
            '</tr>';

        if (brsRecords.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="8">
                        <div class="vyom-empty-state">
                            <i class="ti ti-building-bank"></i>
                            <div class="empty-title">No Bank Reconciliation (BRS) Records Found</div>
                            <div class="empty-desc">
                                BRS entries are automatically generated when bank statement lines in <a href="../bank-statements/bank-statements.html" style="color:var(--color-primary);text-decoration:underline;">Bank Statements</a> are reconciled against cash or bank vouchers.
                            </div>
                        </div>
                    </td>
                </tr>
            `;
            return;
        }

        brsRecords.forEach(function(r) {
            const total = Number(r.amount || 0) + Number(r.gst_amount || 0);
            const tr = document.createElement('tr');
            tr.style.cssText = 'border-bottom:1px solid var(--color-border);transition:background .2s;';
            tr.onmouseenter = function() { tr.style.background = 'rgba(118,159,205,0.07)'; };
            tr.onmouseleave = function() { tr.style.background = ''; };
            tr.innerHTML =
                '<td style="' + TD_S + 'color:#38bdf8;font-weight:600;font-family:monospace;">' + (r.transaction_id || ('TXN-' + r.id)) + '</td>' +
                '<td style="' + TD_S + 'font-family:monospace;color:var(--color-primary);font-weight:600;">' + (r.voucher_no || '\u2014') + '</td>' +
                '<td style="' + TD_S + 'color:var(--color-text-secondary);max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="' + (r.description || '') + '">' + (r.description || '\u2014') + '</td>' +
                '<td style="' + TD_S + 'text-align:right;color:var(--color-text-primary);">' + formatCurrency(r.amount) + '</td>' +
                '<td style="' + TD_S + 'text-align:right;color:var(--color-text-secondary);">' + formatCurrency(r.gst_amount) + '</td>' +
                '<td style="' + TD_S + 'text-align:right;font-weight:700;color:#10B981;">' + formatCurrency(total) + '</td>' +
                '<td style="' + TD_S + '">' + getStatusBadge(r.status || 'Cleared') + '</td>' +
                '<td style="' + TD_S + 'position:relative;">' +
                    '<button class="action-btn" style="background:none;border:none;color:var(--color-text-secondary);cursor:pointer;font-size:16px;padding:4px;" onclick="toggleBRSDropdown(event, ' + r.id + ')"><i class="ti ti-dots-vertical"></i></button>' +
                    '<div class="action-dropdown brs-dropdown" id="brs-dd-' + r.id + '" style="right:16px;top:40px;">' +
                        '<div class="action-dropdown-item remove" onclick="deleteBRSRecord(' + r.id + ')"><i class="ti ti-trash"></i> Delete Entry</div>' +
                    '</div>' +
                '</td>';
            tbody.appendChild(tr);
        });
        return;
    }

    /* -- Vendor tab -- */
    if (activeTab === 'vendor') {
        titleEl.innerHTML = '<i class="ti ti-truck-delivery"></i> Vendor Reconciliation \u2013 AP Ledger vs Statements';
        thead.innerHTML = '<tr style="border-bottom:1px solid rgba(255,255,255,0.09);">' +
            '<th style="' + TH_S + '">Vendor Name</th><th style="' + TH_S + '">Invoice Details</th><th style="' + TH_S + '">Invoice Date</th>' +
            '<th style="' + THR_S + '">Statement Amt</th><th style="' + THR_S + '">Ledger Amt</th><th style="' + THR_S + '">Difference</th>' +
            '<th style="' + TH_S + '">Status</th><th style="' + TH_S + '">Remarks</th></tr>';

        tbody.innerHTML = `
            <tr>
                <td colspan="8">
                    <div class="vyom-empty-state">
                        <i class="ti ti-truck-off"></i>
                        <div class="empty-title">No External Vendor Statements Uploaded</div>
                        <div class="empty-desc">
                            Vendor reconciliation cross-checks external supplier account statements (CSV or Excel) against purchase vouchers recorded in your books. Once a vendor statement file is imported, automatic invoice-level variance and trade discount auditing will reflect here.
                        </div>
                    </div>
                </td>
            </tr>
        `;

    /* -- Customer tab -- */
    } else if (activeTab === 'customer') {
        titleEl.innerHTML = '<i class="ti ti-users"></i> Customer Reconciliation \u2013 AR Ledger vs Client Statements';
        thead.innerHTML = '<tr style="border-bottom:1px solid rgba(255,255,255,0.09);">' +
            '<th style="' + TH_S + '">Customer Name</th><th style="' + TH_S + '">Doc Reference</th><th style="' + TH_S + '">Transaction Date</th>' +
            '<th style="' + THR_S + '">Client Stmt Bal</th><th style="' + THR_S + '">Internal Ledger Bal</th><th style="' + THR_S + '">Difference</th>' +
            '<th style="' + TH_S + '">Status</th><th style="' + TH_S + '">Remarks</th></tr>';

        tbody.innerHTML = `
            <tr>
                <td colspan="8">
                    <div class="vyom-empty-state">
                        <i class="ti ti-user-off"></i>
                        <div class="empty-title">No Customer Balance Confirmations Imported</div>
                        <div class="empty-desc">
                            Customer reconciliation compares debtor remittance advices and balance confirmations against your recorded sales invoices. Once confirmation statements are uploaded, collection timing differences and TDS reconciliation will appear here.
                        </div>
                    </div>
                </td>
            </tr>
        `;

    /* -- GST tab -- */
    } else if (activeTab === 'gst') {
        titleEl.innerHTML = '<i class="ti ti-file-text"></i> GST Reconciliation \u2013 GSTR-2B Portal vs Purchase Register';
        thead.innerHTML = '<tr style="border-bottom:1px solid rgba(255,255,255,0.09);">' +
            '<th style="' + TH_S + '">Supplier GSTIN</th><th style="' + TH_S + '">Supplier Name</th>' +
            '<th style="' + THR_S + '">GSTR-2B ITC</th><th style="' + THR_S + '">Books ITC</th><th style="' + THR_S + '">Difference</th>' +
            '<th style="' + TH_S + '">Status</th><th style="' + TH_S + '">ITC Eligibility</th></tr>';

        tbody.innerHTML = `
            <tr>
                <td colspan="7">
                    <div class="vyom-empty-state">
                        <i class="ti ti-file-search"></i>
                        <div class="empty-title">GSTR-2B Portal Synchronization Pending</div>
                        <div class="empty-desc">
                            Automated 3-way GST portal reconciliation requires importing your monthly GSTR-2B JSON return file from the GST portal. You can view and manage your verified purchase entries and live claimable credits in the <a href="../reports/ITC/ITC.html" style="color:var(--color-primary);text-decoration:underline;">ITC Module</a>.
                        </div>
                    </div>
                </td>
            </tr>
        `;

    /* -- Ledger tab -- */
    } else if (activeTab === 'ledger') {
        titleEl.innerHTML = '<i class="ti ti-notebook"></i> Ledger Reconciliation \u2013 General Ledger vs Sub-Ledger Accounts';
        thead.innerHTML = '<tr style="border-bottom:1px solid rgba(255,255,255,0.09);">' +
            '<th style="' + TH_S + '">Account/Subledger</th><th style="' + TH_S + '">Voucher Ref</th><th style="' + TH_S + '">As of Date</th>' +
            '<th style="' + THR_S + '">General Ledger Bal</th><th style="' + THR_S + '">Subledger Bal</th><th style="' + THR_S + '">Variance</th>' +
            '<th style="' + TH_S + '">Status</th><th style="' + TH_S + '">Remarks</th></tr>';

        tbody.innerHTML = `
            <tr>
                <td colspan="8">
                    <div class="vyom-empty-state">
                        <i class="ti ti-notebook"></i>
                        <div class="empty-title">No Specialized Subledger Control Accounts Configured</div>
                        <div class="empty-desc">
                            All current financial vouchers post directly to the primary General Ledger with real-time balance integrity. Subledger reconciliation activates when independent control subledgers (such as fixed asset registers or branch subledgers) are designated.
                        </div>
                    </div>
                </td>
            </tr>
        `;
    }
}

/* ------------------------------------------------------------------ */
/*  Actions: Delete BRS                                                 */
/* ------------------------------------------------------------------ */
async function deleteBRSRecord(id) {
    const ok = window.VyomPrompt
        ? await window.VyomPrompt.confirm('Are you sure you want to remove this BRS reconciliation record?', { title: 'Remove BRS Entry', confirmText: 'Remove', type: 'danger' })
        : confirm('Are you sure you want to remove this BRS reconciliation record?');
    if (!ok) return;

    try {
        const headers = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        const res = await fetch(window.API_BASE + '/BRS/' + id, { method: 'DELETE', credentials: 'include', headers: headers });
        if (!res.ok) throw new Error('Server returned ' + res.status);
        if (window.VyomPrompt) {
            window.VyomPrompt.alert('BRS entry deleted successfully.', { title: 'Deleted', type: 'success' });
        }
        await loadBRS();
    } catch (err) {
        console.error('[Reconciliations] Failed to delete BRS record:', err);
        if (window.VyomPrompt) {
            window.VyomPrompt.alert('Could not delete BRS record: ' + err.message, { title: 'Delete Failed', type: 'error' });
        }
    }
}
window.deleteBRSRecord = deleteBRSRecord;

/* ------------------------------------------------------------------ */
/*  Tabs & Init                                                         */
/* ------------------------------------------------------------------ */
function switchTab(tabId) {
    activeTab = tabId;
    document.querySelectorAll('.tab-btn').forEach(function(btn) {
        btn.classList.toggle('active', btn.getAttribute('data-tab') === tabId);
    });
    if (tabId === 'bank') {
        loadBRS();
    } else {
        renderTable();
        renderMetrics();
    }
}

document.querySelectorAll('.tab-btn').forEach(function(btn) {
    btn.addEventListener('click', function() { switchTab(btn.getAttribute('data-tab')); });
});

switchTab('bank');
