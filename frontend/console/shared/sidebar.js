/* ==============================================
   GST Ledger Hub - Shared Sidebar JS
   Handles: toggle, active state, background anim,
            theme toggle injection
   ============================================== */

(function () {
    // Sidebar toggle logic
    const sidebar = document.getElementById('sidebar');
    const toggleBtn = document.getElementById('sidebar-toggle');
    const COLLAPSED_KEY = 'sidebar_collapsed';

    function applyCollapsedState(collapsed) {
        if (collapsed) {
            sidebar.classList.add('collapsed');
            document.body.classList.add('sidebar-collapsed');
        } else {
            sidebar.classList.remove('collapsed');
            document.body.classList.remove('sidebar-collapsed');
        }
        const icon = toggleBtn ? toggleBtn.querySelector('i') : null;
        if (icon) {
            icon.className = collapsed ? 'ti ti-chevron-right' : 'ti ti-chevron-left';
        }
    }

    // Restore from localStorage
    const savedState = localStorage.getItem(COLLAPSED_KEY) === 'true';
    applyCollapsedState(savedState);

    // Populate sidebar footer with real user data from cache
    if (window.VyomUser) {
        window.VyomUser.populateSidebar();
        // Refresh profile in background (keeps unique_id and other fields current)
        window.VyomUser.refreshFromAPI().then(function(profile) {
            if (profile) window.VyomUser.populateSidebar();
        }).catch(function() { /* silent — cached data is still used */ });
    }

    if (toggleBtn) {
        toggleBtn.addEventListener('click', () => {
            const isCollapsed = sidebar.classList.contains('collapsed');
            const newState = !isCollapsed;
            applyCollapsedState(newState);
            localStorage.setItem(COLLAPSED_KEY, String(newState));
        });
    }

    // Inject theme toggle button into topbar-right or top-right corner
    const topbarRight = document.querySelector('.console-topbar .topbar-right');
    const currentTheme = localStorage.getItem('gst_theme') || 'dark';
    
    const themeBtn = document.createElement('button');
    themeBtn.className = 'topbar-theme-toggle-btn theme-toggle-btn';
    themeBtn.id = 'topbar-theme-toggle';
    themeBtn.innerHTML = `<i class="${currentTheme === 'light' ? 'ti ti-moon' : 'ti ti-sun'}"></i>`;
    themeBtn.title = currentTheme === 'light' ? 'Switch to Dark Mode' : 'Switch to Light Mode';
    // Click event is handled globally via delegation in theme.js

    if (topbarRight) {
        // Insert as first item in topbar actions
        topbarRight.insertBefore(themeBtn, topbarRight.firstChild);
    } else {
        // Fallback to top-right floating corner if topbar doesn't exist
        themeBtn.classList.add('floating-theme-toggle');
        document.body.appendChild(themeBtn);
    }

    // Move "All Companies" navigation into the shared left menu pane
    const sidebarNav = document.querySelector('.sidebar-nav');
    if (sidebarNav && window.location.pathname.includes('/console/') && !localStorage.getItem('sharing_token')) {
        if (!sidebarNav.querySelector('a[href*="hub/dashboard.html"]')) {
            const companiesLink = document.createElement('a');
            companiesLink.href = '../../hub/dashboard.html';
            companiesLink.className = 'nav-item';
            companiesLink.setAttribute('data-tooltip', 'All Companies');
            companiesLink.innerHTML = '<i class="ti ti-building nav-icon"></i><span class="nav-label">All Companies</span>';
            const firstNavItem = sidebarNav.querySelector('.nav-item');
            if (firstNavItem) {
                sidebarNav.insertBefore(companiesLink, firstNavItem);
            } else {
                sidebarNav.appendChild(companiesLink);
            }
        }
        if (!sidebarNav.querySelector('a[href*="parties/parties.html"]')) {
            const partiesLink = document.createElement('a');
            partiesLink.href = '../parties/parties.html';
            partiesLink.className = 'nav-item' + (window.location.pathname.includes('/parties/') ? ' active' : '');
            partiesLink.setAttribute('data-tooltip', 'Parties');
            partiesLink.innerHTML = '<i class="ti ti-address-book nav-icon"></i><span class="nav-label">Parties</span>';
            const billingAnchor = sidebarNav.querySelector('a[href*="billingNInvoicing/billing.html"]');
            if (billingAnchor) {
                sidebarNav.insertBefore(partiesLink, billingAnchor);
            } else {
                sidebarNav.appendChild(partiesLink);
            }
        }
    }

    // Bottom-left profile button -> Hot Company Switcher Dropdown
    const sidebarFooter = document.querySelector('.sidebar-footer');
    const sidebarUserBtn = sidebarFooter ? sidebarFooter.querySelector('.sidebar-user') : null;
    if (sidebarFooter && sidebarUserBtn && window.location.pathname.includes('/console/') && !localStorage.getItem('sharing_token')) {
        sidebarUserBtn.setAttribute('role', 'button');
        sidebarUserBtn.setAttribute('aria-haspopup', 'true');
        sidebarUserBtn.setAttribute('aria-expanded', 'false');
        sidebarUserBtn.title = 'Switch Company';

        if (!sidebarUserBtn.querySelector('.sidebar-user-chevron')) {
            const chevron = document.createElement('i');
            chevron.className = 'ti ti-selector sidebar-user-chevron';
            sidebarUserBtn.appendChild(chevron);
        }

        const dropdown = document.createElement('div');
        dropdown.className = 'company-switcher-dropdown';
        dropdown.id = 'company-switcher-dropdown';
        dropdown.innerHTML = `
            <div class="company-switcher-header">
                <span>Switch Company</span>
            </div>
            <div class="company-switcher-list" id="company-switcher-list">
                <div class="company-switcher-empty">Loading companies...</div>
            </div>
            <div class="company-switcher-actions">
                <a href="../../hub/dashboard.html" class="company-switcher-action-link">
                    <i class="ti ti-building-store"></i>
                    <span>All Companies</span>
                </a>
                <a href="../profile/profile.html" class="company-switcher-action-link">
                    <i class="ti ti-user-circle"></i>
                    <span>My Profile</span>
                </a>
            </div>
        `;
        sidebarFooter.appendChild(dropdown);

        let cachedCompanies = null;
        let isLoadingCompanies = false;

        function getCompanyInitials(name) {
            const parts = String(name || 'C').trim().split(/\s+/);
            if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
            return parts[0].slice(0, 2).toUpperCase();
        }

        function escapeHtml(str) {
            return String(str || '').replace(/[&<>"']/g, function (m) {
                return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
            });
        }

        function renderCompanyTabs(companies) {
            const listEl = dropdown.querySelector('#company-switcher-list');
            if (!listEl) return;

            if (!companies || companies.length === 0) {
                listEl.innerHTML = '<div class="company-switcher-empty">No companies found. Create one in All Companies.</div>';
                return;
            }

            const activeUid = window.VyomUser ? window.VyomUser.getActiveCompanyUid() : localStorage.getItem('active_company_uid');
            listEl.innerHTML = '';

            companies.forEach(function (company) {
                const cname = company.display_name || company.trade_name || company.legal_name || 'Company';
                const sub = company.gstin
                    ? company.gstin
                    : (company.registration_status === 'unregistered' ? 'Unregistered' : 'Registered');
                const isActive = Boolean(activeUid && company.unique_id === activeUid);

                const tab = document.createElement('button');
                tab.type = 'button';
                tab.className = 'company-switcher-tab' + (isActive ? ' active' : '');
                tab.innerHTML = `
                    <span class="company-switcher-badge">${escapeHtml(getCompanyInitials(cname))}</span>
                    <span class="company-switcher-meta">
                        <span class="company-switcher-name">${escapeHtml(cname)}</span>
                        <span class="company-switcher-sub">${escapeHtml(sub)}</span>
                    </span>
                    ${isActive ? '<i class="ti ti-check company-switcher-check"></i>' : ''}
                `;
                tab.addEventListener('click', function (e) {
                    e.stopPropagation();
                    if (isActive) {
                        closeSwitcher();
                        return;
                    }
                    if (window.VyomUser && typeof window.VyomUser.setActiveCompany === 'function') {
                        window.VyomUser.setActiveCompany(company);
                    } else if (company.unique_id) {
                        localStorage.setItem('active_company_uid', company.unique_id);
                        localStorage.setItem('active_company_name', cname);
                        localStorage.setItem('active_company_data', JSON.stringify(company));
                        document.cookie = 'active_company_uid=' + company.unique_id + '; path=/; max-age=2592000; SameSite=Lax';
                    }
                    window.location.reload();
                });
                listEl.appendChild(tab);
            });
        }

        async function loadCompaniesForSwitcher() {
            if (isLoadingCompanies) return;
            isLoadingCompanies = true;
            const listEl = dropdown.querySelector('#company-switcher-list');
            if (!cachedCompanies && listEl) {
                listEl.innerHTML = '<div class="company-switcher-empty">Loading companies...</div>';
            }
            try {
                const headers = window.VyomUser && typeof window.VyomUser.getAuthHeaders === 'function'
                    ? window.VyomUser.getAuthHeaders()
                    : {};
                const res = await fetch((window.API_BASE || '') + '/companies', {
                    method: 'GET',
                    credentials: 'include',
                    headers: headers,
                });
                if (!res.ok) throw new Error('Failed to load companies');
                const data = await res.json();
                cachedCompanies = Array.isArray(data.companies) ? data.companies : [];
                renderCompanyTabs(cachedCompanies);
            } catch (err) {
                if (!cachedCompanies && listEl) {
                    listEl.innerHTML = '<div class="company-switcher-empty">Unable to load companies</div>';
                }
            } finally {
                isLoadingCompanies = false;
            }
        }

        function openSwitcher() {
            dropdown.classList.add('show');
            sidebarFooter.classList.add('switcher-open');
            sidebarUserBtn.setAttribute('aria-expanded', 'true');
            if (cachedCompanies) renderCompanyTabs(cachedCompanies);
            loadCompaniesForSwitcher();
        }

        function closeSwitcher() {
            dropdown.classList.remove('show');
            sidebarFooter.classList.remove('switcher-open');
            sidebarUserBtn.setAttribute('aria-expanded', 'false');
        }

        sidebarUserBtn.addEventListener('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            if (dropdown.classList.contains('show')) {
                closeSwitcher();
            } else {
                openSwitcher();
            }
        });

        dropdown.addEventListener('click', function (e) {
            e.stopPropagation();
        });

        document.addEventListener('click', function (e) {
            if (dropdown.classList.contains('show') && !sidebarFooter.contains(e.target)) {
                closeSwitcher();
            }
        });

        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && dropdown.classList.contains('show')) {
                closeSwitcher();
            }
        });
    }

    // Mobile overlay toggle
    let overlay = document.getElementById('mobile-sidebar-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'mobile-sidebar-overlay';
        document.body.appendChild(overlay);
    }
    let mobileToggle = document.getElementById('mobile-sidebar-toggle');
    const topbarLeft = document.querySelector('.console-topbar .topbar-left');
    if (!mobileToggle && topbarLeft) {
        mobileToggle = document.createElement('button');
        mobileToggle.className = 'mobile-topbar-toggle';
        mobileToggle.id = 'mobile-sidebar-toggle';
        mobileToggle.setAttribute('aria-label', 'Toggle Navigation Menu');
        mobileToggle.innerHTML = '<i class="ti ti-menu-2"></i>';
        topbarLeft.insertBefore(mobileToggle, topbarLeft.firstChild);
    }
    function toggleMobileSidebar(open) {
        if (!sidebar) return;
        const shouldOpen = open !== undefined ? open : !sidebar.classList.contains('mobile-open');
        if (shouldOpen) {
            sidebar.classList.add('mobile-open');
            overlay.classList.add('show');
        } else {
            sidebar.classList.remove('mobile-open');
            overlay.classList.remove('show');
        }
    }
    if (mobileToggle) {
        mobileToggle.addEventListener('click', (e) => {
            e.stopPropagation();
            toggleMobileSidebar();
        });
    }
    if (overlay) overlay.addEventListener('click', () => { toggleMobileSidebar(false); });
    // Mobile toggle setup complete
    if (mobileToggle) {
        mobileToggle.addEventListener('click', () => {
            sidebar.classList.toggle('mobile-open');
        });
        // Close on outside click
        document.addEventListener('click', (e) => {
            if (sidebar.classList.contains('mobile-open') &&
                !sidebar.contains(e.target) &&
                e.target !== mobileToggle) {
                sidebar.classList.remove('mobile-open');
            }
        });
    }

    // Mark active nav item based on current page
    const currentPath = window.location.pathname;
    const navItems = document.querySelectorAll('.nav-item[href], .nav-sub-item[href]');
    navItems.forEach(item => {
        const href = item.getAttribute('href');
        if (href && currentPath.endsWith(href.split('/').pop())) {
            item.classList.add('active');
        }
    });

    // Background Canvas Animation (Interactive Financial Node Network)
    function initDynamicBackground() {
        let canvas = document.getElementById('bg-canvas');
        if (!canvas) {
            canvas = document.createElement('canvas');
            canvas.id = 'bg-canvas';
            document.body.prepend(canvas);
        }
        const ctx = canvas.getContext('2d');

        let w = canvas.width = window.innerWidth;
        let h = canvas.height = window.innerHeight;

        window.addEventListener('resize', () => {
            w = canvas.width = window.innerWidth;
            h = canvas.height = window.innerHeight;
            initNodes();
        });

        let mouseX = w / 2;
        let mouseY = h / 2;

        window.addEventListener('mousemove', (e) => {
            mouseX = e.clientX;
            mouseY = e.clientY;
        });

        let nodes = [];
        function initNodes() {
            nodes = [];
            const count = Math.floor((w * h) / 20000);
            for (let i = 0; i < count; i++) {
                nodes.push({
                    x: Math.random() * w,
                    y: Math.random() * h,
                    vx: (Math.random() - 0.5) * 0.7,
                    vy: (Math.random() - 0.5) * 0.7,
                    radius: Math.random() * 2 + 1.5
                });
            }
        }
        initNodes();

        function animateCanvas() {
            ctx.clearRect(0, 0, w, h);

            const style = getComputedStyle(document.documentElement);
            const bg1 = style.getPropertyValue('--color-canvas-bg-1').trim() || '#0a2119';
            const bg2 = style.getPropertyValue('--color-canvas-bg-2').trim() || '#06140f';
            const accentColor = style.getPropertyValue('--color-accent').trim() || '#7cd5b1';

            let gradient = ctx.createRadialGradient(mouseX, mouseY, 50, w / 2, h / 2, Math.max(w, h));
            gradient.addColorStop(0, bg1);
            gradient.addColorStop(1, bg2);
            ctx.fillStyle = gradient;
            ctx.fillRect(0, 0, w, h);

            for (let i = 0; i < nodes.length; i++) {
                let n = nodes[i];
                n.x += n.vx;
                n.y += n.vy;

                if (n.x < 0 || n.x > w) n.vx *= -1;
                if (n.y < 0 || n.y > h) n.vy *= -1;

                let dx = mouseX - n.x;
                let dy = mouseY - n.y;
                let dist = Math.sqrt(dx * dx + dy * dy);
                if (dist < 180) {
                    n.x += (dx / dist) * 0.4;
                    n.y += (dy / dist) * 0.4;
                }

                ctx.beginPath();
                ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2);
                ctx.fillStyle = accentColor;
                ctx.globalAlpha = 0.35;
                ctx.fill();

                for (let j = i + 1; j < nodes.length; j++) {
                    let n2 = nodes[j];
                    let ndx = n.x - n2.x;
                    let ndy = n.y - n2.y;
                    let ndist = Math.sqrt(ndx * ndx + ndy * ndy);
                    if (ndist < 140) {
                        ctx.beginPath();
                        ctx.moveTo(n.x, n.y);
                        ctx.lineTo(n2.x, n2.y);
                        ctx.strokeStyle = accentColor;
                        ctx.globalAlpha = (1 - ndist / 140) * 0.16;
                        ctx.lineWidth = 1;
                        ctx.stroke();
                    }
                }
            }
            ctx.globalAlpha = 1.0;

            requestAnimationFrame(animateCanvas);
        }
        animateCanvas();

        // 3D Card Physics
        const tiltCards = document.querySelectorAll('.dashboard-card, .metric-card, .bento-card, .card');
        tiltCards.forEach(card => {
            card.addEventListener('mousemove', (e) => {
                const rect = card.getBoundingClientRect();
                const x = e.clientX - rect.left;
                const y = e.clientY - rect.top;
                const centerX = rect.width / 2;
                const centerY = rect.height / 2;

                const rotateX = ((y - centerY) / centerY) * -5;
                const rotateY = ((x - centerX) / centerX) * 5;

                card.style.transform = `perspective(1000px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) translateY(-4px)`;
            });

            card.addEventListener('mouseleave', () => {
                card.style.transform = 'perspective(1000px) rotateX(0deg) rotateY(0deg) translateY(0)';
            });
        });
    }

    document.addEventListener('DOMContentLoaded', initDynamicBackground);

    // Auto-load VyomPrompt, VyomSkeleton and VyomButton if not explicitly included
    function ensureSharedModules() {
        const isSubfolder = window.location.pathname.includes('/reports/ITC/');
        const sharedPrefix = isSubfolder ? '../../shared/' : '../shared/';
        if (!window.VyomPrompt && !document.querySelector('script[src*="prompts.js"]')) {
            const s = document.createElement('script');
            s.src = sharedPrefix + 'prompts.js';
            document.head.appendChild(s);
        }
        if (!window.VyomSkeleton && !document.querySelector('script[src*="skeleton.js"]')) {
            const s = document.createElement('script');
            s.src = sharedPrefix + 'skeleton.js';
            document.head.appendChild(s);
        }
        if (!window.VyomButton && !document.querySelector('script[src*="button-states.js"]')) {
            const s = document.createElement('script');
            s.src = sharedPrefix + 'button-states.js';
            document.head.appendChild(s);
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', ensureSharedModules);
    } else {
        ensureSharedModules();
    }

    // Replace native browser numerical spin/wheel increment with explicit + / - buttons
    function stepNumberInput(input, dir) {
        if (!input || input.disabled || input.readOnly) return;
        const rawStep = parseFloat(input.getAttribute('step'));
        const delta = (!isNaN(rawStep) && rawStep >= 1) ? rawStep : 1;
        const minAttr = input.getAttribute('min');
        const maxAttr = input.getAttribute('max');
        const hasMin = minAttr !== null && minAttr !== '' && !isNaN(parseFloat(minAttr));
        const hasMax = maxAttr !== null && maxAttr !== '' && !isNaN(parseFloat(maxAttr));
        const minVal = hasMin ? parseFloat(minAttr) : -Infinity;
        const maxVal = hasMax ? parseFloat(maxAttr) : Infinity;

        let current = parseFloat(input.value);
        if (isNaN(current)) {
            current = (dir > 0 && hasMin) ? (minVal - delta) : 0;
        }

        let next = Math.round((current + dir * delta) * 1e6) / 1e6;
        if (next < minVal) next = minVal;
        if (next > maxVal) next = maxVal;

        input.value = String(next);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function enhanceNumberInput(input) {
        if (!input || input.dataset.stepperInit === '1' || input.closest('.num-stepper') || input.dataset.noStepper === 'true') {
            return;
        }
        input.dataset.stepperInit = '1';

        input.addEventListener('wheel', function (e) {
            e.preventDefault();
        }, { passive: false });

        input.addEventListener('keydown', function (e) {
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault();
            }
        });

        const parent = input.parentNode;
        if (!parent) return;

        const wrapper = document.createElement('div');
        wrapper.className = 'num-stepper';

        const decBtn = document.createElement('button');
        decBtn.type = 'button';
        decBtn.className = 'num-stepper-btn num-stepper-dec';
        decBtn.setAttribute('aria-label', 'Decrement');
        decBtn.textContent = '−';

        const incBtn = document.createElement('button');
        incBtn.type = 'button';
        incBtn.className = 'num-stepper-btn num-stepper-inc';
        incBtn.setAttribute('aria-label', 'Increment');
        incBtn.textContent = '+';

        const syncDisabled = () => {
            const dis = Boolean(input.disabled || input.readOnly);
            decBtn.disabled = dis;
            incBtn.disabled = dis;
        };
        syncDisabled();

        decBtn.addEventListener('click', (e) => {
            e.preventDefault();
            stepNumberInput(input, -1);
        });
        incBtn.addEventListener('click', (e) => {
            e.preventDefault();
            stepNumberInput(input, 1);
        });

        parent.insertBefore(wrapper, input);
        wrapper.appendChild(decBtn);
        wrapper.appendChild(input);
        wrapper.appendChild(incBtn);
    }

    function enhanceAllNumberInputs(root) {
        if (!root || !root.querySelectorAll) return;
        if (root.matches && root.matches('input[type="number"]')) {
            enhanceNumberInput(root);
        }
        root.querySelectorAll('input[type="number"]').forEach(enhanceNumberInput);
    }

    function initNumberSteppers() {
        enhanceAllNumberInputs(document);
        if (typeof MutationObserver !== 'undefined' && document.body) {
            const observer = new MutationObserver((mutations) => {
                for (const m of mutations) {
                    for (const node of m.addedNodes) {
                        if (node.nodeType === 1) {
                            enhanceAllNumberInputs(node);
                        }
                    }
                }
            });
            observer.observe(document.body, { childList: true, subtree: true });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initNumberSteppers);
    } else {
        initNumberSteppers();
    }
})();
