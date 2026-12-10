// Registration Form submission & processing
// API base resolved dynamically: local dev → http://127.0.0.1:8000, production → Render
var API_BASE = (function() {
    if (window.VYOM_API_BASE) return window.VYOM_API_BASE;
    var host = window.location.hostname;
    var port = window.location.port;
    if (host === 'localhost' || host === '127.0.0.1') {
        return port === '8000' ? '' : 'http://127.0.0.1:8000';
    }
    if (window.location.protocol === 'file:') return 'http://127.0.0.1:8000';
    return 'https://vyomplus.onrender.com';
})();

const registrationForm = document.getElementById('registrationForm');
if (registrationForm) {
    // Password strength logic
    const pwdInput = document.getElementById('password');
    const strengthBar = document.getElementById('strengthBar');
    const strengthText = document.getElementById('strengthText');
    
    if (pwdInput) {
        pwdInput.addEventListener('input', () => {
            const val = pwdInput.value;
            let score = 0;
            if (val.length >= 6) score += 20;
            if (val.length >= 10) score += 20;
            if (/[A-Z]/.test(val)) score += 20;
            if (/[0-9]/.test(val)) score += 20;
            if (/[^A-Za-z0-9]/.test(val)) score += 20;
            
            strengthBar.style.width = `${score}%`;
            
            if (score <= 40) {
                strengthBar.style.backgroundColor = '#ef4444';
                strengthText.textContent = 'Weak Password';
            } else if (score <= 80) {
                strengthBar.style.backgroundColor = '#f59e0b';
                strengthText.textContent = 'Moderate Password';
            } else {
                strengthBar.style.backgroundColor = '#10b981';
                strengthText.textContent = 'Strong Password';
            }
        });
    }

    registrationForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        await register();
    });
}

async function register() {
    const fullName = document.getElementById('fullName').value;
    const email = document.getElementById('email').value;
    const mobile = document.getElementById('mobile').value;
    const recoveryEmailEl = document.getElementById('recoveryEmail');
    const recoveryEmail = recoveryEmailEl ? recoveryEmailEl.value.trim() : '';
    const password = document.getElementById('password').value;
    const registerBtn = document.getElementById('registerBtn');

    const vb = window.VyomButton;
    if (vb) vb.setLoading(registerBtn, 'Registering…');
    else { registerBtn.disabled = true; registerBtn.innerHTML = 'Registering... <span class="spinner"></span>'; }

    const registrationData = { email, full_name: fullName, mobile, password };
    if (recoveryEmail) registrationData.recovery_email = recoveryEmail;

    try {
        const response = await fetch(API_BASE + '/create', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(registrationData)
        });

        const data = await response.json();
        const alertBanner = document.getElementById('alert-banner');

        if (response.ok) {
            if (vb) vb.setSuccess(registerBtn, 'Registered!', 1200);
            alertBanner.style.backgroundColor = 'rgba(16, 185, 129, 0.15)';
            alertBanner.style.borderColor = 'var(--color-success)';
            alertBanner.textContent = 'Registration successful! Directing to verification...';
            alertBanner.style.display = 'block';
            localStorage.setItem('email', email);
            registrationForm.reset();
            setTimeout(() => { window.location.href = 'auth.html'; }, 1500);
        } else {
            if (vb) vb.setError(registerBtn, 'Failed', 2200);
            else { registerBtn.disabled = false; registerBtn.innerHTML = 'Register'; }
            alertBanner.style.backgroundColor = 'rgba(239, 68, 68, 0.15)';
            alertBanner.style.borderColor = 'var(--color-error)';
            alertBanner.textContent = 'Registration failed: ' + (data.detail || 'Please try again.');
            alertBanner.style.display = 'block';
        }
    } catch (error) {
        if (vb) vb.setError(registerBtn, 'Error', 2200);
        else { registerBtn.disabled = false; registerBtn.innerHTML = 'Register'; }
        const alertBanner = document.getElementById('alert-banner');
        alertBanner.style.backgroundColor = 'rgba(239, 68, 68, 0.15)';
        alertBanner.style.borderColor = 'var(--color-error)';
        alertBanner.textContent = 'An error occurred. Please try again.';
        alertBanner.style.display = 'block';
    }
}

function persistSessionData(data, fallbackEmail) {
    const COOKIE_MAX_AGE_30_DAYS = 2592000;
    if (data.token) {
        document.cookie = `session_token=${data.token}; path=/; max-age=${COOKIE_MAX_AGE_30_DAYS}; SameSite=Lax`;
        localStorage.setItem('session_token', data.token);
    }
    if (data.unique_id) {
        document.cookie = `unique_id=${data.unique_id}; path=/; max-age=${COOKIE_MAX_AGE_30_DAYS}; SameSite=Lax`;
        localStorage.setItem('unique_id', data.unique_id);
    }
    document.cookie = `vyom_user_auth=1; path=/; max-age=${COOKIE_MAX_AGE_30_DAYS}; SameSite=Lax`;

    localStorage.setItem('email', data.email || fallbackEmail || '');
    localStorage.setItem('onboarding_complete', data.onboarding_complete);

    const profile = {
        unique_id: data.unique_id,
        session_token: data.token,
        email: data.email || fallbackEmail || '',
        username: data.username,
        full_name: data.full_name,
        mobile: data.mobile,
        mobile_verified: data.mobile_verified,
        two_fa_enabled: data.two_fa_enabled,
        two_fa_method: data.two_fa_method,
        recovery_email: data.recovery_email,
        recovery_phone: data.recovery_phone,
        account_status: data.account_status,
        last_login: data.last_login,
        communication_preferences: data.communication_preferences,
        marketing_consent: data.marketing_consent,
        onboarding_complete: data.onboarding_complete,
        auth_provider: data.auth_provider || 'local',
        company_uids: data.company_uids || [],
        business: data.business || {}
    };
    localStorage.setItem('vyom_user_profile', JSON.stringify(profile));
}

// Verification OTP Form logic
const authForm = document.getElementById('authForm');
if (authForm) {
    const digits = document.querySelectorAll('.otp-digit');
    const otpHidden = document.getElementById('otp');
    
    // Auto-focus transitions
    digits.forEach((digit, index) => {
        digit.addEventListener('input', (e) => {
            if (e.target.value.length === 1 && index < digits.length - 1) {
                digits[index + 1].focus();
            }
            updateHiddenOTP();
        });
        digit.addEventListener('keydown', (e) => {
            if (e.key === 'Backspace' && e.target.value.length === 0 && index > 0) {
                digits[index - 1].focus();
            }
        });
    });

    function updateHiddenOTP() {
        let current = '';
        digits.forEach(d => current += d.value);
        otpHidden.value = current;
    }

    // Timer countdown
    const resendTimer = document.getElementById('resendTimer');
    const resendBtn = document.getElementById('resendBtn');
    let timeLeft = 60;
    
    function startResendCountdown() {
        timeLeft = 60;
        resendTimer.style.display = 'inline';
        resendBtn.style.display = 'none';
        resendTimer.textContent = `Resend in ${timeLeft}s`;
        const interval = setInterval(() => {
            timeLeft--;
            if (timeLeft <= 0) {
                clearInterval(interval);
                resendTimer.style.display = 'none';
                resendBtn.style.display = 'inline';
            } else {
                resendTimer.textContent = `Resend in ${timeLeft}s`;
            }
        }, 1000);
    }
    startResendCountdown();

    if (resendBtn) {
        resendBtn.addEventListener('click', async (e) => {
            e.preventDefault();
            const email = localStorage.getItem('email');
            const alertBanner = document.getElementById('alert-banner');
            if (!email) return;
            try {
                const res = await fetch(API_BASE + '/resend-otp', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email })
                });
                const d = await res.json();
                if (res.ok) {
                    alertBanner.style.backgroundColor = 'rgba(16, 185, 129, 0.15)';
                    alertBanner.style.borderColor = 'var(--color-success)';
                    alertBanner.textContent = 'A new OTP has been sent to ' + (d.email || email);
                    alertBanner.style.display = 'block';
                    startResendCountdown();
                } else {
                    alertBanner.style.backgroundColor = 'rgba(239, 68, 68, 0.15)';
                    alertBanner.style.borderColor = 'var(--color-error)';
                    alertBanner.textContent = d.detail || 'Could not resend OTP.';
                    alertBanner.style.display = 'block';
                }
            } catch (err) {
                alertBanner.style.backgroundColor = 'rgba(239, 68, 68, 0.15)';
                alertBanner.style.borderColor = 'var(--color-error)';
                alertBanner.textContent = 'Network error resending OTP.';
                alertBanner.style.display = 'block';
            }
        });
    }

    authForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        await verify();
    });
}

async function verify() {
    const otp = document.getElementById('otp').value;
    const email = localStorage.getItem('email');
    const verifyBtn = document.getElementById('verifyBtn');

    const vb = window.VyomButton;
    if (vb) vb.setLoading(verifyBtn, 'Verifying…');
    else { verifyBtn.disabled = true; verifyBtn.innerHTML = 'Verifying... <span class="spinner"></span>'; }

    const verificationData = { otp, email };

    try {
        const response = await fetch(API_BASE + '/verify', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(verificationData)
        });

        const data = await response.json();
        const alertBanner = document.getElementById('alert-banner');

        if (response.ok) {
            if (vb) vb.setSuccess(verifyBtn, 'Verified!', 1200);
            alertBanner.style.backgroundColor = 'rgba(16, 185, 129, 0.15)';
            alertBanner.style.borderColor = 'var(--color-success)';

            if (data.token) {
                persistSessionData(data, email);
                alertBanner.textContent = 'OTP verified! Signing you in...';
                alertBanner.style.display = 'block';
                setTimeout(() => { window.location.href = '../hub/dashboard.html'; }, 1200);
            } else {
                alertBanner.textContent = 'OTP verified! Redirecting to login page...';
                alertBanner.style.display = 'block';
                setTimeout(() => { window.location.href = 'login.html'; }, 1500);
            }
        } else {
            if (vb) vb.setError(verifyBtn, 'Invalid OTP', 2200);
            else { verifyBtn.disabled = false; verifyBtn.innerHTML = 'Verify OTP'; }
            alertBanner.style.backgroundColor = 'rgba(239, 68, 68, 0.15)';
            alertBanner.style.borderColor = 'var(--color-error)';
            alertBanner.textContent = 'OTP verification failed: ' + (data.detail || 'Please try again.');
            alertBanner.style.display = 'block';
        }
    } catch (error) {
        if (vb) vb.setError(verifyBtn, 'Error', 2200);
        else { verifyBtn.disabled = false; verifyBtn.innerHTML = 'Verify OTP'; }
        const alertBanner = document.getElementById('alert-banner');
        alertBanner.style.backgroundColor = 'rgba(239, 68, 68, 0.15)';
        alertBanner.style.borderColor = 'var(--color-error)';
        alertBanner.textContent = 'An error occurred. Please try again.';
        alertBanner.style.display = 'block';
    }
}

// Login logic
const loginForm = document.getElementById('loginForm');
if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        await login();
    });
}

async function login() {
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;
    const loginBtn = document.getElementById('loginBtn');

    const vb = window.VyomButton;
    if (vb) vb.setLoading(loginBtn, 'Signing In…');
    else { loginBtn.disabled = true; loginBtn.innerHTML = 'Signing In... <span class="spinner"></span>'; }

    const loginData = { email, password };

    try {
        const response = await fetch(API_BASE + '/login', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(loginData)
        });

        const data = await response.json();
        const alertBanner = document.getElementById('alert-banner');

        if (response.ok && data.requires_verification) {
            if (vb) vb.setSuccess(loginBtn, 'OTP Sent!', 1200);
            localStorage.setItem('email', data.email || email);
            alertBanner.style.backgroundColor = 'rgba(16, 185, 129, 0.15)';
            alertBanner.style.borderColor = 'var(--color-success)';
            alertBanner.textContent = data.message || 'Account not verified. Redirecting to OTP verification...';
            alertBanner.style.display = 'block';
            setTimeout(() => { window.location.href = 'auth.html'; }, 1200);
            return;
        }

        if (response.ok) {
            if (vb) vb.setSuccess(loginBtn, 'Welcome!', 1400);
            alertBanner.style.backgroundColor = 'rgba(16, 185, 129, 0.15)';
            alertBanner.style.borderColor = 'var(--color-success)';
            alertBanner.textContent = 'Login successful! Redirecting...';
            alertBanner.style.display = 'block';

            persistSessionData(data, email);

            loginForm.reset();
            setTimeout(() => {
                window.location.href = "../hub/dashboard.html";
            }, 1200);

        } else {
            if (vb) vb.setError(loginBtn, 'Login Failed', 2400);
            else { loginBtn.disabled = false; loginBtn.innerHTML = 'Sign In'; }
            alertBanner.style.backgroundColor = 'rgba(239, 68, 68, 0.15)';
            alertBanner.style.borderColor = 'var(--color-error)';
            alertBanner.textContent = 'Login failed: ' + (data.detail || 'Please try again.');
            alertBanner.style.display = 'block';
        }
    } catch (error) {
        if (vb) vb.setError(loginBtn, 'Network Error', 2400);
        else { loginBtn.disabled = false; loginBtn.innerHTML = 'Sign In'; }
        const alertBanner = document.getElementById('alert-banner');
        alertBanner.style.backgroundColor = 'rgba(239, 68, 68, 0.15)';
        alertBanner.style.borderColor = 'var(--color-error)';
        alertBanner.textContent = 'An error occurred. Please try again.';
        alertBanner.style.display = 'block';
    }
}



// Background canvas is handled by shared/canvas.js which is loaded after this file.
// canvas.js reads --color-canvas-bg-1 / --color-canvas-bg-2 from the CSS variables
// defined in style.css so the particle network background matches the VYOM+ design system.

// ── Google OAuth (Google Identity Services) ───────────────────────────────────
(function initGoogleOAuthFlow() {
    const loginContainer = document.getElementById('google-signin-container');
    const signupContainer = document.getElementById('google-signup-container');
    if (!loginContainer && !signupContainer) return;

    const mode = signupContainer ? 'register' : 'login';
    const targetContainer = signupContainer || loginContainer;

    function showOAuthAlert(message, isSuccess) {
        const alertBanner = document.getElementById('alert-banner');
        if (!alertBanner) return;
        alertBanner.style.backgroundColor = isSuccess ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)';
        alertBanner.style.borderColor = isSuccess ? 'var(--color-success)' : 'var(--color-error)';
        alertBanner.textContent = message;
        alertBanner.style.display = 'block';
    }

    async function submitGooglePayload(bodyPayload) {
        try {
            const res = await fetch(API_BASE + '/auth/google', {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(bodyPayload)
            });
            const data = await res.json();
            if (res.ok && data.token) {
                persistSessionData(data, data.email);
                showOAuthAlert(mode === 'register' ? 'Account created with Google! Redirecting...' : 'Signed in with Google! Redirecting...', true);
                setTimeout(() => { window.location.href = '../hub/dashboard.html'; }, 900);
            } else {
                showOAuthAlert(data.detail || 'Google authentication failed.', false);
            }
        } catch (err) {
            showOAuthAlert('Network error during Google authentication.', false);
        }
    }

    async function handleGoogleCredentialResponse(response) {
        if (!response || !response.credential) {
            showOAuthAlert('Google sign-in did not return a credential.', false);
            return;
        }
        await submitGooglePayload({
            credential: response.credential,
            mode: mode,
            consent_tos: false,
            consent_privacy: false
        });
    }

    async function mountGoogleButton() {
        try {
            const cfgRes = await fetch(API_BASE + '/auth/google/config');
            if (!cfgRes.ok) return;
            const cfg = await cfgRes.json();
            if (!cfg.enabled || !cfg.client_id) return;

            const waitForGoogle = (attemptsLeft) => {
                if (window.google && window.google.accounts) {
                    if (mode === 'register' && window.google.accounts.oauth2) {
                        const tokenClient = window.google.accounts.oauth2.initTokenClient({
                            client_id: cfg.client_id,
                            scope: 'openid email profile https://www.googleapis.com/auth/user.phonenumbers.read',
                            callback: async (tokenResponse) => {
                                if (!tokenResponse || !tokenResponse.access_token) {
                                    showOAuthAlert('Google sign-up was cancelled or failed.', false);
                                    return;
                                }
                                await submitGooglePayload({
                                    access_token: tokenResponse.access_token,
                                    mode: 'register',
                                    consent_tos: true,
                                    consent_privacy: true
                                });
                            }
                        });

                        const btn = document.createElement('button');
                        btn.type = 'button';
                        btn.className = 'google-oauth-btn';
                        btn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5c-.3 1.5-1.1 2.8-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-3l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1C3.3 21.3 7.4 24 12 24z"/><path fill="#FBBC05" d="M5.3 14.2c-.2-.7-.4-1.4-.4-2.2s.1-1.5.4-2.2V6.7H1.3C.5 8.3 0 10.1 0 12s.5 3.7 1.3 5.3l4-3.1z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4C17.9 1.2 15.2 0 12 0 7.4 0 3.3 2.7 1.3 6.7l4 3.1c.9-2.9 3.6-5 6.7-5z"/></svg><span>Sign up with Google</span>';
                        btn.addEventListener('click', () => {
                            const tosEl = document.getElementById('consentTos');
                            const privEl = document.getElementById('consentPrivacy');
                            if (!tosEl || !tosEl.checked || !privEl || !privEl.checked) {
                                showOAuthAlert('Please accept both the Terms of Service and Privacy Policy before registering with Google.', false);
                                return;
                            }
                            tokenClient.requestAccessToken({ prompt: 'consent' });
                        });
                        targetContainer.innerHTML = '';
                        targetContainer.appendChild(btn);
                    } else if (window.google.accounts.id) {
                        const isLight = document.documentElement.classList.contains('light-mode');
                        window.google.accounts.id.initialize({
                            client_id: cfg.client_id,
                            callback: handleGoogleCredentialResponse,
                            ux_mode: 'popup'
                        });
                        window.google.accounts.id.renderButton(targetContainer, {
                            type: 'standard',
                            theme: isLight ? 'outline' : 'filled_black',
                            size: 'large',
                            text: 'signin_with',
                            shape: 'rectangular',
                            width: 340
                        });
                    }
                } else if (attemptsLeft > 0) {
                    setTimeout(() => waitForGoogle(attemptsLeft - 1), 150);
                }
            };
            waitForGoogle(40);
        } catch (err) {
            console.warn('Google OAuth config unavailable:', err);
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', mountGoogleButton);
    } else {
        mountGoogleButton();
    }
})();
