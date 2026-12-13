/**
 * review.js – Voucher Review Queue
 *
 * Flow:
 *  1. On page load, fetch stats and the list of "pending" vouchers from the backend.
 *  2. Render the first pending item in the split-pane layout:
 *       - Left  : shows the original file (PDF iframe / image) via a presigned S3 URL.
 *       - Right : pre-fills all editable form fields with OCR-extracted data.
 *  3. The reviewer can edit any field, then click:
 *       - "Save & Next"  → POST /pending-vouchers/{id}/accept  → inserts into Vouchers table.
 *       - "Reject"       → POST /pending-vouchers/{id}/reject  → marks as rejected.
 *  4. If the queue is empty the left pane shows an upload dropzone so the reviewer can
 *     upload a new file straight from this page (calls /upload-to-AWS → /extract-OCR → /pending-vouchers).
 */

// window.API_BASE resolved via window.API_BASE

let pendingQueue  = [];   // items with status "pending"
let currentIndex  = 0;    // index within pendingQueue currently being shown

/* ── DOM references ────────────────────────────────────────────────── */
const statPending        = document.getElementById('stat-pending');
const statDone           = document.getElementById('stat-done');
const statTotal          = document.getElementById('stat-total');
const previewBody        = document.getElementById('preview-body');
const previewFilename    = document.getElementById('preview-filename');
const currentIndicator   = document.getElementById('current-record-indicator');
const itemsTbody         = document.getElementById('items-tbody');

const btnBack            = document.getElementById('btn-back');
const btnReject          = document.getElementById('btn-reject');
const btnSaveNext        = document.getElementById('btn-save-next');
const addItemBtn         = document.getElementById('add-item-btn');

const dropzone           = document.getElementById('review-dropzone');
const fileInput          = document.getElementById('review-file-input');
const uploadTrigger      = document.getElementById('review-upload-trigger');
const ocrLoader          = document.getElementById('ocr-loader');

/* ── Initialise ─────────────────────────────────────────────────────── */
async function init() {
    await loadStats();
    await loadQueue();
}

/* ── Stats ──────────────────────────────────────────────────────────── */
async function loadStats() {
    try {
        const uid = window.VyomUser ? window.VyomUser.getUniqueId() : (localStorage.getItem('unique_id') || '');
        const headers = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        headers['Accept'] = 'application/json';
        if (uid && !headers['X-Unique-ID']) headers['X-Unique-ID'] = uid;
        const url = uid ? `${window.API_BASE}/pending-vouchers/stats?unique_id=${encodeURIComponent(uid)}` : `${window.API_BASE}/pending-vouchers/stats`;
        const res  = await fetch(url, { credentials: 'include', headers: headers });
        if (!res.ok) return;
        const data = await res.json();
        statPending.textContent = data.pending;
        statDone.textContent    = data.done;
        statTotal.textContent   = data.total;
    } catch (e) {
        console.warn('[Review] Failed to load stats:', e.message);
    }
}

/* ── Queue ──────────────────────────────────────────────────────────── */
async function loadQueue() {
    try {
        const uid = window.VyomUser ? window.VyomUser.getUniqueId() : (localStorage.getItem('unique_id') || '');
        const headers = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        headers['Accept'] = 'application/json';
        if (uid && !headers['X-Unique-ID']) headers['X-Unique-ID'] = uid;
        const url = uid ? `${window.API_BASE}/pending-vouchers?unique_id=${encodeURIComponent(uid)}` : `${window.API_BASE}/pending-vouchers`;
        const res = await fetch(url, { credentials: 'include', headers: headers });
        if (!res.ok) throw new Error('Server ' + res.status);
        pendingQueue  = await res.json();
        currentIndex  = 0;
        renderCurrentVoucher();
    } catch (e) {
        console.error('[Review] Failed to load queue:', e.message);
        showEmptyState();
    }
}

/* ── Render current voucher ─────────────────────────────────────────── */
async function renderCurrentVoucher() {
    if (!pendingQueue.length || currentIndex >= pendingQueue.length) {
        showEmptyState();
        return;
    }

    const item = pendingQueue[currentIndex];

    currentIndicator.textContent = `Record ${currentIndex + 1} of ${pendingQueue.length}`;
    previewFilename.textContent  = item.file_key ? item.file_key.split('/').pop() : '';

    /* Populate form fields */
    setField('v-type',     item.voucher_type || 'Sales');
    setField('v-date',     toInputDate(item.date || ''));
    setField('v-no',       item.voucher_no   || '');
    setField('v-party',    item.party        || '');
    setField('v-amount',   item.amount       ?? 0);
    setField('v-gst',      item.gst_amount   ?? 0);
    setField('v-discount', item.discount     ?? 0);
    setField('v-status',   'Pending');

    /* Populate items table */
    itemsTbody.innerHTML = '';
    const items = Array.isArray(item.items) && item.items.length ? item.items : [];
    if (items.length === 0) {
        addItemRow();
    } else {
        items.forEach(i => addItemRow(i));
    }

    /* Load file preview — proxy through backend to avoid S3 CORS restrictions */
    if (item.file_key || item.thumbnail) {
        if (item.thumbnail) {
            previewBody.innerHTML = `
                <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:20px;width:100%;">
                    <img src="${item.thumbnail}" alt="Thumbnail preview" style="max-width:280px;border-radius:6px;box-shadow:0 4px 12px rgba(0,0,0,0.3);border:1px solid rgba(255,255,255,0.1);">
                    <div style="display:flex;align-items:center;gap:8px;color:var(--color-text-muted);font-size:12px;">
                        <span class="skeleton" style="width:14px;height:14px;border-radius:50%;display:inline-block;"></span>
                        <span>Loading full-resolution preview…</span>
                    </div>
                </div>`;
        } else {
            previewBody.innerHTML = (window.VyomSkeleton ? window.VyomSkeleton.previewHtml() : `
                <div style="display:flex;align-items:center;gap:12px;color:var(--color-text-muted);">
                    <div class="skeleton" style="width:16px;height:16px;border-radius:50%;"></div>
                    <span style="font-size:13px;">Loading preview…</span>
                </div>`);
        }

        // Revoke any previous blob URL to avoid memory leaks
        if (previewBody._blobUrl) {
            URL.revokeObjectURL(previewBody._blobUrl);
            previewBody._blobUrl = null;
        }

        const ext = (item.file_key || '').split('.').pop().toLowerCase();

        try {
            const fileAuthHeaders = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
            /* Fetch file bytes through the backend proxy — avoids S3 CORS issues */
            const proxyRes = await fetch(`${window.API_BASE}/get-file?file_key=${encodeURIComponent(item.file_key)}`, { credentials: 'include', headers: fileAuthHeaders });
            if (!proxyRes.ok) {
                const errText = await proxyRes.text();
                throw new Error(`Failed to load file (${proxyRes.status}): ${errText}`);
            }
            const blob = await proxyRes.blob();
            const objectUrl = URL.createObjectURL(blob);
            previewBody._blobUrl = objectUrl;   // store for later cleanup

            if (['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext)) {
                const img = document.createElement('img');
                img.className = 'preview-image';
                img.alt = 'Voucher image';
                img.src = objectUrl;
                previewBody.innerHTML = '';
                previewBody.appendChild(img);

            } else if (ext === 'pdf') {
                previewBody.innerHTML = `<iframe class="preview-iframe" src="${objectUrl}" title="Voucher PDF"></iframe>`;

            } else {
                // Unknown type — offer a download link via presigned URL
                const r = await fetch(`${window.API_BASE}/get-presigned-url?file_key=${encodeURIComponent(item.file_key)}`, { credentials: 'include', headers: fileAuthHeaders });
                const { url } = r.ok ? await r.json() : { url: '#' };
                previewBody.innerHTML = `
                    <div class="empty-state">
                        <i class="ti ti-file-unknown"></i>
                        <p>No preview available for .${ext} files.</p>
                        <a href="${url}" target="_blank" class="btn btn-secondary" style="margin-top:8px;">
                            <i class="ti ti-download"></i> Download File
                        </a>
                    </div>`;
            }
        } catch (e) {
            if (item.thumbnail) {
                previewBody.innerHTML = `
                    <div style="display:flex;flex-direction:column;align-items:center;gap:12px;padding:24px;">
                        <img src="${item.thumbnail}" alt="Voucher thumbnail" style="max-width:320px;border-radius:8px;border:1px solid rgba(255,255,255,0.15);box-shadow:0 6px 16px rgba(0,0,0,0.4);">
                        <span style="font-size:12px;color:var(--color-text-muted);">Displaying Cloudinary CDN thumbnail (full file could not be loaded).</span>
                    </div>`;
            } else {
                previewBody.innerHTML = `
                    <div class="empty-state">
                        <i class="ti ti-alert-triangle" style="color:#ef4444;"></i>
                        <p>${e.message}</p>
                    </div>`;
            }
        }
    } else {
        previewBody.innerHTML = `
            <div class="empty-state">
                <i class="ti ti-file-off"></i>
                <p>No document attached to this review item.</p>
            </div>`;
    }
}

/* ── Empty / upload state ───────────────────────────────────────────── */
function showEmptyState() {
    currentIndicator.textContent = 'No Record';
    previewFilename.textContent  = '';

    /* Reset form */
    ['v-type','v-date','v-no','v-party','v-amount','v-gst','v-discount'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = el.tagName === 'SELECT' ? el.options[0]?.value : '';
    });
    itemsTbody.innerHTML = '';

    /* Restore dropzone in the preview pane */
    previewBody.innerHTML = '';
    dropzone.style.display = 'flex';
    ocrLoader.style.display = 'none';
    previewBody.appendChild(dropzone);
    previewBody.appendChild(ocrLoader);
}

/* ── Helpers ────────────────────────────────────────────────────────── */
function setField(id, value) {
    const el = document.getElementById(id);
    if (el) el.value = value;
}

function toInputDate(str) {
    if (!str || str === 'NA') return '';
    try {
        /* Handle DD/MM/YYYY */
        if (str.includes('/')) {
            const [d, m, y] = str.split('/');
            if (y && y.length === 4) return `${y}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`;
        }
        const d = new Date(str);
        if (!isNaN(d)) return d.toISOString().split('T')[0];
    } catch (_) {}
    return str;
}

function addItemRow(item = { item_name: '', qty: 1, unit: '', rate: 0, hsn_code: '', gst_rate: '' }) {
    const hsnVal = (item.hsn_code ?? item.hsn ?? item.hsn_sac_code ?? '');
    const cleanHsn = String(hsnVal).toUpperCase() === 'NA' ? '' : String(hsnVal);
    const unitVal = (item.unit ?? item.uom ?? '');
    const cleanUnit = String(unitVal).toUpperCase() === 'NA' ? '' : String(unitVal);
    const gstVal = (item.gst_rate ?? item.tax_rate ?? '');
    const cleanGst = (gstVal === '' || gstVal === null || gstVal === undefined || String(gstVal).toUpperCase() === 'NA') ? '' : gstVal;
    const tr = document.createElement('tr');
    tr.innerHTML = `
        <td><input type="text"   class="item-name" value="${escHtml(item.item_name || item.name || '')}" placeholder="Item description"></td>
        <td><input type="number" class="item-qty"  value="${item.qty  ?? 1}" style="text-align:right;" step="any" min="0.01"></td>
        <td><input type="text"   class="item-unit" value="${escHtml(cleanUnit)}" placeholder="PCS"></td>
        <td><input type="number" class="item-rate" value="${item.rate ?? 0}" style="text-align:right;" step="0.01" min="0"></td>
        <td><input type="text"   class="item-hsn"  value="${escHtml(cleanHsn)}" placeholder="HSN"></td>
        <td><input type="number" class="item-gst"  value="${escHtml(cleanGst)}" style="text-align:right;" step="0.01" min="0" placeholder="0"></td>
        <td style="text-align:center;">
            <button type="button" class="remove-item-btn" title="Remove"><i class="ti ti-trash"></i></button>
        </td>`;
    tr.querySelector('.remove-item-btn').addEventListener('click', () => {
        tr.remove();
        if (itemsTbody.children.length === 0) addItemRow();
    });
    itemsTbody.appendChild(tr);
}

function escHtml(str) {
    return String(str).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

function getItemsFromTable() {
    return Array.from(itemsTbody.querySelectorAll('tr'))
        .map(tr => {
            const itemObj = {
                item_name : tr.querySelector('.item-name').value.trim(),
                qty       : parseFloat(tr.querySelector('.item-qty').value) || 1,
                rate      : parseFloat(tr.querySelector('.item-rate').value) || 0,
            };
            const unitVal = tr.querySelector('.item-unit')?.value?.trim();
            if (unitVal) itemObj.unit = unitVal;
            const hsnVal = tr.querySelector('.item-hsn')?.value?.trim();
            if (hsnVal) itemObj.hsn_code = hsnVal;
            const gstRaw = tr.querySelector('.item-gst')?.value?.trim();
            if (gstRaw !== undefined && gstRaw !== '' && !isNaN(parseFloat(gstRaw))) {
                itemObj.gst_rate = parseFloat(gstRaw);
            }
            return itemObj;
        })
        .filter(i => i.item_name);
}

function buildPayload() {
    return {
        voucher_type : document.getElementById('v-type').value,
        date         : document.getElementById('v-date').value,
        voucher_no   : document.getElementById('v-no').value.trim(),
        party        : document.getElementById('v-party').value.trim(),
        items        : getItemsFromTable(),
        amount       : parseFloat(document.getElementById('v-amount').value)   || 0,
        gst_amount   : parseFloat(document.getElementById('v-gst').value)      || 0,
        discount     : parseFloat(document.getElementById('v-discount').value) || 0,
        status       : document.getElementById('v-status').value,
    };
}

/* ── Notification ───────────────────────────────────────────────────── */
function notify(msg, type = 'success') {
    if (typeof window.showToastNotification === 'function') {
        window.showToastNotification(msg, type);
    } else {
        const colours = { success: '#10B981', error: '#ef4444', warning: '#F59E0B', info: '#3B82F6' };
        const toast   = Object.assign(document.createElement('div'), {
            textContent: msg,
            style: `position:fixed;bottom:24px;right:24px;z-index:9999;padding:12px 20px;border-radius:10px;
                    background:${colours[type]||colours.info};color:#fff;font-size:13px;font-weight:600;
                    box-shadow:0 4px 20px rgba(0,0,0,.35);animation:fadeInUp .3s ease;`,
        });
        document.body.appendChild(toast);
        setTimeout(() => toast.remove(), 3500);
    }
}

/* ── Action buttons ─────────────────────────────────────────────────── */
btnBack.addEventListener('click', () => window.location.href = '../vouchers/vouchers.html');

addItemBtn.addEventListener('click', () => addItemRow());

btnReject.addEventListener('click', async () => {
    if (!pendingQueue.length || currentIndex >= pendingQueue.length) return;
    const confirmed = window.VyomPrompt ? await window.VyomPrompt.confirm(
        'Reject this voucher? It will be marked as rejected and skipped.',
        { title: 'Reject Voucher', confirmText: 'Reject Voucher', type: 'danger' }
    ) : confirm('Reject this voucher? It will be marked as rejected and skipped.');
    if (!confirmed) return;

    const item = pendingQueue[currentIndex];
    const vbReject = window.VyomButton;
    if (vbReject) vbReject.setLoading(btnReject, 'Rejecting…');
    else btnReject.disabled = true;
    try {
        const uid = window.VyomUser ? window.VyomUser.getUniqueId() : (localStorage.getItem('unique_id') || '');
        const rejectHeaders = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        rejectHeaders['Accept'] = 'application/json';
        if (uid && !rejectHeaders['X-Unique-ID']) rejectHeaders['X-Unique-ID'] = uid;
        const url = uid ? `${window.API_BASE}/pending-vouchers/${item.id}/reject?unique_id=${encodeURIComponent(uid)}` : `${window.API_BASE}/pending-vouchers/${item.id}/reject`;
        const res = await fetch(url, { method: 'POST', credentials: 'include', headers: rejectHeaders });
        if (!res.ok) {
            let detail = 'Server error';
            try {
                const data = await res.json();
                detail = data.detail || data.message || detail;
            } catch {
                detail = `Error ${res.status}: ${res.statusText || 'Server error'}`;
            }
            throw new Error(detail);
        }
        notify('Voucher rejected.', 'warning');
        pendingQueue.splice(currentIndex, 1);
        await loadStats();
        renderCurrentVoucher();
    } catch (e) {
        if (window.VyomButton) window.VyomButton.setError(btnReject, 'Error', 1800);
        notify(e.message, 'error');
    } finally {
        if (window.VyomButton) window.VyomButton.reset(btnReject);
        else btnReject.disabled = false;
    }
});

btnSaveNext.addEventListener('click', async () => {
    if (!pendingQueue.length || currentIndex >= pendingQueue.length) return;

    const item    = pendingQueue[currentIndex];
    const payload = buildPayload();

    if (!payload.voucher_no) { notify('Voucher Number is required.', 'error'); return; }
    if (!payload.party)      { notify('Party name is required.',     'error'); return; }
    if (!payload.date)       { notify('Date is required.',           'error'); return; }

    const vbSave = window.VyomButton;
    if (vbSave) vbSave.setLoading(btnSaveNext, 'Approving…');
    else btnSaveNext.disabled = true;
    try {
        const uid = window.VyomUser ? window.VyomUser.getUniqueId() : (localStorage.getItem('unique_id') || '');
        const acceptHeaders = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        acceptHeaders['Accept'] = 'application/json';
        acceptHeaders['Content-Type'] = 'application/json';
        if (uid && !acceptHeaders['X-Unique-ID']) acceptHeaders['X-Unique-ID'] = uid;
        const url = uid ? `${window.API_BASE}/pending-vouchers/${item.id}/accept?unique_id=${encodeURIComponent(uid)}` : `${window.API_BASE}/pending-vouchers/${item.id}/accept`;
        const res = await fetch(url, {
            method  : 'POST',
            credentials: 'include',
            headers : acceptHeaders,
            body    : JSON.stringify(payload),
        });
        if (!res.ok) {
            let detail = 'Server error';
            try {
                const data = await res.json();
                detail = data.detail || data.message || detail;
            } catch {
                detail = `Error ${res.status}: ${res.statusText || 'Server error'}`;
            }
            throw new Error(detail);
        }
        if (window.VyomButton) window.VyomButton.setSuccess(btnSaveNext, 'Approved!', 1200);
        notify('Voucher approved and saved to ledger!', 'success');
        pendingQueue.splice(currentIndex, 1);
        await loadStats();
        renderCurrentVoucher();
    } catch (e) {
        if (window.VyomButton) window.VyomButton.setError(btnSaveNext, 'Error', 1800);
        notify(e.message, 'error');
    } finally {
        if (window.VyomButton) window.VyomButton.reset(btnSaveNext);
        else btnSaveNext.disabled = false;
    }
});

/* ── Upload / OCR flow from Review page ────────────────────────────── */
uploadTrigger.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', e => { handleUpload(e.target.files[0]); e.target.value = ''; });

dropzone.addEventListener('dragover',  e => { e.preventDefault(); dropzone.style.borderColor = '#2563EB'; });
dropzone.addEventListener('dragleave', ()=> dropzone.style.borderColor = '');
dropzone.addEventListener('drop', e => {
    e.preventDefault();
    dropzone.style.borderColor = '';
    if (e.dataTransfer.files.length) handleUpload(e.dataTransfer.files[0]);
});

async function handleUpload(file) {
    if (!file) return;
    const allowed = ['application/pdf','image/jpeg','image/png'];
    if (!allowed.includes(file.type)) { notify('Unsupported type. Use PDF, JPG or PNG.', 'error'); return; }
    if (file.size > 15 * 1024 * 1024) { notify('File exceeds 15 MB limit.',             'error'); return; }

    dropzone.style.display  = 'none';
    ocrLoader.style.display = 'flex';

    try {
        const bytes = await file.arrayBuffer();

        /* 1. OCR extraction */
        const uid = window.VyomUser ? window.VyomUser.getUniqueId() : (localStorage.getItem('unique_id') || '');
        const ocrHeaders = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        ocrHeaders['Accept'] = 'application/json';
        if (uid && !ocrHeaders['X-Unique-ID']) ocrHeaders['X-Unique-ID'] = uid;
        const ocrUrl = uid ? `${window.API_BASE}/extract-OCR?unique_id=${encodeURIComponent(uid)}` : `${window.API_BASE}/extract-OCR`;
        const ocrRes = await fetch(ocrUrl, {
            method  : 'POST',
            credentials: 'include',
            headers : Object.assign({ 'Content-Type': file.type, 'Schema': 'voucher' }, ocrHeaders),
            body    : bytes,
        });
        if (!ocrRes.ok) throw new Error('OCR extraction failed (' + ocrRes.status + ')');
        const raw = await ocrRes.json();

        /* Parse response shape */
        let reportList = null;
        if (raw?.reports) {
            reportList = raw;
        } else if (typeof raw?.text === 'string') {
            reportList = JSON.parse(raw.text);
        } else if (raw?.candidates?.[0]?.content?.parts?.[0]?.text) {
            reportList = JSON.parse(raw.candidates[0].content.parts[0].text);
        } else {
            throw new Error('Unexpected OCR response shape.');
        }

        const report = reportList?.reports?.[0];
        if (!report) throw new Error('No data extracted. Try a clearer document.');

        /* 2. Upload to AWS S3 (stores file_key in Redis) */
        const upHeaders = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        upHeaders['Accept'] = 'application/json';
        if (uid && !upHeaders['X-Unique-ID']) upHeaders['X-Unique-ID'] = uid;
        const upUrl = uid ? `${window.API_BASE}/upload-to-AWS?unique_id=${encodeURIComponent(uid)}` : `${window.API_BASE}/upload-to-AWS`;
        const upRes = await fetch(upUrl, {
            method  : 'POST',
            credentials: 'include',
            headers : Object.assign({ 'Content-Type': file.type, 'Schema': 'voucher' }, upHeaders),
            body    : bytes,
        });
        if (!upRes.ok) throw new Error('Upload to S3 failed (' + upRes.status + ')');

        /* 3. Save pending voucher — backend reads file_key from Redis */
        const items = (report.items || []).map(i => {
            const mapped = {
                item_name : i.item_name || i.name || 'Item',
                qty       : Number(i.qty) || 1,
                rate      : Number(i.rate) || 0,
            };
            const unitVal = i.unit ?? i.uom;
            if (unitVal && String(unitVal).trim() && String(unitVal).trim().toUpperCase() !== 'NA') {
                mapped.unit = String(unitVal).trim();
            }
            const hsnVal = i.hsn_code ?? i.hsn ?? i.hsn_sac_code;
            if (hsnVal !== undefined && hsnVal !== null && String(hsnVal).trim() && String(hsnVal).trim().toUpperCase() !== 'NA') {
                mapped.hsn_code = String(hsnVal).trim();
            }
            const gstVal = i.gst_rate ?? i.tax_rate;
            if (gstVal !== undefined && gstVal !== null && gstVal !== '' && !isNaN(Number(gstVal))) {
                mapped.gst_rate = Number(gstVal);
            }
            return mapped;
        });

        const saveHeaders = window.VyomUser ? window.VyomUser.getAuthHeaders() : {};
        saveHeaders['Accept'] = 'application/json';
        if (uid && !saveHeaders['X-Unique-ID']) saveHeaders['X-Unique-ID'] = uid;
        const saveUrl = uid ? `${window.API_BASE}/pending-vouchers?unique_id=${encodeURIComponent(uid)}` : `${window.API_BASE}/pending-vouchers`;
        const saveRes = await fetch(saveUrl, {
            method  : 'POST',
            credentials: 'include',
            headers : Object.assign({ 'Content-Type': 'application/json' }, saveHeaders),
            body    : JSON.stringify({
                voucher_type : report.voucher_type || 'Sales',
                date         : report.date         || '',
                voucher_no   : report.voucher_no   || '',
                party        : report.party        || '',
                items,
                amount       : Number(report.amount)     || 0,
                gst_amount   : Number(report.gst_amount) || 0,
                discount     : Number(report.discount)   || 0,
            }),
        });
        if (!saveRes.ok) throw new Error('Failed to save to review queue (' + saveRes.status + ')');

        notify('File uploaded – added to review queue!', 'success');
        await init();  // reload everything
    } catch (e) {
        notify(e.message, 'error');
        ocrLoader.style.display = 'none';
        showEmptyState();
    }
}

/* ── Boot ───────────────────────────────────────────────────────────── */
init();
