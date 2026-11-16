/**
 * VYOM+ Unified Springy Button States Controller
 * Provides animated micro-spinner loading, springy success bounce,
 * error wobble, and inactive states with layout stabilization.
 */

(function () {
    if (window.VyomButton) return;

    const VyomButton = {
        /**
         * Puts button into a smooth micro-spinner loading state
         * @param {HTMLElement|string} btn - Element or selector
         * @param {string} [loadingText] - Optional loading message
         */
        setLoading: function (btn, loadingText) {
            const el = typeof btn === 'string' ? document.querySelector(btn) : btn;
            if (!el) return null;

            // Preserve width to avoid layout jumping
            if (!el.getAttribute('data-vyom-orig-width')) {
                const rect = el.getBoundingClientRect();
                if (rect.width > 0) {
                    el.setAttribute('data-vyom-orig-width', el.style.minWidth || '');
                    el.style.minWidth = `${Math.ceil(rect.width)}px`;
                }
            }

            // Save original HTML if not already saved
            if (!el.hasAttribute('data-vyom-orig-html')) {
                el.setAttribute('data-vyom-orig-html', el.innerHTML);
            }

            el.setAttribute('data-btn-state', 'loading');
            el.disabled = true;

            const label = loadingText || el.getAttribute('data-loading-text') || 'Processing…';
            el.innerHTML = `<span class="vyom-btn-spinner"></span><span class="vyom-btn-text">${label}</span>`;
            return el;
        },

        /**
         * Transitions button to a springy success state with checkmark
         * @param {HTMLElement|string} btn
         * @param {string} [successText]
         * @param {number} [autoResetMs=1800]
         */
        setSuccess: function (btn, successText, autoResetMs = 1800) {
            const el = typeof btn === 'string' ? document.querySelector(btn) : btn;
            if (!el) return null;

            if (!el.hasAttribute('data-vyom-orig-html')) {
                el.setAttribute('data-vyom-orig-html', el.innerHTML);
            }

            el.setAttribute('data-btn-state', 'success');
            const label = successText || 'Success!';
            el.innerHTML = `<i class="ti ti-check" style="font-size:15px;margin-right:6px;vertical-align:middle;"></i><span>${label}</span>`;

            if (autoResetMs && autoResetMs > 0) {
                setTimeout(() => {
                    if (el.getAttribute('data-btn-state') === 'success') {
                        this.reset(el);
                    }
                }, autoResetMs);
            }
            return el;
        },

        /**
         * Transitions button to an error state with a spring wobble
         * @param {HTMLElement|string} btn
         * @param {string} [errorText]
         * @param {number} [autoResetMs=2200]
         */
        setError: function (btn, errorText, autoResetMs = 2200) {
            const el = typeof btn === 'string' ? document.querySelector(btn) : btn;
            if (!el) return null;

            if (!el.hasAttribute('data-vyom-orig-html')) {
                el.setAttribute('data-vyom-orig-html', el.innerHTML);
            }

            el.setAttribute('data-btn-state', 'error');
            const label = errorText || 'Failed';
            el.innerHTML = `<i class="ti ti-alert-triangle" style="font-size:15px;margin-right:6px;vertical-align:middle;"></i><span>${label}</span>`;

            if (autoResetMs && autoResetMs > 0) {
                setTimeout(() => {
                    if (el.getAttribute('data-btn-state') === 'error') {
                        this.reset(el);
                    }
                }, autoResetMs);
            }
            return el;
        },

        /**
         * Toggles inactive / disabled state smoothly
         * @param {HTMLElement|string} btn
         * @param {boolean} [isInactive=true]
         */
        setInactive: function (btn, isInactive = true) {
            const el = typeof btn === 'string' ? document.querySelector(btn) : btn;
            if (!el) return null;

            if (isInactive) {
                el.setAttribute('data-btn-state', 'inactive');
                el.disabled = true;
            } else {
                if (el.getAttribute('data-btn-state') === 'inactive') {
                    el.removeAttribute('data-btn-state');
                }
                el.disabled = false;
            }
            return el;
        },

        /**
         * Resets button back to normal default state with smooth spring return
         * @param {HTMLElement|string} btn
         */
        reset: function (btn) {
            const el = typeof btn === 'string' ? document.querySelector(btn) : btn;
            if (!el) return null;

            const origHtml = el.getAttribute('data-vyom-orig-html');
            if (origHtml !== null) {
                el.innerHTML = origHtml;
                el.removeAttribute('data-vyom-orig-html');
            }

            const origWidth = el.getAttribute('data-vyom-orig-width');
            if (origWidth !== null) {
                el.style.minWidth = origWidth;
                el.removeAttribute('data-vyom-orig-width');
            }

            el.removeAttribute('data-btn-state');
            el.disabled = false;
            return el;
        },

        /**
         * Wraps an async function with automatic loading -> success / error feedback
         * @param {HTMLElement|string} btn
         * @param {Function} asyncFn
         * @param {Object} [options]
         */
        withFeedback: async function (btn, asyncFn, options = {}) {
            const el = typeof btn === 'string' ? document.querySelector(btn) : btn;
            if (!el) return await asyncFn();

            const loadingText = options.loadingText || el.getAttribute('data-loading-text') || 'Loading…';
            const successText = options.successText || 'Completed';
            const errorText = options.errorText || 'Failed';

            this.setLoading(el, loadingText);

            try {
                const result = await asyncFn();
                this.setSuccess(el, successText, options.resetMs || 1800);
                return result;
            } catch (err) {
                console.error('[VyomButton] Action error:', err);
                this.setError(el, errorText, options.resetMs || 2200);
                throw err;
            }
        }
    };

    window.VyomButton = VyomButton;

    // Helper shortcuts
    window.setButtonLoading = VyomButton.setLoading.bind(VyomButton);
    window.setButtonSuccess = VyomButton.setSuccess.bind(VyomButton);
    window.setButtonError = VyomButton.setError.bind(VyomButton);
    window.resetButtonState = VyomButton.reset.bind(VyomButton);

    // Auto-mount subtle spring feedback on active buttons
    document.addEventListener('DOMContentLoaded', function () {
        // Find buttons with data-async-btn and automatically enhance them
        document.querySelectorAll('[data-async-btn]').forEach(btn => {
            btn.addEventListener('click', function () {
                VyomButton.setLoading(btn);
            });
        });
    });
})();
