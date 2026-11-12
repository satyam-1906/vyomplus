# VYOM+ (VyomPlus)
### Next-Generation Financial Accounting, GST Invoicing & Inventory Platform

[![FastAPI](https://img.shields.io/badge/Backend-FastAPI-009688.svg?style=flat&logo=fastapi)](https://fastapi.tiangolo.com)
[![Python](https://img.shields.io/badge/Python-3.10+-3776AB.svg?style=flat&logo=python)](https://www.python.org)
[![PostgreSQL](https://img.shields.io/badge/Database-PostgreSQL-336791.svg?style=flat&logo=postgresql)](https://www.postgresql.org)
[![Next.js](https://img.shields.io/badge/Frontend-Next.js%2016-black.svg?style=flat&logo=next.js)](https://nextjs.org)
[![Gemini AI](https://img.shields.io/badge/AI-Google%20Gemini%201.5-8E75B2.svg?style=flat&logo=google)](https://deepmind.google/technologies/gemini/)
[![ReportLab](https://img.shields.io/badge/PDF%20Engine-ReportLab%20Platypus-red.svg?style=flat)](https://www.reportlab.com)
[![License](https://img.shields.io/badge/License-Proprietary-blue.svg?style=flat)](#license)

> **VYOM+** is an enterprise-grade financial accounting, GST invoicing, and inventory management platform tailored for Indian SMEs, growing businesses, and accounting professionals. It unites robust desktop accounting ledgers, AI-driven invoice extraction, customizable stationery billing, multi-warehouse inventory tracking, and on-the-go WhatsApp accessibility into a seamless, high-performance suite.

---

## 📑 Table of Contents

- [Key Highlights](#-key-highlights)
- [System Architecture](#-system-architecture)
- [Core Modules & Capabilities](#-core-modules--capabilities)
- [Technology Stack](#-technology-stack)
- [Project Structure](#-project-structure)
- [Getting Started](#-getting-started)
  - [Prerequisites](#prerequisites)
  - [Backend Setup](#backend-setup)
  - [Frontend Setup](#frontend-setup)
  - [Environment Configuration](#environment-configuration)
- [Documentation & Deep Dives](#-documentation--deep-dives)
- [Contributing & License](#-contributing--license)

---

## 🚀 Key Highlights

* **AI Invoice Ingestion & OCR**: Upload purchase PDFs or scanned receipts via web or WhatsApp. A multi-engine pipeline combining **PyMuPDF**, **Tesseract OCR**, and **Google Gemini 1.5** extracts line items, HSN/SAC codes, and GST breakdowns into a verified review queue.
* **Customizable Stationery Billing (ReportLab Platypus)**: High-precision flowable A4 invoice compilation with support for custom user-uploaded Header ($13.97 \times 4.53\text{ cm}$) and Footer ($21.0 \times 2.58\text{ cm}$) graphic banners, corporate fallback typography, visual template gallery, and instant PDF modal preview.
* **Omnichannel WhatsApp Accounting & Mobile Billing**: Connect your WhatsApp number to request business reports, upload invoices from your phone camera, and launch touch-optimized Mobile Billing sessions (`frontend/Mobile Billing/`) with instant PDF downloads.
* **Multi-Warehouse Godown Inventory**: Item-level stock management with HSN codes, custom compound/simple measurement units, godown allocations, and automatic bidirectional stock deduction upon invoice generation.
* **Bank Statement Reconciliation (BRS)**: Import statement entries, link transactions directly to voucher ledger IDs, track reconciliation statuses, and export audit-ready BRS statements.
* **Input Tax Credit (ITC) Tracker**: Real-time aggregation of claimable, claimed, and remaining input GST credit calculated across approved purchase vouchers to optimize tax liability.
* **Team Collaboration & RBAC**: Business owners can invite team members and tax professionals (CAs), assign pre-seeded or custom permission matrices, and enforce cryptographic single-use invitation security with strict Last-Owner protection.
* **Modern High-Performance UX**:
  * **Unified Skeleton Loaders**: Zero-layout-shift visual placeholders replacing all legacy spinners.
  * **Non-Blocking Themed Dialogs**: Accessible in-browser modal dialogs (`VyomPrompt.confirm`, `alert`, `prompt`) replacing raw browser popups.
  * **Zero-Stub Real Data Guarantee**: Purged of all fictional placeholder numbers; every module renders live database records with contextual empty state guidance.
  * **Fluid Animations**: Smooth cubic-bezier transitions (`@keyframes vyomFadeSlideUp`) for tab navigation, record accordions, and dropdowns.

---

## 🏗 System Architecture

```
+-----------------------------------------------------------------------------------+
|                                  FRONTENDS                                        |
|  +----------------------------------+     +------------------------------------+  |
|  | Modern Next.js 16 Web App        |     | Glassmorphic Vanilla Web Console   |  |
|  | (uploadfront/)                   |     | (frontend/console/ & Mobile)       |  |
|  +----------------------------------+     +------------------------------------+  |
+------------------------------------------+----------------------------------------+
                                           | HTTP / REST / Webhooks
                                           v
+-----------------------------------------------------------------------------------+
|                            BACKEND SERVICES LAYER                                 |
|                                                                                   |
|  +-----------------------------------------------------------------------------+  |
|  | Monolithic FastAPI Core Backend (backend/main.py)                          |  |
|  | - Auth, Onboarding & Multi-Tenant User Isolation (unique_id)                |  |
|  | - Vouchers & Financial Ledgers (Sales, Purchase, Journal, BRS)              |  |
|  | - Multi-Warehouse Godown Stock Synchronization                              |  |
|  | - ReportLab Platypus Invoicing Engine & S3 Template Registry                |  |
|  | - Meta WhatsApp Cloud API Direct Webhook & Conversational Bot               |  |
|  +-----------------------------------------------------------------------------+  |
|                                                                                   |
|  +-----------------------------------------------------------------------------+  |
|  | Event-Driven Microservices Layer (v2/)                                      |  |
|  | - Auth Microservice (FastAPI, Argon2, JWT, Redis OTP)                       |  |
|  | - Upload Microservice (FastAPI, S3 Presigned URLs, Twilio Media Webhook)    |  |
|  | - Consumer Worker (Python, Kafka Consumer, LangChain/Gemini AI, OCR)        |  |
|  | - Result Microservice (Golang/Gin, Kafka Consumer, Real-time SSE Stream)    |  |
|  +-----------------------------------------------------------------------------+  |
+------------------------------------------+----------------------------------------+
                                           |
         +---------------------------------+---------------------------------+
         |                                 |                                 |
         v                                 v                                 v
+-----------------------+     +--------------------------+     +------------------------+
|   PostgreSQL DB       |     |  Redis Cache & Store     |     | Apache Kafka Pipeline  |
| (Relational + JSONB)  |     | (OTP, Token Blacklist)   |     | (doc-submit, etc.)     |
+-----------------------+     +--------------------------+     +------------------------+
                                           |
                                           v
                              +--------------------------+
                              |   Amazon S3 Storage      |
                              | (PDFs, Templates, Assets)|
                              +--------------------------+
```

---

## 📦 Core Modules & Capabilities

| Module | Core Functionality | Primary Tech |
|---|---|---|
| **Overview & Dashboard** | Live sales/purchase summaries, real-time GST computation, recent activity stream, quick actions | FastAPI, PostgreSQL, Vanilla JS |
| **Vouchers Ledger** | Complete record of Sales, Purchases, Receipts, Payments, Journals, Debit & Credit Notes with PDF export | SQLAlchemy, JSONB, ReportLab |
| **Billing & Invoicing** | Invoicing with automatic warehouse stock sync, ReportLab Platypus template engine, and custom stationery banner uploads | ReportLab Platypus, Amazon S3, PyMuPDF |
| **AI Extraction & Review** | PDF/scan invoice text extraction, Gemini LLM structuring, human-in-the-loop pending review staging | LangChain, PyMuPDF, Tesseract, Gemini 1.5 |
| **Inventory & Godowns** | Multi-warehouse stock tracking, HSN codes, custom units master, FIFO valuation reports | PostgreSQL, JSONB, FastAPI |
| **BRS & Bank Statements** | Bank statement line ingestion, transaction voucher matching, un-reconciliation, BRS report generation | FastAPI, ReportLab |
| **ITC Tracker** | Input Tax Credit tracking (claimable vs. claimed vs. balance) based on GST purchase invoices | SQLAlchemy, FastAPI |
| **WhatsApp Bot** | Conversational bot for generating bills, uploading documents, and requesting financial summaries | Meta Cloud API, Webhooks |
| **Mobile Billing** | Lightweight, pre-authenticated mobile invoicing portal opened directly from WhatsApp CTA links | Vanilla JS, CSS3 Tokens |
| **Team Management** | Multi-user access control, RBAC presets, granular permission matrices, single-use SHA-256 invites | FastAPI, PostgreSQL, Cryptography |

---

## 💻 Technology Stack

### Backend
- **Core Framework**: Python 3.10+ / FastAPI (`0.141.1`), Uvicorn
- **Database & ORM**: PostgreSQL with `JSONB` support, SQLAlchemy (`2.0.51`)
- **Security**: Argon2 password hashing, PyJWT, HTTP-Only secure cookies
- **AI & Document Processing**: Google Gemini API (`gemini-1.5-flash` / `gemini-1.5-pro`), LangChain, LangGraph, PyMuPDF (`fitz`), PyTesseract OCR, Pillow
- **Document & PDF Generation**: ReportLab (`5.0.0`) Platypus Engine (`BaseDocTemplate`, `Frame`, `Table`, `ParagraphStyle`)
- **Cloud & Streaming**: Boto3 (Amazon S3 with thread-safe client connection pooling), Redis (`8.1.0`), Apache Kafka, Go (`Gin`, `Sarama`) for SSE streams

### Frontend
- **Desktop Web Console (`frontend/`)**: Modern Glassmorphic UI with CSS Variables, `@keyframes vyomFadeSlideUp` fluid transitions, Tabler Icons.
- **Shared Subsystems (`frontend/console/shared/`)**:
  - `skeleton.js` & `skeleton.css`: Structured, content-aware skeleton loading states.
  - `prompts.js`: Themed, non-blocking modal dialogs (`VyomPrompt.confirm`, `alert`, `prompt`).
  - `user-cache.js`: Client-side caching of user identity, business profile, and auth headers.
  - `auto-login.js` & `onboarding-guard.js`: Session restoration and business onboarding route guard.
- **Document Upload Portal (`uploadfront/`)**: Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS, Lucide Icons.

---

## 📁 Project Structure

```
upgraded-palm-tree/
├── backend/                        # Monolithic Core FastAPI Backend
│   ├── main.py                     # Main API entrypoint, routes & endpoints
│   ├── utils/
│   │   ├── template_manager.py     # S3 template registry, banner validator & thumbnail generator
│   │   ├── reportlab_invoice_gen.py# ReportLab Platypus invoice & stationery compiler
│   │   ├── extraction.py           # Gemini AI & PyMuPDF document extraction engine
│   │   └── reports.py              # Financial, inventory & reconciliation PDF report generator
│   ├── Invoices/                   # Temporary file cache and local template asset store
│   └── Dockerfile                  # Production container definition
├── frontend/                       # Vanilla JS Glassmorphic Web Application
│   ├── console/                    # Main business console
│   │   ├── overview/               # Real-time metrics & dashboard
│   │   ├── vouchers/               # Financial voucher register
│   │   ├── billingNInvoicing/      # Desktop billing & invoice template switcher
│   │   ├── inventory/              # Stock master, godowns, valuation reports
│   │   ├── bank-statements/        # Bank statement ingestion
│   │   ├── reconciliations/        # Interactive BRS reconciliation
│   │   ├── review/                 # AI extraction pending review queue
│   │   ├── reports/                # Periodic business reports & ITC dashboard
│   │   ├── team/                   # Role-based team management & access control
│   │   ├── profile/                # User & business profile settings
│   │   └── shared/                 # Skeletons, prompts, user-cache, sidebar, theme
│   ├── Mobile Billing/             # Standalone, WhatsApp-launched touch billing app
│   ├── invitation/                 # Public single-use invitation acceptance portal
│   ├── loginNAuth/                 # User signup, OTP verification, login
│   └── onboarding/                 # Comprehensive multi-step business onboarding wizard
├── uploadfront/                    # Next.js 16 + React 19 Document Upload Hub
├── v2/                             # Event-Driven Microservices Architecture
│   ├── authService/                # Dedicated authentication microservice
│   ├── uploadService/              # S3 pre-signed upload & Twilio WhatsApp handler
│   ├── consumerWorker/             # Kafka background AI OCR extraction worker
│   └── resultService/              # Go/Gin SSE real-time event streaming service
├── TECHNICAL-DOC.md                # In-depth architectural & complete API reference
├── FEATURES.md                     # Comprehensive user and module feature guide
└── README.md                       # Project overview & quickstart documentation
```

---

## ⚡ Getting Started

### Prerequisites

- **Python**: Version 3.10 or higher
- **PostgreSQL**: Version 14+ with an active database instance
- **Redis**: Version 6+ (for OTP and token caching)
- **Node.js**: Version 18+ (if running `uploadfront/`)
- **Tesseract OCR**: Installed and configured on your system PATH (for scanned receipt OCR)

### Backend Setup

1. **Clone the repository**:
   ```bash
   git clone https://github.com/satyam-1906/vyomplus.git
   cd vyomplus
   ```

2. **Create and activate a virtual environment**:
   ```bash
   python -m venv venv
   # On Windows:
   .\venv\Scripts\activate
   # On Linux/macOS:
   source venv/bin/activate
   ```

3. **Install dependencies**:
   ```bash
   pip install -r backend/requirements.txt
   ```

4. **Configure environment variables**:
   Create a `.env` file in `backend/` (refer to [Environment Configuration](#environment-configuration)).

5. **Start the FastAPI backend server**:
   ```bash
   cd backend
   uvicorn main:app --host 0.0.0.0 --port 8000 --reload
   ```
   The backend API will be live at `http://127.0.0.1:8000`. Swagger documentation is available at `http://127.0.0.1:8000/docs`.

### Frontend Setup

1. **Static Web Console (`frontend/`)**:
   Serve the `frontend/` directory using any local web server or reverse proxy:
   ```bash
   # Example using Python http.server or VS Code Live Server:
   cd frontend
   python -m http.server 5500
   ```
   Open `http://127.0.0.1:5500` in your browser.

2. **Next.js Upload Hub (`uploadfront/`)**:
   ```bash
   cd uploadfront
   npm install
   npm run dev
   ```
   Access the modern document hub at `http://localhost:3000`.

### Environment Configuration

Configure the following variables in `backend/.env`:

```ini
# Database & Cache
DATABASE_URL=postgresql://postgres:password@localhost:5432/vyomplus
SECRET=your_jwt_signing_secret_key
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_PASSWORD=

# AWS S3 Storage
AWS_ACCESS_KEY_ID=your_aws_access_key
AWS_SECRET_ACCESS_KEY=your_aws_secret_key
S3_BUCKET_NAME=gst-project-s3-trial
S3_REGION=eu-north-1

# Google Gemini AI
GOOGLE_API_KEY=your_google_gemini_api_key

# Meta WhatsApp Cloud API
WHATSAPP_TOKEN=your_meta_system_user_token
WHATSAPP_PHONE_NUMBER_ID=your_whatsapp_phone_id
WHATSAPP_VERIFY_TOKEN=abc

# Networking & URLs
FRONTEND_BASE_URL=http://localhost:5500
BOOTSTRAP_SERVER=localhost:9092
```

---

## 📖 Documentation & Deep Dives

For exhaustive implementation details, refer to the dedicated documentation files:

* 📘 **[TECHNICAL-DOC.md](TECHNICAL-DOC.md)**: Exhaustive technical documentation covering:
  * Complete PostgreSQL schema specifications and data models.
  * Definitive endpoint-by-endpoint reference for all backend APIs.
  * ReportLab Platypus invoice compilation mechanics and S3 thumbnail pipeline.
  * Microservices `v2/` Kafka event flows and Go SSE streaming endpoints.
  * RBAC security invariants, single-use token cryptography, and audit logging.
* 📗 **[FEATURES.md](FEATURES.md)**: In-depth feature and user guide covering:
  * Business onboarding, profile preferences, and communication channels.
  * Desktop billing, template switcher gallery, and stationery customization.
  * AI document ingestion, review queue verification, and inventory sync workflows.
  * BRS bank matching, ITC ledger tracking, and WhatsApp bot commands.
  * Modern UI/UX design tokens, skeleton loading states, and themed modal dialogs.

---

## 🛡 Contributing & License

Contributions are welcome! Please ensure that code changes follow the existing linting, typing, and architectural guidelines. For major feature proposals, please open an issue first to discuss the design.

Distributed under a proprietary business license. All rights reserved &copy; 2026 VYOM+ (VyomPlus).
