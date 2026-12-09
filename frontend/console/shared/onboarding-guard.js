(function() {
    // ──────────────────────────────────────────────────────────────────────
    //  VyomPlus Session & Active-Company Guard
    //  Replaces legacy onboarding blocker: verifies user session and ensures
    //  an active company is selected before accessing /console/ pages.
    // ──────────────────────────────────────────────────────────────────────
    function checkSessionAndCompany() {
        const currentPath = window.location.pathname;
        if (currentPath.includes("loginNAuth") || currentPath.includes("hub")) {
            return;
        }

        const token = getCookie("session_token") || localStorage.getItem("session_token") || (window.VyomUser ? window.VyomUser.getToken() : "");
        const sharingToken = getCookie("sharing_token") || localStorage.getItem("sharing_token");
        if (!token && !sharingToken) {
            const loginRelPath = currentPath.includes("/console/") ? "../../loginNAuth/login.html" : "../loginNAuth/login.html";
            window.location.href = loginRelPath;
            return;
        }

        // Require an active company when inside /console/ (unless viewing via sharing link)
        if (currentPath.includes("/console/") && !sharingToken) {
            const activeCompany = localStorage.getItem("active_company_uid") || getCookie("active_company_uid");
            if (!activeCompany) {
                window.location.href = "../../hub/dashboard.html";
                return;
            }
        }
    }

    function getCookie(name) {
        const value = `; ${document.cookie}`;
        const parts = value.split(`; ${name}=`);
        if (parts.length === 2) return parts.pop().split(";").shift();
        return null;
    }

    checkSessionAndCompany();
})();
