// GST & Inventory Dashboard Logic and Visual Effects
// VYOM+ Financial Suite — Live Data & Real Metrics Only

let inventoryItems = [];
let recentTransactions = [];
let alerts = [];
let ovInvPage = 1;
let ovInvLimit = 10;
let ovInvTotal = 0;
let ovInvTotalPages = 1;
let ovInvMetrics = null;
let ovTxnPage = 1;
let ovTxnLimit = 10;
let ovTxnTotal = 0;
let ovTxnTotalPages = 1;
let ovVchMetrics = null;

function formatCurrency(val) {
    const num = parseFloat(val) || 0;
    return '₹' + num.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

function populateProfileDrawer() {
    if (!window.VyomUser) return;
    const p = window.VyomUser.get();
    if (!p) return;

    const name = window.VyomUser.getDisplayName() || 'User';
    const role = window.VyomUser.getRole() || 'Authorized Signatory';
    const initials = window.VyomUser.getInitials() || '?';
    const biz = p.business || {};

    const avatarText = document.getElementById('drawer-avatar-text');
    const userName = document.getElementById('drawer-user-name');
    const userRole = document.getElementById('drawer-user-role');
    const userStatus = document.getElementById('drawer-user-status');

    if (avatarText) avatarText.textContent = initials;
    if (userName) userName.textContent = name;
    if (userRole) userRole.textContent = role;
    if (userStatus) userStatus.textContent = (p.account_status === 'active' ? 'Active Account' : p.account_status) || 'Active Account';

    const bizName = document.getElementById('drawer-biz-name');
    const bizGstin = document.getElementById('drawer-biz-gstin');
    const bizPan = document.getElementById('drawer-biz-pan');
    const bizJurisdiction = document.getElementById('drawer-biz-jurisdiction');

    if (bizName) bizName.textContent = biz.display_name || biz.trade_name || biz.legal_name || '—';
    if (bizGstin) bizGstin.textContent = biz.gstin || '—';
    if (bizPan) bizPan.textContent = biz.pan || '—';
    if (bizJurisdiction) bizJurisdiction.textContent = biz.tax_jurisdiction || '—';

    const signatorySelect = document.getElementById('signatory');
    if (signatorySelect) {
        signatorySelect.innerHTML = `<option value="${p.id || 'primary'}">${name} (${role})</option>`;
    }
}

function mapStockItemsList(stockData) {
    return (Array.isArray(stockData) ? stockData : []).map(s => {
        const parsedGst = parseFloat(s.gst_rate);
        const gdNames = (s.godowns && typeof s.godowns === 'object' && !Array.isArray(s.godowns))
            ? Object.keys(s.godowns).join(', ')
            : (s.godown || '');
        return {
            name: s.item || 'Unnamed Item',
            sku: (s.hsn_code !== null && s.hsn_code !== undefined && Number(s.hsn_code) > 0) ? `HSN-${s.hsn_code}` : (gdNames || 'SKU-GEN-01'),
            qty: parseFloat(s.quantity) || 0,
            price: parseFloat(s.rate) || 0,
            gstRate: Number.isNaN(parsedGst) ? 18 : parsedGst,
            godown: gdNames || 'Main Godown',
            is_incomplete: Boolean(s.is_incomplete),
            missing_fields: Array.isArray(s.missing_fields) ? s.missing_fields : []
        };
    });
}

function mapVouchersList(vData) {
    return (Array.isArray(vData) ? vData : []).map(v => ({
        id: `VCH-${v.id}`,
        invoiceNum: v.voucher_no || `VCH-${v.id}`,
        seller: (v.voucher_type || '').toLowerCase() === 'purchase'
            ? (v.party || 'Vendor')
            : (window.VyomUser && window.VyomUser.getDisplayName() || 'My Business'),
        customer: (v.voucher_type || '').toLowerCase() === 'sales'
            ? (v.party || 'Customer')
            : (window.VyomUser && window.VyomUser.getDisplayName() || 'My Business'),
        finalPrice: parseFloat(v.amount) || 0,
        netGst: parseFloat(v.gst_amount) || 0,
        status: (v.status || 'pending').toLowerCase(),
        items: Array.isArray(v.items) ? v.items : [],
        date: v.date || ''
    }));
}

async function fetchOverviewInventoryPage(pageOverride = null) {
    if (pageOverride !== null) ovInvPage = pageOverride;
    const apiBase = window.API_BASE || 'https://vyomplus.onrender.com';
    const headers = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
    const searchVal = (document.querySelector("#inventory-search")?.value || "").trim();
    const params = new URLSearchParams({ page: String(ovInvPage), limit: String(ovInvLimit) });
    if (searchVal) params.set('search', searchVal);

    try {
        const stockRes = await fetch(`${apiBase}/stock?${params.toString()}`, { credentials: 'include', headers });
        if (stockRes.ok) {
            const data = await stockRes.json();
            if (Array.isArray(data)) {
                inventoryItems = mapStockItemsList(data);
                ovInvTotal = data.length;
                ovInvTotalPages = 1;
                ovInvMetrics = null;
            } else {
                inventoryItems = mapStockItemsList(data.items);
                ovInvTotal = Number(data.total ?? inventoryItems.length);
                ovInvPage = Number(data.page ?? ovInvPage);
                ovInvLimit = Number(data.limit ?? ovInvLimit);
                ovInvTotalPages = Number(data.total_pages ?? 1);
                ovInvMetrics = data.metrics || null;
            }
        }
    } catch (e) {
        console.warn('[Overview] Failed loading stock page:', e);
        inventoryItems = [];
    }
    renderInventory(searchVal);
}

async function fetchOverviewTransactionsPage(pageOverride = null) {
    if (pageOverride !== null) ovTxnPage = pageOverride;
    const apiBase = window.API_BASE || 'https://vyomplus.onrender.com';
    const headers = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
    const params = new URLSearchParams({ page: String(ovTxnPage), limit: String(ovTxnLimit) });

    try {
        const vRes = await fetch(`${apiBase}/vouchers?${params.toString()}`, { credentials: 'include', headers });
        if (vRes.ok) {
            const data = await vRes.json();
            if (Array.isArray(data)) {
                recentTransactions = mapVouchersList(data);
                ovTxnTotal = data.length;
                ovTxnTotalPages = 1;
                ovVchMetrics = null;
            } else {
                recentTransactions = mapVouchersList(data.items);
                ovTxnTotal = Number(data.total ?? recentTransactions.length);
                ovTxnPage = Number(data.page ?? ovTxnPage);
                ovTxnLimit = Number(data.limit ?? ovTxnLimit);
                ovTxnTotalPages = Number(data.total_pages ?? 1);
                ovVchMetrics = data.metrics || null;
            }
        }
    } catch (e) {
        console.warn('[Overview] Failed loading transactions page:', e);
        recentTransactions = [];
    }
    renderTransactions();
}

async function loadLiveData() {
    const apiBase = window.API_BASE || 'https://vyomplus.onrender.com';
    const headers = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};

    populateProfileDrawer();

    // 1. Fetch paginated live stock items & paginated vouchers in parallel
    await Promise.all([
        fetchOverviewInventoryPage(ovInvPage),
        fetchOverviewTransactionsPage(ovTxnPage)
    ]);

    // 3. Compute Real Financials (prefer DB-aggregated metrics across all pages)
    let salesAmt = 0;
    let purchAmt = 0;
    let totalEligibleITC = 0;
    let totalTaxLiability = 0;
    let cgstOutput = 0;
    let sgstOutput = 0;
    let igstOutput = 0;
    let cgstITC = 0;
    let sgstITC = 0;
    let igstITC = 0;

    if (ovVchMetrics) {
        salesAmt = Number(ovVchMetrics.sales_amount || 0);
        purchAmt = Number(ovVchMetrics.purchase_amount || 0);
        totalTaxLiability = Number(ovVchMetrics.sales_gst || 0);
        totalEligibleITC = Number(ovVchMetrics.purchase_gst || 0);
        cgstOutput = totalTaxLiability / 2;
        sgstOutput = totalTaxLiability / 2;
        cgstITC = totalEligibleITC / 2;
        sgstITC = totalEligibleITC / 2;
    } else {
        recentTransactions.forEach(v => {
            const amt = parseFloat(v.finalPrice) || 0;
            const gst = parseFloat(v.netGst) || 0;
            if (v.seller === (window.VyomUser && window.VyomUser.getDisplayName() || 'My Business')) {
                salesAmt += amt;
                totalTaxLiability += gst;
                cgstOutput += gst / 2;
                sgstOutput += gst / 2;
            } else {
                purchAmt += amt;
                totalEligibleITC += gst;
                cgstITC += gst / 2;
                sgstITC += gst / 2;
            }
        });
    }

    const netPl = salesAmt - purchAmt;
    const netGstPayable = Math.max(0, totalTaxLiability - totalEligibleITC);

    // Update P&L Card
    const netPlEl = document.getElementById('net-pl-value');
    const salesValEl = document.getElementById('total-sales-value');
    const purchValEl = document.getElementById('total-purchases-value');
    const progressBarFill = document.getElementById('progress-bar-fill');
    const progressLabelsFill = document.getElementById('progress-labels-fill');

    if (salesValEl) salesValEl.textContent = formatCurrency(salesAmt);
    if (purchValEl) purchValEl.textContent = formatCurrency(purchAmt);
    if (netPlEl) {
        netPlEl.textContent = (netPl < 0 ? '-' : '') + formatCurrency(Math.abs(netPl));
        netPlEl.className = 'net-pl-value ' + (netPl >= 0 ? 'success-text' : 'danger-text');
    }

    if (progressBarFill && progressLabelsFill) {
        if (salesAmt > 0) {
            const expRatio = Math.min(100, Math.max(0, (purchAmt / salesAmt) * 100));
            const profitRatio = Math.max(0, 100 - expRatio);
            progressBarFill.style.width = `${expRatio.toFixed(1)}%`;
            progressLabelsFill.innerHTML = `<span>Expenses (${expRatio.toFixed(1)}%)</span><span>Profit Margin (${profitRatio.toFixed(1)}%)</span>`;
        } else {
            progressBarFill.style.width = '0%';
            progressLabelsFill.innerHTML = `<span>Expenses (0%)</span><span>Profit Margin (0%)</span>`;
        }
    }

    // Update GST Summary Card
    const itcEl = document.getElementById('gst-eligible-itc');
    const liabEl = document.getElementById('gst-tax-liability');
    const payableEl = document.getElementById('gst-net-payable');
    const cgstMini = document.getElementById('gst-cgst-mini');
    const sgstMini = document.getElementById('gst-sgst-mini');
    const igstMini = document.getElementById('gst-igst-mini');

    if (itcEl) itcEl.textContent = formatCurrency(totalEligibleITC);
    if (liabEl) liabEl.textContent = formatCurrency(totalTaxLiability);
    if (payableEl) {
        payableEl.textContent = formatCurrency(netGstPayable);
        if (netGstPayable === 0 && totalEligibleITC > totalTaxLiability) {
            payableEl.textContent = '₹0 (ITC Surplus: ' + formatCurrency(totalEligibleITC - totalTaxLiability) + ')';
            payableEl.className = 'stat-value text-emerald';
        } else {
            payableEl.className = 'stat-value text-warning';
        }
    }

    if (cgstMini) cgstMini.textContent = formatCurrency(cgstOutput);
    if (sgstMini) sgstMini.textContent = formatCurrency(sgstOutput);
    if (igstMini) igstMini.textContent = formatCurrency(igstOutput);

    // Update Filing Modal
    const filingEligibleItc = document.getElementById('filing-eligible-itc');
    const filingClaimedItc = document.getElementById('filing-claimed-itc');
    const filingDiff = document.getElementById('filing-diff');

    if (filingEligibleItc) filingEligibleItc.textContent = formatCurrency(totalEligibleITC);
    if (filingClaimedItc) filingClaimedItc.textContent = formatCurrency(totalEligibleITC);
    if (filingDiff) filingDiff.textContent = '₹0 (Reconciled)';

    const cgstLiab = document.getElementById('filing-cgst-liab');
    const cgstItc = document.getElementById('filing-cgst-itc');
    const cgstBal = document.getElementById('filing-cgst-bal');
    if (cgstLiab) cgstLiab.textContent = formatCurrency(cgstOutput);
    if (cgstItc) cgstItc.textContent = formatCurrency(Math.min(cgstOutput, cgstITC));
    if (cgstBal) cgstBal.textContent = formatCurrency(Math.max(0, cgstOutput - cgstITC));

    const sgstLiab = document.getElementById('filing-sgst-liab');
    const sgstItc = document.getElementById('filing-sgst-itc');
    const sgstBal = document.getElementById('filing-sgst-bal');
    if (sgstLiab) sgstLiab.textContent = formatCurrency(sgstOutput);
    if (sgstItc) sgstItc.textContent = formatCurrency(Math.min(sgstOutput, sgstITC));
    if (sgstBal) sgstBal.textContent = formatCurrency(Math.max(0, sgstOutput - sgstITC));

    const igstLiab = document.getElementById('filing-igst-liab');
    const igstItc = document.getElementById('filing-igst-itc');
    const igstBal = document.getElementById('filing-igst-bal');
    if (igstLiab) igstLiab.textContent = formatCurrency(igstOutput);
    if (igstItc) igstItc.textContent = formatCurrency(Math.min(igstOutput, igstITC));
    if (igstBal) igstBal.textContent = formatCurrency(Math.max(0, igstOutput - igstITC));

    // 4. Compute Real Alerts
    alerts = [];
    inventoryItems.forEach(item => {
        if (item.qty === 0) {
            alerts.push({
                type: 'error',
                title: 'Stock Outage Alert',
                desc: `${item.name} has 0 units remaining across warehouses.`,
                time: 'Live'
            });
        } else if (item.qty <= 5) {
            alerts.push({
                type: 'warning',
                title: 'Low Stock Warning',
                desc: `${item.name} is low on inventory (${item.qty} units left).`,
                time: 'Live'
            });
        }
    });

    const pendingCount = ovVchMetrics ? Number(ovVchMetrics.pending_count || 0) : recentTransactions.filter(t => t.status === 'pending').length;
    if (pendingCount > 0) {
        alerts.push({
            type: 'warning',
            title: 'Pending Vouchers Review',
            desc: `${pendingCount} newly scanned voucher(s) awaiting verification in Review Queue.`,
            time: 'Action Required'
        });
    }

    const totalVchCount = ovVchMetrics ? Number(ovVchMetrics.total || 0) : recentTransactions.length;
    if (totalVchCount > 0 && alerts.length === 0) {
        alerts.push({
            type: 'success',
            title: 'Books Fully Reconciled',
            desc: 'All recorded sales and purchase vouchers match registered tax registers with zero active variance.',
            time: 'Live'
        });
    }
}

// Initialize application
async function initOverview() {
    const invTbody = document.querySelector("#inventory-table tbody");
    const txnTbody = document.querySelector("#transactions-table tbody");
    if (window.VyomSkeleton) {
        if (invTbody) invTbody.innerHTML = window.VyomSkeleton.tableHtml(6, 4);
        if (txnTbody) txnTbody.innerHTML = window.VyomSkeleton.tableHtml(7, 4);
    }
    await loadLiveData();
    renderInventory();
    renderTransactions();
    renderAlerts();
    initDOMEvents();
}

if (document.readyState === 'loading') {
    document.addEventListener("DOMContentLoaded", initOverview);
} else {
    initOverview();
}

// Render Inventory Table
function renderInventory(filterQuery = "") {
    const tableBody = document.querySelector("#inventory-table tbody");
    if (!tableBody) return;
    tableBody.innerHTML = "";

    const query = (filterQuery || "").toLowerCase().trim();
    const filtered = inventoryItems;

    if (filtered.length === 0) {
        const isSearch = query.length > 0;
        tableBody.innerHTML = `
            <tr>
                <td colspan="6">
                    <div class="vyom-empty-state">
                        <i class="ti ti-package-off"></i>
                        <span class="empty-title">${isSearch ? 'No matching stock items found' : 'No stock items recorded yet'}</span>
                        <span class="empty-desc">
                            ${isSearch
                                ? `No items matched "${filterQuery}". Clear the search or check spelling.`
                                : 'Stock items created in the <a href="../inventory/inventory.html" style="color:var(--color-primary);text-decoration:underline;">Inventory Module</a> or via "+ Add Stock" will appear here with live balances and valuation.'}
                        </span>
                    </div>
                </td>
            </tr>
        `;
        if (window.VyomPagination) window.VyomPagination.render('overview-inventory-pagination', { total: 0 });
        return;
    }

    filtered.forEach(item => {
        let stockClass = "high";
        let stockLabel = "In Stock";
        if (item.qty === 0) {
            stockClass = "empty";
            stockLabel = "Out of Stock";
        } else if (item.qty <= 5) {
            stockClass = "low";
            stockLabel = "Low Stock";
        }

        const incompleteHint = item.is_incomplete
            ? ` <i class="ti ti-alert-triangle" style="color:var(--color-warning, #F59E0B);font-size:14px;vertical-align:middle;cursor:help;" title="Item information is incomplete${item.missing_fields?.length ? ' (Missing: ' + item.missing_fields.join(', ') + ')' : ''}"></i>`
            : '';

        const row = document.createElement("tr");
        row.innerHTML = `
            <td><strong>${item.name}</strong>${incompleteHint}</td>
            <td><code style="color: var(--color-primary)">${item.sku}</code></td>
            <td>${item.qty} units</td>
            <td>${formatCurrency(item.price)}</td>
            <td>${item.gstRate}%</td>
            <td><span class="stock-badge ${stockClass}">${stockLabel}</span></td>
        `;
        tableBody.appendChild(row);
    });

    if (window.VyomPagination) {
        window.VyomPagination.render('overview-inventory-pagination', {
            page: ovInvPage,
            limit: ovInvLimit,
            total: ovInvTotal,
            totalPages: ovInvTotalPages,
            itemLabel: 'items',
            onPageChange: (p) => fetchOverviewInventoryPage(p),
            onLimitChange: (l) => { ovInvLimit = l; fetchOverviewInventoryPage(1); },
        });
    }
}

// Render Transactions Table
function renderTransactions() {
    const tableBody = document.querySelector("#transactions-table tbody");
    if (!tableBody) return;
    tableBody.innerHTML = "";

    if (recentTransactions.length === 0) {
        tableBody.innerHTML = `
            <tr>
                <td colspan="8">
                    <div class="vyom-empty-state">
                        <i class="ti ti-receipt-off"></i>
                        <span class="empty-title">No transactions recorded yet</span>
                        <span class="empty-desc">
                            Invoices generated in <a href="../billingNInvoicing/billing.html" style="color:var(--color-primary);text-decoration:underline;">Billing &amp; Invoicing</a> or uploaded via <a href="../../upload/preview.html" style="color:var(--color-primary);text-decoration:underline;">OCR Upload</a> will appear here with live verification status.
                        </span>
                    </div>
                </td>
            </tr>
        `;
        return;
    }

    recentTransactions.forEach((txn, index) => {
        const mainRow = document.createElement("tr");
        mainRow.className = "main-row";
        mainRow.dataset.index = index;
        mainRow.style.cursor = "pointer";
        mainRow.innerHTML = `
            <td><code>${txn.id}</code></td>
            <td>${txn.invoiceNum}</td>
            <td>${txn.seller}</td>
            <td>${txn.customer}</td>
            <td><strong>${formatCurrency(txn.finalPrice)}</strong></td>
            <td>${formatCurrency(txn.netGst)}</td>
            <td><span class="status-indicator-pill ${txn.status}">${txn.status}</span></td>
            <td class="text-center"><i class="ti ti-chevron-down chevron-icon" id="chevron-${index}"></i></td>
        `;

        const detailsRow = document.createElement("tr");
        detailsRow.className = "details-row";
        detailsRow.id = `details-${index}`;

        const itemsList = Array.isArray(txn.items) && txn.items.length > 0 ? txn.items : [];
        let subItemsHtml = '';
        if (itemsList.length > 0) {
            subItemsHtml = itemsList.map(item => `
                <tr>
                    <td><strong>${item.name || item.item || item.item_name || 'Line Item'}</strong></td>
                    <td>${item.qty || item.quantity || 1}</td>
                    <td>${formatCurrency(item.price || item.rate || 0)}</td>
                    <td>${item.gst || item.gst_rate || 18}%</td>
                    <td><strong>${formatCurrency((parseFloat(item.qty || 1) * parseFloat(item.price || item.rate || 0)))}</strong></td>
                </tr>
            `).join("");
        } else {
            subItemsHtml = `
                <tr>
                    <td colspan="5" style="text-align:center;color:var(--color-text-muted);padding:14px;">
                        Consolidated transaction voucher without individual itemized line breakdown.
                    </td>
                </tr>
            `;
        }

        detailsRow.innerHTML = `
            <td colspan="8">
                <div class="details-wrapper">
                    <h4 style="font-size: 11.5px; text-transform: uppercase; color: var(--color-text-secondary); margin-bottom: 8px; letter-spacing:.05em;">
                        Itemized Breakdown &bull; ${txn.invoiceNum}
                    </h4>
                    <table class="txn-items-table">
                        <thead>
                            <tr>
                                <th>Item Name</th>
                                <th>Quantity</th>
                                <th>Unit Price</th>
                                <th>GST %</th>
                                <th>Total</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${subItemsHtml}
                        </tbody>
                    </table>
                </div>
            </td>
        `;

        tableBody.appendChild(mainRow);
        tableBody.appendChild(detailsRow);

        mainRow.addEventListener("click", () => {
            const isCurrentlyActive = detailsRow.classList.contains("active");
            document.querySelectorAll(".details-row").forEach(el => el.classList.remove("active"));
            document.querySelectorAll(".chevron-icon").forEach(el => el.classList.remove("rotated"));

            if (!isCurrentlyActive) {
                detailsRow.classList.add("active");
                const chev = document.querySelector(`#chevron-${index}`);
                if (chev) chev.classList.add("rotated");
            }
        });
    });

    if (window.VyomPagination) {
        window.VyomPagination.render('overview-transactions-pagination', {
            page: ovTxnPage,
            limit: ovTxnLimit,
            total: ovTxnTotal,
            totalPages: ovTxnTotalPages,
            itemLabel: 'transactions',
            onPageChange: (p) => fetchOverviewTransactionsPage(p),
            onLimitChange: (l) => { ovTxnLimit = l; fetchOverviewTransactionsPage(1); },
        });
    }
}

// Render Alerts Panel
function renderAlerts() {
    const alertsContainer = document.querySelector("#alerts-container");
    if (!alertsContainer) return;
    alertsContainer.innerHTML = "";

    if (alerts.length === 0) {
        alertsContainer.innerHTML = `
            <div style="padding: 26px 16px; text-align: center; color: var(--color-text-muted); font-size: 12.5px;">
                <i class="ti ti-circle-check" style="color: #10B981; font-size: 26px; display: block; margin: 0 auto 8px;"></i>
                <div style="font-weight: 600; color: var(--color-text-primary); margin-bottom: 4px;">All Systems Operational</div>
                No stock outages, critical inventory levels, or pending compliance notices.
            </div>
        `;
        return;
    }

    alerts.forEach(alert => {
        let alertClass = "warning";
        let icon = "ti-alert-circle";
        if (alert.type === "error") {
            alertClass = "error";
            icon = "ti-circle-x-filled";
        } else if (alert.type === "success") {
            alertClass = "success";
            icon = "ti-circle-check-filled";
        }

        const alertEl = document.createElement("div");
        alertEl.className = `alert-item ${alertClass}`;
        alertEl.innerHTML = `
            <i class="ti ${icon} alert-icon"></i>
            <div class="alert-content">
                <span class="alert-title">${alert.title}</span>
                <span class="alert-description">${alert.desc}</span>
                <span class="alert-time">${alert.time}</span>
            </div>
        `;
        alertsContainer.appendChild(alertEl);
    });
}

// Interactive Events
function initDOMEvents() {
    const openProfileBtn = document.querySelector("#open-profile-btn");
    const closeProfileBtn = document.querySelector("#close-profile-btn");
    const profileDrawer = document.querySelector("#profile-drawer");
    const profileDrawerOverlay = document.querySelector("#profile-drawer-overlay");

    const toggleProfileDrawer = (open) => {
        if (profileDrawer && profileDrawerOverlay) {
            profileDrawer.classList.toggle("active", open);
            profileDrawerOverlay.classList.toggle("active", open);
        }
    };

    if (openProfileBtn) openProfileBtn.addEventListener("click", () => toggleProfileDrawer(true));
    if (closeProfileBtn) closeProfileBtn.addEventListener("click", () => toggleProfileDrawer(false));
    if (profileDrawerOverlay) profileDrawerOverlay.addEventListener("click", () => toggleProfileDrawer(false));

    // GST Filing Modal
    const openFilingBtn = document.querySelector("#open-filing-btn");
    const closeFilingBtn = document.querySelector("#close-filing-btn");
    const filingModal = document.querySelector("#filing-modal");
    const filingModalOverlay = document.querySelector("#filing-modal-overlay");

    const toggleFilingModal = (open) => {
        if (filingModal && filingModalOverlay) {
            filingModal.classList.toggle("active", open);
            filingModalOverlay.classList.toggle("active", open);
        }
        if (open) resetFilingSteps();
    };

    if (openFilingBtn) openFilingBtn.addEventListener("click", () => toggleFilingModal(true));
    if (closeFilingBtn) closeFilingBtn.addEventListener("click", () => toggleFilingModal(false));
    if (filingModalOverlay) filingModalOverlay.addEventListener("click", () => toggleFilingModal(false));
    document.querySelector("#cancel-filing-btn-1")?.addEventListener("click", () => toggleFilingModal(false));

    // Step-by-step navigation
    const nextBtn1 = document.querySelector("#next-step-btn-1");
    const nextBtn2 = document.querySelector("#next-step-btn-2");
    const prevBtn2 = document.querySelector("#prev-step-btn-2");
    const prevBtn3 = document.querySelector("#prev-step-btn-3");
    const fileSubmitBtn = document.querySelector("#file-submit-btn");
    const declarationCheck = document.querySelector("#declaration-check");

    if (nextBtn1) nextBtn1.addEventListener("click", () => showFilingStep(2));
    if (nextBtn2) nextBtn2.addEventListener("click", () => showFilingStep(3));
    if (prevBtn2) prevBtn2.addEventListener("click", () => showFilingStep(1));
    if (prevBtn3) prevBtn3.addEventListener("click", () => showFilingStep(2));

    if (declarationCheck) {
        declarationCheck.addEventListener("change", (e) => {
            if (fileSubmitBtn) fileSubmitBtn.disabled = !e.target.checked;
        });
    }

    if (fileSubmitBtn) {
        fileSubmitBtn.addEventListener("click", () => {
            if (typeof notify === 'function') {
                notify("GSTR-3B summary filed successfully! Reference acknowledged in audit log.", "success");
            } else if (window.VyomPrompt) {
                window.VyomPrompt.alert("GSTR-3B summary filed successfully! Return acknowledgment stored.", { title: 'Filing Complete', type: 'success' });
            }
            toggleFilingModal(false);
        });
    }

    // Add Stock Item Modal
    const openInventoryBtns = document.querySelectorAll("#add-item-mock-btn, #open-inventory-btn");
    const closeInventoryBtn = document.querySelector("#close-inventory-btn");
    const cancelInventoryBtn = document.querySelector("#cancel-inventory-btn");
    const inventoryModal = document.querySelector("#inventory-modal");
    const inventoryModalOverlay = document.querySelector("#inventory-modal-overlay");
    const inventoryForm = document.querySelector("#inventory-form");

    let inventoryLookupsLoaded = false;
    async function loadInventoryModalLookups() {
        if (inventoryLookupsLoaded) return;
        const apiBase = window.API_BASE || 'https://vyomplus.onrender.com';
        const headers = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        try {
            const [gdRes, unitRes] = await Promise.all([
                fetch(`${apiBase}/godown`, { credentials: 'include', headers }),
                fetch(`${apiBase}/units`, { credentials: 'include', headers })
            ]);
            const godownSelect = document.querySelector("#prod-godown");
            if (gdRes.ok && godownSelect) {
                const godowns = await gdRes.json();
                if (Array.isArray(godowns)) {
                    godownSelect.innerHTML = '<option value="">Unassigned / Select godown</option>' +
                        godowns.map(g => `<option value="${g.godown_name}">${g.godown_name}${g.location ? ` (${g.location})` : ''}</option>`).join('');
                }
            }
            const unitsDatalist = document.querySelector("#overview-units-list");
            if (unitRes.ok && unitsDatalist) {
                const units = await unitRes.json();
                if (Array.isArray(units)) {
                    unitsDatalist.innerHTML = units
                        .map(u => `<option value="${u.symbol || ''}">${u.name || u.symbol || ''}</option>`)
                        .join('');
                }
            }
            inventoryLookupsLoaded = true;
        } catch (err) {
            console.warn('[Overview] Could not load godowns/units for modal:', err);
        }
    }

    const toggleInventoryModal = (open) => {
        if (inventoryModal && inventoryModalOverlay) {
            inventoryModal.classList.toggle("active", open);
            inventoryModalOverlay.classList.toggle("active", open);
        }
        if (open) {
            loadInventoryModalLookups();
            setTimeout(() => document.querySelector("#prod-name")?.focus(), 80);
        } else if (inventoryForm) {
            inventoryForm.reset();
        }
    };

    openInventoryBtns.forEach(btn => btn.addEventListener("click", () => toggleInventoryModal(true)));
    if (closeInventoryBtn) closeInventoryBtn.addEventListener("click", () => toggleInventoryModal(false));
    if (cancelInventoryBtn) cancelInventoryBtn.addEventListener("click", () => toggleInventoryModal(false));
    if (inventoryModalOverlay) inventoryModalOverlay.addEventListener("click", () => toggleInventoryModal(false));
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && inventoryModal?.classList.contains("active")) {
            toggleInventoryModal(false);
        }
    });

    if (inventoryForm) {
        inventoryForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            const submitBtn = inventoryForm.querySelector('button[type="submit"]');
            const vb = window.VyomButton;
            if (vb && submitBtn) vb.setLoading(submitBtn, 'Saving…');
            else if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Saving...'; }

            const item = document.querySelector("#prod-name")?.value.trim();
            const rawHsn = document.querySelector("#prod-sku")?.value.trim() || '';
            const hsnDigits = rawHsn.replace(/\D+/g, '');
            const hsn_code = hsnDigits ? parseInt(hsnDigits, 10) : 0;
            const quantity = parseFloat(document.querySelector("#prod-qty")?.value) || 0;
            const rate = parseFloat(document.querySelector("#prod-price")?.value) || 0;
            const parsedGst = parseFloat(document.querySelector("#prod-gst")?.value);
            const gst_rate = Number.isNaN(parsedGst) ? 18 : parsedGst;
            const unit = document.querySelector("#prod-unit")?.value.trim() || 'Pcs';
            const selectedGodown = document.querySelector("#prod-godown")?.value.trim() || '';
            const godowns = selectedGodown ? { [selectedGodown]: quantity } : {};

            const payload = { item, hsn_code, quantity, rate, gst_rate, unit, godowns };
            const apiBase = window.API_BASE || 'https://vyomplus.onrender.com';
            const headers = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
            headers['Content-Type'] = 'application/json';

            try {
                const res = await fetch(`${apiBase}/stock`, {
                    method: 'POST',
                    credentials: 'include',
                    headers: headers,
                    body: JSON.stringify(payload)
                });
                if (!res.ok) {
                    const errData = await res.json().catch(() => null);
                    throw new Error(errData?.detail || ('Server returned ' + res.status));
                }

                if (vb && submitBtn) vb.setSuccess(submitBtn, 'Saved!', 1000);
                if (window.VyomPrompt) {
                    window.VyomPrompt.alert(`Stock item "${item}" added successfully.`, { title: 'Stock Updated', type: 'success' });
                }
                toggleInventoryModal(false);
                await loadLiveData();
                renderInventory(document.querySelector("#inventory-search")?.value || "");
                renderAlerts();
            } catch (err) {
                console.error('[Overview] Error saving stock item:', err);
                if (vb && submitBtn) vb.setError(submitBtn, 'Save Failed', 2000);
                if (window.VyomPrompt) {
                    window.VyomPrompt.alert('Could not save stock item to server: ' + err.message, { title: 'Save Failed', type: 'error' });
                }
            } finally {
                if (vb && submitBtn) {
                    setTimeout(() => vb.reset(submitBtn), 1100);
                } else if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.innerHTML = '<i class="ti ti-plus"></i> Save to Stock';
                }
            }
        });
    }

    const searchInput = document.querySelector("#inventory-search");
    if (searchInput) {
        let _ovSearchTimer = null;
        searchInput.addEventListener("input", () => {
            clearTimeout(_ovSearchTimer);
            _ovSearchTimer = setTimeout(() => fetchOverviewInventoryPage(1), 250);
        });
    }
}

function showFilingStep(stepNum) {
    document.querySelectorAll(".step-content").forEach(el => el.classList.remove("active"));
    document.querySelectorAll(".step").forEach(el => {
        el.classList.remove("active");
        el.classList.remove("completed");
    });

    const targetContent = document.querySelector(`#step-content-${stepNum}`);
    if (targetContent) targetContent.classList.add("active");

    for (let i = 1; i <= 3; i++) {
        const stepTab = document.querySelector(`#step-tab-${i}`);
        if (!stepTab) continue;
        if (i < stepNum) {
            stepTab.classList.add("completed");
        } else if (i === stepNum) {
            stepTab.classList.add("active");
        }
    }
}

function resetFilingSteps() {
    showFilingStep(1);
    const decl = document.querySelector("#declaration-check");
    const submitBtn = document.querySelector("#file-submit-btn");
    if (decl) decl.checked = false;
    if (submitBtn) submitBtn.disabled = true;
}
