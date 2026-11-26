# VYOM+ — Features & User Guide

> **VYOM+** is a comprehensive financial accounting, invoicing, and inventory management platform built for Indian businesses. It combines powerful desktop accounting tools with AI-driven document processing and on-the-go WhatsApp accessibility — all in one place.

---

## Table of Contents

1. [Getting Started — Account Setup & Onboarding](#1-getting-started--account-setup--onboarding)
2. [Dashboard — Business at a Glance](#2-dashboard--business-at-a-glance)
3. [Vouchers — Your Financial Ledger](#3-vouchers--your-financial-ledger)
4. [Billing & Invoicing — Create Professional Bills](#4-billing--invoicing--create-professional-bills)
5. [AI Invoice Extraction — Smart Document Processing](#5-ai-invoice-extraction--smart-document-processing)
6. [Inventory Management — Stock & Items](#6-inventory-management--stock--items)
7. [Godowns — Multi-Warehouse Tracking](#7-godowns--multi-warehouse-tracking)
8. [Bank Statements & Reconciliation (BRS)](#8-bank-statements--reconciliation-brs)
9. [Reports — Automated Financial Reports](#9-reports--automated-financial-reports)
10. [ITC — Input Tax Credit Tracker](#10-itc--input-tax-credit-tracker)
11. [WhatsApp Bot — Accounting on the Go](#11-whatsapp-bot--accounting-on-the-go)
12. [Mobile Billing — Bill from Your Phone](#12-mobile-billing--bill-from-your-phone)
13. [Profile & Settings](#13-profile--settings)
14. [Modern User Experience & Interface Polish](#14-modern-user-experience--interface-polish)

---

## 1. Getting Started — Account Setup & Onboarding

### 1.1 Creating Your Account
New users sign up with their name, email address, mobile number, and a password. After submitting the form, a **6-digit One-Time Password (OTP)** is sent to the registered email address. Entering this OTP verifies the account and activates it for login.

### 1.2 Logging In
Once verified, users log in with their email and password. A secure, encrypted **session token** is stored in the browser (as an HTTP-only cookie), valid for 7 days, so you stay logged in without re-entering credentials on every visit.

### 1.3 Business Onboarding Wizard
First-time users are guided through a structured **onboarding wizard** to set up their business profile. This includes:

- **Entity Information**: Business legal name, trade name, display name, entity type (Proprietorship, Partnership, Pvt. Ltd., etc.), and business nature/industry.
- **Dates & Financials**: Date of incorporation, date of commencement, financial year, accounting start date, currency preference, and timezone.
- **Tax Details (PAN / TAN)**: PAN number, PAN holder name, PAN type, TAN number, and TDS/TCS applicability flags.
- **GST Profile**: GSTIN, GST registration status, effective date, and registration date.
- **Other Settings**: Previous accounting software used (for migration awareness), employee count range, and expected annual turnover.

Once completed, the business profile is saved and used to **auto-populate** invoices, reports, and documents throughout the platform.

---

## 2. Dashboard — Business at a Glance

The main dashboard provides a **real-time snapshot** of your business's financial health, without any manual number-crunching.

### What you see on the Dashboard:
- **Sales Summary**: Total revenue from Sales vouchers, quickly filterable by period.
- **Purchase Summary**: Total spending captured in Purchase vouchers.
- **Voucher Counts**: Breakdown of all voucher types recorded (Sales, Purchase, Payments, Receipts, Journals, etc.).
- **Pending Review Queue**: Count of invoices that have been AI-extracted and are awaiting your acceptance or rejection.
- **Recent Activity**: A live feed of the most recently added or updated vouchers.
- **Inventory Alerts**: Quick visibility into stock levels across your godowns.
- **Navigation**: Quick access to all major modules — Vouchers, Billing, Inventory, Reports, Reconciliation, and more.

---

## 3. Vouchers — Your Financial Ledger

Vouchers are the foundational entries in VYOM+. Every financial transaction — whether a sale, purchase, payment, or journal entry — is recorded as a voucher.

### 3.1 Supported Voucher Types
| Voucher Type   | Use Case |
|----------------|----------|
| **Sales**      | Recording a sale made to a customer |
| **Purchase**   | Recording a purchase from a supplier |
| **Payment**    | Recording an outgoing payment to a party |
| **Receipt**    | Recording an incoming payment from a party |
| **Journal**    | General ledger adjustments, provisions, or corrections |
| **Debit Note** | Issued when goods are returned to a supplier or a purchase is revised downward |
| **Credit Note** | Issued when a customer returns goods or a sale is revised downward |

### 3.2 Creating a Voucher Manually
You can manually create any voucher type from the **Vouchers** section. Fill in:
- Voucher date and auto-generated voucher number
- Party name (customer or supplier)
- Line items: item name, quantity, and rate per unit
- GST amounts (CGST, SGST, IGST breakdowns)
- Discounts and net payable amount
- Optionally attach a classification tag (`meta_type`) for further categorization

### 3.3 Viewing & Filtering the Ledger
The voucher register displays a sortable, searchable table of all your recorded transactions. You can filter by:
- Voucher type (e.g., show only Sales vouchers)
- Party name
- Date range

### 3.4 Editing & Deleting Vouchers
Any voucher can be edited to correct errors or deleted if it was created by mistake. Deletion is permanent and cannot be undone, so a confirmation prompt is always shown.

### 3.5 Downloading a Voucher PDF
Every voucher can be downloaded as a **professionally formatted PDF** — ready to be printed, emailed to clients/suppliers, or archived for audits. The PDF includes your business name, logo-ready header, GST details, itemized table, and totals.

---

## 4. Billing & Invoicing — Create Professional Bills

The **Billing & Invoicing** module lets you generate professional sales invoices directly within the platform — without needing to use any external tool.

### 4.1 Creating a Sales Invoice
Fill out the billing form with:
- **Invoice Number**: Auto-suggested or manually entered.
- **Customer Details**: Name of the party being billed.
- **Invoice Date**: Defaults to today's date.
- **Line Items**: Add multiple products/services with quantity, unit, rate, HSN/SAC code, and applicable GST rate. The system auto-calculates line totals and grand totals.
- **Godown Selection**: Choose which godown (warehouse) the goods are being dispatched from. This drives automatic inventory deduction.
- **Discount**: Optional percentage or flat discount on the invoice total.
- **Payment Details** (optional): Bank account, IFSC, UPI ID for printing payment information on the invoice.

### 4.2 Generating the PDF Invoice (ReportLab Platypus Engine)
After filling the form, click **Generate Invoice**. The system:
1. Compiles a high-resolution, print-ready A4 document using the **ReportLab Platypus** flowable layout engine (`BaseDocTemplate`, `Frame`, `PageTemplate`, and `Table`).
2. Implements automatic text wrapping, precise monetary formatting, and aligned GST breakdown columns (CGST, SGST, IGST).
3. Embeds your business profile information (legal name, address, GSTIN, PAN, and contact information).
4. Integrates with the selected stationery template and returns a **direct download and view link** immediately.

### 4.3 Automatic Inventory Deduction
When a sales invoice is generated, the quantities of all line items are **automatically deducted** from the selected godown's stock. You don't need to manually adjust inventory after billing.

### 4.4 Automatic Voucher Creation
The generated invoice is simultaneously saved as a **Sales voucher** in your voucher register — keeping your ledger perfectly in sync with your billing activity.

### 4.5 Customizable Billing Templates & Stationery
VYOM+ provides a flexible template architecture allowing businesses to personalize their invoice stationery:
- **Default / Classic Template**: Clean, professional A4 layout featuring a bold company name header and a polite customer appreciation message in the footer.
- **Custom Stationery Design**: Users can brand their invoices by uploading custom graphic banners for designated stationery zones:
  - **Header Banner** ($13.97 \times 4.53\text{ cm}$): For company logos, full letterheads, branch networks, or ISO accreditations. If omitted, the template falls back to large, bold company name typography.
  - **Footer Banner** ($21.0 \times 2.58\text{ cm}$): For custom terms & conditions, bank details, authorized signature lines, or certification stamps. If omitted, it displays a standard thank-you footer.

### 4.6 Template Gallery & Live PDF Preview
- **Interactive Template Gallery**: The Billing module features a visual card carousel displaying all available templates with real-time thumbnail previews.
- **Instant Preview Modal**: Users can click "Preview" on any template card to inspect a sample invoice rendered with their current business profile and branding before committing it to customer invoices.
- **Custom Template Creator**: Create and upload new templates directly within the console without leaving the billing screen. Uploaded templates are automatically stored in Amazon S3 and processed into high-resolution visual previews.

### 4.7 Supported Bill Types (Advanced)
Beyond Sales, the invoicing engine also supports generating PDFs for:
- **Purchase Orders**
- **Receipt Vouchers**
- **Payment Vouchers**
- **Journal Vouchers**

Each type has its own professionally formatted template.

---

## 5. AI Invoice Extraction — Smart Document Processing

This is one of VYOM+'s most powerful features. Instead of manually typing in every purchase invoice you receive from a supplier, you can **upload the PDF or image** and let the AI extract all the details automatically.

### 5.1 Uploading an Invoice Document
Upload PDF invoices or scanned images (JPG, PNG) via:
- The **web drag-and-drop upload portal** — supports multi-file batch uploads.
- **WhatsApp** — send the invoice photo/PDF directly to the VYOM+ WhatsApp number.

### 5.2 How Extraction Works
VYOM+ uses a **multi-engine AI pipeline**:
1. **PDF Text Layer**: Directly extracts embedded text from digital PDFs.
2. **Tesseract OCR**: If the PDF is a scan or image, OCR reads the text from the image.
3. **Google Gemini AI (LLM)**: The extracted text is processed by a large language model to parse and structure the data into: party name, invoice number, date, line items (name, quantity, rate), HSN/SAC codes, GST breakdown (CGST/SGST/IGST), and total amounts.

The result is a fully structured voucher record — automatically.

### 5.3 The Review Queue (Pending Vouchers)
Extracted documents don't directly enter your ledger. They go into a **pending review queue** first — giving you full control. From the Review page you can:

- **View** the extracted details and verify them.
- **Edit** any field that was misread or needs correction.
- **Accept** — the voucher is officially added to your financial ledger.
- **Reject** — the document is flagged and excluded from the ledger.

This staging system ensures **no accidental or duplicate entries** ever reach your books.

### 5.4 Batch Processing with Live Status
The upload portal supports uploading **multiple documents at once**. Real-time status updates tell you exactly which documents have been processed, are still pending, or encountered an error — all without refreshing the page.

---

## 6. Inventory Management — Stock & Items

The **Inventory** module tracks your physical goods — their quantities, rates, taxes, and where they are stored.

### 6.1 Stock Items Master
Each item in your inventory has:
- **Item Name**: The product or material identifier.
- **Quantity**: Current available stock across all godowns.
- **Unit of Measure**: e.g., `kg`, `pcs`, `ltr`, `box`, `mtr`.
- **Rate**: Base rate / cost price per unit.
- **GST Rate**: Applicable GST percentage for this item.
- **HSN Code**: Harmonized System of Nomenclature code for GST compliance.
- **Godown Allocation**: How much quantity is available in each warehouse location.

### 6.2 Adding New Stock Items
Register new products or materials through the Inventory page's **Add Stock** form. Define all fields including unit type and godown-wise distribution.

### 6.3 Automatic Stock Updates
Stock quantities update automatically when:
- A **Sales Invoice** is generated — quantity is deducted from the specified godown.
- A **Purchase Invoice** is accepted from the review queue — quantity is added to the specified godown.

You can also **manually edit** stock quantities at any time to account for physical stock counts, wastage, or adjustments.

### 6.4 Units of Measure
VYOM+ maintains a **units master** with support for custom measurement units. Each unit can have:
- Symbol (e.g., `kg`) and full name (e.g., `Kilogram`)
- Decimal precision (e.g., 3 decimals for litres, 0 for pieces)
- Conversion rules to other units
- Usage tracking (how many stock items use this unit)

You can create your own custom units if the defaults don't cover your business needs.

### 6.5 Stock Revert / Undo
If a voucher is deleted or reversed, the inventory sync can be **reverted** as well — restoring quantities back to the godown, maintaining inventory accuracy even when corrections are made.

---

## 7. Godowns — Multi-Warehouse Tracking

A **Godown** represents a physical warehouse or storage location. VYOM+ supports as many godowns as your business needs.

### 7.1 Setting Up Godowns
Register each of your storage locations with:
- Godown name (e.g., "Main Warehouse", "Branch Store", "Cold Storage")
- Physical location/address
- Initial item list with opening quantities

### 7.2 Per-Godown Stock View
From the Inventory page, you can see exactly how much of each item is available **at each specific godown** — not just the aggregate total. This is critical for businesses with goods spread across multiple locations.

### 7.3 Godown-Wise Invoicing
When creating a sales invoice, you specify which godown the goods are dispatched from. Stock deduction happens precisely from that godown — ensuring accurate location-level tracking.

### 7.4 Updating Godown Contents
You can update a godown's item list at any time to reflect inter-godown transfers, new receipts, or corrections — moving quantities from one location to another.

---

## 8. Bank Statements & Reconciliation (BRS)

The **Bank Statements & Reconciliation** module helps you match your bank's transaction records with your accounting vouchers — a critical step for monthly book closure and audit readiness.

### 8.1 Importing Bank Statements
Add your bank transaction lines manually. For each line, record:
- Bank name and account number
- Transaction date and reference number
- Description of the transaction
- Transaction type (Credit or Debit)
- Amount
- Category (e.g., "Salary", "Rent", "Customer Payment", "Supplier Payment")

### 8.2 Reconciliation Process (BRS)
The reconciliation screen shows all unreconciled bank statement entries. For each bank transaction, you can:
1. **Link it to a voucher** by entering the matching voucher number.
2. VYOM+ records the match in the BRS table and marks the bank statement entry as **"Reconciled"**.
3. The system also records any GST amount against the transaction for tax reconciliation purposes.

### 8.3 Viewing Reconciliation Status
Each bank statement line displays one of two statuses:
- 🟡 **Pending** — Not yet matched to any voucher.
- 🟢 **Reconciled** — Successfully matched and closed.

### 8.4 Un-reconciling a Match
If you made an incorrect match, you can **remove the BRS link** — this resets the bank statement line back to "Pending" so it can be correctly matched.

### 8.5 Reconciliation Report
Generate a full **Bank Reconciliation Statement PDF** that summarizes all matched and unmatched entries for a given period — ready for your auditor or internal review.

---

## 9. Reports — Automated Financial Reports

VYOM+ automates the generation of key reports your business needs for compliance, decision-making, and audits — with just a few clicks.

### 9.1 Available Report Types

#### Inventory Valuation Report
- A comprehensive valuation of your current stock.
- Shows each item's quantity, unit rate, GST rate, HSN code, and total inventory value.
- Available for: Daily, Monthly, Quarterly, Yearly periods.
- Generated as a downloadable **PDF** and also provides a text digest summary.

#### Bank Reconciliation Report
- A detailed reconciliation statement covering all bank transactions.
- Shows reconciled vs. unreconciled entries with amounts and voucher references.
- Useful for month-end closure and bank audit submissions.

#### Executive Financial Summary
- A high-level financial overview combining voucher totals, receipts, payments, and net positions.
- Ideal for management review and tax planning.
- Available for configurable time periods (Daily, Monthly, Quarterly, Yearly).

### 9.2 Generating a Report
1. Go to the **Reports** section.
2. Select the **Report Type** (Inventory / Reconciliation / Summary).
3. Select the **Period** (Daily / Monthly / Quarterly / Yearly).
4. Click **Generate** — the PDF is created instantly.
5. Download the PDF directly from the browser.

### 9.3 WhatsApp Report Delivery
Business owners can also request reports via WhatsApp. After requesting a report through the bot, VYOM+ sends a reply with the report's text digest summary and a download link — so you can get your reports without even opening the web console.

---

## 10. ITC — Input Tax Credit Tracker

The **Input Tax Credit (ITC)** tracker gives you visibility into the GST you've paid on purchases and how much you can claim back against your GST output liability.

### 10.1 What It Shows
The ITC dashboard aggregates all your Purchase vouchers and calculates:
- **Total Claimable ITC**: The cumulative GST amount paid on all your accepted purchase invoices.
- **Total Claimed ITC**: GST credits you've already offset against your output tax.
- **Remaining ITC Balance**: Claimable ITC that is still available to be used.

### 10.2 Purchase Invoice Table
A detailed line-by-line view of all purchase entries contributing to ITC — showing party name, invoice number, date, and the GST amount paid on each transaction.

### 10.3 Why It Matters
In India, businesses registered under GST can offset the GST paid on purchases (input tax) against the GST collected on sales (output tax). The ITC tracker ensures you **never leave money on the table** by clearly showing your available credit at any point in time.

---

## 11. WhatsApp Bot — Accounting on the Go

VYOM+ integrates with **WhatsApp Business Cloud API** to bring essential accounting features directly to your phone — no app install required, just your existing WhatsApp.

### 11.1 Linking Your WhatsApp Account
The first time you message the VYOM+ business number, the bot guides you through linking your WhatsApp number to your VYOM+ account using a unique verification code. Once linked, the bot knows who you are on every subsequent message.

### 11.2 Main Menu Navigation
The WhatsApp bot uses an interactive two-button interface:
- **Menu** — Opens an action drawer with available features.
- **Logout** — Disconnects your WhatsApp session from your VYOM+ account.

### 11.3 Actions Available via WhatsApp

#### 📊 Reports
Request any of the three business reports directly from WhatsApp:
1. Select "Reports" from the action drawer.
2. The bot asks you to choose a report type (Inventory / Reconciliation / Summary).
3. Then asks for a time period (Daily / Monthly / Quarterly / Yearly).
4. Generates the report on the backend instantly.
5. Sends you back a **text summary** of the report and a **download link** to get the full PDF.

#### 📤 Upload Invoice
Upload a supplier invoice directly via WhatsApp:
1. Select "Upload Invoice" from the menu.
2. Send the PDF file or a photo of the invoice as a WhatsApp attachment.
3. VYOM+ downloads and processes the document through the AI extraction pipeline.
4. Sends you a confirmation with a status update once extraction is complete.
5. The extracted data appears in your pending review queue in the web console for final approval.

#### 🧾 Generate Bill
Quickly create a sales bill from your phone using text, voice, or photo item lists:
1. Select "Generate Bill" from the action drawer.
2. The bot asks you to send your item list as:
   - A **text message** (e.g., `2 Basmati Rice, 5 Sugar, Cooking Oil`)
   - A **voice note** dictating the items and quantities
   - A **picture** of a printed or handwritten list
   - Or reply **`continue`** to open the blank Mobile Billing form immediately.
3. Each input is routed through its dedicated AI pipeline (voice transcription, VLM OCR, or text extraction), cross-checked live against your inventory (`stock`), and the bot replies with:
   - **Available & Added to Bill** (items matching your stock requirement)
   - **Not Available / Deficient Quantity** (out-of-stock, missing, or short-quantity items)
   - **Current Bill List** (a numbered summary of all confirmed items and quantities currently queued)
4. You can keep sending additional text lists, voice notes, or photos to **append** more items to the list, reply **`cancel`** to clear the entire list and start over, or reply **`continue`** to finalize.
5. On **`continue`**, the bot sends a **custom Mobile Billing link** (`?uid=...&draft=...`) pre-loaded with your confirmed items and quantities (items without a specified quantity are pre-selected with an empty quantity field for you to fill in).
6. Tapping the link opens **Mobile Billing** in your phone's browser — pre-authenticated, no login screen needed — where normal billing, PDF download, and inventory deduction work seamlessly.

### 11.4 Session Management
The bot maintains your **conversation state** intelligently. If a flow is interrupted, the session can be reset so you can always start fresh without getting stuck in a broken state.

---

## 12. Mobile Billing — Bill from Your Phone

The **Mobile Billing** module is a dedicated, mobile-optimized billing interface designed for business owners and field staff who need to raise invoices on the go — without access to a desktop computer.

### 12.1 Accessing Mobile Billing
Mobile Billing is accessed via a **secure, personalized link** sent through WhatsApp. The link includes a session identifier (`uid`) that authenticates you automatically — no separate login screen required. When launched after building an item list in WhatsApp chat, it also includes a `draft` token that pre-populates your confirmed items, rates, godowns, and quantities (leaving quantity blank for items where only the name was provided).

### 12.2 The Billing Form (Mobile-Optimized)
The mobile billing form is designed for small screens and touch input:

- **Invoice Number**: Auto-suggested based on existing vouchers in the system.
- **Customer Name**: Who you are billing.
- **Invoice Date**: Pre-filled with today's date.
- **Godown**: Select the warehouse from which goods are dispatched.
- **Line Items**: Add multiple products with:
  - Live item lookup — shows items available in your inventory with current stock quantities
  - Quantity input with validation against available stock
  - Unit auto-filled from the stock master
  - Rate auto-filled from the stock master
  - Per-line total calculated automatically
- **Totals**: The form calculates subtotal, GST (CGST + SGST or IGST), and grand total in real-time as you add items.
- **Discount**: Apply an optional discount before finalizing.

### 12.3 Generating the Bill PDF
After filling the form, tap **Generate Bill**:
1. The system validates stock availability for all items.
2. A professional PDF invoice is generated — identical in quality to those produced by the desktop web console.
3. A **Download PDF** button appears immediately — tap it to save or share the invoice via WhatsApp, email, or any other channel.

### 12.4 Automatic Sync with the Web Console
Just like the desktop billing module, the mobile billing form:
- **Deducts inventory** from the selected godown automatically.
- **Creates a Sales voucher** in the voucher register.

Everything stays perfectly in sync — whether you bill from the office computer or from the field on your phone.

### 12.5 Design & Experience
The Mobile Billing interface features a **glassmorphic dark theme** — visually elegant, easy to read in any lighting conditions, and optimized for one-handed mobile use.

---

## 13. Profile & Settings

### 13.1 User Profile
View and update your personal account details:
- Full name, email address, and registered mobile number.
- Account status and email verification state.
- Last login timestamp and device information for security awareness.

### 13.2 Business Profile
Update your registered business information at any time:
- Business legal details: name, entity type, business constitution.
- Tax identification: PAN, TAN, GSTIN, GST status.
- Financial year and accounting start date preferences.

Changes to the business profile are immediately reflected across all subsequently generated invoices, vouchers, and reports.

### 13.3 Communication Preferences
Control how VYOM+ communicates with you:
- **Email notifications**: On/Off
- **SMS notifications**: On/Off
- **WhatsApp notifications**: On/Off

### 13.4 Security
- Passwords are stored using **Argon2** hashing — the gold standard in password security.
- Sessions use **HTTP-Only, Secure JWT cookies** — resistant to XSS and session-hijacking attacks.
- Optional **Two-Factor Authentication (2FA)** support.
- **Transaction PIN** for authorizing sensitive operations.
- Recovery email and phone for account recovery.

---

## 14. Modern User Experience & Interface Polish

VYOM+ is engineered with a modern, responsive user experience that emphasizes clarity, responsiveness, and zero distraction:

### 14.1 Unified Skeleton Loading States
- Replaced all legacy loading spinners, wheels, and indeterminate bars with structured **skeleton loading placeholders**.
- Asynchronous data fetching across all console modules (Overview KPIs, Inventory tables, Voucher registers, BRS reconciliations, and Template galleries) displays content-aware skeleton shapes.
- Eliminates layout shifting (CLS) and provides a fast, polished app feel.

### 14.2 Themed In-Browser Modal Prompts
- Replaced unstyled, blocking browser popups (`alert`, `confirm`, `prompt`) with elegant glassmorphic in-browser dialog modals.
- Supported dialog modes:
  - **Confirmations**: Dangerous operations (voucher deletion, godown removal, member suspension, logout) trigger themed confirmation modals with clear action labels.
  - **Alerts**: Information and warning notices with color-coded iconography.
  - **Inputs**: Inline value prompts with validation.
- Fully accessible with keyboard navigation (`Escape` to cancel, `Enter` to confirm) and dark/light mode contrast adaptation.

### 14.3 Zero-Stub Real Data Guarantee
- The entire web application strictly displays **real, live operational data** from your database.
- Fictional placeholder names, simulated amounts, and hardcoded stub rows have been completely removed.
- When a table or section has no recorded transactions, it renders a **Contextual Empty State** (`.vyom-empty-state`) featuring an illustrative icon, title, and clear operational guidance explaining why data is absent and what workflow generates it.

### 14.4 Fluid Animations & Micro-Interactions
- Smooth tab switching animations powered by cubic-bezier `@keyframes vyomFadeSlideUp`.
- Interactive record expansion and accordion unfolding for multi-warehouse godown stock breakdowns and voucher detail rows.
- Rotating chevron indicators and smooth scaling action dropdown menus.

### 14.5 Frictionless Session Management & Auto-Login
- Automatic session token synchronization across cookies and local storage.
- Intelligent auto-login prevents unnecessary login prompts when returning to the console within active sessions.
- Secure, bulletproof logout confirmation that cleanly purges active tokens, cookies, and local session caches.

---

## Summary: VYOM+ at a Glance

| Module | What it does |
|--------|-------------|
| **Authentication** | Secure signup, OTP email verification, 7-day JWT sessions, automatic session restoration |
| **Onboarding** | Full business profile setup — GST, PAN, entity type, financial year |
| **Dashboard** | Real-time financial snapshot, live P&L, GST liability tracker, and zero-stub KPIs |
| **Vouchers** | Complete ledger: Sales, Purchase, Payment, Receipt, Journal, Debit Note, Credit Note |
| **Billing & Invoicing** | Professional PDF invoice generation with ReportLab Platypus, custom stationery templates, and live preview |
| **AI Extraction** | Upload invoices → AI reads & structures data → Pending review → Accept to ledger |
| **Inventory** | Stock master with HSN codes, GST rates, custom units, godown allocations, and valuation reports |
| **Godowns** | Multi-warehouse location management with location-level stock accuracy |
| **Bank Statements** | Import and categorize bank transactions |
| **BRS** | Match bank transactions to vouchers; track reconciliation status; un-reconcile errors |
| **Reports** | Automated PDF reports: Inventory Valuation, Bank Reconciliation, Financial Summary |
| **ITC Tracker** | Visualize total claimable, claimed, and remaining Input Tax Credit |
| **WhatsApp Bot** | Reports, invoice upload, and bill generation — entirely via WhatsApp |
| **Mobile Billing** | Touch-optimized invoice creation from any phone, accessed via WhatsApp link |
| **Team Management** | Multi-user collaboration with RBAC presets, granular permissions, and single-use invites |
| **Modern UX** | Content-aware skeleton loaders, themed modal prompts, zero-stub real data, and fluid animations |
| **Profile & Settings** | User & business details, notification preferences, 2FA, transaction PIN |

---

*VYOM+ is built for Indian SMEs and growing businesses that need enterprise-grade accounting features without the enterprise-grade complexity.*
