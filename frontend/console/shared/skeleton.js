/**
 * VYOM+ Shared Skeleton Loading Controller
 * Provides standardized shimmering skeleton components for:
 * - Tables (vouchers, inventory, statements, reconciliations, team)
 * - Gallery Grids (vouchers gallery, templates gallery)
 * - Detail / Document Previews (PDF previews, voucher viewer)
 * - Metric / KPI Summary Cards (overview, reports, BRS)
 */

(function () {
    const VyomSkeleton = {
        /**
         * Generates HTML markup for table skeleton rows
         */
        tableHtml: function (cols = 5, rows = 5, colWidths = []) {
            let html = '';
            for (let r = 0; r < rows; r++) {
                html += '<tr class="skeleton-row">';
                for (let c = 0; c < cols; c++) {
                    const widthStyle = colWidths[c] ? `width:${colWidths[c]};` : '';
                    // Vary width of bars for a natural content look
                    const barWidth = 60 + ((r * 17 + c * 23) % 35);
                    const hasSubtext = (c === 0 || c === 1) && r % 2 === 0;

                    html += `<td style="${widthStyle}">
                        <div class="skeleton-cell-wrap">
                            <div class="skeleton skeleton-text" style="width:${barWidth}%;"></div>
                            ${hasSubtext ? '<div class="skeleton skeleton-text-sm" style="width:40%;"></div>' : ''}
                        </div>
                    </td>`;
                }
                html += '</tr>';
            }
            return html;
        },

        /**
         * Renders skeleton rows into a <tbody> element
         */
        renderTable: function (tbodyEl, options = {}) {
            if (!tbodyEl) return;
            const cols = options.cols || 5;
            const rows = options.rows || 5;
            const colWidths = options.colWidths || [];
            tbodyEl.innerHTML = this.tableHtml(cols, rows, colWidths);
        },

        /**
         * Generates HTML markup for gallery grid skeleton cards
         */
        galleryHtml: function (count = 8) {
            let html = '';
            for (let i = 0; i < count; i++) {
                const titleWidth = 55 + (i * 19 % 35);
                html += `
                <div class="skeleton-gallery-card">
                    <div class="skeleton skeleton-gallery-thumb"></div>
                    <div class="skeleton skeleton-text" style="width:${titleWidth}%;height:13px;margin-top:2px;"></div>
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:2px;">
                        <div class="skeleton skeleton-text-sm" style="width:40%;"></div>
                        <div class="skeleton skeleton-badge" style="width:50px;height:16px;"></div>
                    </div>
                </div>`;
            }
            return html;
        },

        /**
         * Renders skeleton gallery cards into a grid container
         */
        renderGallery: function (containerEl, count = 8) {
            if (!containerEl) return;
            containerEl.innerHTML = this.galleryHtml(count);
        },

        /**
         * Generates HTML markup for a document / PDF preview skeleton
         */
        previewHtml: function () {
            return `
            <div class="skeleton-preview-box">
                <div class="skeleton skeleton-preview-sheet">
                    <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:8px;">
                        <div style="width:50%;display:flex;flex-direction:column;gap:6px;">
                            <div class="skeleton skeleton-title" style="width:80%;height:22px;"></div>
                            <div class="skeleton skeleton-text-sm" style="width:60%;"></div>
                        </div>
                        <div style="width:30%;display:flex;flex-direction:column;align-items:flex-end;gap:6px;">
                            <div class="skeleton skeleton-badge" style="width:70px;height:18px;"></div>
                            <div class="skeleton skeleton-text-sm" style="width:50%;"></div>
                        </div>
                    </div>
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:10px 0;border-top:1px solid rgba(255,255,255,0.06);border-bottom:1px solid rgba(255,255,255,0.06);">
                        <div style="display:flex;flex-direction:column;gap:6px;">
                            <div class="skeleton skeleton-text-sm" style="width:35%;"></div>
                            <div class="skeleton skeleton-text" style="width:70%;"></div>
                            <div class="skeleton skeleton-text-sm" style="width:55%;"></div>
                        </div>
                        <div style="display:flex;flex-direction:column;gap:6px;">
                            <div class="skeleton skeleton-text-sm" style="width:35%;"></div>
                            <div class="skeleton skeleton-text" style="width:70%;"></div>
                            <div class="skeleton skeleton-text-sm" style="width:55%;"></div>
                        </div>
                    </div>
                    <div style="display:flex;flex-direction:column;gap:8px;margin-top:6px;">
                        <div class="skeleton skeleton-text" style="height:24px;border-radius:4px;"></div>
                        <div class="skeleton skeleton-text" style="height:14px;"></div>
                        <div class="skeleton skeleton-text" style="height:14px;"></div>
                        <div class="skeleton skeleton-text" style="height:14px;"></div>
                    </div>
                    <div style="margin-top:auto;display:flex;justify-content:flex-end;">
                        <div class="skeleton skeleton-title" style="width:40%;height:20px;"></div>
                    </div>
                </div>
            </div>`;
        },

        /**
         * Renders document preview skeleton into a container
         */
        renderPreview: function (containerEl) {
            if (!containerEl) return;
            containerEl.innerHTML = this.previewHtml();
        },

        /**
         * Generates HTML markup for KPI metric cards
         */
        kpisHtml: function (count = 4) {
            let html = '';
            for (let i = 0; i < count; i++) {
                html += `
                <div class="skeleton-kpi-card">
                    <div style="display:flex;justify-content:space-between;align-items:center;">
                        <div class="skeleton skeleton-text" style="width:45%;"></div>
                        <div class="skeleton skeleton-circle" style="width:32px;height:32px;"></div>
                    </div>
                    <div class="skeleton skeleton-title" style="width:65%;height:28px;margin:4px 0;"></div>
                    <div class="skeleton skeleton-text-sm" style="width:35%;"></div>
                </div>`;
            }
            return html;
        },

        /**
         * Renders KPI metric cards into a container
         */
        renderKpis: function (containerEl, count = 4) {
            if (!containerEl) return;
            containerEl.innerHTML = this.kpisHtml(count);
        }
    };

    window.VyomSkeleton = VyomSkeleton;
})();

