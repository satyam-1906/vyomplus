# Technical Documentation: VyomPlus
## 1. System Overview & Architecture

VyomPlus is an enterprise-grade financial accounting, invoice extraction, and inventory management platform. The repository is structured into both a Feature-Rich Monolithic Backend (`backend/`) and an Event-Driven Distributed Microservices Architecture (`v2/`), complemented by dual frontend implementations (`frontend/` and `uploadfront/`).

### System Architecture Diagram

```
+-----------------------------------------------------------------------------------+
|                                  FRONTENDS                                        |
|  +----------------------------------+     +------------------------------------+  |
|  | Next.js 16 App (uploadfront/)   |     | Vanilla JS Web App (frontend/)     |  |
|  +----------------------------------+     +------------------------------------+  |
+------------------------------------------+----------------------------------------+
                                           | HTTP / REST / Webhooks
                                           v
+-----------------------------------------------------------------------------------+
|                            BACKEND SERVICES LAYER                                 |
|                                                                                   |
|  +-----------------------------------------------------------------------------+  |
|  | Monolithic FastAPI Core Backend (backend/main.py)                          |  |
|  | - Auth, Onboarding, Business Profiles                                       |  |
|  | - Voucher Operations (Sales, Purchase, Payment, Receipt, Journal, etc.)    |  |
|  | - Inventory (Stock, Godowns, Units Sync)                                    |  |
|  | - Bank Statements & BRS Reconciliation                                      |  |
|  | - PDF Invoice & Report Generation (ReportLab)                               |  |
|  | - WhatsApp Cloud API Direct Integration & Conversational Bot                |  |
|  +-----------------------------------------------------------------------------+  |
|                                                                                   |
|  +-----------------------------------------------------------------------------+  |
|  | Microservices v2/ Architecture                                              |  |
|  | - Auth Service (Python/FastAPI, Argon2, JWT, Redis OTP)                      |  |
|  | - Upload Service (Python/FastAPI, S3 Presigned URLs, Twilio Webhook)         |  |
|  | - Consumer Worker (Python, Kafka Consumer, LangChain/Gemini AI, Tesseract)    |  |
|  | - Result Service (Golang/Gin, Kafka Consumer, Real-time SSE Stream)          |  |
|  +-----------------------------------------------------------------------------+  |
+------------------------------------------+----------------------------------------+
                                           |
    +--------------------------------------+---------------------------------+
    |                                      |                                 |
    v                                      v                                 v
+-----------------------+     +--------------------------+     +------------------------+
|   PostgreSQL DB       |     |  Redis Cache & Messaging |     | Apache Kafka Pipeline  |
| (Relational + JSONB)  |     | (OTP, Token Blacklist)   |     | (doc-submit, etc.)     |
+-----------------------+     +--------------------------+     +------------------------+
                                           |
                                           v
                              +--------------------------+
                              |   AWS S3 Bucket Storage  |
                              | (Raw PDFs, Invoices, etc)|
                              +--------------------------+
```

---

## 2. Technology Stack & Key Dependencies

### Backend Monolith (`backend/`)
* **Framework**: Python 3.10+ / FastAPI (`0.141.1`)
* **ORM & Database**: SQLAlchemy (`2.0.51`), PostgreSQL dialect with `JSONB` support
* **Security & Auth**: Argon2 (`0.1.10`), PyJWT (`2.13.0`), Python-Dotenv (`1.2.2`)
* **AI & Document Processing**:
  * **LangChain & LangGraph**: `langchain_google_genai`, `langgraph` (`1.2.10`) for structured LLM parsing
  * **OCR & PDF Extraction**: PyMuPDF / `fitz` (`0.0.1.dev2`), PyTesseract (`0.3.13`), Pillow (`12.3.0`)
  * **LLM Engine**: Google Gemini API (`gemini-1.5-flash` / `gemini-1.5-pro`)
* **Report & Document Generation**:
  * **ReportLab Platypus Engine (`5.0.0`)**: Flowable document architecture (`BaseDocTemplate`, `Frame`, `PageTemplate`, `Table`, `ParagraphStyle`, `PlatypusImage`) for pixel-perfect A4 stationery billing invoices and multi-page reports.
  * **Thumbnail Generation & Image Pipeline**: PyMuPDF (`fitz`) and Pillow (`PIL.ImageOps.contain`) for rendering real-time high-resolution JPEG thumbnails from PDF pages.
  * **Data Analytics**: Pandas (`3.0.5`), SymPy (`1.14.0`)
* **Cloud Storage & Messaging**: Boto3 (`1.43.29`) with thread-safe client connection pooling, Botocore, Redis (`8.1.0`)

### Microservices v2 Architecture (`v2/`)
* **Auth Service**: FastAPI, Argon2, PyJWT, Redis OTP store
* **Upload Service**: FastAPI, Boto3 S3 Client, Twilio Webhook handler
* **Consumer Worker**: Kafka-Python (`KafkaConsumer`, `KafkaProducer`), LangChain Gemini extraction engine, PyTesseract OCR
* **Result Service**: Go (Golang 1.20+), Gin Web Framework (`github.com/gin-gonic/gin`), IBM Sarama Kafka Consumer (`github.com/IBM/sarama`), Server-Sent Events (SSE)

### Frontends
* **Web Client (`frontend/`)**: Vanilla HTML5, CSS3 (Glassmorphism design tokens, CSS Variables, `@keyframes vyomFadeSlideUp`), JavaScript (Fetch API).
  * **UI & Interaction Systems**:
    * Unified Skeleton Loading Subsystem (`shared/skeleton.js`, `shared/skeleton.css`) replacing loading spinners.
    * Themed In-Browser Modal Dialogs (`shared/prompts.js` / `window.VyomPrompt`) replacing raw browser `alert()` and `confirm()`.
    * Client-side User & Session Cache (`shared/user-cache.js`, `shared/auto-login.js`).
* **Modern Document Portal (`uploadfront/`)**: Next.js (`16.2.9`), React (`19.2.4`), TypeScript (`^5`), Tailwind CSS (`^4`)

---

## 3. Database Schema & Data Models

The system relies on PostgreSQL with rich structured data and unstructured metadata using native `JSONB` columns.

### 1. `test` (`Users`)
* `id` (Integer, Primary Key)
* `unique_id` (String, Index, Nullable) - Tenant/guest/user partition isolation identifier
* `email` (String, Unique)
* `username` (String, Unique)
* `password` (String, Argon2 Hashed)
* `isactive` (Boolean, default False)
* `full_name`, `mobile` (String, Nullable)
* `mobile_verified`, `onboarding_complete`, `two_fa_enabled` (Boolean)
* `two_fa_method`, `recovery_email`, `recovery_phone`, `transaction_pin` (String, Nullable)
* `last_login` (DateTime), `last_login_ip`, `last_login_device` (String)
* `account_status` (String, default `"pending_onboarding"`)
* `consent_tos`, `consent_privacy`, `marketing_consent` (Boolean)
* `communication_preferences` (`JSONB`, default `{"email": true, "sms": false, "whatsapp": false}`)

### 2. `business_profiles` (`BusinessProfile`)
* `id` (Integer, Primary Key)
* `unique_id` (String, Index, Nullable)
* `user_id` (Integer, Unique FK)
* **General Info**: `entity_type`, `legal_name`, `trade_name`, `display_name`, `date_incorporation`, `date_commenced`, `business_constitution`, `nature_business`, `business_description`, `industry_sector`, `website`, `email`, `phone`, `employee_count`, `annual_turnover`, `expected_turnover`, `financial_year`, `accounting_start`, `currency`, `timezone`, `books_from_date`, `previous_software`
* **Taxation (PAN / TAN)**: `pan`, `pan_holder_name`, `pan_type`, `pan_verified`, `pan_doc_url`, `tan`, `tan_holder_name`, `tan_doc_url`, `tax_jurisdiction`, `assessing_officer`, `itr_filing_status`, `tax_audit_applicable`, `tax_regime`, `tds_applicable`, `tcs_applicable`
* **GST Profile**: `gstin`, `gst_status`, `gst_reg_date`, `gst_effective_date`, `updated_at`

### 3. `vouchers` (`Vouchers`)
* `id` (Integer, Primary Key)
* `unique_id` (String, Index, Nullable)
* `voucher_type` (String: `"Sales"`, `"Purchase"`, `"Payment"`, `"Receipt"`, `"Journal"`, `"Debit Note"`, `"Credit Note"`)
* `date` (String)
* `voucher_no` (String, Unique, Index)
* `party` (String)
* `items` (`JSONB`, List of items with `item_name`, `qty`, `rate`)
* `amount` (Float, Net amount)
* `gst_amount` (Float, Total GST)
* `discount` (Float)
* `status` (String, default `"pending"`)
* `file_key` (String, S3 storage object path)
* `meta_type` (String, Optional voucher classification tag)
* `meta` (`JSONB`, Arbitrary voucher-specific structured fields e.g., GST breakdowns, TDS rates, IRN)

### 4. `pending_vouchers` (`PendingVouchers`)
* `id` (Integer, Primary Key)
* `unique_id` (String, Index, Nullable)
* `voucher_type`, `date`, `voucher_no`, `party` (String, Nullable)
* `items` (`JSONB`, default `[]`)
* `amount`, `gst_amount`, `discount` (Float, default `0.0`)
* `file_key` (String, S3 file reference)
* `status` (String, default `"pending"`, `"accepted"`, `"rejected"`)

### 5. `bankStatements` (`BankStatements`)
* `id` (Integer, Primary Key)
* `unique_id` (String, Index, Nullable)
* `bank_name`, `account_number`, `referrence_no`, `transaction_date`, `description`, `transaction_type` (String)
* `amount` (Float)
* `category` (String, default `"Miscellaneous"`)
* `reconciliation_status` (String, default `"Pending"`)
* `party_name`, `voucher_ref` (String, Unique)

### 6. `BRS` (`BRS`)
* `id` (Integer, Primary Key)
* `unique_id` (String, Index, Nullable)
* `transaction_id` (String)
* `voucher_no`, `description` (String)
* `amount`, `gst_amount`, `statement_amount` (Float)

### 7. `godown` (`godown`)
* `id` (Integer, Primary Key)
* `unique_id` (String, Index, Nullable)
* `godown_name` (String)
* `location` (String)
* `items` (`JSONB`, List of items and quantities stored in this godown)

### 8. `units` (`units`)
* `id` (Integer, Primary Key)
* `unique_id` (String, Index, Nullable)
* `symbol` (String, Unique e.g. `"kg"`, `"pcs"`)
* `name` (String e.g. `"Kilogram"`)
* `conversion` (`JSONB`, Unit conversions mapping)
* `decimals` (Integer)
* `type` (String)
* `used` (Integer, Usage counter)

### 9. `stock` (`stock`)
* `id` (Integer, Primary Key)
* `unique_id` (String, Index, Nullable)
* `item` (String)
* `quantity` (Float)
* `unit` (String)
* `rate` (Float)
* `godowns` (`JSONB`, Quantities mapped per godown)
* `gst_rate` (Float)
* `hsn_code` (Integer)

### 10. `notification_logs` (`notificationLogs`)
* `id` (Integer, Primary Key)
* `unique_id` (String, Index, Nullable)
* `detail` (String)
* `created_at` (DateTime, default `now()`)

### 11. `whatsapp_accounts` (`WhatsAppAccount`)
* `id` (Integer, Primary Key)
* `unique_id` (String, Index, Nullable)
* `wa_id` (String, Unique, Index e.g. `"919876543210"`)
* `user_id` (Integer, Nullable FK to `Users`)
* `mobile` (String, Nullable)
* `status` (String, default `"pending_link"` / `"active"`)
* `verified_at` (DateTime)
* `created_at` (DateTime)

### 12. `histories` (`History`)
* `id` (Integer, Primary Key, autoincrement)
* `unique_id` (String, Index, Nullable)
* `username` (String)
* `input_file` (String, Unique)
* `output_file` (String, Unique)
* `timestamp` (DateTime, default `utcnow()`)

### 13. `roles` (`Roles`)
* `id` (Integer, Primary Key)
* `organization_id` (Integer, Nullable FK, Index - Null for system presets)
* `name` (String, Index e.g. `"Business Owner"`, `"Accountant"`, `"Billing Person / Cashier"`)
* `description` (String, Nullable)
* `is_system` (Boolean, default False)
* `created_by` (Integer, Nullable)
* `created_at` (DateTime)

### 14. `permissions` (`Permissions`)
* `id` (Integer, Primary Key)
* `permission_key` (String, Unique, Index e.g. `"invoices.create"`, `"team.invite"`)
* `module` (String, Index e.g. `"Sales Invoices"`, `"Team Management"`)
* `action` (String e.g. `"create"`, `"view"`, `"edit"`, `"delete"`)
* `description` (String, Nullable)

### 15. `role_permissions` (`RolePermissions`)
* `id` (Integer, Primary Key)
* `role_id` (Integer, Index FK to `roles`)
* `permission_id` (Integer, Index FK to `permissions`)

### 16. `organization_members` (`OrganizationMembers`)
* `id` (Integer, Primary Key)
* `organization_id` (Integer, Index FK to `business_profiles`)
* `user_id` (Integer, Index FK to `test`/`Users`)
* `role_id` (Integer, Index FK to `roles`)
* `status` (String, default `"active"`, Index - `"active"`, `"suspended"`, `"revoked"`)
* `invited_by` (Integer, Nullable)
* `joined_at` (DateTime)

### 17. `invitations` (`Invitations`)
* `id` (Integer, Primary Key)
* `organization_id` (Integer, Index FK to `business_profiles`)
* `invitee_name` (String, Nullable)
* `normalized_email` (String, Index)
* `role_id` (Integer, Index FK to `roles`)
* `token_hash` (String, Unique, Index - SHA-256 hash of single-use URL token)
* `expires_at` (DateTime, 72-hour lifetime)
* `accepted_at` (DateTime, Nullable)
* `revoked_at` (DateTime, Nullable)
* `invited_by` (Integer)
* `created_at` (DateTime)

### 18. `audit_logs` (`AuditLogs`)
* `id` (Integer, Primary Key)
* `organization_id` (Integer, Index FK to `business_profiles`)
* `actor_user_id` (Integer, Nullable Index FK)
* `action` (String, Index e.g. `"team.invite_sent"`, `"team.member_suspended"`)
* `target_type` (String, Nullable)
* `target_id` (String, Nullable)
* `timestamp` (DateTime)
* `outcome` (String, default `"success"`)
* `request_id` (String, Nullable)
* `metadata_json` (`JSONB`, Nullable)

---

## 4. Key Developments & Core Features

### 1. Intelligent AI Invoice & Document Extraction Pipeline
* **Multi-Engine Extraction**: Combines PDF direct text extraction (`PyMuPDF`), Tesseract OCR fallback for scanned images, and Google Gemini 1.5 (`langchain_google_genai` / `langgraph`).
* **Structured Parsing**: Transforms raw PDF/image content into standardized JSON schemas containing line items, HSN/SAC codes, CGST/SGST/IGST breakdown, reverse charges, party names, and payment metadata.
* **Pending Vouchers Queue**: Extracted documents enter a staging table (`pending_vouchers`) allowing human verification, edits, batch accepting, or rejection before mutating financial ledgers.

### 2. Dual Architecture (Monolith + Microservices v2)
* **Monolithic Core**: Handles interactive web requests, PDF report rendering, WhatsApp webhooks, and direct DB operations.
* **v2 Microservices**: Scalable asynchronous architecture using Kafka topics (`doc-submit`, `extract-web`, `extract-whatsapp`), S3 pre-signed upload URLs, background Python workers for AI OCR, and Go SSE endpoints for instant frontend updates.

### 3. Automated Inventory & Godown (Warehouse) Synchronization
* **Stock Tracking**: Tracks item quantities, base rates, GST rates, HSN codes, and unit types across multiple warehouses (`godown`).
* **Voucher Stock Sync**: Endpoint `/sync-invoice-stock` automatically deducts or credits item balances across linked Godowns when vouchers are finalized or reverted.

### 4. Bank Statement Reconciliation (BRS)
* Imports electronic bank statement lines and links them against voucher numbers.
* Automatically updates reconciliation status (`Pending` -> `Reconciled`) and maintains audit logs in the `BRS` table.

### 5. Multi-Voucher PDF & Report Generation System (ReportLab Platypus Engine)
* **ReportLab Platypus Integration**: Replaced legacy canvas drawing with ReportLab's flowable document framework (`BaseDocTemplate`, `Frame`, `PageTemplate`, `Table`, `ParagraphStyle`, `PlatypusImage`), producing publication-grade, responsive A4 documents with precise line breaks and cell auto-wrapping.
* **Customizable Stationery Template Architecture**: Uses standardized A4 stationery margins (`Minimalist_Vintage_Line_A4_Stationery_Paper_Document.pdf`) containing dedicated customizable regions:
  * **Header Region**: Dimensions $13.97 \times 4.53\text{ cm}$. Renders either user-uploaded custom branding graphics or a corporate fallback consisting of bold capitalized company name and legal entity identifiers.
  * **Footer Region**: Dimensions $21.0 \times 2.58\text{ cm}$. Renders user-uploaded footer artwork or default centered customer appreciation message ("Thank you for your business!").
* **Business Reports**: Automates PDF and text digest generation for **Inventory Valuation**, **Bank Reconciliation**, and **Executive Financial Summaries** over configurable time periods (Daily, Monthly, Quarterly, Yearly).

### 6. Conversational WhatsApp Integration Bot
* **Meta Cloud API Webhook**: Direct Webhook listener with verification challenge and event dispatcher.
* **Stateful Flow Engine (`backend/utils/whatsapp.py`)**: Interactive WhatsApp bot supporting menu navigation, document upload ingestion, link code verification, session resets, and live invoice query status.
* **Multi-Pipeline Bill Item Collection (`backend/utils/whatsapp_billing.py`, `BILL_ITEM_COLLECTION` state)**:
  * Triggered when the user selects **Generate Bill**. Prompts for a text list, voice note (`audio`), picture of a printed/handwritten list (`image`), or `continue` for a blank form.
  * Routes inputs into 3 dedicated Gemini structured-extraction pipelines outputting `ExtractedBillItemList` (`{item_name, quantity}`):
    1. **Voice Note Pipeline (`extract_items_from_voice`)**: Transcribes WhatsApp audio (`audio/ogg`, etc.) and extracts item names and numeric quantities.
    2. **Image VLM OCR Pipeline (`extract_items_from_image`)**: Extracts item names and quantities from printed or handwritten list photos.
    3. **Textual List Pipeline (`extract_items_from_text`)**: Extracts items and quantities from natural-language or delimited text with a deterministic regex fallback (`_fallback_parse_text_list`).
  * **Inventory Cross-Check & Iterative Appending (`cross_check_and_append_items`)**: Matches extracted items against `stock` (exact, substring, and `difflib` fuzzy matching), tracks cumulative quantities already in `session["bill_items"]`, and replies with **Available & Added**, **Not Available / Deficient Quantity**, and the full **Current Bill List**.
  * Supports iterative appending across multiple messages, `cancel` (clears `bill_items` and restarts collection), and `continue` (persists draft in Redis/in-memory store via `save_bill_draft` and sends a custom Mobile Billing link).
* **Twilio Webhook Support**: Alternative ingestion channel via Twilio WhatsApp media webhooks in `v2/uploadService`.

### 7. Mobile Billing via WhatsApp Interactive Links
* **Touch-Optimized Web App (`frontend/Mobile Billing/`)**: Standalone, responsive mobile invoicing client designed for smartphones and field sales.
* **Direct & Pre-Filled WhatsApp Launch**: In WhatsApp chat, completing bill item collection (or replying `continue`) triggers a WhatsApp CTA link button (`_send_generate_bill_link`) pointing to `/frontend/Mobile Billing/index.html?uid=<user_unique_id>` or `?uid=<user_unique_id>&draft=<draft_id>`. When `draft` is present, `billing.js` fetches `GET /whatsapp/bill-draft/{draft_id}` and pre-populates matched stock items, rates, and godowns; items without a specified quantity (`qty: null`) retain an empty quantity input and are validated before bill generation.
* **Live Catalog & Stock Awareness**: Dynamically fetches the user's registered stock items, available quantities per godown, tax rates, and auto-completes unit prices.
* **Real-time Calculations & PDF Export**: Instant client-side computation of subtotal, CGST, SGST, IGST, discounts, and one-click PDF generation via `/generate-invoice` with automatic warehouse stock sync (`/sync-invoice-stock`).

### 8. Multi-Tenant User Isolation (`unique_id`)
* **Unified Tenant Architecture**: Complete table-level data isolation via `unique_id` across Users, Business Profiles, Vouchers, Pending Vouchers, Bank Statements, BRS, Godowns, Units, Stock, and WhatsApp Accounts.
* **Flexible Context Extraction (`get_current_unique_id`)**: Resolves tenant scope sequentially from query parameters (`?unique_id=`), HTTP cookies (`unique_id`), custom request headers (`X-Unique-ID`), JWT payload (`session_token`), or DB primary fallback.

### 9. Comprehensive Business Profile & Onboarding Engine
* **Multi-Step Onboarding**: Enforces complete business verification (`onboarding_complete` flag) covering Entity details, Dates, PAN/TAN, and GST registration before console access is unlocked.
* **Dynamic Profile Updates**: Specialized endpoints (`/profile/personal`, `/profile/business`, `/profile/change-password`, `/profile/communication-prefs`) enabling hot updates to business details that immediately reflect across invoice PDFs and reports.

### 10. Input Tax Credit (ITC) Tracker & Verification Hub
* **Automated ITC Aggregation**: Real-time aggregation of input GST credits claimed on accepted Purchase vouchers vs. output tax liability.
* **Pending Vouchers Verification Ledger**: Human-in-the-loop review station with item-level table editing, batch acceptance, and rejection audit tracking.

### 11. Team Access Control & Role-Based Permissions (RBAC)
* **Owner-Managed Membership Lifecycle**: Business owners can invite employees, accountants, and external tax professionals (CAs), assign preset roles or custom permission matrices, and suspend or revoke access at any time.
* **Pre-Seeded Role Catalogue**: 6 distinct system presets (`Business Owner`, `CA / Tax Professional`, `Accountant`, `Billing Person / Cashier`, `Inventory Manager`, `Read-only Auditor`) mapped to modular action keys (`module.action`).
* **Cryptographic Single-Use Invitations**: High-entropy tokens hashed with SHA-256 in PostgreSQL, bound to recipient emails and organizations, expiring after 72 hours, with one-click acceptance and automatic account binding.
* **Last-Owner Protection Invariant**: Strict database and API-level safeguard preventing demotion, suspension, or removal of the last active Business Owner without prior explicit ownership transfer.
* **Append-Only Security Audit Logging**: Tracks invitation lifecycle, permission/role edits, member suspensions, and high-risk operations.

### 12. Customizable Invoice Templates & Gallery System
* **Template Registry & Persistence**: Managed through `backend/utils/template_manager.py` backed by Amazon S3 storage (`templates/{uid}/{template_id}/template_config.json`).
* **Header & Footer Image Ingestion**: Users can upload bespoke header and footer image banners (`/invoice-templates/upload`). The backend validates dimensions, normalizes image formats via Pillow, stores raw assets in S3, and compiles a sample preview PDF.
* **Automated High-Resolution Thumbnail Pipeline**: Upon template upload or listing, PyMuPDF renders the first page of the generated preview PDF into a $400 \times 565\text{ px}$ JPEG thumbnail and uploads it to S3, returning presigned viewing URLs for instant rendering in frontend gallery cards.
* **Switchable Invoice Layouts**: Billing frontend provides an interactive template gallery allowing users to toggle between default templates and custom branded stationery with instant PDF modal previews.

### 13. UI/UX Modernization — Unified Skeleton Loading & Themed Dialogs
* **Unified Skeleton Loading Architecture (`shared/skeleton.js`, `shared/skeleton.css`)**:
  * Replaced all legacy spinning loaders and indeterminate wheels with structured, content-aware skeleton loaders (`tableHtml`, `kpiCardHtml`, `galleryCardHtml`, `previewBoxHtml`).
  * Provides zero-layout-shift visual placeholders across all 10 console modules during asynchronous data fetching.
* **Non-Blocking In-Browser Modal Dialogs (`shared/prompts.js`)**:
  * Replaced native browser `alert()`, `confirm()`, and `prompt()` with accessible, keyboard-navigable (`Escape`/`Enter`) glassmorphic dialog modals (`VyomPrompt.confirm`, `VyomPrompt.alert`, `VyomPrompt.prompt`).
  * Features adaptive semantic styling (`danger`, `warning`, `info`, `success`), icon indicators (Tabler Icons), and dark/light mode contrast adaptation.

### 14. Zero-Stub Real Data Policy & Informative Empty States
* **Strict Real Data Guarantee**: Completely purged all hardcoded mock, placeholder, and stub data (fictional company names, fake amounts, mock inventory items, and simulated ledger rows) from every client-side page.
* **Contextual Empty State Engine (`.vyom-empty-state`)**: When database tables or query filters yield zero records, sections render informative empty state cards explaining the valid business/operational reason (e.g., awaiting supplier statement CSV for vendor reconciliation, missing GSTR-2B JSON import, or pending purchase voucher posting).
* **Smooth CSS Transitions**: Implemented `@keyframes vyomFadeSlideUp` for fluid tab switching, expandable godown details rows, rotating chevron indicators, and smooth dropdown animations.

### 15. P0/P1 Performance Optimizations & Resource Caching
* **Thread-Safe S3 Client Singleton**: Initialized once per process with thread locking, eliminating repetitive boto3 client allocations during high-frequency thumbnail and PDF requests.
* **In-Memory Streaming Buffers**: Replaced temporary file disk read/write cycles in PDF generation with in-memory `io.BytesIO` streams, reducing filesystem I/O latency.
* **Query & Index Tuning**: Indexed lookup columns (`unique_id`, `voucher_no`, `session_token`, `organization_id`) and optimized batch SQL queries to prevent N+1 overhead during multi-item invoice and inventory calculations.
* **Client-Side Profile Caching (`user-cache.js`)**: Centralized local caching for user credentials, business details, and auth headers, preventing redundant roundtrips on every navigation.

---

## 5. Backend API Endpoints (Complete Reference)

Below is the definitive reference for every single backend API endpoint in `backend/main.py` and `v2/`.

---

### A. Core System & System Health

#### `GET /`
* **Description**: Micro health check endpoint to confirm service availability.
* **Auth**: None
* **Request Parameters / Body**: None
* **Response**: `{"status": "Running"}`
* **Use Case**: Used by load balancers, container probes, and monitoring tools to check service liveness.

---

### B. Authentication & User Management

#### `POST /create`
* **Description**: Registers a new user, hashes the password using Argon2, creates a user record in `test` table, generates a 6-digit OTP stored in Redis, and sends an activation email.
* **Auth**: None
* **Request Body** (`CreateSchema`):
  ```json
  {
    "email": "user@example.com",
    "full_name": "John Doe",
    "mobile": "+919876543210",
    "password": "SecurePassword123"
  }
  ```
* **Response**: `{"message": "otp sent successfully"}`
* **Database / Cache Ops**:
  * Inserts record into `test` table with `isactive=False`.
  * Sets Redis key `verify_otp:<email>` with 600s TTL containing SHA-256 hashed OTP.
* **Use Case**: User account signup initialization.

#### `POST /verify`
* **Description**: Verifies the OTP sent during user registration. If valid, activates the account.
* **Auth**: None
* **Request Body** (`EmailSchema`):
  ```json
  {
    "email": "user@example.com",
    "otp": "123456"
  }
  ```
* **Response**: `{"message": "proceed to login"}`
* **Database / Cache Ops**:
  * Reads `verify_otp:<email>` from Redis.
  * Updates `test` table setting `isactive=True`.
* **Use Case**: OTP confirmation step required before login.

#### `POST /login`
* **Description**: Authenticates active user credentials against stored Argon2 hashes. Returns an HTTP-Only secure session token cookie.
* **Auth**: None
* **Request Body** (`LoginSchema`):
  ```json
  {
    "email": "user@example.com",
    "password": "SecurePassword123"
  }
  ```
* **Response**: Sets `session_token` cookie (JWT valid for 7 days) and returns:
  ```json
  {
    "message": "logged in successfully",
    "user": { "email": "user@example.com", "full_name": "John Doe" }
  }
  ```
* **Database Ops**: Queries `test` table for active user record and verifies password hash using `argon2.PasswordHasher`.
* **Use Case**: User authentication and session creation.

---

### C. Onboarding & Business Profiles

#### `GET /onboarding/status`
* **Description**: Fetches the onboarding completion state and business profile details for the authenticated user.
* **Auth**: Session Cookie
* **Response**:
  ```json
  {
    "onboarding_complete": false,
    "user_id": 1,
    "profile": { ... }
  }
  ```
* **Database Ops**: Reads `test` table and joins with `business_profiles`.
* **Use Case**: Dashboard gatekeeping to check if user needs to complete setup.

#### `POST /onboarding/complete`
* **Description**: Saves or updates the business entity profile, PAN/TAN info, GSTIN, financial year settings, and updates user's onboarding status.
* **Auth**: Session Cookie
* **Request Body** (`BusinessProfileSchema`): Complete business metadata including `entity_type`, `legal_name`, `gstin`, `pan`, `trade_name`, `annual_turnover`, etc.
* **Response**: `{"message": "Onboarding completed successfully"}`
* **Database Ops**: Upserts `business_profiles` table and updates `test.onboarding_complete = True`.
* **Use Case**: Business profile wizard submission.

#### `GET /profile/details`
* **Description**: Retrieves full profile attributes for both the individual user and their registered business.
* **Auth**: Session Cookie
* **Response**: Combined JSON object containing `user` details and `business_profile`.
* **Database Ops**: Queries `test` and `business_profiles` by `user_id`.
* **Use Case**: User Settings & Profile View page.

---

### D. File Ingestion, Extraction & S3 Operations

#### `POST /upload`
* **Description**: Uploads a local document file directly to the backend storage directory (`backend/Invoices/`).
* **Auth**: None / Session
* **Request Payload**: Multipart Form Data (`file: UploadFile`)
* **Response**:
  ```json
  {
    "filename": "invoice_101.pdf",
    "saved_path": "backend/Invoices/invoice_101.pdf"
  }
  ```
* **Use Case**: Local document upload for immediate server processing.

#### `POST /extract`
* **Description**: Extracts structured voucher information from uploaded files using Gemini LLM AI and PyMuPDF text parsing.
* **Auth**: None / Session
* **Request Body** (`ExtractSchema`):
  ```json
  {
    "file_type": ["pdf"],
    "file_keys": ["invoice_101.pdf"]
  }
  ```
* **Response**:
  ```json
  {
    "message": "extraction successful",
    "extracted_data": [ ... ]
  }
  ```
* **Use Case**: Triggering AI extraction on selected invoices.

#### `POST /clear-extractions`
* **Description**: Clears temporary extraction caches or intermediate state.
* **Auth**: None
* **Response**: `{"message": "extractions cleared"}`
* **Use Case**: Session reset during document review.

#### `POST /extract-OCR`
* **Description**: Runs Tesseract OCR on scanned documents/images where native text extraction fails.
* **Auth**: None
* **Request Body**: `ExtractSchema`
* **Response**: JSON containing OCR text extraction result.
* **Use Case**: Fallback OCR engine for legacy scanned documents.

#### `POST /upload-to-AWS`
* **Description**: Uploads a local file to AWS S3 bucket and returns the generated S3 Key.
* **Auth**: None
* **Request Payload**: Multipart Form Data (`file: UploadFile`)
* **Response**:
  ```json
  {
    "message": "successfully uploaded to AWS S3",
    "file_key": "invoices/2026/09/uuid_invoice.pdf"
  }
  ```
* **Use Case**: Syncing local files to long-term S3 storage.

#### `GET /get-presigned-url`
* **Description**: Generates an AWS S3 Pre-signed URL for direct browser uploads to S3.
* **Auth**: None
* **Query Parameters**: `file_name` (string), `content_type` (string, default `"application/pdf"`)
* **Response**: `{"presigned_url": "https://s3.amazonaws.com/...", "file_key": "..."}`
* **Use Case**: Secure client-side uploads directly to S3 without overloading app server.

#### `GET /get-file`
* **Description**: Downloads or streams a stored file from AWS S3 using its `file_key`.
* **Auth**: None
* **Query Parameters**: `file_key` (string)
* **Response**: Binary stream of the file content (`application/pdf`, `image/jpeg`, etc.)
* **Use Case**: Viewing stored invoice PDFs or generated reports in the browser.

---

### E. Voucher Management

#### `POST /add-voucher`
* **Description**: Creates a new financial voucher directly in the database.
* **Auth**: None
* **Request Body** (`VoucherSchema`): `voucher_type`, `date`, `voucher_no`, `party`, `items`, `amount`, `gst_amount`, `discount`, `status`, `meta_type`, `meta`.
* **Response**: `{"message": "Voucher added successfully", "voucher_id": 12}`
* **Database Ops**: Inserts row into `vouchers` table.
* **Use Case**: Manual voucher creation from UI forms.

#### `GET /vouchers`
* **Description**: Lists all recorded vouchers, optionally filtered by type or party.
* **Auth**: None
* **Query Parameters**: `voucher_type` (optional), `party` (optional)
* **Response**: List of voucher objects.
* **Database Ops**: Queries `vouchers` table.
* **Use Case**: Primary Voucher Register & Ledger View.

#### `GET /vouchers/{voucher_id}`
* **Description**: Retrieves detailed information for a single voucher by its primary ID.
* **Auth**: None
* **Path Parameter**: `voucher_id` (int)
* **Response**: Single voucher record JSON.
* **Database Ops**: `db.query(Vouchers).filter(Vouchers.id == voucher_id).first()`
* **Use Case**: Detailed voucher view modal.

#### `PUT /vouchers/{voucher_id}`
* **Description**: Updates an existing voucher's details.
* **Auth**: None
* **Path Parameter**: `voucher_id` (int)
* **Request Body**: `VoucherSchema`
* **Response**: `{"message": "Voucher updated successfully"}`
* **Database Ops**: Updates `vouchers` table record.
* **Use Case**: Editing voucher information.

#### `DELETE /vouchers/{voucher_id}`
* **Description**: Permanently deletes a voucher from the database.
* **Auth**: None
* **Path Parameter**: `voucher_id` (int)
* **Response**: `{"message": "Voucher deleted successfully"}`
* **Database Ops**: Removes record from `vouchers` table.
* **Use Case**: Voucher removal.

---

### F. Pending Vouchers Review Pipeline

#### `POST /pending-vouchers`
* **Description**: Adds an AI-extracted invoice into the staging queue for review.
* **Auth**: None
* **Request Body** (`PendingVoucherInputSchema`)
* **Response**: `{"message": "Added to pending vouchers", "id": 5}`
* **Database Ops**: Inserts into `pending_vouchers` with status `"pending"`.
* **Use Case**: Staging extracted documents before final ledger posting.

#### `GET /pending-vouchers`
* **Description**: Lists all documents currently in the pending review pipeline.
* **Auth**: None
* **Response**: Array of pending voucher objects.
* **Use Case**: Review Inbox for accounting team.

#### `GET /pending-vouchers/stats`
* **Description**: Provides aggregate statistics for the review queue.
* **Auth**: None
* **Response**: `{"total": 20, "pending": 15, "accepted": 4, "rejected": 1}`
* **Use Case**: Dashboard summary widgets.

#### `POST /pending-vouchers/{item_id}/accept`
* **Description**: Approves a pending voucher, transfers it to the official `vouchers` table, and sets status to `"accepted"`.
* **Auth**: None
* **Path Parameter**: `item_id` (int)
* **Response**: `{"message": "Pending voucher accepted and created as official voucher", "voucher_id": 42}`
* **Database Ops**: Atomic transaction that reads `pending_vouchers`, creates a `Vouchers` entry, and updates `pending_vouchers.status = "accepted"`.
* **Use Case**: Staging review approval.

#### `POST /pending-vouchers/{item_id}/reject`
* **Description**: Rejects a pending voucher and marks it as `"rejected"`.
* **Auth**: None
* **Path Parameter**: `item_id` (int)
* **Response**: `{"message": "Pending voucher rejected"}`
* **Database Ops**: Updates `pending_vouchers.status = "rejected"`.
* **Use Case**: Rejecting invalid/duplicate documents.

---

### G. Bank Statements & Reconciliation (BRS)

#### `POST /bank-statements`
* **Description**: Uploads/Records a bank statement transaction line.
* **Auth**: None
* **Request Body** (`BankStatementInputSchema`)
* **Response**: `{"message": "Bank statement added", "id": 8}`
* **Database Ops**: Inserts record into `bankStatements`.
* **Use Case**: Importing electronic bank transactions.

#### `GET /bank-statements`
* **Description**: Retrieves all bank statements.
* **Response**: Array of bank statement objects.
* **Use Case**: Viewing bank statement history.

#### `GET /bank-statements/{bs_id}`
* **Description**: Fetches single bank statement record by ID.
* **Use Case**: Statement detail inspector.

#### `PUT /bank-statements/{bs_id}`
* **Description**: Updates bank statement details or reconciliation status.
* **Use Case**: Categorizing bank transactions.

#### `DELETE /bank-statements/{bs_id}`
* **Description**: Deletes a bank statement line.
* **Use Case**: Removing duplicate bank statement entries.

#### `POST /BRS`
* **Description**: Creates a Bank Reconciliation Statement entry matching a bank statement transaction against a voucher number.
* **Auth**: None
* **Request Body** (`BRSInputSchema`): `transaction_id`, `voucher_no`, `description`, `amount`, `gst_amount`
* **Response**: `{"message": "BRS record created successfully"}`
* **Database Ops**: Inserts into `BRS` table and marks target bank statement `reconciliation_status = "Reconciled"`.
* **Use Case**: Bank reconciliation matching.

#### `GET /BRS`
* **Description**: Returns all BRS reconciliation records.
* **Use Case**: Viewing bank reconciliation reports.

#### `DELETE /BRS/{brs_id}`
* **Description**: Removes a BRS record and resets bank statement status to `"Pending"`.
* **Use Case**: Unlinking incorrect reconciliation matches.

---

### H. Inventory, Godowns & Stock Management

#### `POST /godown`
* **Description**: Registers a new godown (warehouse) location.
* **Auth**: None
* **Request Body** (`GodownSchema`): `godown_name`, `location`, `items`
* **Response**: `{"message": "Godown added successfully"}`
* **Database Ops**: Inserts into `godown` table.
* **Use Case**: Multi-warehouse setup.

#### `GET /godown`
* **Description**: Lists all registered godowns and their contents.
* **Response**: List of godown objects.
* **Use Case**: Inventory location overview.

#### `GET /godown/{godown_name}`
* **Description**: Retrieves specific godown details by name.
* **Use Case**: Warehouse inventory check.

#### `PUT /godown/{godown_name}`
* **Description**: Updates godown location or inventory item list.
* **Use Case**: Transferring items between godowns.

#### `DELETE /godown/{godown_name}`
* **Description**: Removes a godown location.
* **Use Case**: Warehouse decommissioning.

#### `POST /units` / `GET /units` / `GET /units/{unit_symbol}` / `DELETE /units/{unit_symbol}`
* **Description**: CRUD endpoints for measurement units (e.g., `kg`, `pcs`, `ltr`, `box`) including conversion rules and decimal precision settings.
* **Database Ops**: Manages `units` table records.
* **Use Case**: Unit conversion and master definitions.

#### `POST /stock` / `GET /stock` / `PUT /stock/{item_name}` / `DELETE /stock/{item_name}`
* **Description**: Master stock inventory management endpoints. Manages stock item rates, HSN codes, GST rates, unit types, and quantity allocation per godown.
* **Database Ops**: Manages `stock` table records.
* **Use Case**: Master item inventory control.

#### `POST /sync-invoice-stock`
* **Description**: Synchronizes stock levels automatically when an invoice is processed or reverted. Deducts/credits quantities from both master `stock` table and target `godown` items list.
* **Auth**: None
* **Request Body** (`InvoiceSyncSchema`):
  ```json
  {
    "items": [
      { "item_name": "Steel Rods", "qty": 50, "godown": "Main Warehouse" }
    ],
    "revert": false
  }
  ```
* **Response**: `{"message": "Inventory synced successfully", "warnings": []}`
* **Database Ops**: Transactional updates across `stock` and `godown` tables.
* **Use Case**: Automatic inventory sync on sales/purchase invoice completion.

---

### I. PDF Generation, Custom Templates & Automated Reports

#### `POST /generate-invoice`
* **Description**: Generates a professional, formatted A4 invoice document using the ReportLab Platypus flowable framework based on voucher data, line items, and template configuration. Supports Sales Invoices, Purchase Orders, Receipts, Payments, and Journal Vouchers. Automatically maps user-uploaded header/footer assets or applies corporate fallbacks.
* **Auth**: None / Session / `unique_id`
* **Request Body** (`InvoiceGenerationSchema`):
  ```json
  {
    "voucher_type": "Sales",
    "invoice_no": "INV-2026-001",
    "issued_to": {
      "name": "Acme Global Solutions Ltd",
      "address": ["42 Business Park Avenue", "Tech City, TC 56001"],
      "phone": "+91 98765 43210",
      "email": "billing@acme.example.com"
    },
    "issued_date": "2026-11-12",
    "due_date": "2026-11-20",
    "items": [
      { "item_name": "Industrial Screwdriver", "qty": 10, "rate": 450, "hsn": "820540", "gst": 18 }
    ],
    "payment_details": {
      "bank": "HDFC Bank Ltd",
      "account_no": "5020 0012 3456 78",
      "ifsc": "HDFC0001234"
    },
    "template_id": "default", // Optional custom template ID or "default"
    "meta": {}
  }
  ```
* **Response**: `{"message": "Invoice PDF generated", "file_key": "generated_invoice_101.pdf", "download_url": "/get-file?file_key=generated_invoice_101.pdf"}`
* **Use Case**: Printing, previewing, or downloading customer invoices and vouchers.

#### `GET /invoice-templates`
* **Description**: Lists all invoice templates available to the authenticated user, including the system Default/Classic template and custom user-uploaded templates. Generates S3 presigned URLs for template thumbnail previews.
* **Auth**: Session Cookie / `unique_id` dependency
* **Response**:
  ```json
  {
    "templates": [
      {
        "template_id": "default",
        "template_key": "templates/default/template_config.json",
        "name": "Classic Template",
        "preview_url": "https://s3.amazonaws.com/.../default.jpg?...",
        "is_default": true
      },
      {
        "template_id": "custom_abc123",
        "template_key": "templates/user_id/custom_abc123/template_config.json",
        "name": "Company Modern Blue",
        "preview_url": "https://s3.amazonaws.com/.../custom_abc123.jpg?...",
        "is_default": false
      }
    ]
  }
  ```
* **Use Case**: Populates the template switcher gallery in the Billing & Invoicing module.

#### `POST /invoice-templates/upload`
* **Description**: Uploads a new custom invoice stationery design. Accepts user-provided Header ($13.97 \times 4.53\text{ cm}$) and/or Footer ($21.0 \times 2.58\text{ cm}$) graphic banners, normalizes them via Pillow, stores the config in S3, compiles a sample preview PDF, generates a JPEG thumbnail via PyMuPDF, and returns the newly registered template object.
* **Auth**: Session Cookie / `unique_id` dependency
* **Request Payload**: Multipart Form Data (`name: str`, `header_file: UploadFile`, `footer_file: UploadFile`)
* **Response**:
  ```json
  {
    "status": "success",
    "template": {
      "template_id": "custom_6f8b...",
      "template_key": "templates/usr_123/custom_6f8b.../template_config.json",
      "name": "Vintage Corporate Line",
      "preview_url": "https://s3.amazonaws.com/...",
      "is_default": false
    }
  }
  ```
* **Use Case**: Custom invoice branding setup in the Billing console.

#### `DELETE /invoice-templates/{template_id}`
* **Description**: Permanently removes a custom invoice template and its associated S3 assets (header/footer banners, JSON config, thumbnail). Protects the system `default` template from deletion.
* **Auth**: Session Cookie / `unique_id` dependency
* **Path Parameters**: `template_id` (string)
* **Response**: `{"status": "success", "message": "Template deleted successfully"}`
* **Use Case**: Removing obsolete or expired billing stationery.

#### `POST /reports/generate`
* **Description**: Generates comprehensive PDF reports and text summaries for business operations.
* **Auth**: None
* **Request Body** (`ReportGenerateSchema`):
  ```json
  {
    "user_id": 1,
    "report_type": "Inventory", // "Inventory" | "Reconciliation" | "Summary"
    "period": "Monthly"          // "Daily" | "Monthly" | "Quarterly" | "Yearly"
  }
  ```
* **Response**:
  ```json
  {
    "report_type": "Inventory",
    "period": "Monthly",
    "text_digest": "Inventory Summary Digest...",
    "file_name": "inventory_report_monthly.pdf",
    "download_url": "/get-file?file_key=inventory_report_monthly.pdf"
  }
  ```
* **Database Ops**: Queries `stock`, `BRS`, `vouchers`, and compiles calculations into PDF via ReportLab.
* **Use Case**: Period-end financial reporting and auditing.

---

### J. WhatsApp Cloud API & Webhook Integration

#### `GET /whatsapp/status`
* **Description**: Micro health-check for the WhatsApp gateway/subsystem.
* **Auth**: None
* **Response**: `{"status": "ok", "detail": "success"}`

#### `POST /whatsapp/read`
* **Description**: Acknowledgment endpoint for WhatsApp message read receipts.
* **Auth**: None
* **Response**: `{"status": "ok", "detail": "success"}`

#### `GET /webhook/whatsapp`
* **Description**: Direct WhatsApp Cloud API Webhook Verification Endpoint.
* **Query Parameters**: `hub.mode`, `hub.verify_token`, `hub.challenge`
* **Response**: Plain text challenge response if verification succeeds.
* **Use Case**: WhatsApp Cloud API webhook configuration.

#### `POST /webhook/whatsapp`
* **Description**: Receives inbound WhatsApp messages, media files (PDF/images), and interactive button responses. Triggers the stateful conversational bot engine (`process_whatsapp_event`).
* **Request Body**: Meta WhatsApp Webhook JSON Payload
* **Response**: `{"status": "success", "processed_events": 1}`
* **Use Case**: Conversational accounting bot and mobile invoice uploading via WhatsApp.

#### `POST /whatsapp/session/reset`
* **Description**: Force-resets a WhatsApp conversation state machine back to the `MAIN_MENU` for a given WhatsApp phone ID (`wa_id`).
* **Request Body**: `{"wa_id": "919876543210"}`
* **Use Case**: Internal reset for stuck conversation sessions.

#### `GET /whatsapp/bill-draft/{draft_id}`
* **Description**: Retrieves pre-verified item names, quantities (or `null` when omitted), rates, and units stored during a WhatsApp `BILL_ITEM_COLLECTION` session.
* **Path Parameter**: `draft_id` (12-character hex token)
* **Auth**: None (scoped by short-lived token in Redis with in-memory fallback)
* **Response**: `{"draft_id": "...", "unique_id": "...", "items": [{"item": "...", "qty": 2, "rate": 120.0, "unit": "kg"}]}`
* **Use Case**: Pre-filling the Mobile Billing portal from a custom WhatsApp billing link.

#### `POST /invoices/ingest`
* **Description**: Direct API endpoint to push an invoice received from WhatsApp into the processing queue.
* **Request Body** (`WhatsAppIngestInvoiceSchema`)
* **Response**: `{"message": "Invoice ingested successfully", "pending_voucher_id": 15}`
* **Use Case**: Mobile upload ingestion pipeline.

#### `GET /invoices/batch-status/{batch_id}`
* **Description**: Aggregates batch processing results for multiple documents uploaded in a single session.
* **Path Parameter**: `batch_id` (string)
* **Response**: Summary count of total, processed, pending, and rejected items.
* **Use Case**: Real-time batch upload status updates on mobile.

#### `GET /whatsapp/accounts/{wa_id}` & `POST /whatsapp/accounts/link`
* **Description**: Manages linking between WhatsApp Phone Numbers (`wa_id`) and VyomPlus user accounts (`user_id`).
* **Database Ops**: Manages `whatsapp_accounts` table.
* **Use Case**: Account activation and authentication for WhatsApp users.

---

### K. Team & Access Control (RBAC) Endpoints

#### `GET /api/v1/organizations/{org_id}/members`
* **Description**: Lists active, suspended, and revoked team members as well as active pending invitations for an organization.
* **Auth**: Bearer / session_token, requires `team.view` permission.
* **Response**:
  ```json
  {
    "organization_id": 1,
    "organization_name": "ABC Enterprises",
    "members": [{"id": 1, "name": "John Doe", "email": "john@example.com", "role_name": "Business Owner", "status": "active"}],
    "invitations": [{"id": 4, "email": "advisor@tax.com", "role_name": "CA / Tax Professional", "expires_at": "..."}]
  }
  ```

#### `POST /api/v1/organizations/{org_id}/invitations`
* **Description**: Creates a new member invitation, hashes a single-use token with SHA-256, stores expiration, and dispatches the invitation email via Resend.
* **Auth**: Requires `team.invite` permission.
* **Request Body** (`InviteMemberSchema`): `{"name": "Alice", "email": "alice@corp.com", "role_id": 3}`

#### `POST /api/v1/organizations/{org_id}/invitations/{invitation_id}/resend`
* **Description**: Rotates the invitation token and resends the email.
* **Auth**: Requires `team.invite` permission.

#### `DELETE /api/v1/organizations/{org_id}/invitations/{invitation_id}`
* **Description**: Revokes a pending invitation.
* **Auth**: Requires `team.invite` permission.

#### `PATCH /api/v1/organizations/{org_id}/members/{member_id}`
* **Description**: Updates a member's role. Enforces the last active Business Owner protection invariant.
* **Auth**: Requires `team.membership.edit` permission.

#### `POST /api/v1/organizations/{org_id}/members/{member_id}/suspend` & `/reactivate`
* **Description**: Suspends or reactivates a team member. Suspended members are blocked immediately from protected routes.
* **Auth**: Requires `team.membership.edit` permission.

#### `DELETE /api/v1/organizations/{org_id}/members/{member_id}`
* **Description**: Soft revokes a member from the organization.
* **Auth**: Requires `team.membership.revoke` permission.

#### `GET /api/v1/organizations/{org_id}/permissions/catalog`
* **Description**: Retrieves the complete list of permission keys and role definitions.
* **Auth**: Requires `team.view` permission.

#### `POST /api/v1/invitations/verify-token`
* **Description**: Public pre-flight validation of an invitation token before rendering the acceptance UI.

#### `POST /api/v1/invitations/accept`
* **Description**: Atomically consumes the invitation token, provisions or binds the user account, and activates organization membership.

#### `GET /api/v1/me/permissions`
* **Description**: Returns the effective permissions and role of the authenticated user in their active organization for dynamic UI visibility gating.

---

### L. Microservices `v2/` Endpoints

#### Auth Microservice (`v2/authService/main.py`)
* `GET /dbcheck` - Verifies DB connectivity (`SELECT 1`).
* `GET /redischeck` - Ping check for Redis server.
* `POST /createusers` - Creates user record, generates Redis OTP, sends verification email.
* `POST /verify` - Validates OTP from Redis and activates user account.
* `POST /login` - Password verification with Argon2, issues HTTP-Only JWT session token cookie.
* `GET /profile` - Decodes JWT cookie and returns user profile data.
* `GET /logout` - Revokes JWT cookie.

#### Upload Microservice (`v2/uploadService/main.py`)
* `POST /upload` - Generates AWS S3 pre-signed upload URL and pushes `doc-submit` event to Kafka.
* `POST /twilio/webhook` - Webhook for Twilio WhatsApp media ingestion. Downloads media, uploads to S3, and notifies Kafka worker.

#### Result Microservice (`v2/resultService/main.go`)
* `GET /events` - Server-Sent Events (SSE) endpoint streaming real-time Kafka extraction progress (`extract-web` topic) directly to the web client.

---

## 6. Frontend Architecture & Flow

```
+-----------------------------------------------------------------------------------+
|                            FRONTEND APP FLOW                                     |
|                                                                                   |
|  [ Login / Auth Page ] ---> [ Onboarding Wizard ] ---> [ Main Dashboard / Console ]
|         |                           |                             |               |
|         v                           v                             v               |
|   /login & /verify         /onboarding/complete           /vouchers, /stock       |
|                                                                   |               |
|                                                                   v               |
|                                                     [ Document Upload Hub ]       |
|                                                     (Web / Next.js / WhatsApp)    |
|                                                                   |               |
|                                                                   v               |
|                                                     [ AI Extraction Review ]      |
|                                                     (/pending-vouchers)           |
|                                                                   |               |
|                                                     +-------------+-------------+ |
|                                                     |                           | |
|                                                     v                           v |
|                                               [ ACCEPT ]                    [ REJECT ]
|                                                     |                             |
|                                                     v                             v
|                                           Promoted to Vouchers             Marked Rejected
|                                          & Synced to Inventory                            
+-----------------------------------------------------------------------------------+
```

1. **Auth & Onboarding Flow**:
   - `frontend/loginNAuth/`: Handles signup, email OTP validation, login cookie initialization.
   - `frontend/onboarding/`: Guides new businesses through filing GST, PAN, entity type, and accounting settings.
   - `frontend/console/shared/onboarding-guard.js`: Global client-side route guard enforcing onboarding completion before granting access to accounting consoles.

2. **Dashboard & Console Subsystems (`frontend/console/`)**:
   - `overview/`: Live sales metrics, real-time GST computation, live transaction feed, dynamic signatory selection, inventory distribution summary.
   - `vouchers/`: Full financial voucher ledger with filtering by type, party, and date; inline ReportLab Platypus PDF downloads.
   - `billingNInvoicing/`: Desktop billing generator with line-item entry, auto stock deduction, ReportLab Platypus PDF generation, interactive **Template Gallery** switcher, custom header/footer template upload modal, and live PDF preview.
   - `inventory/`: Real-time stock tracking master with HSN codes, GST rates, custom units master, multi-godown allocations, valuation reports, and zero stub-data empty states across all tabs (PO, GRN, SO, Delivery Notes, Debit/Credit Notes, Stock Journal, Manufacturing BOM, Physical Count, Batch/Serial, Job Work).
   - `bank-statements/` & `reconciliations/`: Bank statement entry and interactive BRS matching workflow with contextual empty state guidance.
   - `reports/`: Period-based reporting dashboard (Inventory, BRS, Summary) with instant PDF downloads and live links to Overview and ITC modules.
   - `review/`: Review queue for AI-extracted pending vouchers with inline editing and batch acceptance.
   - `profile/` & `settings/`: Personal info, business profile, security (password/PIN/2FA), and communication preferences with safe logout confirmation prompt.
   - `team/`: Team & Access Management console (`team.html`, `team.js`, `team.css`) for inviting members, assigning role presets/custom permissions, suspending/reactivating access, and auditing invitations.
   - `shared/`: Shared architectural subsystem:
     * `skeleton.js` & `skeleton.css`: Unified content-aware skeleton loaders (`VyomSkeleton`) replacing indeterminate spinners.
     * `button-states.js` & `button-states.css`: Unified springy button state controller (`VyomButton`) providing micro-spinner loading with width locking, springy success bounce, error wobble, and inactive states across console, auth, and onboarding pages.
     * `prompts.js`: Themed, non-blocking in-browser prompt and confirmation modals (`VyomPrompt.confirm`, `VyomPrompt.alert`, `VyomPrompt.prompt`) replacing native alerts.
     * `user-cache.js`: Centralized client-side caching for user credentials, business metadata, and API auth headers.
     * `auto-login.js` & `onboarding-guard.js`: Session token verification, automatic re-authentication, and onboarding route guard.
     * `theme.js` & `sidebar.css`: Dynamic dark/light mode tokens, fluid `@keyframes vyomFadeSlideUp` tab transitions, rotating chevrons, and smooth record accordion expansion.

3. **Client-Side Data & UI Principles**:
   - **Zero-Stub Real Data Policy**: No simulated, hardcoded, or mock numbers are rendered anywhere in the console. Modules reflect live PostgreSQL data exclusively.
   - **Contextual Empty States (`.vyom-empty-state`)**: Informative placeholders displaying contextual icons and explicit business reasons when data has not yet been recorded.
   - **Fluid Transitions**: Cubic-bezier animated transitions on all tab switches, row expansions (`.godown-details-row`), action dropdowns (`.action-dropdown`, `.row-dropdown`), and interactive toggles.

4. **Invitation Acceptance Portal (`frontend/invitation/accept.html`)**:
   - Standalone, responsive landing page for invitees.
   - Reads `?token=` parameter, validates cryptographic token status via `/api/v1/invitations/verify-token`.
   - Allows existing users to join immediately or new users to specify their name and set up account credentials.

4. **Mobile Billing Portal (`frontend/Mobile Billing/`)**:
   - Dedicated touch-friendly interface accessible directly via WhatsApp bot CTA links.
   - Queries `?uid=<user_unique_id>` for pre-authenticated access and optional `?draft=<draft_id>` to pre-populate confirmed items from `GET /whatsapp/bill-draft/{draft_id}` (leaving quantity blank when `qty` is `null`).
   - Autocompletes customer, godown dispatch origin, stock catalog items, and calculates taxes in real-time.
   - Submits directly to `/generate-invoice` and `/sync-invoice-stock` with instantaneous mobile PDF download.

5. **Document Ingestion & AI Verification**:
   - `uploadfront/`: React 19 / Next.js 16 drag-and-drop dashboard supporting multi-file batch upload, presigned S3 uploading, live SSE status listener, line-item table editor, and one-click acceptance to `vouchers` and `stock`.

---

## 7. Deployment, Environment & Configuration

### Environment Variables (`backend/.env`)
* `DATABASE_URL`: PostgreSQL connection URI (`postgresql://user:pass@host:5432/dbname`)
* `SECRET`: Secret key for signing and verifying JWT session tokens
* `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`: Redis connection credentials and endpoint
* `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `S3_BUCKET_NAME`, `S3_REGION`: AWS S3 configuration
* `GOOGLE_API_KEY`: API key for Gemini LLM model access (`gemini-1.5-flash` / `gemini-1.5-pro`)
* `WHATSAPP_TOKEN`: Meta WhatsApp Cloud API permanent / System User access token
* `WHATSAPP_PHONE_NUMBER_ID`: Meta Cloud API sender phone number ID
* `WHATSAPP_VERIFY_TOKEN`: Webhook challenge verification token (default: `"abc"`)
* `FRONTEND_BASE_URL`: Base domain for generating web application links and Mobile Billing URLs (e.g., `https://vyomplus.onrender.com`)
* `BOOTSTRAP_SERVER`: Apache Kafka bootstrap server address (e.g. `localhost:9092`)

### Containerization & Execution
* **Backend Dockerfile**: `backend/Dockerfile` exposes port `8000` running `uvicorn main:app --host 0.0.0.0 --port 8000`.
* **Microservices Dockerfiles**: Dockerfiles in `v2/authService`, `v2/uploadService`, and `v2/resultService`.
