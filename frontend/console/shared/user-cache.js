/**
 * VYOM+ User Profile Cache
 * ========================
 * Centralises all read/write of locally-cached user data.
 * Loaded before sidebar.js on every console page.
 *
 * Public API:
 *   VyomUser.get()            - returns the cached profile object (or null)
 *   VyomUser.set(obj)         - merges obj into the cache
 *   VyomUser.clear()          - wipes everything (called on logout)
 *   VyomUser.logout()         - clears cache + cookies then redirects to index
 *   VyomUser.getInitials()    - returns 1-2 letter initials string
 *   VyomUser.getDisplayName() - returns best name to show
 *   VyomUser.getRole()        - returns "Business name" or status
 *   VyomUser.refreshFromAPI() - fetches latest from /profile/details and saves
 *   VyomUser.populateSidebar()- fills .sidebar-avatar, .sidebar-user-name, .sidebar-user-role
 */

window.API_BASE = (function () {
    if (window.VYOM_API_BASE) return window.VYOM_API_BASE;
    var host = window.location.hostname;
    var port = window.location.port;
    if (host === 'localhost' || host === '127.0.0.1') {
        if (port === '8000') return '';
        return 'http://127.0.0.1:8000';
    }
    if (window.location.protocol === 'file:') {
        return 'http://127.0.0.1:8000';
    }
    return 'https://vyomplus.onrender.com';
})();


const CACHE_KEY = 'vyom_user_profile';

window.VyomUser = (function () {

    function get() {
        try {
            var raw = localStorage.getItem(CACHE_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch (e) {
            return null;
        }
    }

    function set(obj) {
        var current = get() || {};
        var merged = Object.assign({}, current, obj);
        localStorage.setItem(CACHE_KEY, JSON.stringify(merged));
    }

    function clear() {
        localStorage.removeItem(CACHE_KEY);
        localStorage.removeItem('unique_id');
        localStorage.removeItem('session_token');
        localStorage.removeItem('sharing_token');
        localStorage.removeItem('active_org_id');
        localStorage.removeItem('active_company_uid');
        localStorage.removeItem('active_company_name');
        localStorage.removeItem('active_company_data');
        localStorage.removeItem('email');
        localStorage.removeItem('onboarding_complete');
        localStorage.removeItem('sidebar_collapsed');
        // Delete all cookies with past expiration date
        var pastDate = 'Thu, 01 Jan 1970 00:00:00 GMT';
        ['session_token', 'unique_id', 'active_company_uid', 'vyom_user_auth', 'sharing_token'].forEach(function(k) {
            document.cookie = k + '=; path=/; max-age=0; expires=' + pastDate + '; SameSite=Lax';
        });
    }

    async function logout() {
        // Delete session token on the backend before redirecting
        try {
            var token = getCookieToken() || localStorage.getItem('session_token');
            if (token) {
                await fetch(window.API_BASE + '/logout', {
                    method: 'POST',
                    credentials: 'include',
                    headers: { 'Authorization': 'Bearer ' + token }
                }).catch(function() {});
            }
        } catch (e) {}

        // Delete all cookies and local state immediately
        clear();

        // Build path back to index.html with logged_out=1 flag
        var path = window.location.pathname;
        var parts = path.split('/').filter(Boolean);
        var frontendIdx = parts.indexOf('frontend');
        var targetUrl = '/index.html?logged_out=1';
        if (frontendIdx !== -1) {
            var stepsUp = parts.length - frontendIdx - 1;
            var prefix = '';
            for (var i = 0; i < stepsUp; i++) prefix += '../';
            targetUrl = prefix + 'index.html?logged_out=1';
        }
        window.location.href = targetUrl;
    }

    function getInitials() {
        var profile = get();
        if (!profile) return '?';
        var name = (profile.full_name || profile.username || profile.email || '').trim();
        var parts = name.split(/\s+/);
        if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
        if (parts[0] && parts[0].length > 0) return parts[0].slice(0, 2).toUpperCase();
        return '?';
    }

    function getDisplayName() {
        var profile = get();
        if (!profile) return 'User';
        return profile.full_name || profile.username || profile.email || 'User';
    }

    function getRole() {
        var activeName = localStorage.getItem('active_company_name');
        if (activeName) return activeName;
        var profile = get();
        if (!profile) return '';
        if (profile.role_name) return profile.role_name;
        var biz = profile.business || {};
        return biz.display_name || biz.trade_name || biz.legal_name || profile.email || '';
    }

    function populateSidebar() {
        var avatarEl = document.querySelector('.sidebar-avatar');
        var nameEl = document.querySelector('.sidebar-user-name');
        var roleEl = document.querySelector('.sidebar-user-role');
        if (avatarEl) avatarEl.textContent = getInitials();
        if (nameEl)   nameEl.textContent   = getDisplayName();
        if (roleEl)   roleEl.textContent   = getRole();
    }

    function getActiveCompanyUid() {
        var loc = localStorage.getItem('active_company_uid');
        if (loc) return loc;
        var match = document.cookie.match(/active_company_uid=([^;]+)/);
        return match ? match[1] : '';
    }

    function setActiveCompany(company) {
        if (!company || !company.unique_id) return;
        localStorage.setItem('active_company_uid', company.unique_id);
        var cname = company.display_name || company.trade_name || company.legal_name || 'Company';
        localStorage.setItem('active_company_name', cname);
        localStorage.setItem('active_company_data', JSON.stringify(company));
        document.cookie = 'active_company_uid=' + company.unique_id + '; path=/; max-age=2592000; SameSite=Lax';
        var current = get() || {};
        current.business = company;
        set(current);
    }

    function clearActiveCompany() {
        localStorage.removeItem('active_company_uid');
        localStorage.removeItem('active_company_name');
        localStorage.removeItem('active_company_data');
        document.cookie = 'active_company_uid=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax';
    }

    function getUniqueId() {
        var activeComp = getActiveCompanyUid();
        if (activeComp) return activeComp;
        var p = get();
        if (p && p.unique_id) return p.unique_id;
        var loc = localStorage.getItem('unique_id');
        if (loc) return loc;
        var match = document.cookie.match(/unique_id=([^;]+)/);
        return match ? match[1] : '';
    }

    function getToken() {
        var p = get();
        if (p && p.session_token) return p.session_token;
        var loc = localStorage.getItem('session_token');
        if (loc) return loc;
        var match = document.cookie.match(/session_token=([^;]+)/);
        return match ? match[1] : '';
    }

    function getSharingToken() {
        var loc = localStorage.getItem('sharing_token');
        if (loc) return loc;
        var match = document.cookie.match(/sharing_token=([^;]+)/);
        return match ? match[1] : '';
    }

    function getCookieToken() {
        return getToken();
    }

    function getAuthHeaders() {
        var headers = {};
        var uid = getUniqueId();
        if (uid) headers['X-Unique-ID'] = uid;
        var activeComp = getActiveCompanyUid();
        if (activeComp) headers['X-Company-UID'] = activeComp;
        var token = getToken();
        if (token) headers['Authorization'] = 'Bearer ' + token;
        var sharingToken = getSharingToken();
        if (sharingToken) headers['X-Sharing-Token'] = sharingToken;
        var activeOrgId = localStorage.getItem('active_org_id');
        if (activeOrgId) headers['X-Organization-ID'] = activeOrgId;
        return headers;
    }

    async function refreshFromAPI() {
        try {
            var headers = getAuthHeaders();
            var res = await fetch(window.API_BASE + '/profile/details', {
                method: 'GET',
                credentials: 'include',
                headers: headers
            });
            if (!res.ok) return null;
            var data = await res.json();
            var merged = Object.assign({}, data.user, { business: data.business });

            // Also fetch permissions & role_name for org context
            try {
                var permRes = await fetch(window.API_BASE + '/api/v1/me/permissions', {
                    method: 'GET',
                    credentials: 'include',
                    headers: headers
                });
                if (permRes.ok) {
                    var permData = await permRes.json();
                    if (permData.role_name) merged.role_name = permData.role_name;
                    if (permData.permissions) merged.permissions = permData.permissions;
                    if (permData.organization_id) merged.organization_id = permData.organization_id;
                }
            } catch (pe) {}

            set(merged);
            return merged;
        } catch (e) {
            return null;
        }
    }

    return { get, set, clear, logout, getInitials, getDisplayName, getRole, populateSidebar, refreshFromAPI, getUniqueId, getActiveCompanyUid, setActiveCompany, clearActiveCompany, getToken, getSharingToken, getCookieToken, getAuthHeaders };
})();

// Global listener to wire any logout buttons across console pages
document.addEventListener('click', async function(e) {
    var btn = e.target.closest('.logout-btn') || e.target.closest('[data-action="logout"]') || e.target.closest('#logout-btn');
    if (btn) {
        e.preventDefault();
        var ok = window.VyomPrompt ? await window.VyomPrompt.confirm(
            'Are you sure you want to log out of your Vyom account?',
            { title: 'Log Out', confirmText: 'Log Out', type: 'warning' }
        ) : confirm('Are you sure you want to log out?');
        if (ok) {
            if (window.VyomUser && typeof window.VyomUser.logout === 'function') {
                await window.VyomUser.logout();
            }
        }
    }
});
