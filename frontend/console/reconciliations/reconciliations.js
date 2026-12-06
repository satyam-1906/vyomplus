// window.API_BASE resolved via window.API_BASE

// BRS live data from database
let brsRecords = [];
let activeTab = 'bank';
let brsPage = 1;
let brsLimit = 20;
let brsTotal = 0;
let brsTotalPages = 1;
let brsMetrics = null;

// Client-side cache for referenced records
let bankStatementMap = new Map();
let voucherMap = new Map();

// Auto-Reconciliation state
let autoMatchData = null;
let selectedAutoMatches = new Set(); // set of voucher_ids
let manualDropdownSelections = new Map(); // voucher_id -> bank_statement_id (int)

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

function escHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function getStatusBadge(status) {
    let color = '#94a3b8';
    let text = status || '\u2014';
    const clean = (status || '').trim().toLowerCase();
    if (clean === 'cleared' || clean === 'matched' || clean === 'reconciled') { color = '#10B981'; text = '\u2713 ' + (status || 'Reconciled'); }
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
async function loadBRS(pageOverride = null) {
    if (pageOverride !== null) brsPage = pageOverride;
    const tbody = document.getElementById('recon-table-tbody');
    if (tbody) {
        if (window.VyomSkeleton) {
            tbody.innerHTML = window.VyomSkeleton.tableHtml(9, 5);
        } else {
            tbody.innerHTML = '<tr><td colspan="9" style="padding:28px;text-align:center;color:var(--color-text-muted);">Loading BRS records&hellip;</td></tr>';
        }
    }
    try {
        const headers = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        const params = new URLSearchParams({
            page: String(brsPage),
            limit: String(brsLimit),
        });
        const brsRes = await fetch(`${window.API_BASE}/BRS?${params.toString()}`, { credentials: 'include', headers: headers });
        if (!brsRes.ok) throw new Error('Server returned ' + brsRes.status);
        const data = await brsRes.json();
        if (Array.isArray(data)) {
            brsRecords = data;
            brsTotal = data.length;
            brsTotalPages = 1;
            brsMetrics = null;
        } else {
            brsRecords = Array.isArray(data.items) ? data.items : [];
            brsTotal = Number(data.total ?? brsRecords.length);
            brsPage = Number(data.page ?? brsPage);
            brsLimit = Number(data.limit ?? brsLimit);
            brsTotalPages = Number(data.total_pages ?? 1);
            brsMetrics = data.metrics || null;
        }
    } catch (err) {
        console.warn('[Reconciliations] Could not fetch BRS records:', err.message);
        brsRecords = [];
        brsTotal = 0;
        brsTotalPages = 1;
        brsMetrics = null;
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
    const leftTitle  = document.getElementById('stat-left-title')  || document.getElementById('recon-metric-left-title');
    const leftValue  = document.getElementById('stat-left-value')  || document.getElementById('recon-metric-left-val');
    const leftDesc   = document.getElementById('stat-left-desc')   || document.getElementById('recon-metric-left-sub');
    const leftIcon   = document.getElementById('stat-left-icon')   || document.getElementById('recon-metric-left-icon');
    const midTitle   = document.getElementById('stat-mid-title')   || document.getElementById('recon-metric-mid-title');
    const midValue   = document.getElementById('stat-mid-value')   || document.getElementById('recon-metric-mid-val');
    const midDesc    = document.getElementById('stat-mid-desc')    || document.getElementById('recon-metric-mid-sub');
    const midIcon    = document.getElementById('stat-mid-icon')    || document.getElementById('recon-metric-mid-icon');
    const rightTitle = document.getElementById('stat-right-title') || document.getElementById('recon-metric-right-title');
    const rightValue = document.getElementById('stat-right-value') || document.getElementById('recon-metric-right-val');
    const rightDesc  = document.getElementById('stat-right-desc')  || document.getElementById('recon-metric-right-sub');
    const rightIcon  = document.getElementById('stat-right-icon')  || document.getElementById('recon-metric-right-icon');

    if (!leftTitle) return;

    if (activeTab === 'bank') {
        let totalAmt = 0;
        let totalVchAmt = 0;
        let count = brsRecords.length;
        if (brsMetrics) {
            totalAmt = Number(brsMetrics.cleared_bank_amount || 0);
            totalVchAmt = Number(brsMetrics.reconciled_vouchers_total || 0);
            count = Number(brsMetrics.total || 0);
        } else {
            brsRecords.forEach(r => {
                const bs = r.bank_statement || bankStatementMap.get(r.bank_statement_id);
                const vch = r.voucher || voucherMap.get(r.voucher_id);
                if (bs) totalAmt += Number(bs.amount || 0);
                if (vch) totalVchAmt += Number(vch.amount || 0);
            });
        }

        leftTitle.textContent = 'Cleared Bank Amount';
        leftValue.textContent = formatCurrency(totalAmt);
        leftValue.style.color = '#10B981';
        leftDesc.textContent  = count + ' reconciled transaction' + (count !== 1 ? 's' : '');
        if (leftIcon) { leftIcon.className = 'ti ti-checkbox'; leftIcon.style.color = '#10B981'; }

        midTitle.textContent  = 'Reconciled Vouchers Total';
        midValue.textContent = formatCurrency(totalVchAmt);
        midValue.style.color = '#2563EB';
        midDesc.textContent   = '1-to-1 sales vouchers cleared';
        if (midIcon) { midIcon.className = 'ti ti-receipt-2'; midIcon.style.color = '#2563EB'; }

        rightTitle.textContent = 'Total BRS Entries';
        rightValue.textContent = count.toString();
        rightValue.style.color = 'var(--color-text-primary)';
        rightDesc.textContent  = 'Bank reconciliation records';
        if (rightIcon) { rightIcon.className = 'ti ti-database'; rightIcon.style.color = '#2563EB'; }

    } else if (activeTab === 'vendor') {
        leftTitle.textContent = 'Reconciled AP Volume'; leftValue.textContent = formatCurrency(0); leftValue.style.color = '#10B981';
        leftDesc.textContent = 'Awaiting vendor statement upload'; if (leftIcon) { leftIcon.className = 'ti ti-discount-check'; leftIcon.style.color = '#10B981'; }
        midTitle.textContent = 'Variance Discrepancies'; midValue.textContent = formatCurrency(0); midValue.style.color = 'var(--color-text-muted)';
        midDesc.textContent = 'No rate or invoice variances recorded'; if (midIcon) { midIcon.className = 'ti ti-alert-triangle'; midIcon.style.color = 'var(--color-text-muted)'; }
        rightTitle.textContent = 'Suppliers Reconciled'; rightValue.textContent = '0'; rightValue.style.color = 'var(--color-text-primary)';
        rightDesc.textContent = 'External statement files pending'; if (rightIcon) { rightIcon.className = 'ti ti-truck'; rightIcon.style.color = '#2563EB'; }

    } else if (activeTab === 'customer') {
        leftTitle.textContent = 'Matched Receivables'; leftValue.textContent = formatCurrency(0); leftValue.style.color = '#10B981';
        leftDesc.textContent = 'Awaiting client statement upload'; if (leftIcon) { leftIcon.className = 'ti ti-users-group'; leftIcon.style.color = '#10B981'; }
        midTitle.textContent = 'Outstanding Variance'; midValue.textContent = formatCurrency(0); midValue.style.color = 'var(--color-text-muted)';
        midDesc.textContent = 'No active balance discrepancies'; if (midIcon) { midIcon.className = 'ti ti-report-money'; midIcon.style.color = 'var(--color-text-muted)'; }
        rightTitle.textContent = 'Audited Debtors'; rightValue.textContent = '0'; rightValue.style.color = 'var(--color-text-primary)';
        rightDesc.textContent = 'Client confirmations pending'; if (rightIcon) { rightIcon.className = 'ti ti-briefcase'; rightIcon.style.color = '#2563EB'; }

    } else if (activeTab === 'gst') {
        leftTitle.textContent = 'Matched ITC Eligible'; leftValue.textContent = formatCurrency(0); leftValue.style.color = '#10B981';
        leftDesc.textContent = 'GSTR-2B vs internal register'; if (leftIcon) { leftIcon.className = 'ti ti-circle-check'; leftIcon.style.color = '#10B981'; }
        midTitle.textContent = 'ITC Discrepancies'; midValue.textContent = formatCurrency(0); midValue.style.color = 'var(--color-text-muted)';
        midDesc.textContent = 'Zero active portal variances'; if (midIcon) { midIcon.className = 'ti ti-search-off'; midIcon.style.color = 'var(--color-text-muted)'; }
        rightTitle.textContent = 'Registered Suppliers'; rightValue.textContent = '0'; rightValue.style.color = 'var(--color-text-primary)';
        rightDesc.textContent = 'Awaiting GSTR-2B return sync'; if (rightIcon) { rightIcon.className = 'ti ti-file-analytics'; rightIcon.style.color = '#2563EB'; }

    } else if (activeTab === 'ledger') {
        leftTitle.textContent = 'Control Accounts Matching'; leftValue.textContent = formatCurrency(0); leftValue.style.color = '#10B981';
        leftDesc.textContent = 'Primary general ledger aligned'; if (leftIcon) { leftIcon.className = 'ti ti-scale'; leftIcon.style.color = '#10B981'; }
        midTitle.textContent = 'Subledger Variance'; midValue.textContent = formatCurrency(0); midValue.style.color = 'var(--color-text-muted)';
        midDesc.textContent = 'No unposted control entries'; if (midIcon) { midIcon.className = 'ti ti-git-compare'; midIcon.style.color = 'var(--color-text-muted)'; }
        rightTitle.textContent = 'Subledgers Reconciled'; rightValue.textContent = '0'; rightValue.style.color = 'var(--color-text-primary)';
        rightDesc.textContent = 'Direct GL posting mode active'; if (rightIcon) { rightIcon.className = 'ti ti-layers-difference'; rightIcon.style.color = '#2563EB'; }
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
    const actionsEl = document.getElementById('brs-table-actions');

    if (actionsEl) {
        actionsEl.style.display = (activeTab === 'bank') ? 'flex' : 'none';
    }
    if (activeTab !== 'bank' && window.VyomPagination) {
        window.VyomPagination.render('recon-pagination', { total: 0 });
    }

    thead.innerHTML = '';
    tbody.innerHTML = '';

    /* -- BRS tab: live DB data using bank_statement_id & voucher_id -- */
    if (activeTab === 'bank') {
        titleEl.innerHTML = '<i class="ti ti-building-bank"></i> Bank Reconciliation Statement (BRS) \u2013 Cleared Transactions';
        thead.innerHTML = '<tr style="border-bottom:1px solid var(--color-border);">' +
            '<th style="' + TH_S + '">Bank Stmt ID</th>' +
            '<th style="' + TH_S + '">Statement Date</th>' +
            '<th style="' + TH_S + '">Bank / Narration</th>' +
            '<th style="' + THR_S + '">Statement Amt</th>' +
            '<th style="' + TH_S + '">Voucher ID &amp; No.</th>' +
            '<th style="' + TH_S + '">Voucher Party</th>' +
            '<th style="' + THR_S + '">Voucher Amt</th>' +
            '<th style="' + TH_S + '">Status</th>' +
            '<th style="' + TH_S + '">Actions</th>' +
            '</tr>';

        if (brsRecords.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="9">
                        <div class="vyom-empty-state" style="padding:40px 20px;text-align:center;">
                            <i class="ti ti-building-bank" style="font-size:42px;color:var(--color-accent,#7cd5b1);opacity:0.8;margin-bottom:12px;"></i>
                            <div class="empty-title" style="font-size:16px;font-weight:700;color:var(--color-text-primary);margin-bottom:6px;">No Bank Reconciliation (BRS) Records Found</div>
                            <div class="empty-desc" style="max-width:560px;margin:0 auto 18px auto;font-size:13px;color:var(--color-text-secondary);line-height:1.5;">
                                The BRS table maintains strictly 1-to-1 associations between bank statements and sales vouchers. Run the Automatic Reconciliation Engine to auto-detect similarity matches.
                            </div>
                            <button type="button" class="topbar-btn" onclick="openAutoReconModal()" style="display:inline-flex;align-items:center;gap:6px;background:var(--color-accent,#7cd5b1);color:var(--color-primary-btn-text,#06140f);border:none;border-radius:8px;padding:9px 18px;font-size:13px;font-weight:700;cursor:pointer;box-shadow:0 4px 14px rgba(124,213,177,0.3);">
                                <i class="ti ti-wand"></i> Launch Auto-Reconciliation
                            </button>
                        </div>
                    </td>
                </tr>
            `;
            return;
        }

        brsRecords.forEach(function(r) {
            // Fetch relevant records using bank_statement_id and voucher_id
            const bs = r.bank_statement || bankStatementMap.get(r.bank_statement_id) || {};
            const vch = r.voucher || voucherMap.get(r.voucher_id) || {};

            const tr = document.createElement('tr');
            tr.style.cssText = 'border-bottom:1px solid var(--color-border);transition:background .2s;';
            tr.onmouseenter = function() { tr.style.background = 'rgba(124,213,177,0.05)'; };
            tr.onmouseleave = function() { tr.style.background = ''; };

            const bsSender = bs.party_name || bs.description || (bs.bank_name ? bs.bank_name + ' Txn' : '\u2014');
            const vchParty = vch.party || '\u2014';
            const vchNo = vch.voucher_no || ('#' + r.voucher_id);

            tr.innerHTML =
                '<td style="' + TD_S + 'color:#38bdf8;font-weight:600;font-family:monospace;">#' + r.bank_statement_id + '</td>' +
                '<td style="' + TD_S + 'color:var(--color-text-secondary);font-size:12px;">' + displayDate(bs.transaction_date) + '</td>' +
                '<td style="' + TD_S + 'color:var(--color-text-primary);max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="' + escHtml(bsSender) + '">' +
                    '<div style="font-weight:600;">' + escHtml(bs.bank_name || 'Bank') + '</div>' +
                    '<div style="font-size:11px;color:var(--color-text-muted);overflow:hidden;text-overflow:ellipsis;">' + escHtml(bsSender) + '</div>' +
                '</td>' +
                '<td style="' + TD_S + 'text-align:right;font-weight:700;color:var(--color-text-primary);">' + formatCurrency(bs.amount) + '</td>' +
                '<td style="' + TD_S + 'font-family:monospace;color:var(--color-accent,#7cd5b1);font-weight:600;">' +
                    '#' + r.voucher_id + ' <span style="font-size:11px;opacity:0.75;">(' + escHtml(vchNo) + ')</span>' +
                '</td>' +
                '<td style="' + TD_S + 'color:var(--color-text-primary);font-weight:500;">' + escHtml(vchParty) + '</td>' +
                '<td style="' + TD_S + 'text-align:right;font-weight:700;color:#10B981;">' + formatCurrency(vch.amount) + '</td>' +
                '<td style="' + TD_S + '">' + getStatusBadge('Reconciled') + '</td>' +
                '<td style="' + TD_S + 'position:relative;">' +
                    '<button class="action-btn" style="background:none;border:none;color:var(--color-text-secondary);cursor:pointer;font-size:16px;padding:4px;" onclick="toggleBRSDropdown(event, ' + r.bank_statement_id + ')"><i class="ti ti-dots-vertical"></i></button>' +
                    '<div class="action-dropdown brs-dropdown" id="brs-dd-' + r.bank_statement_id + '" style="right:16px;top:40px;">' +
                        '<div class="action-dropdown-item remove" onclick="deleteBRSRecord(' + r.bank_statement_id + ')"><i class="ti ti-unlink"></i> Unlink Reconciliation</div>' +
                    '</div>' +
                '</td>';
            tbody.appendChild(tr);
        });

        if (window.VyomPagination) {
            window.VyomPagination.render('recon-pagination', {
                page: brsPage,
                limit: brsLimit,
                total: brsTotal,
                totalPages: brsTotalPages,
                itemLabel: 'reconciliations',
                onPageChange: (nextPage) => loadBRS(nextPage),
                onLimitChange: (nextLimit) => {
                    brsLimit = nextLimit;
                    loadBRS(1);
                },
            });
        }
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
/*  Actions: Delete / Unlink BRS                                        */
/* ------------------------------------------------------------------ */
async function deleteBRSRecord(id) {
    const ok = window.VyomPrompt
        ? await window.VyomPrompt.confirm('Are you sure you want to remove this 1-to-1 BRS reconciliation? The bank statement and sales voucher will be reverted to pending status.', { title: 'Unlink Reconciliation', confirmText: 'Unlink Entry', type: 'danger' })
        : confirm('Are you sure you want to remove this BRS reconciliation record?');
    if (!ok) return;

    try {
        const headers = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        const res = await fetch(window.API_BASE + '/BRS/' + id, { method: 'DELETE', credentials: 'include', headers: headers });
        if (!res.ok) throw new Error('Server returned ' + res.status);
        if (window.VyomPrompt) {
            window.VyomPrompt.alert('Reconciliation successfully unlinked and reverted to pending.', { title: 'Unlinked', type: 'success' });
        }
        await loadBRS();
    } catch (err) {
        console.error('[Reconciliations] Failed to delete BRS record:', err);
        if (window.VyomPrompt) {
            window.VyomPrompt.alert('Could not unlink BRS record: ' + err.message, { title: 'Operation Failed', type: 'error' });
        }
    }
}
window.deleteBRSRecord = deleteBRSRecord;

/* ------------------------------------------------------------------ */
/*  Automatic Reconciliation Engine Overlay Modal                       */
/* ------------------------------------------------------------------ */

function openAutoReconModal() {
    const modal = document.getElementById('auto-recon-modal');
    const body = document.getElementById('auto-recon-body');
    const readyCountEl = document.getElementById('auto-recon-ready-count');
    const acceptBtn = document.getElementById('btn-accept-reconciliations');

    if (!modal || !body) return;

    modal.style.display = 'flex';
    requestAnimationFrame(() => {
        modal.classList.add('show');
    });

    // Loading State
    body.innerHTML = `
        <div style="text-align:center;padding:50px 20px;">
            <div class="spinner" style="margin:0 auto 16px auto;width:34px;height:34px;border-width:3px;"></div>
            <div style="font-weight:700;font-size:15px;color:var(--color-text-primary);">Scanning Bank Statements &amp; Sales Vouchers...</div>
            <div style="font-size:12.5px;color:var(--color-text-secondary);margin-top:6px;max-width:460px;margin-left:auto;margin-right:auto;">
                Computing fuzzy sender name similarity and probabilistic amount variance to find optimal 1-to-1 pairings.
            </div>
        </div>
    `;

    if (readyCountEl) readyCountEl.textContent = 'Calculating matches...';
    if (acceptBtn) acceptBtn.disabled = true;

    // Fetch matches from engine
    const headers = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
    fetch(window.API_BASE + '/BRS/auto-match', { credentials: 'include', headers: headers })
        .then(res => {
            if (!res.ok) throw new Error('Server error ' + res.status);
            return res.json();
        })
        .then(data => {
            autoMatchData = data;
            selectedAutoMatches = new Set((data.matched || []).map(m => m.voucher_id));
            manualDropdownSelections.clear();
            renderAutoReconModalContent();
        })
        .catch(err => {
            console.error('[AutoRecon] Error fetching auto-match:', err);
            body.innerHTML = `
                <div style="text-align:center;padding:40px 20px;">
                    <i class="ti ti-alert-triangle" style="font-size:36px;color:#EF4444;margin-bottom:12px;"></i>
                    <div style="font-weight:700;font-size:15px;color:var(--color-text-primary);">Failed to analyze records</div>
                    <div style="font-size:12.5px;color:var(--color-text-muted);margin-top:6px;">${escHtml(err.message)}</div>
                    <button class="topbar-btn" onclick="openAutoReconModal()" style="margin-top:16px;background:var(--color-bg-card);color:var(--color-text-primary);border:1px solid var(--color-border);border-radius:8px;padding:8px 16px;cursor:pointer;">Retry</button>
                </div>
            `;
        });
}
window.openAutoReconModal = openAutoReconModal;

function closeAutoReconModal() {
    const modal = document.getElementById('auto-recon-modal');
    if (!modal) return;
    modal.classList.remove('show');
    setTimeout(() => {
        modal.style.display = 'none';
    }, 200);
}
window.closeAutoReconModal = closeAutoReconModal;

// Close modal on Escape
document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape') {
        const modal = document.getElementById('auto-recon-modal');
        if (modal && modal.classList.contains('show')) {
            closeAutoReconModal();
        }
    }
});

function renderAutoReconModalContent() {
    const body = document.getElementById('auto-recon-body');
    if (!body || !autoMatchData) return;

    const matched = autoMatchData.matched || [];
    const unmatched = autoMatchData.unmatched_vouchers || [];
    const remainingBs = autoMatchData.remaining_bank_statements || [];

    let html = '';

    /* -------------------------------------------------------------- */
    /*  Section 1: Auto-Matched Associations                            */
    /* -------------------------------------------------------------- */
    html += `
        <div style="display:flex;flex-direction:column;gap:12px;">
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
                <div style="font-weight:700;font-size:14px;color:var(--color-text-primary);display:flex;align-items:center;gap:8px;">
                    <span style="display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:6px;background:rgba(16,185,129,0.15);color:#10B981;font-size:13px;">
                        <i class="ti ti-check"></i>
                    </span>
                    Auto-Matched Associations
                    <span style="font-size:11px;padding:2px 8px;border-radius:12px;background:rgba(16,185,129,0.15);color:#10B981;font-weight:700;" id="modal-matched-pill">
                        ${matched.length} Pairs Detected
                    </span>
                </div>
                <div style="font-size:11.5px;color:var(--color-text-muted);">
                    Strict 1-to-1 matching enforced
                </div>
            </div>
    `;

    if (matched.length === 0) {
        html += `
            <div class="auto-recon-item" style="text-align:center;padding:20px;color:var(--color-text-muted);font-size:12.5px;">
                No automated 1-to-1 matches met the high-confidence similarity criteria. Use the manual association section below to pair vouchers with remaining bank statements.
            </div>
        `;
    } else {
        html += `
            <div style="display:flex;flex-direction:column;gap:8px;max-height:260px;overflow-y:auto;padding-right:4px;">
        `;
        matched.forEach((m, idx) => {
            const isChecked = selectedAutoMatches.has(m.voucher_id);
            const bs = m.bank_statement || {};
            const vch = m.voucher || {};
            const nameScore = Math.round((m.name_score || 0) * 100);
            const amtScore = Math.round((m.amount_score || 0) * 100);
            const conf = m.confidence_percent || Math.round((m.combined_score || 0) * 100);

            html += `
                <div class="auto-recon-item" style="display:flex;align-items:center;justify-content:space-between;gap:14px;${!isChecked ? 'opacity:0.55;background:transparent;' : ''}">
                    <div style="display:flex;align-items:center;gap:12px;min-width:0;flex:1;">
                        <input type="checkbox" id="chk-auto-${m.voucher_id}" ${isChecked ? 'checked' : ''} onchange="toggleAutoMatch(${m.voucher_id})" style="width:16px;height:16px;cursor:pointer;accent-color:var(--color-accent,#7cd5b1);" />
                        
                        <!-- Voucher Column -->
                        <div style="flex:1;min-width:0;">
                            <div style="font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--color-text-muted);font-weight:600;">Sales Voucher</div>
                            <div style="font-weight:700;font-size:13px;color:var(--color-text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                                ${escHtml(vch.party || 'Customer')}
                            </div>
                            <div style="font-size:11.5px;color:var(--color-text-secondary);font-family:monospace;">
                                ${escHtml(vch.voucher_no || '#' + vch.id)} · ${displayDate(vch.date)}
                            </div>
                            <div style="font-size:12px;font-weight:700;color:var(--color-accent,#7cd5b1);margin-top:2px;">
                                ${formatCurrency(vch.amount)}
                            </div>
                        </div>

                        <!-- Arrow Indicator -->
                        <div style="display:flex;flex-direction:column;align-items:center;gap:2px;padding:0 6px;">
                            <span style="font-size:10px;font-weight:700;padding:2px 6px;border-radius:6px;background:rgba(16,185,129,0.15);color:#10B981;">${conf}% Match</span>
                            <span style="font-size:9.5px;color:var(--color-text-muted);">Name ${nameScore}% · Amt ${amtScore}%</span>
                            <i class="ti ti-arrows-right-left" style="color:var(--color-text-muted);font-size:14px;margin-top:2px;"></i>
                        </div>

                        <!-- Bank Statement Column -->
                        <div style="flex:1;min-width:0;">
                            <div style="font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--color-text-muted);font-weight:600;">Bank Statement Line</div>
                            <div style="font-weight:700;font-size:13px;color:var(--color-text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                                ${escHtml(bs.bank_name || 'Bank Txn')}
                            </div>
                            <div style="font-size:11.5px;color:var(--color-text-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="${escHtml(bs.party_name || bs.description)}">
                                ${escHtml(bs.party_name || bs.description || 'Txn #' + bs.id)}
                            </div>
                            <div style="font-size:12px;font-weight:700;color:#10B981;margin-top:2px;">
                                ${formatCurrency(bs.amount)} · ${displayDate(bs.transaction_date)}
                            </div>
                        </div>
                    </div>

                    <!-- Action Toggle -->
                    <button type="button" onclick="toggleAutoMatch(${m.voucher_id})" style="background:none;border:none;color:var(--color-text-muted);cursor:pointer;font-size:14px;padding:4px;" title="${isChecked ? 'Exclude from batch' : 'Include in batch'}">
                        <i class="ti ${isChecked ? 'ti-circle-check' : 'ti-circle'}" style="${isChecked ? 'color:#10B981;font-size:18px;' : 'font-size:18px;'}"></i>
                    </button>
                </div>
            `;
        });
        html += `</div>`;
    }
    html += `</div>`;

    /* -------------------------------------------------------------- */
    /*  Section 2: Unmatched Sales Vouchers (Manual Dropdowns)          */
    /* -------------------------------------------------------------- */
    html += `
        <div style="display:flex;flex-direction:column;gap:12px;border-top:1px solid var(--color-border);padding-top:16px;">
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
                <div style="font-weight:700;font-size:14px;color:var(--color-text-primary);display:flex;align-items:center;gap:8px;">
                    <span style="display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:6px;background:rgba(245,158,11,0.15);color:#F59E0B;font-size:13px;">
                        <i class="ti ti-adjustments"></i>
                    </span>
                    Unmatched Sales Vouchers
                    <span style="font-size:11px;padding:2px 8px;border-radius:12px;background:rgba(245,158,11,0.15);color:#F59E0B;font-weight:700;">
                        ${unmatched.length} Vouchers
                    </span>
                </div>
                <div style="font-size:11.5px;color:var(--color-text-muted);">
                    Select candidate bank statement sorted by amount probability
                </div>
            </div>
    `;

    if (unmatched.length === 0) {
        html += `
            <div class="auto-recon-item" style="text-align:center;padding:16px;color:#10B981;font-size:12.5px;font-weight:600;">
                <i class="ti ti-circle-check"></i> All active sales vouchers have been automatically matched!
            </div>
        `;
    } else {
        html += `
            <div style="display:flex;flex-direction:column;gap:10px;max-height:280px;overflow-y:auto;padding-right:4px;">
        `;

        unmatched.forEach(item => {
            const v = item.voucher || {};
            const suggestions = item.suggestions || [];
            const currentSelection = manualDropdownSelections.get(v.id) || '';

            html += `
                <div class="auto-recon-item" style="display:flex;flex-direction:column;gap:8px;">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
                        <div style="min-width:0;">
                            <div style="font-weight:700;font-size:13px;color:var(--color-text-primary);">
                                ${escHtml(v.party || 'Customer')}
                            </div>
                            <div style="font-size:11.5px;color:var(--color-text-secondary);font-family:monospace;">
                                ${escHtml(v.voucher_no || '#' + v.id)} · ${displayDate(v.date)} · <strong style="color:var(--color-accent,#7cd5b1);">${formatCurrency(v.amount)}</strong>
                            </div>
                        </div>

                        <!-- Dropdown ranked from highest to lowest probability -->
                        <div style="flex:1;max-width:420px;min-width:260px;">
                            <select class="auto-recon-select auto-recon-unmatched-dropdown" data-voucher-id="${v.id}" onchange="handleManualDropdownChange(${v.id}, this.value)">
                                <option value="">-- Do not reconcile (Skip) --</option>
            `;

            suggestions.forEach(s => {
                const bs = s.bank_statement || {};
                const isSelected = (currentSelection === bs.id);
                const prob = s.probability || 0;
                const bsLabel = `[${prob}% Match] ${formatCurrency(bs.amount)} · ${escHtml(bs.bank_name || 'Bank')} · ${displayDate(bs.transaction_date)} · ${escHtml(bs.party_name || bs.description || '')}`;
                html += `<option value="${bs.id}" ${isSelected ? 'selected' : ''}>${bsLabel}</option>`;
            });

            html += `
                            </select>
                        </div>
                    </div>
                </div>
            `;
        });

        html += `</div>`;
    }

    html += `</div>`;

    body.innerHTML = html;

    // Refresh option disabled states to guarantee 1-to-1 matching across dropdowns
    updateDropdownOptionsDisabledState();
    updateModalSummary();
}

function toggleAutoMatch(vchId) {
    if (selectedAutoMatches.has(vchId)) {
        selectedAutoMatches.delete(vchId);
    } else {
        selectedAutoMatches.add(vchId);
    }
    renderAutoReconModalContent();
}
window.toggleAutoMatch = toggleAutoMatch;

function handleManualDropdownChange(vchId, bsIdVal) {
    const bsId = parseInt(bsIdVal, 10);
    if (!bsIdVal || isNaN(bsId)) {
        manualDropdownSelections.delete(vchId);
    } else {
        manualDropdownSelections.set(vchId, bsId);
    }
    updateDropdownOptionsDisabledState();
    updateModalSummary();
}
window.handleManualDropdownChange = handleManualDropdownChange;

/**
 * Enforces 1-to-1 matching across all manual dropdowns in real-time.
 * If a bank statement is chosen in dropdown A, it is disabled in dropdowns B, C, etc.
 */
function updateDropdownOptionsDisabledState() {
    const selectedBsIds = new Set(manualDropdownSelections.values());

    const dropdowns = document.querySelectorAll('.auto-recon-unmatched-dropdown');
    dropdowns.forEach(dd => {
        const currentVchId = parseInt(dd.getAttribute('data-voucher-id'), 10);
        const mySelection = manualDropdownSelections.get(currentVchId);

        Array.from(dd.options).forEach(opt => {
            const optVal = parseInt(opt.value, 10);
            if (!optVal) {
                opt.disabled = false;
                return;
            }
            // If another dropdown picked this bank statement, disable it here
            if (selectedBsIds.has(optVal) && optVal !== mySelection) {
                opt.disabled = true;
                opt.text = opt.text.replace(' [Already Selected elsewhere]', '') + ' [Already Selected elsewhere]';
            } else {
                opt.disabled = false;
                opt.text = opt.text.replace(' [Already Selected elsewhere]', '');
            }
        });
    });
}

function updateModalSummary() {
    const readyCountEl = document.getElementById('auto-recon-ready-count');
    const acceptBtn = document.getElementById('btn-accept-reconciliations');
    if (!readyCountEl) return;

    const autoCount = selectedAutoMatches.size;
    const manualCount = manualDropdownSelections.size;
    const total = autoCount + manualCount;

    readyCountEl.innerHTML = `<strong>${total}</strong> 1-to-1 match${total === 1 ? '' : 'es'} ready (<span style="color:#10B981;">${autoCount} auto</span> + <span style="color:#38bdf8;">${manualCount} manual</span>)`;
    if (acceptBtn) {
        acceptBtn.disabled = (total === 0);
    }
}

/**
 * Accept and confirm reconciliation creation flow
 */
async function acceptReconciliations() {
    if (!autoMatchData) return;

    // Collect all confirmed pairs
    const pairs = [];
    const bsSet = new Set();
    const vchSet = new Set();

    // 1. Auto-matches
    (autoMatchData.matched || []).forEach(m => {
        if (selectedAutoMatches.has(m.voucher_id)) {
            if (bsSet.has(m.bank_statement_id) || vchSet.has(m.voucher_id)) {
                console.warn('Collision detected in auto-match item:', m);
                return;
            }
            bsSet.add(m.bank_statement_id);
            vchSet.add(m.voucher_id);
            pairs.push({
                bank_statement_id: m.bank_statement_id,
                voucher_id: m.voucher_id
            });
        }
    });

    // 2. Manual selections
    manualDropdownSelections.forEach((bsId, vchId) => {
        if (bsSet.has(bsId)) {
            console.warn('1-to-1 violation detected for bank statement ID', bsId);
            return;
        }
        if (vchSet.has(vchId)) {
            console.warn('1-to-1 violation detected for voucher ID', vchId);
            return;
        }
        bsSet.add(bsId);
        vchSet.add(vchId);
        pairs.push({
            bank_statement_id: bsId,
            voucher_id: vchId
        });
    });

    if (pairs.length === 0) {
        if (window.VyomPrompt) {
            window.VyomPrompt.alert('Please select or review at least one reconciliation pair to proceed.', { title: 'No Reconciliations Selected', type: 'warning' });
        } else {
            alert('Please select at least one reconciliation pair.');
        }
        return;
    }

    // Prompt user confirmation
    const confirmMessage = `Confirm and commit ${pairs.length} reconciliation${pairs.length === 1 ? '' : 's'} to the BRS ledger? Each bank statement and sales voucher will be 1-to-1 linked and cleared.`;
    const ok = window.VyomPrompt
        ? await window.VyomPrompt.confirm(confirmMessage, { title: 'Confirm BRS Reconciliations', confirmText: 'Confirm & Commit (' + pairs.length + ')', type: 'success' })
        : confirm(confirmMessage);

    if (!ok) return;

    const acceptBtn = document.getElementById('btn-accept-reconciliations');
    if (acceptBtn) {
        if (window.VyomButton) {
            window.VyomButton.setLoading(acceptBtn, 'Committing…');
        } else {
            acceptBtn.disabled = true;
            acceptBtn.innerHTML = '<div class="spinner" style="width:14px;height:14px;display:inline-block;vertical-align:middle;margin-right:6px;"></div> Committing...';
        }
    }

    try {
        const headers = window.VyomUser ? Object.assign({ 'Content-Type': 'application/json' }, window.VyomUser.getAuthHeaders()) : { 'Content-Type': 'application/json' };
        const res = await fetch(window.API_BASE + '/BRS/bulk', {
            method: 'POST',
            credentials: 'include',
            headers: headers,
            body: JSON.stringify({ matches: pairs })
        });

        if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData.detail || 'Server returned status ' + res.status);
        }

        const data = await res.json();
        closeAutoReconModal();

        if (window.VyomPrompt) {
            window.VyomPrompt.alert(`Successfully created ${data.created_count || pairs.length} BRS reconciliation record(s).`, { title: 'Reconciliations Created', type: 'success' });
        }

        // Refresh BRS table and metrics
        await loadBRS();

    } catch (err) {
        console.error('[AutoRecon] Commit failed:', err);
        if (window.VyomPrompt) {
            window.VyomPrompt.alert('Failed to commit reconciliations: ' + err.message, { title: 'Error', type: 'error' });
        } else {
            alert('Failed to commit reconciliations: ' + err.message);
        }
        if (acceptBtn) {
            if (window.VyomButton) {
                window.VyomButton.setError(acceptBtn, 'Commit Failed', 2200);
            } else {
                acceptBtn.disabled = false;
                acceptBtn.innerHTML = '<i class="ti ti-check"></i> Accept &amp; Confirm Reconciliations';
            }
        }
    }
}
window.acceptReconciliations = acceptReconciliations;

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
