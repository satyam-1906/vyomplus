(function () {
    const STYLE_ID = 'vyom-pagination-styles';
    if (!document.getElementById(STYLE_ID)) {
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = `
            .vyom-pagination-bar {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 12px;
                flex-wrap: wrap;
                padding: 14px 20px;
                border-top: 1px solid var(--color-border, rgba(255, 255, 255, 0.09));
                font-size: 12.5px;
                color: var(--color-text-secondary, #94a3b8);
            }
            .vyom-pagination-info {
                display: flex;
                align-items: center;
                gap: 10px;
                flex-wrap: wrap;
            }
            .vyom-pagination-limit {
                background: var(--color-bg-input, rgba(255, 255, 255, 0.05));
                border: 1px solid var(--color-border, rgba(255, 255, 255, 0.12));
                border-radius: 8px;
                padding: 4px 8px;
                font-size: 12px;
                color: var(--color-text-primary, #f8fafc);
                font-family: inherit;
                outline: none;
                cursor: pointer;
            }
            .vyom-pagination-controls {
                display: flex;
                align-items: center;
                gap: 6px;
                flex-wrap: wrap;
            }
            .vyom-page-btn {
                min-width: 32px;
                height: 32px;
                padding: 0 10px;
                border-radius: 8px;
                border: 1px solid var(--color-border, rgba(255, 255, 255, 0.12));
                background: var(--color-bg-input, rgba(255, 255, 255, 0.04));
                color: var(--color-text-secondary, #94a3b8);
                font-size: 12.5px;
                font-weight: 600;
                font-family: inherit;
                cursor: pointer;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                transition: all 0.16s ease;
            }
            .vyom-page-btn:hover:not(:disabled):not(.active) {
                color: var(--color-text-primary, #f8fafc);
                border-color: var(--color-accent, #7cd5b1);
                background: rgba(124, 213, 177, 0.1);
            }
            .vyom-page-btn.active {
                background: var(--color-accent, #7cd5b1);
                color: var(--color-primary-btn-text, #06140f);
                border-color: transparent;
            }
            .vyom-page-btn:disabled {
                opacity: 0.42;
                cursor: not-allowed;
            }
            .vyom-page-ellipsis {
                padding: 0 4px;
                color: var(--color-text-muted, #64748b);
                user-select: none;
            }
        `;
        document.head.appendChild(style);
    }

    function buildPageList(page, totalPages) {
        if (totalPages <= 7) {
            return Array.from({ length: totalPages }, (_, i) => i + 1);
        }
        const pages = [1];
        const left = Math.max(2, page - 1);
        const right = Math.min(totalPages - 1, page + 1);
        if (left > 2) pages.push('...');
        for (let i = left; i <= right; i++) pages.push(i);
        if (right < totalPages - 1) pages.push('...');
        pages.push(totalPages);
        return pages;
    }

    window.VyomPagination = {
        render(container, opts) {
            const el = typeof container === 'string' ? document.getElementById(container) : container;
            if (!el) return;

            const total = Number(opts.total || 0);
            const limit = Math.max(1, Number(opts.limit || 20));
            const totalPages = Math.max(1, Number(opts.totalPages || Math.ceil(total / limit) || 1));
            const page = Math.max(1, Math.min(Number(opts.page || 1), totalPages));
            const label = opts.itemLabel || 'records';
            const limitOptions = opts.limitOptions || [10, 20, 50, 100];

            if (total === 0) {
                el.innerHTML = '';
                return;
            }

            const startIdx = (page - 1) * limit + 1;
            const endIdx = Math.min(total, page * limit);
            const pages = buildPageList(page, totalPages);

            const limitSelectHtml = opts.onLimitChange
                ? `<select class="vyom-pagination-limit" aria-label="Rows per page">${limitOptions.map(n => `<option value="${n}" ${n === limit ? 'selected' : ''}>${n} / page</option>`).join('')}</select>`
                : '';

            const buttonsHtml = pages.map(p => {
                if (p === '...') return `<span class="vyom-page-ellipsis">…</span>`;
                return `<button type="button" class="vyom-page-btn ${p === page ? 'active' : ''}" data-page="${p}">${p}</button>`;
            }).join('');

            el.innerHTML = `
                <div class="vyom-pagination-bar">
                    <div class="vyom-pagination-info">
                        <span>Showing <strong>${startIdx}</strong>–<strong>${endIdx}</strong> of <strong>${total.toLocaleString('en-IN')}</strong> ${label}</span>
                        ${limitSelectHtml}
                    </div>
                    <div class="vyom-pagination-controls">
                        <button type="button" class="vyom-page-btn" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''} title="Previous page"><i class="ti ti-chevron-left"></i></button>
                        ${buttonsHtml}
                        <button type="button" class="vyom-page-btn" data-page="${page + 1}" ${page >= totalPages ? 'disabled' : ''} title="Next page"><i class="ti ti-chevron-right"></i></button>
                    </div>
                </div>
            `;

            el.querySelectorAll('.vyom-page-btn[data-page]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const nextPage = Number(btn.getAttribute('data-page'));
                    if (!Number.isNaN(nextPage) && nextPage >= 1 && nextPage <= totalPages && nextPage !== page) {
                        opts.onPageChange?.(nextPage);
                    }
                });
            });

            const limitSel = el.querySelector('.vyom-pagination-limit');
            if (limitSel) {
                limitSel.addEventListener('change', () => {
                    const nextLimit = Number(limitSel.value);
                    if (!Number.isNaN(nextLimit) && nextLimit > 0) {
                        opts.onLimitChange?.(nextLimit);
                    }
                });
            }
        }
    };
})();
