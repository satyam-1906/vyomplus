/**
 * VYOM+ Auto-Login Controller
 * ===========================
 * Automatically checks for existing 30-day user session cookies/tokens
 * when a user opens the landing page or login page, verifies authentication
 * against the backend, and automatically signs the user in.
 */

(async function autoLoginCheck() {
    // If the user just explicitly logged out, skip auto-login
    var searchParams = new URLSearchParams(window.location.search);
    if (searchParams.get('logged_out') === '1') {
        try {
            var cleanUrl = window.location.pathname;
            window.history.replaceState({}, document.title, cleanUrl);
        } catch (e) {}
        return;
    }

    function getCookie(name) {
        var value = '; ' + document.cookie;
        var parts = value.split('; ' + name + '=');
        if (parts.length === 2) return parts.pop().split(';').shift();
        return null;
    }

    var token = getCookie('session_token') || localStorage.getItem('session_token');
    var hasUserCookie = getCookie('vyom_user_auth') || getCookie('session_token');

    // If no cookies or local token are present, user is not logged in
    if (!token && !hasUserCookie) {
        return;
    }

    // Resolve API_BASE
    var apiBase = window.API_BASE;
    if (!apiBase) {
        var host = window.location.hostname;
        var port = window.location.port;
        if (host === 'localhost' || host === '127.0.0.1') {
            apiBase = (port === '8000') ? '' : 'http://127.0.0.1:8000';
        } else if (window.location.protocol === 'file:') {
            apiBase = 'http://127.0.0.1:8000';
        } else {
            apiBase = 'https://vyomplus.onrender.com';
        }
    }

    // If on the login page, display a non-intrusive auto-login notice
    var alertBanner = document.getElementById('alert-banner');
    if (alertBanner) {
        alertBanner.style.backgroundColor = 'rgba(124, 213, 177, 0.15)';
        alertBanner.style.borderColor = 'var(--color-accent, #7cd5b1)';
        alertBanner.textContent = 'Existing session found. Auto-signing you in…';
        alertBanner.style.display = 'block';
    }

    try {
        var headers = {};
        if (token) {
            headers['Authorization'] = 'Bearer ' + token;
        }

        var res = await fetch(apiBase + '/auth/auto-login', {
            method: 'GET',
            credentials: 'include',
            headers: headers
        });

        if (res.ok) {
            var data = await res.json();
            if (data.status === 'authenticated') {
                var COOKIE_MAX_AGE = 2592000; // 30 days
                var effectiveToken = data.token || token;

                if (effectiveToken) {
                    document.cookie = 'session_token=' + effectiveToken + '; path=/; max-age=' + COOKIE_MAX_AGE + '; SameSite=Lax';
                    localStorage.setItem('session_token', effectiveToken);
                }
                if (data.unique_id) {
                    document.cookie = 'unique_id=' + data.unique_id + '; path=/; max-age=' + COOKIE_MAX_AGE + '; SameSite=Lax';
                    localStorage.setItem('unique_id', data.unique_id);
                }
                document.cookie = 'vyom_user_auth=1; path=/; max-age=' + COOKIE_MAX_AGE + '; SameSite=Lax';

                localStorage.setItem('email', data.email || '');
                localStorage.setItem('onboarding_complete', String(data.onboarding_complete));

                var profile = {
                    unique_id: data.unique_id,
                    session_token: effectiveToken,
                    email: data.email,
                    username: data.username,
                    full_name: data.full_name,
                    mobile: data.mobile,
                    mobile_verified: data.mobile_verified,
                    account_status: data.account_status,
                    onboarding_complete: data.onboarding_complete,
                    business: data.business || {}
                };
                localStorage.setItem('vyom_user_profile', JSON.stringify(profile));

                // Determine redirect path to console
                var currentPath = window.location.pathname;
                var target = data.onboarding_complete
                    ? 'console/overview/overview.html'
                    : 'onboarding/onboarding.html';

                if (currentPath.includes('/loginNAuth/')) {
                    window.location.replace('../' + target);
                } else if (window.location.protocol === 'file:' || currentPath.endsWith('/') || currentPath.endsWith('/index.html') || currentPath === '') {
                    window.location.replace(target);
                } else {
                    window.location.replace('/' + target);
                }
            }
        } else if (res.status === 401) {
            // Token expired or invalid — clear stale cookies & storage
            var pastDate = 'Thu, 01 Jan 1970 00:00:00 GMT';
            document.cookie = 'session_token=; path=/; max-age=0; expires=' + pastDate + '; SameSite=Lax';
            document.cookie = 'unique_id=; path=/; max-age=0; expires=' + pastDate + '; SameSite=Lax';
            document.cookie = 'vyom_user_auth=; path=/; max-age=0; expires=' + pastDate + '; SameSite=Lax';
            localStorage.removeItem('session_token');
            localStorage.removeItem('unique_id');
            localStorage.removeItem('vyom_user_profile');
            if (alertBanner) {
                alertBanner.style.display = 'none';
            }
        }
    } catch (err) {
        console.warn('Auto-login check encountered an error:', err);
        if (alertBanner) {
            alertBanner.style.display = 'none';
        }
    }
})();

