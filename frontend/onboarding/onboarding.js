document.addEventListener("DOMContentLoaded", async () => {
    let currentStep = 1;
    const totalSteps = 7;
    const stepsData = {};
    window.API_BASE = window.location.origin.includes("localhost") || window.location.origin.includes("127.0.0.1") ? "" : "https://vyomplus.onrender.com";

    // Elements
    const panes = document.querySelectorAll(".onboarding-step-pane");
    const progressItems = document.querySelectorAll(".step-progress-item");
    const progressBar = document.getElementById("progressBar");
    const backBtn = document.getElementById("backBtn");
    const nextBtn = document.getElementById("nextBtn");
    const submitBtn = document.getElementById("submitBtn");

    // Fetch initial user status & pre-populate Step 1
    try {
        const response = await fetch(`${window.API_BASE}/onboarding/status`, {
            credentials: "include",
            headers: {
                "Authorization": `Bearer ${getCookie("session_token") || ""}`
            }
        });
        if (response.ok) {
            const data = await response.json();
            document.getElementById("fullName").value = data.full_name || "";
            document.getElementById("email").value = data.email || "";
            document.getElementById("mobile").value = data.mobile || "";
        } else if (response.status === 401) {
            window.location.href = "../loginNAuth/login.html";
        }
    } catch (e) {
        console.error("Failed to load onboarding status", e);
    }

    const entityTypeSelect = document.getElementById("entityType");
    const skippedSteps = new Set();

    function isStepSkipped(stepNum) {
        return skippedSteps.has(Number(stepNum));
    }

    function setFieldActive(id, active, isRequired = false) {
        const el = document.getElementById(id);
        if (!el) return;
        const group = el.closest(".form-group");
        el.disabled = !active;
        if (active) {
            if (isRequired) el.setAttribute("required", "");
            else el.removeAttribute("required");
            if (group) group.classList.remove("field-deactivated");
        } else {
            el.removeAttribute("required");
            el.style.borderColor = "";
            if (el.tagName === "SELECT") {
                if (id === "gstStatus") el.value = "Unregistered";
            } else {
                el.value = "";
            }
            if (group) group.classList.add("field-deactivated");
        }
    }

    function applyEntityTypeRules() {
        const isUnregistered = (entityTypeSelect?.value || "").trim().toLowerCase() === "unregistered";

        // Step 5 (GST Profile) is completely deactivated & skipped for Unregistered businesses
        skippedSteps.clear();
        if (isUnregistered) {
            skippedSteps.add(5);
        }

        const step5Item = progressItems[4];
        if (step5Item) {
            step5Item.classList.toggle("skipped", isUnregistered);
            let skipTag = step5Item.querySelector(".step-skip-tag");
            if (isUnregistered) {
                if (!skipTag) {
                    skipTag = document.createElement("span");
                    skipTag.className = "step-skip-tag";
                    skipTag.textContent = "Skipped";
                    step5Item.appendChild(skipTag);
                }
            } else if (skipTag) {
                skipTag.remove();
            }
        }

        // Deactivate GST fields (Step 5)
        setFieldActive("gstin", !isUnregistered, false);
        setFieldActive("gstStatus", !isUnregistered, false);
        setFieldActive("gstRegDate", !isUnregistered, false);

        // Deactivate / relax unrequired registration & statutory fields for Unregistered
        setFieldActive("legalName", !isUnregistered, true);
        setFieldActive("dateIncorporation", !isUnregistered, true);
        setFieldActive("tan", !isUnregistered, false);
        setFieldActive("taxJurisdiction", !isUnregistered, false);

        // PAN & Accounting start date are optional (not required) when unregistered
        setFieldActive("pan", true, !isUnregistered);
        setFieldActive("panHolderName", true, !isUnregistered);
        setFieldActive("accountingStart", true, !isUnregistered);

        if (isStepSkipped(currentStep)) {
            currentStep = 1;
            showStep(currentStep);
        }
    }

    if (entityTypeSelect) {
        entityTypeSelect.addEventListener("change", applyEntityTypeRules);
        applyEntityTypeRules();
    }

    // Enable sidebar step clicking (ignoring skipped steps)
    progressItems.forEach((item, index) => {
        item.style.cursor = "pointer";
        item.addEventListener("click", () => {
            const stepNum = index + 1;
            if (isStepSkipped(stepNum)) return;
            saveStepData(currentStep);
            currentStep = stepNum;
            showStep(currentStep);
        });
    });

    // Step Nav logic (automatically skips deactivated steps)
    nextBtn.addEventListener("click", () => {
        if (validateStep(currentStep)) {
            saveStepData(currentStep);
            progressItems[currentStep - 1].classList.add("completed");
            let nextStep = currentStep + 1;
            while (nextStep <= totalSteps && isStepSkipped(nextStep)) {
                nextStep++;
            }
            if (nextStep <= totalSteps) {
                currentStep = nextStep;
                showStep(currentStep);
            }
        }
    });

    backBtn.addEventListener("click", () => {
        let prevStep = currentStep - 1;
        while (prevStep >= 1 && isStepSkipped(prevStep)) {
            prevStep--;
        }
        if (prevStep >= 1) {
            currentStep = prevStep;
            showStep(currentStep);
        }
    });

    document.getElementById("onboardingForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        saveStepData(currentStep);

        // Check if any previous active (non-skipped) step has unfulfilled required fields
        for (let s = 1; s <= totalSteps; s++) {
            if (isStepSkipped(s)) continue;
            if (!validateStep(s)) {
                currentStep = s;
                showStep(s);
                showToast(`Please fill out required fields on Step ${s}`, "error");
                return;
            }
        }

        const val = (id) => {
            const el = document.getElementById(id);
            return el ? el.value.trim() : "";
        };
        const valOrNull = (id) => {
            const el = document.getElementById(id);
            if (!el) return null;
            const v = el.value.trim();
            return v === "" ? null : v;
        };
        const chk = (id) => {
            const el = document.getElementById(id);
            return el ? el.checked : false;
        };

        const isUnregistered = (valOrNull("entityType") || "").toLowerCase() === "unregistered";
        // Compile payload directly from DOM values (send null instead of "" for optional & date fields)
        const payload = {
            entity_type: valOrNull("entityType"),
            legal_name: isUnregistered ? null : valOrNull("legalName"),
            trade_name: valOrNull("tradeName"),
            display_name: valOrNull("displayName"),
            date_incorporation: isUnregistered ? null : valOrNull("dateIncorporation"),
            nature_business: valOrNull("natureBusiness"),
            email: valOrNull("bizEmail") || valOrNull("email"),
            phone: valOrNull("bizPhone") || valOrNull("mobile"),
            website: valOrNull("bizWebsite"),
            employee_count: val("employeeCount") ? parseInt(val("employeeCount")) : null,
            expected_turnover: valOrNull("annualTurnover"),
            pan: valOrNull("pan"),
            pan_holder_name: valOrNull("panHolderName"),
            tan: isUnregistered ? null : valOrNull("tan"),
            tax_jurisdiction: isUnregistered ? null : valOrNull("taxJurisdiction"),
            gstin: isUnregistered ? null : valOrNull("gstin"),
            gst_status: isUnregistered ? "Unregistered" : valOrNull("gstStatus"),
            gst_reg_date: isUnregistered ? null : valOrNull("gstRegDate"),
            financial_year: `${val("fyFrom") || "April"}-${val("fyTo") || "March"}`,
            accounting_start: valOrNull("accountingStart"),
            currency: val("currencyValue") || "INR",
            timezone: val("timezoneValue") || "GMT+05:30",
            two_fa_enabled: chk("twoFaEnabled"),
            two_fa_method: val("twoFaMethod") || "Email",
            transaction_pin: valOrNull("transactionPin"),
            recovery_email: valOrNull("recoveryEmail")
        };

        const vb = window.VyomButton;
        if (vb) vb.setLoading(submitBtn, 'Submitting…');
        else { submitBtn.disabled = true; submitBtn.innerHTML = `Completing... <i class="ti ti-loader rotate"></i>`; }

        try {
            const resp = await fetch(`${window.API_BASE}/onboarding/complete`, {
                method: "POST",
                credentials: "include",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${getCookie("session_token") || ""}`
                },
                body: JSON.stringify(payload)
            });

            if (resp.ok) {
                // ✅ Only mark complete and redirect when the server confirms
                localStorage.setItem("onboarding_complete", "true");
                if (vb) vb.setSuccess(submitBtn, 'All Done! 🎉', 1200);
                showToast("🎉 Welcome to VyomPlus! Redirecting to your dashboard…", "success");
                setTimeout(() => {
                    window.location.href = "../console/overview/overview.html";
                }, 1200);
            } else {
                // ❌ Server rejected — show error, let user retry
                let errorMsg = "Submission failed. Please try again.";
                try {
                    const errData = await resp.json();
                    if (errData.detail) errorMsg = errData.detail;
                } catch (_) {}
                if (vb) vb.setError(submitBtn, 'Submission Failed', 2400);
                else { submitBtn.disabled = false; submitBtn.innerHTML = `Complete Onboarding`; }
                showToast(`Error (${resp.status}): ${errorMsg}`, "error");
            }
        } catch (err) {
            // Network/server unreachable
            if (vb) vb.setError(submitBtn, 'Network Error', 2400);
            else { submitBtn.disabled = false; submitBtn.innerHTML = `Complete Onboarding`; }
            showToast("Network error — please check your connection and try again.", "error");
        }
    });


    function showStep(step) {
        panes.forEach(pane => pane.classList.remove("active"));
        progressItems.forEach(item => item.classList.remove("active"));
        
        document.getElementById(`pane-${step}`).classList.add("active");
        progressItems[step - 1].classList.add("active");

        // Update progress bar
        progressBar.style.width = `${(step / totalSteps) * 100}%`;

        // Buttons update
        backBtn.disabled = step === 1;
        if (step === totalSteps) {
            nextBtn.style.display = "none";
            submitBtn.style.display = "inline-block";
        } else {
            nextBtn.style.display = "inline-block";
            submitBtn.style.display = "none";
        }
    }

    function validateStep(step) {
        if (isStepSkipped(step)) return true;
        const activePane = document.getElementById(`pane-${step}`);
        const inputs = activePane.querySelectorAll("input[required], select[required]");
        let valid = true;
        inputs.forEach(input => {
            if (input.disabled) return;
            if (!input.value) {
                valid = false;
                input.style.borderColor = "var(--color-error)";
            } else {
                input.style.borderColor = "var(--color-border)";
            }
        });
        return valid;
    }

    function saveStepData(step) {
        const activePane = document.getElementById(`pane-${step}`);
        const inputs = activePane.querySelectorAll("input, select, textarea");
        stepsData[step] = {};
        inputs.forEach(input => {
            if (input.type === "checkbox") {
                stepsData[step][input.id] = input.checked;
            } else {
                stepsData[step][input.id] = input.value;
            }
        });
    }

    function showToast(message, type = "info") {
        const existing = document.getElementById("ob-toast");
        if (existing) existing.remove();

        const toast = document.createElement("div");
        toast.id = "ob-toast";
        const colors = { success: "#10b981", info: "#6366f1", error: "#ef4444" };
        toast.style.cssText = `
            position: fixed; bottom: 32px; left: 50%; transform: translateX(-50%);
            background: ${colors[type] || colors.info}; color: #fff;
            padding: 14px 28px; border-radius: 10px; font-size: 14px; font-weight: 600;
            box-shadow: 0 8px 32px rgba(0,0,0,0.4); z-index: 9999;
            animation: fadeSlideUp 0.35s ease; white-space: nowrap;
        `;
        toast.textContent = message;

        // Add keyframe once
        if (!document.getElementById("ob-toast-style")) {
            const style = document.createElement("style");
            style.id = "ob-toast-style";
            style.textContent = `@keyframes fadeSlideUp { from { opacity:0; transform: translateX(-50%) translateY(16px); } to { opacity:1; transform: translateX(-50%) translateY(0); } }`;
            document.head.appendChild(style);
        }

        document.body.appendChild(toast);
        setTimeout(() => toast.remove(), 3000);
    }

    function getCookie(name) {
        const value = `; ${document.cookie}`;
        const parts = value.split(`; ${name}=`);
        if (parts.length === 2) return parts.pop().split(';').shift();
    }

    // ── Searchable dropdown initialiser ────────────────────────────────────
    function initSearchableDropdown({ inputId, listId, hiddenId, items, labelFn, codeFn, defaultCode }) {
        const searchInput = document.getElementById(inputId);
        const listEl     = document.getElementById(listId);
        const hiddenEl   = document.getElementById(hiddenId);
        if (!searchInput || !listEl || !hiddenEl) return;

        // Pre-set display to current default
        const defaultItem = items.find(i => codeFn(i) === defaultCode);
        if (defaultItem) searchInput.value = `${codeFn(defaultItem)}  —  ${labelFn(defaultItem)}`;

        function renderList(query) {
            const q = query.toLowerCase();
            const filtered = q
                ? items.filter(i => codeFn(i).toLowerCase().includes(q) || labelFn(i).toLowerCase().includes(q))
                : items;
            listEl.innerHTML = "";
            if (!filtered.length) {
                listEl.innerHTML = `<div class="currency-dropdown-empty">No results found</div>`;
                return;
            }
            filtered.slice(0, 120).forEach(item => {
                const div = document.createElement("div");
                div.className = "currency-dropdown-item" + (codeFn(item) === hiddenEl.value ? " selected" : "");
                div.innerHTML = `<span class="currency-code">${codeFn(item)}</span><span class="currency-name">${labelFn(item)}</span>`;
                div.addEventListener("mousedown", (e) => {
                    e.preventDefault();
                    hiddenEl.value = codeFn(item);
                    searchInput.value = `${codeFn(item)}  —  ${labelFn(item)}`;
                    listEl.classList.remove("open");
                });
                listEl.appendChild(div);
            });
        }

        searchInput.addEventListener("focus", () => {
            renderList(searchInput.value.split("—")[0].trim());
            listEl.classList.add("open");
        });
        searchInput.addEventListener("input", () => {
            renderList(searchInput.value);
            listEl.classList.add("open");
        });
        searchInput.addEventListener("blur", () => {
            setTimeout(() => listEl.classList.remove("open"), 150);
        });
    }

    // ── World Currencies ────────────────────────────────────────────────────
    const WORLD_CURRENCIES = [
        {code:"AED",name:"UAE Dirham"},{code:"AFN",name:"Afghan Afghani"},{code:"ALL",name:"Albanian Lek"},
        {code:"AMD",name:"Armenian Dram"},{code:"ANG",name:"Netherlands Antillean Guilder"},{code:"AOA",name:"Angolan Kwanza"},
        {code:"ARS",name:"Argentine Peso"},{code:"AUD",name:"Australian Dollar"},{code:"AWG",name:"Aruban Florin"},
        {code:"AZN",name:"Azerbaijani Manat"},{code:"BAM",name:"Bosnia-Herzegovina Convertible Mark"},{code:"BBD",name:"Barbadian Dollar"},
        {code:"BDT",name:"Bangladeshi Taka"},{code:"BGN",name:"Bulgarian Lev"},{code:"BHD",name:"Bahraini Dinar"},
        {code:"BIF",name:"Burundian Franc"},{code:"BMD",name:"Bermudan Dollar"},{code:"BND",name:"Brunei Dollar"},
        {code:"BOB",name:"Bolivian Boliviano"},{code:"BRL",name:"Brazilian Real"},{code:"BSD",name:"Bahamian Dollar"},
        {code:"BTN",name:"Bhutanese Ngultrum"},{code:"BWP",name:"Botswanan Pula"},{code:"BYN",name:"Belarusian Ruble"},
        {code:"BZD",name:"Belize Dollar"},{code:"CAD",name:"Canadian Dollar"},{code:"CDF",name:"Congolese Franc"},
        {code:"CHF",name:"Swiss Franc"},{code:"CLP",name:"Chilean Peso"},{code:"CNY",name:"Chinese Yuan"},
        {code:"COP",name:"Colombian Peso"},{code:"CRC",name:"Costa Rican Colón"},{code:"CUP",name:"Cuban Peso"},
        {code:"CVE",name:"Cape Verdean Escudo"},{code:"CZK",name:"Czech Koruna"},{code:"DJF",name:"Djiboutian Franc"},
        {code:"DKK",name:"Danish Krone"},{code:"DOP",name:"Dominican Peso"},{code:"DZD",name:"Algerian Dinar"},
        {code:"EGP",name:"Egyptian Pound"},{code:"ERN",name:"Eritrean Nakfa"},{code:"ETB",name:"Ethiopian Birr"},
        {code:"EUR",name:"Euro"},{code:"FJD",name:"Fijian Dollar"},{code:"FKP",name:"Falkland Islands Pound"},
        {code:"GBP",name:"British Pound Sterling"},{code:"GEL",name:"Georgian Lari"},{code:"GHS",name:"Ghanaian Cedi"},
        {code:"GIP",name:"Gibraltar Pound"},{code:"GMD",name:"Gambian Dalasi"},{code:"GNF",name:"Guinean Franc"},
        {code:"GTQ",name:"Guatemalan Quetzal"},{code:"GYD",name:"Guyanaese Dollar"},{code:"HKD",name:"Hong Kong Dollar"},
        {code:"HNL",name:"Honduran Lempira"},{code:"HRK",name:"Croatian Kuna"},{code:"HTG",name:"Haitian Gourde"},
        {code:"HUF",name:"Hungarian Forint"},{code:"IDR",name:"Indonesian Rupiah"},{code:"ILS",name:"Israeli New Shekel"},
        {code:"INR",name:"Indian Rupee"},{code:"IQD",name:"Iraqi Dinar"},{code:"IRR",name:"Iranian Rial"},
        {code:"ISK",name:"Icelandic Króna"},{code:"JMD",name:"Jamaican Dollar"},{code:"JOD",name:"Jordanian Dinar"},
        {code:"JPY",name:"Japanese Yen"},{code:"KES",name:"Kenyan Shilling"},{code:"KGS",name:"Kyrgystani Som"},
        {code:"KHR",name:"Cambodian Riel"},{code:"KMF",name:"Comorian Franc"},{code:"KPW",name:"North Korean Won"},
        {code:"KRW",name:"South Korean Won"},{code:"KWD",name:"Kuwaiti Dinar"},{code:"KYD",name:"Cayman Islands Dollar"},
        {code:"KZT",name:"Kazakhstani Tenge"},{code:"LAK",name:"Laotian Kip"},{code:"LBP",name:"Lebanese Pound"},
        {code:"LKR",name:"Sri Lankan Rupee"},{code:"LRD",name:"Liberian Dollar"},{code:"LSL",name:"Lesotho Loti"},
        {code:"LYD",name:"Libyan Dinar"},{code:"MAD",name:"Moroccan Dirham"},{code:"MDL",name:"Moldovan Leu"},
        {code:"MGA",name:"Malagasy Ariary"},{code:"MKD",name:"Macedonian Denar"},{code:"MMK",name:"Myanma Kyat"},
        {code:"MNT",name:"Mongolian Tugrik"},{code:"MOP",name:"Macanese Pataca"},{code:"MRU",name:"Mauritanian Ouguiya"},
        {code:"MUR",name:"Mauritian Rupee"},{code:"MVR",name:"Maldivian Rufiyaa"},{code:"MWK",name:"Malawian Kwacha"},
        {code:"MXN",name:"Mexican Peso"},{code:"MYR",name:"Malaysian Ringgit"},{code:"MZN",name:"Mozambican Metical"},
        {code:"NAD",name:"Namibian Dollar"},{code:"NGN",name:"Nigerian Naira"},{code:"NIO",name:"Nicaraguan Córdoba"},
        {code:"NOK",name:"Norwegian Krone"},{code:"NPR",name:"Nepalese Rupee"},{code:"NZD",name:"New Zealand Dollar"},
        {code:"OMR",name:"Omani Rial"},{code:"PAB",name:"Panamanian Balboa"},{code:"PEN",name:"Peruvian Nuevo Sol"},
        {code:"PGK",name:"Papua New Guinean Kina"},{code:"PHP",name:"Philippine Peso"},{code:"PKR",name:"Pakistani Rupee"},
        {code:"PLN",name:"Polish Zloty"},{code:"PYG",name:"Paraguayan Guarani"},{code:"QAR",name:"Qatari Rial"},
        {code:"RON",name:"Romanian Leu"},{code:"RSD",name:"Serbian Dinar"},{code:"RUB",name:"Russian Ruble"},
        {code:"RWF",name:"Rwandan Franc"},{code:"SAR",name:"Saudi Riyal"},{code:"SBD",name:"Solomon Islands Dollar"},
        {code:"SCR",name:"Seychellois Rupee"},{code:"SDG",name:"Sudanese Pound"},{code:"SEK",name:"Swedish Krona"},
        {code:"SGD",name:"Singapore Dollar"},{code:"SHP",name:"Saint Helena Pound"},{code:"SLL",name:"Sierra Leonean Leone"},
        {code:"SOS",name:"Somali Shilling"},{code:"SRD",name:"Surinamese Dollar"},{code:"STN",name:"São Tomé and Príncipe Dobra"},
        {code:"SVC",name:"Salvadoran Colón"},{code:"SYP",name:"Syrian Pound"},{code:"SZL",name:"Swazi Lilangeni"},
        {code:"THB",name:"Thai Baht"},{code:"TJS",name:"Tajikistani Somoni"},{code:"TMT",name:"Turkmenistani Manat"},
        {code:"TND",name:"Tunisian Dinar"},{code:"TOP",name:"Tongan Paʻanga"},{code:"TRY",name:"Turkish Lira"},
        {code:"TTD",name:"Trinidad and Tobago Dollar"},{code:"TWD",name:"New Taiwan Dollar"},{code:"TZS",name:"Tanzanian Shilling"},
        {code:"UAH",name:"Ukrainian Hryvnia"},{code:"UGX",name:"Ugandan Shilling"},{code:"USD",name:"US Dollar"},
        {code:"UYU",name:"Uruguayan Peso"},{code:"UZS",name:"Uzbekistan Som"},{code:"VES",name:"Venezuelan Bolívar Soberano"},
        {code:"VND",name:"Vietnamese Dong"},{code:"VUV",name:"Vanuatu Vatu"},{code:"WST",name:"Samoan Tala"},
        {code:"XAF",name:"CFA Franc BEAC"},{code:"XCD",name:"East Caribbean Dollar"},{code:"XOF",name:"CFA Franc BCEAO"},
        {code:"XPF",name:"CFP Franc"},{code:"YER",name:"Yemeni Rial"},{code:"ZAR",name:"South African Rand"},
        {code:"ZMW",name:"Zambian Kwacha"},{code:"ZWL",name:"Zimbabwean Dollar"}
    ];

    initSearchableDropdown({
        inputId: "currencySearch", listId: "currencyList", hiddenId: "currencyValue",
        items: WORLD_CURRENCIES,
        codeFn: c => c.code, labelFn: c => c.name,
        defaultCode: "INR"
    });

    // ── Simple GMT Timezones List (GMT+ and GMT- offsets) ─────────────────
    const GMT_TIMEZONES = [
        { code: "GMT-12:00", name: "International Date Line West" },
        { code: "GMT-11:00", name: "Midway Island, Samoa" },
        { code: "GMT-10:00", name: "Hawaii Standard Time (HST)" },
        { code: "GMT-09:30", name: "Marquesas Islands" },
        { code: "GMT-09:00", name: "Alaska Standard Time (AKST)" },
        { code: "GMT-08:00", name: "Pacific Time (US & Canada, Tijuana)" },
        { code: "GMT-07:00", name: "Mountain Time (US & Canada, Arizona)" },
        { code: "GMT-06:00", name: "Central Time (US & Canada, Mexico City)" },
        { code: "GMT-05:00", name: "Eastern Time (US & Canada, Bogota, Lima)" },
        { code: "GMT-04:30", name: "Caracas" },
        { code: "GMT-04:00", name: "Atlantic Time (Canada), Santiago, La Paz" },
        { code: "GMT-03:30", name: "Newfoundland" },
        { code: "GMT-03:00", name: "Brasilia, Buenos Aires, Georgetown" },
        { code: "GMT-02:00", name: "Mid-Atlantic" },
        { code: "GMT-01:00", name: "Azores, Cape Verde Islands" },
        { code: "GMT+00:00", name: "Greenwich Mean Time (UTC), London, Dublin, Lisbon" },
        { code: "GMT+01:00", name: "Central European Time (CET), Paris, Berlin, Rome" },
        { code: "GMT+02:00", name: "Eastern European Time (EET), Cairo, Athens, Jerusalem" },
        { code: "GMT+03:00", name: "Moscow, Baghdad, Riyadh, Nairobi" },
        { code: "GMT+03:30", name: "Tehran" },
        { code: "GMT+04:00", name: "Gulf Standard Time (GST), Dubai, Baku" },
        { code: "GMT+04:30", name: "Kabul" },
        { code: "GMT+05:00", name: "Pakistan Standard Time, Karachi, Tashkent" },
        { code: "GMT+05:30", name: "India Standard Time (IST), New Delhi, Mumbai, Kolkata" },
        { code: "GMT+05:45", name: "Kathmandu, Nepal" },
        { code: "GMT+06:00", name: "Bangladesh Standard Time, Dhaka, Almaty" },
        { code: "GMT+06:30", name: "Yangon, Cocos Islands" },
        { code: "GMT+07:00", name: "Indochina Time, Bangkok, Hanoi, Jakarta" },
        { code: "GMT+08:00", name: "China & Singapore Time, Beijing, Hong Kong, Perth" },
        { code: "GMT+08:45", name: "Eucla" },
        { code: "GMT+09:00", name: "Japan & Korea Time, Tokyo, Seoul" },
        { code: "GMT+09:30", name: "Australian Central Time, Adelaide, Darwin" },
        { code: "GMT+10:00", name: "Australian Eastern Time, Sydney, Melbourne, Brisbane" },
        { code: "GMT+10:30", name: "Lord Howe Island" },
        { code: "GMT+11:00", name: "Solomon Islands, Vladivostok, New Caledonia" },
        { code: "GMT+12:00", name: "New Zealand Standard Time, Auckland, Fiji" },
        { code: "GMT+12:45", name: "Chatham Islands" },
        { code: "GMT+13:00", name: "Samoa, Tonga, Phoenix Islands" },
        { code: "GMT+14:00", name: "Line Islands, Kiritimati" }
    ];

    initSearchableDropdown({
        inputId: "timezoneSearch", listId: "timezoneList", hiddenId: "timezoneValue",
        items: GMT_TIMEZONES,
        codeFn: t => t.code, labelFn: t => t.name,
        defaultCode: "GMT+05:30"
    });

});


