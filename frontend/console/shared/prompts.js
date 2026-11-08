/**
 * VYOM+ In-Browser Prompt & Confirmation Dialog System
 * Replaces all raw browser alerts and unstyled native dialogs with
 * themed, accessible, interactive in-browser prompt modals.
 */

(function () {
    if (window.VyomPrompt) return;

    let promptModalContainer = null;

    function ensureContainer() {
        const existing = document.getElementById('vyom-prompt-overlay');
        if (existing) {
            promptModalContainer = existing;
            const duplicates = document.querySelectorAll('#vyom-prompt-overlay');
            if (duplicates.length > 1) {
                for (let i = 1; i < duplicates.length; i++) {
                    duplicates[i].remove();
                }
            }
            return promptModalContainer;
        }

        if (!promptModalContainer) {
            promptModalContainer = document.createElement('div');
            promptModalContainer.id = 'vyom-prompt-overlay';
            promptModalContainer.style.cssText = `
                position: fixed;
                top: 0;
                left: 0;
                width: 100vw;
                height: 100vh;
                background: rgba(4, 10, 8, 0.78);
                backdrop-filter: blur(8px);
                -webkit-backdrop-filter: blur(8px);
                display: none;
                align-items: center;
                justify-content: center;
                z-index: 999999;
                opacity: 0;
                transition: opacity 0.2s cubic-bezier(0.16, 1, 0.3, 1);
                padding: 16px;
                box-sizing: border-box;
            `;

            // Inner Modal Dialog Box
            promptModalContainer.innerHTML = `
                <div id="vyom-prompt-card" style="
                    background: var(--color-bg-card, var(--surface, #0f2620));
                    border: 1px solid var(--color-border, rgba(213, 240, 246, 0.22));
                    border-radius: 16px;
                    width: 100%;
                    max-width: 440px;
                    box-shadow: 0 20px 50px rgba(0,0,0,0.5);
                    padding: 24px;
                    display: flex;
                    flex-direction: column;
                    gap: 16px;
                    transform: scale(0.95);
                    transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1);
                    color: var(--color-text-primary, var(--text-hi, #eae9fc));
                    font-family: var(--font-family, 'Kumbh Sans', sans-serif);
                    box-sizing: border-box;
                ">
                    <div style="display:flex;align-items:flex-start;gap:14px;">
                        <div id="vyom-prompt-icon-wrap" style="
                            width: 42px;
                            height: 42px;
                            border-radius: 12px;
                            display: flex;
                            align-items: center;
                            justify-content: center;
                            flex-shrink: 0;
                            font-size: 22px;
                            background: rgba(245, 158, 11, 0.14);
                            color: #f59e0b;
                        ">
                            <i id="vyom-prompt-icon" class="ti ti-alert-triangle"></i>
                        </div>
                        <div style="flex:1;min-width:0;">
                            <h3 id="vyom-prompt-title" style="margin:0 0 6px 0;font-size:16px;font-weight:700;line-height:1.3;color:var(--color-text-primary, var(--text-hi, #eae9fc));">Confirm Action</h3>
                            <p id="vyom-prompt-message" style="margin:0;font-size:13.5px;color:var(--color-text-secondary, var(--text-mid, #b0c9c4));line-height:1.5;word-break:break-word;">Are you sure you want to proceed?</p>
                        </div>
                    </div>

                    <div id="vyom-prompt-input-wrap" style="display:none;flex-direction:column;gap:6px;">
                        <input type="text" id="vyom-prompt-input" style="
                            background: var(--color-bg-deep, var(--input-bg, #06140f));
                            border: 1px solid var(--color-border, rgba(213, 240, 246, 0.14));
                            border-radius: 8px;
                            padding: 10px 14px;
                            color: var(--color-text-primary, var(--text-hi, #eae9fc));
                            font-size: 13.5px;
                            font-family: inherit;
                            outline: none;
                            width: 100%;
                            box-sizing: border-box;
                        " />
                    </div>

                    <div style="display:flex;justify-content:flex-end;align-items:center;gap:10px;margin-top:4px;">
                        <button type="button" id="vyom-prompt-cancel-btn" style="
                            background: transparent;
                            border: 1px solid var(--color-border, rgba(213, 240, 246, 0.18));
                            color: var(--color-text-secondary, var(--text-mid, #b0c9c4));
                            padding: 8px 16px;
                            border-radius: 8px;
                            font-size: 13px;
                            font-weight: 600;
                            cursor: pointer;
                            font-family: inherit;
                            transition: background 0.15s, color 0.15s;
                        ">Cancel</button>
                        <button type="button" id="vyom-prompt-confirm-btn" style="
                            background: var(--color-accent, #7cd5b1);
                            border: none;
                            color: #06140f;
                            padding: 8px 18px;
                            border-radius: 8px;
                            font-size: 13px;
                            font-weight: 700;
                            cursor: pointer;
                            font-family: inherit;
                            box-shadow: 0 4px 12px rgba(124, 213, 177, 0.25);
                            transition: opacity 0.15s;
                        ">Confirm</button>
                    </div>
                </div>
            `;
            document.body.appendChild(promptModalContainer);
        }
        return promptModalContainer;
    }

    const VyomPrompt = {
        /**
         * Interactive In-Browser Confirmation Dialog
         * Replaces window.confirm
         */
        confirm: function (messageOrOptions, options = {}) {
            return new Promise((resolve) => {
                ensureContainer();
                let opts = {};
                if (typeof messageOrOptions === 'string') {
                    opts.message = messageOrOptions;
                } else if (messageOrOptions && typeof messageOrOptions === 'object' && !(messageOrOptions instanceof Event)) {
                    opts = Object.assign({}, messageOrOptions);
                }
                if (options && typeof options === 'object') {
                    opts = Object.assign(opts, options);
                }

                const title = opts.title || 'Confirm Action';
                const message = opts.message || 'Are you sure you want to proceed?';
                const confirmText = opts.confirmText || 'Confirm';
                const cancelText = opts.cancelText || 'Cancel';
                const lowerMsg = message.toLowerCase();
                const type = opts.type || (lowerMsg.includes('delete') || lowerMsg.includes('revoke') || lowerMsg.includes('suspend') || lowerMsg.includes('remove') ? 'danger' : (lowerMsg.includes('logout') || lowerMsg.includes('log out') ? 'warning' : 'warning'));

                const titleEl = promptModalContainer.querySelector('#vyom-prompt-title');
                const msgEl = promptModalContainer.querySelector('#vyom-prompt-message');
                const iconWrap = promptModalContainer.querySelector('#vyom-prompt-icon-wrap');
                const iconEl = promptModalContainer.querySelector('#vyom-prompt-icon');
                const inputWrap = promptModalContainer.querySelector('#vyom-prompt-input-wrap');
                const cancelBtn = promptModalContainer.querySelector('#vyom-prompt-cancel-btn');
                const confirmBtn = promptModalContainer.querySelector('#vyom-prompt-confirm-btn');
                const card = promptModalContainer.querySelector('#vyom-prompt-card');

                titleEl.textContent = title;
                msgEl.textContent = message;
                inputWrap.style.display = 'none';
                cancelBtn.style.display = 'block';
                cancelBtn.textContent = cancelText;
                confirmBtn.textContent = confirmText;

                // Color / Icon configuration based on prompt type
                if (type === 'danger') {
                    iconWrap.style.background = 'rgba(239, 68, 68, 0.14)';
                    iconWrap.style.color = '#ef4444';
                    iconEl.className = 'ti ti-trash';
                    confirmBtn.style.background = 'linear-gradient(135deg, #ef4444, #dc2626)';
                    confirmBtn.style.color = '#ffffff';
                    confirmBtn.style.boxShadow = '0 4px 14px rgba(239, 68, 68, 0.35)';
                } else if (type === 'warning') {
                    iconWrap.style.background = 'rgba(245, 158, 11, 0.14)';
                    iconWrap.style.color = '#f59e0b';
                    iconEl.className = 'ti ti-alert-triangle';
                    confirmBtn.style.background = 'linear-gradient(135deg, #f59e0b, #d97706)';
                    confirmBtn.style.color = '#000000';
                    confirmBtn.style.boxShadow = '0 4px 14px rgba(245, 158, 11, 0.35)';
                } else {
                    iconWrap.style.background = 'rgba(124, 213, 177, 0.14)';
                    iconWrap.style.color = 'var(--color-accent, #7cd5b1)';
                    iconEl.className = 'ti ti-help-circle';
                    confirmBtn.style.background = 'var(--color-accent, #7cd5b1)';
                    confirmBtn.style.color = '#06140f';
                    confirmBtn.style.boxShadow = '0 4px 12px rgba(124, 213, 177, 0.25)';
                }

                function close(result) {
                    promptModalContainer.style.opacity = '0';
                    card.style.transform = 'scale(0.95)';
                    document.removeEventListener('keydown', keyHandler);
                    setTimeout(() => {
                        promptModalContainer.style.display = 'none';
                        resolve(result);
                    }, 180);
                }

                function keyHandler(e) {
                    if (e.key === 'Escape') close(false);
                    if (e.key === 'Enter') close(true);
                }

                cancelBtn.onclick = () => close(false);
                confirmBtn.onclick = () => close(true);
                document.addEventListener('keydown', keyHandler);

                promptModalContainer.style.display = 'flex';
                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        promptModalContainer.style.opacity = '1';
                        card.style.transform = 'scale(1)';
                        confirmBtn.focus();
                    });
                });
            });
        },

        /**
         * Interactive In-Browser Alert Dialog
         * Replaces window.alert
         */
        alert: function (messageOrOptions, options = {}) {
            return new Promise((resolve) => {
                ensureContainer();
                let opts = {};
                if (typeof messageOrOptions === 'string') {
                    opts.message = messageOrOptions;
                } else if (messageOrOptions && typeof messageOrOptions === 'object' && !(messageOrOptions instanceof Event)) {
                    opts = Object.assign({}, messageOrOptions);
                }
                if (options && typeof options === 'object') {
                    opts = Object.assign(opts, options);
                }

                const title = opts.title || 'Notice';
                const message = opts.message || '';
                const okText = opts.okText || 'OK';
                const type = opts.type || 'info';

                const titleEl = promptModalContainer.querySelector('#vyom-prompt-title');
                const msgEl = promptModalContainer.querySelector('#vyom-prompt-message');
                const iconWrap = promptModalContainer.querySelector('#vyom-prompt-icon-wrap');
                const iconEl = promptModalContainer.querySelector('#vyom-prompt-icon');
                const inputWrap = promptModalContainer.querySelector('#vyom-prompt-input-wrap');
                const cancelBtn = promptModalContainer.querySelector('#vyom-prompt-cancel-btn');
                const confirmBtn = promptModalContainer.querySelector('#vyom-prompt-confirm-btn');
                const card = promptModalContainer.querySelector('#vyom-prompt-card');

                titleEl.textContent = title;
                msgEl.textContent = message;
                inputWrap.style.display = 'none';
                cancelBtn.style.display = 'none'; // Only OK button for alerts
                confirmBtn.textContent = okText;

                if (type === 'error') {
                    iconWrap.style.background = 'rgba(239, 68, 68, 0.14)';
                    iconWrap.style.color = '#ef4444';
                    iconEl.className = 'ti ti-circle-x';
                    confirmBtn.style.background = '#ef4444';
                    confirmBtn.style.color = '#ffffff';
                } else if (type === 'success') {
                    iconWrap.style.background = 'rgba(16, 185, 129, 0.14)';
                    iconWrap.style.color = '#10b981';
                    iconEl.className = 'ti ti-circle-check';
                    confirmBtn.style.background = '#10b981';
                    confirmBtn.style.color = '#ffffff';
                } else {
                    iconWrap.style.background = 'rgba(56, 189, 248, 0.14)';
                    iconWrap.style.color = '#38bdf8';
                    iconEl.className = 'ti ti-info-circle';
                    confirmBtn.style.background = 'var(--color-accent, #7cd5b1)';
                    confirmBtn.style.color = '#06140f';
                }

                function close() {
                    promptModalContainer.style.opacity = '0';
                    card.style.transform = 'scale(0.95)';
                    document.removeEventListener('keydown', keyHandler);
                    setTimeout(() => {
                        promptModalContainer.style.display = 'none';
                        resolve();
                    }, 180);
                }

                function keyHandler(e) {
                    if (e.key === 'Escape' || e.key === 'Enter') close();
                }

                confirmBtn.onclick = close;
                document.addEventListener('keydown', keyHandler);

                promptModalContainer.style.display = 'flex';
                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        promptModalContainer.style.opacity = '1';
                        card.style.transform = 'scale(1)';
                        confirmBtn.focus();
                    });
                });
            });
        },

        /**
         * Interactive In-Browser Input Prompt Dialog
         */
        prompt: function (messageOrOptions, defaultValue = '', options = {}) {
            return new Promise((resolve) => {
                ensureContainer();
                let opts = {};
                if (typeof messageOrOptions === 'string') {
                    opts.message = messageOrOptions;
                } else if (messageOrOptions && typeof messageOrOptions === 'object' && !(messageOrOptions instanceof Event)) {
                    opts = Object.assign({}, messageOrOptions);
                }
                if (options && typeof options === 'object') {
                    opts = Object.assign(opts, options);
                }

                const title = opts.title || 'Prompt';
                const message = opts.message || 'Please enter a value:';
                const placeholder = opts.placeholder || '';
                const confirmText = opts.confirmText || 'Submit';
                const cancelText = opts.cancelText || 'Cancel';

                const titleEl = promptModalContainer.querySelector('#vyom-prompt-title');
                const msgEl = promptModalContainer.querySelector('#vyom-prompt-message');
                const iconWrap = promptModalContainer.querySelector('#vyom-prompt-icon-wrap');
                const iconEl = promptModalContainer.querySelector('#vyom-prompt-icon');
                const inputWrap = promptModalContainer.querySelector('#vyom-prompt-input-wrap');
                const inputEl = promptModalContainer.querySelector('#vyom-prompt-input');
                const cancelBtn = promptModalContainer.querySelector('#vyom-prompt-cancel-btn');
                const confirmBtn = promptModalContainer.querySelector('#vyom-prompt-confirm-btn');
                const card = promptModalContainer.querySelector('#vyom-prompt-card');

                titleEl.textContent = title;
                msgEl.textContent = message;
                inputWrap.style.display = 'flex';
                inputEl.placeholder = placeholder;
                inputEl.value = defaultValue || '';
                cancelBtn.style.display = 'block';
                cancelBtn.textContent = cancelText;
                confirmBtn.textContent = confirmText;

                iconWrap.style.background = 'rgba(56, 189, 248, 0.14)';
                iconWrap.style.color = '#38bdf8';
                iconEl.className = 'ti ti-edit';
                confirmBtn.style.background = 'var(--color-accent, #7cd5b1)';
                confirmBtn.style.color = '#06140f';

                function close(val) {
                    promptModalContainer.style.opacity = '0';
                    card.style.transform = 'scale(0.95)';
                    document.removeEventListener('keydown', keyHandler);
                    setTimeout(() => {
                        promptModalContainer.style.display = 'none';
                        resolve(val);
                    }, 180);
                }

                function keyHandler(e) {
                    if (e.key === 'Escape') close(null);
                    if (e.key === 'Enter') close(inputEl.value);
                }

                cancelBtn.onclick = () => close(null);
                confirmBtn.onclick = () => close(inputEl.value);
                document.addEventListener('keydown', keyHandler);

                promptModalContainer.style.display = 'flex';
                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        promptModalContainer.style.opacity = '1';
                        card.style.transform = 'scale(1)';
                        inputEl.focus();
                        inputEl.select();
                    });
                });
            });
        }
    };

    window.VyomPrompt = VyomPrompt;
    window.confirmPrompt = VyomPrompt.confirm.bind(VyomPrompt);
    window.alertPrompt = VyomPrompt.alert.bind(VyomPrompt);

    // Global override for window.alert to automatically route through VyomPrompt.alert
    window.alert = function (msg) {
        return VyomPrompt.alert(msg);
    };

    // Auto-mount on load
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', ensureContainer);
    } else {
        ensureContainer();
    }
})();

