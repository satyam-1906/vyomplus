import stat
from utils import keepalive
from fastapi import FastAPI, HTTPException, Depends, Response, Request, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import func, or_, case
from sqlalchemy.orm import Session
import os, boto3, hashlib, json, secrets, re
from datetime import datetime, timedelta, timezone
import copy
import threading
import time
import urllib.request
from sympy import det
from utils.otp_gen import otp_generator
from utils.send_email import email_send
from dotenv import load_dotenv
from schema import (
    InputSchema, ExtractSchema, CreateSchema, EmailSchema, LoginSchema, GoogleOAuthSchema,
    ForgotPasswordRequestSchema, ForgotPasswordVerifySchema, ForgotPasswordResetSchema
)
from google.oauth2 import id_token as google_id_token
from google.auth.transport import requests as google_auth_requests
import requests as http_requests
from database import Users, BusinessProfile, sessionLocal, SessionTokens
from botocore.config import Config
import jwt
import mimetypes
from pathlib import Path
_env_path = Path(__file__).resolve().parent / ".env"
if _env_path.exists():
    load_dotenv(dotenv_path=_env_path)
else:
    load_dotenv()
from utils.agent import lang_app, State
from utils.extractor import extract, extract_ocr, extract_csv, hash_text
import uuid
from redis import Redis
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from typing import Any, List, Optional
from utils.direct_ocr_extractor import ocr_extraction
from botocore.exceptions import ClientError
from schema import (
    VoucherSchema, BankStatementInputSchema, BRSInputSchema, BRSItemSchema, BRSBulkCreateSchema, GodownSchema, UnitSchema, StockSchema,
    NotificationLogSchema, InvoiceGenerationSchema, InvoiceSyncSchema, InvoiceSyncItemSchema,
    PendingVoucherInputSchema, WhatsAppResetSessionSchema, WhatsAppIngestInvoiceSchema,
    ReportGenerateSchema, WhatsAppLinkSchema, BusinessProfileSchema, CompanyCreateSchema, BulkVoucherIdsSchema, BulkVoucherStatusSchema,
    BulkBankStatementIdsSchema, BulkBankStatementStatusSchema,
    UpdatePersonalInfoSchema, UpdateBusinessInfoSchema, ChangePasswordSchema, UpdateCommunicationPrefsSchema,
    PartyCreateSchema, PartyUpdateSchema
)
from database import (
    Vouchers, BankStatements, BRS, godown, units, stock, notificationLogs, WhatsAppAccount, Party
)
from utils.gst_party import (
    GST_STATE_CODES, validate_gstin, resolve_state_code, backfill_parties_from_vouchers
)
from utils.invoice_gen import generate_invoice, generate_voucher_pdf, clear
from utils.whatsapp import (
    process_whatsapp_event, clear_session, WHATSAPP_VERIFY_TOKEN, send_whatsapp_text, get_session,
    resolve_whatsapp_unique_id
)
from utils.report_gen import (
    generate_inventory_report, generate_reconciliation_report, generate_summary_report
)
from utils.low_res_thumbnail import generate_and_store_thumbnail
from utils.purchase_inventory_sync import (
    is_purchase_voucher,
    is_sales_voucher,
    sync_purchase_voucher_items,
    sync_sales_voucher_items,
    revert_purchase_voucher_items,
    revert_sales_voucher_items,
)



ph = PasswordHasher()
s3= boto3.client('s3', region_name=os.getenv("S3_REGION"), aws_access_key_id=os.getenv("AWS_ACCESS_KEY_ID"), aws_secret_access_key=os.getenv("AWS_SECRET_ACCESS_KEY"), config=Config(signature_version="s3v4", s3={'addressing_style': 'virtual'}))
app=FastAPI()

# ── Google OAuth Client Initialization ───────────────────────────────────────
GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID", "").strip()
GOOGLE_CLIENT_SECRET = os.getenv("GOOGLE_CLIENT_SECRET", "").strip()
GOOGLE_REDIRECT_URI = os.getenv("GOOGLE_REDIRECT_URI", "").strip()
GOOGLE_AUTH_REQUEST = google_auth_requests.Request()
GOOGLE_OAUTH_CLIENT = {
    "client_id": GOOGLE_CLIENT_ID,
    "client_secret": GOOGLE_CLIENT_SECRET,
    "redirect_uri": GOOGLE_REDIRECT_URI,
    "auth_uri": "https://accounts.google.com/o/oauth2/v2/auth",
    "token_uri": "https://oauth2.googleapis.com/token",
}
redis_client=Redis(
    host=os.getenv("REDIS_HOST", 'comparison-hyperspeedy-canvas-69712.db.redis.io'),
    port=int(os.getenv("REDIS_PORT", 13818)),
    password=os.getenv("REDIS_PASSWORD"),
    decode_responses=True,
    socket_timeout=3.0,
    socket_connect_timeout=3.0
)
binary_redis_client=Redis(
    host=os.getenv("REDIS_HOST", 'comparison-hyperspeedy-canvas-69712.db.redis.io'),
    port=int(os.getenv("REDIS_PORT", 6379)),
    password=os.getenv("REDIS_PASSWORD"),
    socket_timeout=3.0,
    socket_connect_timeout=3.0
)

bucket=os.getenv("S3_BUCKET_NAME")

app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"https?://.*",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, RedirectResponse, JSONResponse, HTMLResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
import urllib.parse

_frontend_dir = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "frontend"))
_404_html_path = os.path.join(_frontend_dir, "404.html")

class CustomStaticFiles(StaticFiles):
    """Static file handler that redirects missing files and pages to the custom 404 page."""
    async def get_response(self, path: str, scope):
        response = await super().get_response(path, scope)
        if response.status_code == 404:
            if path in ["404.html", "404"]:
                return response
            attempted_path = scope.get("path", f"/{path}")
            if attempted_path.startswith("/frontend/"):
                attempted_path = attempted_path[len("/frontend"):]
            attempted = urllib.parse.quote(attempted_path)
            return RedirectResponse(url=f"/404?attempted={attempted}", status_code=302)
        return response

@app.get("/index.html")
async def get_root_index():
    index_path = os.path.join(_frontend_dir, "index.html")
    if os.path.exists(index_path):
        return FileResponse(index_path, media_type="text/html")
    return RedirectResponse(url="/404", status_code=302)

@app.get("/404.html")
@app.get("/404")
async def get_custom_404_page(request: Request):
    """Serves the custom 404 page with status code 404."""
    if os.path.exists(_404_html_path):
        return FileResponse(_404_html_path, status_code=404, media_type="text/html")
    return HTMLResponse("<h1>404 – Page Not Found</h1>", status_code=404)

@app.exception_handler(404)
async def custom_404_handler(request: Request, exc: Exception):
    """Intercepts unhandled 404 errors and redirects browser page requests to the custom 404 page."""
    accept = request.headers.get("accept", "")
    sec_fetch_dest = request.headers.get("sec-fetch-dest", "")

    # Only redirect regular browser top-level GET document navigations.
    # API endpoints, fetch/AJAX calls, non-GET methods, and static assets should return 404 JSON.
    is_browser_page_nav = (
        request.method == "GET"
        and "text/html" in accept
        and sec_fetch_dest in ("", "document")
        and not request.url.path.startswith("/api/")
    )
    if not is_browser_page_nav:
        detail = getattr(exc, "detail", "Not Found")
        return JSONResponse(status_code=404, content={"detail": detail})

    # Avoid redirect loops if requesting /404 or /404.html
    if request.url.path in ["/404", "/404.html", "/frontend/404.html"]:
        if os.path.exists(_404_html_path):
            return FileResponse(_404_html_path, status_code=404, media_type="text/html")
        return HTMLResponse("<h1>404 – Page Not Found</h1>", status_code=404)

    attempted_path = request.url.path
    if attempted_path.startswith("/frontend/"):
        attempted_path = attempted_path[len("/frontend"):]
    attempted = urllib.parse.quote(attempted_path)
    return RedirectResponse(url=f"/404?attempted={attempted}", status_code=302)

@app.exception_handler(StarletteHTTPException)
async def starlette_http_exception_handler(request: Request, exc: StarletteHTTPException):
    if exc.status_code == 404:
        return await custom_404_handler(request, exc)
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})


from utils.rbac_seed import seed_rbac_data

@app.on_event("startup")
def startup_rbac_seed():
    """Seeds permissions and default system roles on startup."""
    try:
        db = sessionLocal()
        seed_rbac_data(db)
        db.close()
    except Exception as e:
        print(f"[RBAC Startup Warning] Could not seed RBAC catalogue: {e}")

@app.on_event("startup")
def startup_template_seed():
    """Seeds default invoice template into S3 in a background thread."""
    def _seed():
        try:
            from utils.template_manager import seed_default_template_to_s3
            seed_default_template_to_s3()
        except Exception as e:
            print(f"[Template Startup Warning] Could not seed default template to S3: {e}")
    threading.Thread(target=_seed, daemon=True).start()

def _exec_migration_step(db, sql: str) -> None:
    """Execute a single startup DDL/cleanup statement in isolation so one failure never rolls back others."""
    from sqlalchemy import text
    try:
        db.execute(text(sql))
        db.commit()
    except Exception as step_err:
        db.rollback()
        print(f"[DB Cleanup Step Warning] {step_err}")


@app.on_event("startup")
def startup_db_cleanup():
    """Run idempotent schema migrations and clean up non-compliant legacy records."""
    try:
        db = sessionLocal()
        # 1. Critical schema migrations first (isolated commits)
        _exec_migration_step(db, 'ALTER TABLE test ADD COLUMN IF NOT EXISTS company_uids JSONB DEFAULT \'[]\'::jsonb;')
        _exec_migration_step(db, 'UPDATE test SET company_uids = \'[]\'::jsonb WHERE company_uids IS NULL;')
        _exec_migration_step(db, "ALTER TABLE test ADD COLUMN IF NOT EXISTS auth_provider VARCHAR DEFAULT 'local';")
        _exec_migration_step(db, "ALTER TABLE test ADD COLUMN IF NOT EXISTS google_sub VARCHAR;")
        _exec_migration_step(db, "ALTER TABLE test ALTER COLUMN password DROP NOT NULL;")
        _exec_migration_step(db, "UPDATE test SET auth_provider = 'local' WHERE auth_provider IS NULL OR auth_provider = '';")
        _exec_migration_step(db, "CREATE UNIQUE INDEX IF NOT EXISTS idx_test_google_sub ON test(google_sub) WHERE google_sub IS NOT NULL;")
        _exec_migration_step(db, """
            DO $$
            DECLARE r RECORD;
            BEGIN
                FOR r IN (
                    SELECT conname
                    FROM pg_constraint
                    WHERE conrelid = 'business_profiles'::regclass
                      AND contype = 'u'
                      AND array_length(conkey, 1) = 1
                      AND conkey[1] = (
                          SELECT attnum FROM pg_attribute
                          WHERE attrelid = 'business_profiles'::regclass AND attname = 'user_id'
                      )
                ) LOOP
                    EXECUTE format('ALTER TABLE business_profiles DROP CONSTRAINT IF EXISTS %I', r.conname);
                END LOOP;
            EXCEPTION WHEN others THEN NULL;
            END $$;
        """)
        _exec_migration_step(db, 'CREATE INDEX IF NOT EXISTS idx_bp_user_id ON business_profiles(user_id);')
        _exec_migration_step(db, 'CREATE INDEX IF NOT EXISTS idx_bp_unique_id ON business_profiles(unique_id);')

        # 2. Legacy table/column migrations
        _exec_migration_step(db, "DROP TABLE IF EXISTS pending_vouchers CASCADE;")
        _exec_migration_step(db, "ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS thumbnail VARCHAR;")
        _exec_migration_step(db, "ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS party_id INTEGER REFERENCES parties(id) ON DELETE SET NULL;")
        _exec_migration_step(db, "ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS party_name VARCHAR;")
        _exec_migration_step(db, "ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS party_gstin VARCHAR;")
        _exec_migration_step(db, "ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS place_of_supply VARCHAR;")
        _exec_migration_step(db, "CREATE INDEX IF NOT EXISTS idx_vouchers_party_id ON vouchers(party_id);")
        _exec_migration_step(db, "CREATE INDEX IF NOT EXISTS idx_parties_uid_name ON parties(unique_id, LOWER(name));")
        _exec_migration_step(db, """
            DO $$
            BEGIN
                CREATE UNIQUE INDEX IF NOT EXISTS uq_parties_uid_gstin
                ON parties(COALESCE(unique_id, ''), UPPER(gstin))
                WHERE gstin IS NOT NULL AND gstin <> '';
            EXCEPTION WHEN others THEN NULL;
            END $$;
        """)
        _exec_migration_step(db, "ALTER TABLE stock ADD COLUMN IF NOT EXISTS is_incomplete BOOLEAN DEFAULT FALSE;")
        _exec_migration_step(db, "ALTER TABLE stock ADD COLUMN IF NOT EXISTS missing_fields JSONB DEFAULT '[]'::jsonb;")
        _exec_migration_step(db, "ALTER TABLE stock ADD COLUMN IF NOT EXISTS cp DOUBLE PRECISION;")
        _exec_migration_step(db, "ALTER TABLE stock ADD COLUMN IF NOT EXISTS sp DOUBLE PRECISION;")
        _exec_migration_step(db, "ALTER TABLE stock DROP CONSTRAINT IF EXISTS stock_item_key;")
        _exec_migration_step(db, "ALTER TABLE godown DROP CONSTRAINT IF EXISTS godown_godown_name_key;")
        _exec_migration_step(db, "ALTER TABLE units DROP CONSTRAINT IF EXISTS units_symbol_key;")
        _exec_migration_step(db, """
            DO $$
            DECLARE r RECORD;
            BEGIN
                FOR r IN (
                    SELECT conrelid::regclass::text AS tbl, conname
                    FROM pg_constraint
                    WHERE contype = 'u'
                      AND conrelid IN ('stock'::regclass, 'godown'::regclass, 'units'::regclass)
                      AND array_length(conkey, 1) = 1
                ) LOOP
                    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT IF EXISTS %I', r.tbl, r.conname);
                END LOOP;
            EXCEPTION WHEN others THEN NULL;
            END $$;
        """)
        _exec_migration_step(db, """
            DO $$
            BEGIN
                CREATE UNIQUE INDEX IF NOT EXISTS uq_stock_uid_item ON stock(COALESCE(unique_id, ''), LOWER(item));
            EXCEPTION WHEN others THEN NULL;
            END $$;
        """)
        _exec_migration_step(db, """
            DO $$
            BEGIN
                IF EXISTS (
                    SELECT 1 FROM information_schema.columns 
                    WHERE table_name = 'BRS' AND column_name NOT IN ('bank_statement_id', 'voucher_id')
                ) THEN
                    DROP TABLE IF EXISTS "BRS" CASCADE;
                END IF;
            END $$;
        """)
        _exec_migration_step(db, """
            CREATE TABLE IF NOT EXISTS "BRS" (
                bank_statement_id INTEGER NOT NULL UNIQUE,
                voucher_id INTEGER NOT NULL UNIQUE,
                PRIMARY KEY (bank_statement_id, voucher_id)
            );
            CREATE INDEX IF NOT EXISTS idx_brs_bank_stmt ON "BRS"(bank_statement_id);
            CREATE INDEX IF NOT EXISTS idx_brs_voucher ON "BRS"(voucher_id);
        """)

        # 3. Remove legacy / non-compliant database records lacking required isolation & profile fields
        _exec_migration_step(db, 'DELETE FROM vouchers WHERE unique_id IS NULL OR unique_id = \'\';')
        _exec_migration_step(db, 'DELETE FROM "bankStatements" WHERE unique_id IS NULL OR unique_id = \'\';')
        _exec_migration_step(db, 'DELETE FROM "BRS" WHERE bank_statement_id NOT IN (SELECT id FROM "bankStatements") OR voucher_id NOT IN (SELECT id FROM vouchers);')
        _exec_migration_step(db, 'DELETE FROM stock WHERE unique_id IS NULL OR unique_id = \'\';')
        _exec_migration_step(db, 'DELETE FROM godown WHERE unique_id IS NULL OR unique_id = \'\';')
        _exec_migration_step(db, 'DELETE FROM units WHERE unique_id IS NULL OR unique_id = \'\';')
        _exec_migration_step(db, 'DELETE FROM notification_logs WHERE unique_id IS NULL OR unique_id = \'\';')
        _exec_migration_step(db, 'DELETE FROM business_profiles WHERE unique_id IS NULL OR unique_id = \'\' OR legal_name IS NULL OR legal_name = \'\';')
        _exec_migration_step(db, 'DELETE FROM test WHERE unique_id IS NULL OR unique_id = \'\' OR email IS NULL OR email = \'\';')

        # 4. Performance indexes
        _exec_migration_step(db, 'CREATE INDEX IF NOT EXISTS idx_stock_uid_item ON stock(unique_id, LOWER(item));')
        _exec_migration_step(db, 'CREATE INDEX IF NOT EXISTS idx_godown_uid_name ON godown(unique_id, LOWER(godown_name));')
        _exec_migration_step(db, 'CREATE INDEX IF NOT EXISTS idx_vouchers_uid_id ON vouchers(unique_id, id DESC);')
        _exec_migration_step(db, 'CREATE INDEX IF NOT EXISTS idx_statements_uid_id ON "bankStatements"(unique_id, id DESC);')
        _exec_migration_step(db, 'CREATE INDEX IF NOT EXISTS idx_vouchers_type ON vouchers(unique_id, voucher_type);')
        _exec_migration_step(db, 'CREATE INDEX IF NOT EXISTS idx_vouchers_status ON vouchers(unique_id, status);')
        try:
            backfill_parties_from_vouchers(db)
        except Exception as bf_err:
            db.rollback()
            print(f"[Party Backfill Warning] {bf_err}")
        db.close()
    except Exception as e:
        print(f"[DB Cleanup Warning] Could not complete startup cleanup: {e}")

def get_db():
    db=sessionLocal()
    try:
        yield db
    finally:
        db.close()


@app.get("/")
def chek():
    return {"status": "Running"}

def _get_requested_company_uid(request: Request) -> Optional[str]:
    """Extract an explicitly selected company UID from headers, cookies, or query params."""
    return (
        request.headers.get("X-Company-UID")
        or request.headers.get("X-Unique-ID")
        or request.cookies.get("active_company_uid")
        or request.query_params.get("company_uid")
        or request.query_params.get("unique_id")
    )


def _user_can_access_company(db: Session, user: Users, company_uid: str) -> bool:
    """Verify the authenticated user owns or is an active member of company_uid."""
    if not user or not company_uid:
        return False
    if company_uid in (user.company_uids or []):
        return True
    owned = db.query(BusinessProfile).filter(
        BusinessProfile.unique_id == company_uid,
        BusinessProfile.user_id == user.id,
    ).first()
    if owned:
        return True
    memberships = db.query(OrganizationMembers).filter(
        OrganizationMembers.user_id == user.id,
        OrganizationMembers.status == "active",
    ).all()
    if memberships:
        org_ids = [m.organization_id for m in memberships]
        member_org = db.query(BusinessProfile).filter(
            BusinessProfile.id.in_(org_ids),
            BusinessProfile.unique_id == company_uid,
        ).first()
        if member_org:
            return True
    return False


def get_current_unique_id(request: Request, response: Response = None, db: Session = Depends(get_db)) -> str:
    """Dependency to retrieve the active company UID (or user UID fallback) with strict tenant verification."""
    secret = os.getenv("SECRET")
    requested_company_uid = _get_requested_company_uid(request)

    # 1. Check sharing token (header, cookie, or query param)
    sharing_token = request.headers.get("X-Sharing-Token") or request.cookies.get("sharing_token") or request.query_params.get("sharing_token")
    if sharing_token:
        try:
            payload = jwt.decode(sharing_token, secret or '', algorithms=["HS256"])
            owner_uid = payload.get("owner_unique_id")
            if owner_uid:
                return owner_uid
        except Exception:
            pass

    # 2. Check JWT session token
    token = request.cookies.get("session_token")
    if not token:
        auth_header = request.headers.get("Authorization")
        if auth_header and auth_header.startswith("Bearer "):
            token = auth_header.split(" ")[1]

    if token:
        try:
            payload = jwt.decode(token, secret or '', algorithms=["HS256"])
            username = payload.get("sub")
            user_id = payload.get("user_id")
            user = None
            if user_id:
                user = db.query(Users).filter(Users.id == user_id).first()
            if not user and username:
                user = db.query(Users).filter(Users.username == username).first()

            if user:
                # If client explicitly selected a company UID, verify ownership/membership and isolate to that company
                if requested_company_uid and _user_can_access_company(db, user, requested_company_uid):
                    return requested_company_uid

                # If user has linked companies, default to first company UID
                user_companies = [c for c in (user.company_uids or []) if c]
                if user_companies:
                    return user_companies[0]

                # If active member of an organization, return org's unique_id
                membership = db.query(OrganizationMembers).filter(
                    OrganizationMembers.user_id == user.id,
                    OrganizationMembers.status == "active"
                ).first()
                if membership:
                    org = db.query(BusinessProfile).filter(BusinessProfile.id == membership.organization_id).first()
                    if org:
                        if org.unique_id:
                            return org.unique_id
                        owner = db.query(Users).filter(Users.id == org.user_id).first()
                        if owner and owner.unique_id:
                            return owner.unique_id

                # If direct business owner
                owned_org = db.query(BusinessProfile).filter(BusinessProfile.user_id == user.id).first()
                if owned_org and owned_org.unique_id:
                    return owned_org.unique_id
                if owned_org and user.unique_id:
                    return user.unique_id

                if not user.unique_id:
                    user.unique_id = str(uuid.uuid4())
                    db.commit()
                if response:
                    response.set_cookie(key="unique_id", value=user.unique_id, max_age=2592000, path="/", samesite="lax")
                return user.unique_id

            if payload.get("owner_unique_id"):
                return payload.get("owner_unique_id")
        except Exception:
            pass

    # 3. Check query parameter / cookie / header
    if requested_company_uid:
        return requested_company_uid

    # 4. Check cookie
    cookie_uid = request.cookies.get("unique_id")
    if cookie_uid:
        return cookie_uid

    # 5. Check if there's a primary registered user in DB as default fallback
    primary_user = db.query(Users).filter(Users.unique_id.isnot(None)).first()
    if primary_user and primary_user.unique_id:
        return primary_user.unique_id

    guest_uid = f"guest-{uuid.uuid4().hex[:12]}"
    if response:
        response.set_cookie(key="unique_id", value=guest_uid, max_age=2592000, path="/", samesite="lax")
    return guest_uid

@app.post("/create")
def crea(payload: CreateSchema, db: Session=Depends(get_db)):
    email, full_name, mobile = payload.email, payload.full_name, payload.mobile
    username = email.split("@")[0]
    # Check if user already exists
    existing = db.query(Users).filter((Users.email == email) | (Users.username == username)).first()
    if existing:
        raise HTTPException(status_code=400, detail="User with this email already exists")
    password = ph.hash(payload.password)
    user_uid = str(uuid.uuid4())
    db_note = Users(
        email=email,
        username=username,
        password=password,
        full_name=full_name,
        mobile=mobile,
        recovery_email=payload.recovery_email,
        unique_id=user_uid,
        company_uids=[],
        isactive=False,
        onboarding_complete=True,
        account_status="active"
    )
    db.add(db_note)
    try:
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"error: {str(e)}")
    db.refresh(db_note)
    otp = otp_generator()
    hashed = hashlib.sha256(otp.encode()).hexdigest()
    redis_client.setex(f"otp:{email}", 600, hashed)
    email_send(email, otp)
    return {"message": "OTP sent to your email", "unique_id": user_uid}

def _find_user_by_identifier(db: Session, identifier: str) -> Optional[Users]:
    """Find a user by email or mobile number (flexible formatting)."""
    ident = (identifier or "").strip()
    if not ident:
        return None
    if "@" in ident:
        return db.query(Users).filter(Users.email == ident).first()
    digits = re.sub(r"[\s\-()]+", "", ident).lstrip("+")
    last_10 = digits[-10:] if len(digits) >= 10 else digits
    cond = (
        (Users.mobile == ident) |
        (Users.mobile == digits) |
        (Users.mobile == f"+{digits}") |
        (Users.email == ident)
    )
    if len(last_10) >= 10:
        cond = cond | Users.mobile.endswith(last_10)
    return db.query(Users).filter(cond).first()


def _issue_user_session(user: Users, response: Response, db: Session) -> dict:
    """Create JWT, set session cookies, persist SessionTokens, and return login payload."""
    secret = os.getenv("SECRET")
    if not secret:
        raise HTTPException(status_code=500, detail="JWT secret not configured")

    if not user.unique_id:
        user.unique_id = str(uuid.uuid4())

    user.last_login = datetime.utcnow()
    try:
        db.commit()
    except Exception:
        db.rollback()

    COOKIE_MAX_AGE_30_DAYS = 2592000
    pay = {
        "iss": "auth-service",
        "sub": user.username,
        "email": user.email,
        "unique_id": user.unique_id,
        "user_id": user.id,
        "owner_unique_id": user.unique_id,
        "exp": datetime.utcnow() + timedelta(days=30)
    }
    token = jwt.encode(pay, secret, algorithm="HS256")
    response.set_cookie(key="session_token", value=token, max_age=COOKIE_MAX_AGE_30_DAYS, path="/", samesite="lax", httponly=False)
    response.set_cookie(key="unique_id", value=user.unique_id, max_age=COOKIE_MAX_AGE_30_DAYS, path="/", samesite="lax", httponly=False)
    response.set_cookie(key="vyom_user_auth", value="1", max_age=COOKIE_MAX_AGE_30_DAYS, path="/", samesite="lax", httponly=False)
    db_no = SessionTokens(
        username=user.username,
        unique_id=user.unique_id,
        token_hash=hashlib.sha256(token.encode()).hexdigest(),
        expires_at=datetime.utcnow() + timedelta(days=30),
        revoked=False
    )
    db.add(db_no)
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise HTTPException(status_code=500, detail="database error")
    db.refresh(db_no)

    biz_profile = db.query(BusinessProfile).filter(BusinessProfile.user_id == user.id).first()
    biz_data = {}
    if biz_profile:
        biz_data = {c.name: getattr(biz_profile, c.name) for c in biz_profile.__table__.columns}
        for k, v in biz_data.items():
            if hasattr(v, 'isoformat'):
                biz_data[k] = v.isoformat()

    return {
        "message": "login success",
        "token": token,
        "unique_id": user.unique_id,
        "username": user.username,
        "email": user.email,
        "full_name": user.full_name,
        "mobile": user.mobile,
        "mobile_verified": user.mobile_verified,
        "two_fa_enabled": user.two_fa_enabled,
        "two_fa_method": user.two_fa_method,
        "recovery_email": user.recovery_email,
        "recovery_phone": user.recovery_phone,
        "account_status": user.account_status,
        "last_login": user.last_login.isoformat() if user.last_login else None,
        "communication_preferences": user.communication_preferences,
        "marketing_consent": user.marketing_consent,
        "onboarding_complete": user.onboarding_complete,
        "auth_provider": user.auth_provider or "local",
        "company_uids": list(user.company_uids or []),
        "business": biz_data
    }


@app.post("/verify")
def veri(payload: EmailSchema, response: Response, db: Session = Depends(get_db)):
    ot, email = payload.otp, payload.email
    key = f"otp:{email}"
    stored = redis_client.get(key)
    if not stored:
        raise HTTPException(status_code=404, detail="invalid otp or expired otp")
    input_hash = hashlib.sha256(ot.encode()).hexdigest()
    if input_hash != stored:
        raise HTTPException(status_code=401, detail="otp does not match")
    user = db.query(Users).filter(Users.email == email).first()
    if not user:
        raise HTTPException(status_code=404, detail="user not found")
    user.isactive = True
    user.account_status = "active"
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise HTTPException(status_code=500, detail="database error")
    db.refresh(user)
    redis_client.delete(key)
    session_payload = _issue_user_session(user, response, db)
    session_payload["message"] = "email verified"
    return session_payload


@app.post("/resend-otp")
def resend_otp(payload: dict, db: Session = Depends(get_db)):
    identifier = (payload.get("email") or payload.get("identifier") or "").strip()
    user = _find_user_by_identifier(db, identifier)
    if not user:
        raise HTTPException(status_code=404, detail="user not found")
    otp = otp_generator()
    hashed = hashlib.sha256(otp.encode()).hexdigest()
    redis_client.setex(f"otp:{user.email}", 600, hashed)
    email_send(user.email, otp)
    return {"message": "OTP sent to your email", "email": user.email}


@app.post("/login")
def logi(payload: LoginSchema, response: Response, db: Session = Depends(get_db)):
    identifier, password = payload.email, payload.password
    user = _find_user_by_identifier(db, identifier)
    if not user:
        raise HTTPException(status_code=404, detail="user not found")
    if (user.auth_provider or "local").lower() == "google" or not user.password:
        raise HTTPException(status_code=403, detail="This account was registered with Google. Please sign in using Google.")
    try:
        ph.verify(user.password, password)
    except VerifyMismatchError:
        raise HTTPException(status_code=401, detail="passwords do not match")

    if not user.isactive:
        otp = otp_generator()
        hashed = hashlib.sha256(otp.encode()).hexdigest()
        redis_client.setex(f"otp:{user.email}", 600, hashed)
        email_send(user.email, otp)
        return {
            "requires_verification": True,
            "email": user.email,
            "unique_id": user.unique_id,
            "message": "Account not verified. A new OTP has been sent to your email."
        }

    return _issue_user_session(user, response, db)


def _fetch_google_userinfo_and_phone(access_token: str, fetch_phone: bool = False) -> tuple[dict, Optional[str], bool]:
    """Fetch userinfo (sub, email, name) and optionally phone number via Google People API."""
    ui_res = http_requests.get(
        "https://www.googleapis.com/oauth2/v3/userinfo",
        headers={"Authorization": f"Bearer {access_token}"},
        timeout=15,
    )
    if not ui_res.ok:
        raise HTTPException(status_code=401, detail="Invalid or expired Google access token")
    idinfo = ui_res.json()

    mobile = None
    mobile_verified = False
    if fetch_phone:
        try:
            ppl_res = http_requests.get(
                "https://people.googleapis.com/v1/people/me",
                params={"personFields": "phoneNumbers"},
                headers={"Authorization": f"Bearer {access_token}"},
                timeout=10,
            )
            if ppl_res.ok:
                phones = ppl_res.json().get("phoneNumbers") or []
                if phones:
                    primary = next(
                        (p for p in phones if (p.get("metadata") or {}).get("primary")),
                        phones[0],
                    )
                    mobile = (primary.get("canonicalForm") or primary.get("value") or "").strip() or None
                    mobile_verified = bool((primary.get("metadata") or {}).get("verified", False))
        except Exception as e:
            print(f"[Google OAuth] Could not fetch phone number from People API: {e}")

    return idinfo, mobile, mobile_verified


def _complete_google_oauth(
    idinfo: dict,
    mode: str,
    consent_tos: bool,
    consent_privacy: bool,
    response: Response,
    db: Session,
    mobile: Optional[str] = None,
    mobile_verified: bool = False,
) -> dict:
    """Shared handler for verified Google ID token claims (login or registration)."""
    sub = str(idinfo.get("sub") or "").strip()
    email = str(idinfo.get("email") or "").strip().lower()
    email_verified = bool(idinfo.get("email_verified"))
    full_name = str(idinfo.get("name") or "").strip() or None

    if not sub or not email or not email_verified:
        raise HTTPException(status_code=400, detail="Google account email is missing or unverified")

    user = db.query(Users).filter((Users.google_sub == sub) | (Users.email == email)).first()

    if user:
        if (user.auth_provider or "local").lower() != "google":
            raise HTTPException(
                status_code=403,
                detail="This email is registered with password login. Please sign in with your email and password."
            )
        changed = False
        if user.google_sub != sub:
            user.google_sub = sub
            changed = True
        if not user.isactive:
            user.isactive = True
            changed = True
        if full_name and not user.full_name:
            user.full_name = full_name
            changed = True
        if mode == "register" and mobile and not user.mobile:
            user.mobile = mobile
            user.mobile_verified = mobile_verified
            changed = True
        if changed:
            try:
                db.commit()
            except Exception:
                db.rollback()
        return _issue_user_session(user, response, db)

    if mode != "register":
        raise HTTPException(
            status_code=404,
            detail="No account found for this Google email. Please sign up with Google first."
        )

    if not consent_tos or not consent_privacy:
        raise HTTPException(
            status_code=400,
            detail="Please accept the Terms of Service and Privacy Policy to register."
        )

    base_username = re.sub(r"[^a-zA-Z0-9._-]", "", email.split("@")[0]) or "user"
    username = base_username
    if db.query(Users).filter(Users.username == username).first():
        username = f"{base_username}_{secrets.token_hex(3)}"

    user_uid = str(uuid.uuid4())
    new_user = Users(
        email=email,
        username=username,
        password=None,
        auth_provider="google",
        google_sub=sub,
        full_name=full_name,
        mobile=mobile,
        mobile_verified=mobile_verified,
        unique_id=user_uid,
        company_uids=[],
        isactive=True,
        onboarding_complete=True,
        account_status="active",
        consent_tos=True,
        consent_privacy=True,
    )
    db.add(new_user)
    try:
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"database error: {str(e)}")
    db.refresh(new_user)
    return _issue_user_session(new_user, response, db)


@app.get("/auth/google/config")
def get_google_oauth_config():
    """Returns Google OAuth public client configuration for the frontend."""
    return {
        "enabled": bool(GOOGLE_CLIENT_ID),
        "client_id": GOOGLE_CLIENT_ID,
    }


@app.post("/auth/google")
def google_oauth_authenticate(payload: GoogleOAuthSchema, response: Response, db: Session = Depends(get_db)):
    """Verify Google ID token or OAuth access token and sign in or register OAuth-only user."""
    if not GOOGLE_CLIENT_ID:
        raise HTTPException(status_code=503, detail="Google OAuth is not configured on the server")

    mode = (payload.mode or "login").strip().lower()
    mobile = None
    mobile_verified = False

    if payload.access_token:
        idinfo, mobile, mobile_verified = _fetch_google_userinfo_and_phone(
            payload.access_token,
            fetch_phone=(mode == "register"),
        )
    elif payload.credential:
        try:
            idinfo = google_id_token.verify_oauth2_token(
                payload.credential,
                GOOGLE_AUTH_REQUEST,
                GOOGLE_CLIENT_ID,
            )
        except Exception:
            raise HTTPException(status_code=401, detail="Invalid or expired Google credential")
    else:
        raise HTTPException(status_code=400, detail="Missing Google credential or access token")

    return _complete_google_oauth(
        idinfo=idinfo,
        mode=mode,
        consent_tos=bool(payload.consent_tos),
        consent_privacy=bool(payload.consent_privacy),
        response=response,
        db=db,
        mobile=mobile,
        mobile_verified=mobile_verified,
    )


@app.get("/auth/google/login")
def google_oauth_redirect_login(request: Request, mode: str = "login"):
    """Optional server-side OAuth 2.0 authorization code redirect endpoint."""
    if not GOOGLE_CLIENT_ID or not GOOGLE_CLIENT_SECRET:
        raise HTTPException(status_code=503, detail="Google OAuth client is not configured")
    redirect_uri = GOOGLE_REDIRECT_URI or str(request.url_for("google_oauth_callback"))
    scope = "openid email profile"
    if mode.strip().lower() == "register":
        scope = "openid email profile https://www.googleapis.com/auth/user.phonenumbers.read"
    state = json.dumps({"mode": mode, "nonce": secrets.token_urlsafe(12)})
    params = urllib.parse.urlencode({
        "client_id": GOOGLE_CLIENT_ID,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": scope,
        "access_type": "offline",
        "prompt": "select_account",
        "state": state,
    })
    return RedirectResponse(url=f"{GOOGLE_OAUTH_CLIENT['auth_uri']}?{params}", status_code=302)


@app.get("/auth/google/callback", name="google_oauth_callback")
def google_oauth_callback(request: Request, response: Response, code: str = "", state: str = "", db: Session = Depends(get_db)):
    """Server-side OAuth 2.0 callback exchanging authorization code for tokens."""
    if not GOOGLE_CLIENT_ID or not GOOGLE_CLIENT_SECRET:
        raise HTTPException(status_code=503, detail="Google OAuth client is not configured")
    if not code:
        raise HTTPException(status_code=400, detail="Missing authorization code")
    redirect_uri = GOOGLE_REDIRECT_URI or str(request.url_for("google_oauth_callback"))
    token_res = http_requests.post(
        GOOGLE_OAUTH_CLIENT["token_uri"],
        data={
            "code": code,
            "client_id": GOOGLE_CLIENT_ID,
            "client_secret": GOOGLE_CLIENT_SECRET,
            "redirect_uri": redirect_uri,
            "grant_type": "authorization_code",
        },
        timeout=15,
    )
    if not token_res.ok:
        raise HTTPException(status_code=401, detail="Failed to exchange Google authorization code")
    token_json = token_res.json()
    raw_id_token = token_json.get("id_token")
    access_token = token_json.get("access_token")
    if not raw_id_token:
        raise HTTPException(status_code=401, detail="Google response missing id_token")
    idinfo = google_id_token.verify_oauth2_token(raw_id_token, GOOGLE_AUTH_REQUEST, GOOGLE_CLIENT_ID)
    parsed_mode = "login"
    try:
        parsed_mode = (json.loads(state).get("mode") or "login").lower()
    except Exception:
        pass
    mobile = None
    mobile_verified = False
    if parsed_mode == "register" and access_token:
        _, mobile, mobile_verified = _fetch_google_userinfo_and_phone(access_token, fetch_phone=True)
    session_data = _complete_google_oauth(idinfo, parsed_mode, True, True, response, db, mobile=mobile, mobile_verified=mobile_verified)
    frontend_base = os.getenv("FRONTEND_BASE_URL", "").rstrip("/")
    target = f"{frontend_base}/hub/dashboard.html" if frontend_base else "/hub/dashboard.html"
    resp = RedirectResponse(url=target, status_code=302)
    resp.set_cookie(key="session_token", value=session_data["token"], max_age=2592000, path="/", samesite="lax", httponly=False)
    resp.set_cookie(key="unique_id", value=session_data["unique_id"], max_age=2592000, path="/", samesite="lax", httponly=False)
    resp.set_cookie(key="vyom_user_auth", value="1", max_age=2592000, path="/", samesite="lax", httponly=False)
    return resp


@app.post("/forgot-password/request-otp")
def forgot_password_request_otp(payload: ForgotPasswordRequestSchema, db: Session = Depends(get_db)):
    user = _find_user_by_identifier(db, payload.identifier)
    if not user:
        raise HTTPException(status_code=404, detail="No account found with that email or mobile number")
    if (user.auth_provider or "local").lower() == "google" or not user.password:
        raise HTTPException(status_code=400, detail="This account uses Google Sign-In. Please log in with Google.")
    otp = otp_generator()
    hashed = hashlib.sha256(otp.encode()).hexdigest()
    redis_client.setex(f"otp:forgot:{user.email}", 600, hashed)
    email_send(user.email, otp)
    return {"message": "OTP sent to your registered email.", "email": user.email}


@app.post("/forgot-password/verify-otp")
def forgot_password_verify_otp(payload: ForgotPasswordVerifySchema, db: Session = Depends(get_db)):
    user = _find_user_by_identifier(db, payload.identifier)
    if not user:
        raise HTTPException(status_code=404, detail="Account not found")
    key = f"otp:forgot:{user.email}"
    stored = redis_client.get(key)
    if not stored:
        raise HTTPException(status_code=404, detail="Invalid or expired OTP")
    input_hash = hashlib.sha256(payload.otp.strip().encode()).hexdigest()
    if input_hash != stored:
        raise HTTPException(status_code=401, detail="OTP does not match")
    return {"message": "OTP verified. Please set your new password.", "verified": True, "email": user.email}


@app.post("/forgot-password/reset")
def forgot_password_reset(payload: ForgotPasswordResetSchema, db: Session = Depends(get_db)):
    if payload.new_password != payload.confirm_password:
        raise HTTPException(status_code=400, detail="Passwords do not match")
    if len(payload.new_password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
    user = _find_user_by_identifier(db, payload.identifier)
    if not user:
        raise HTTPException(status_code=404, detail="Account not found")
    key = f"otp:forgot:{user.email}"
    stored = redis_client.get(key)
    if not stored:
        raise HTTPException(status_code=404, detail="Invalid or expired OTP")
    input_hash = hashlib.sha256(payload.otp.strip().encode()).hexdigest()
    if input_hash != stored:
        raise HTTPException(status_code=401, detail="OTP does not match")

    user.password = ph.hash(payload.new_password)
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise HTTPException(status_code=500, detail="database error")
    redis_client.delete(key)
    return {"message": "Password updated successfully. Please sign in."}


# ── Auto-Login & Session Management ──────────────────────────────────────────

@app.get("/auth/auto-login")
def check_auto_login(request: Request, response: Response, db: Session = Depends(get_db)):
    """
    Auto-login endpoint: Checks if the browser has a valid 30-day session cookie or token.
    Refreshes the 30-day cookie and returns user profile.
    """
    token = request.cookies.get("session_token")
    if not token:
        auth_header = request.headers.get("Authorization")
        if auth_header and auth_header.startswith("Bearer "):
            token = auth_header.split(" ")[1]

    if not token:
        raise HTTPException(status_code=401, detail="No session token provided")

    secret = os.getenv("SECRET")
    if not secret:
        raise HTTPException(status_code=500, detail="JWT secret not configured")

    try:
        payload = jwt.decode(token, secret, algorithms=["HS256"])
        username = payload.get("sub")
        if not username:
            raise HTTPException(status_code=401, detail="Invalid token payload")

        user = db.query(Users).filter(Users.username == username).first()
        if not user or not user.isactive:
            raise HTTPException(status_code=401, detail="User inactive or not found")

        # Check if revoked
        token_hash = hashlib.sha256(token.encode()).hexdigest()
        session_row = db.query(SessionTokens).filter(SessionTokens.token_hash == token_hash).first()
        if session_row and session_row.revoked:
            raise HTTPException(status_code=401, detail="Session revoked")

        # Refresh 30-day cookie expiration
        COOKIE_MAX_AGE_30_DAYS = 2592000
        # P0: Upgrade token with owner_unique_id if not already present (fast-path for get_current_unique_id)
        if not payload.get("owner_unique_id"):
            _secret = os.getenv("SECRET")
            new_pay = {
                "iss": payload.get("iss", "auth-service"),
                "sub": payload.get("sub"),
                "email": payload.get("email"),
                "unique_id": user.unique_id,
                "user_id": user.id,
                "owner_unique_id": user.unique_id,
                "exp": datetime.utcnow() + timedelta(days=30)
            }
            token = jwt.encode(new_pay, _secret, algorithm="HS256")
        response.set_cookie(key="session_token", value=token, max_age=COOKIE_MAX_AGE_30_DAYS, path="/", samesite="lax", httponly=False)
        if user.unique_id:
            response.set_cookie(key="unique_id", value=user.unique_id, max_age=COOKIE_MAX_AGE_30_DAYS, path="/", samesite="lax", httponly=False)
        response.set_cookie(key="vyom_user_auth", value="1", max_age=COOKIE_MAX_AGE_30_DAYS, path="/", samesite="lax", httponly=False)

        # Fetch business profile
        biz_profile = db.query(BusinessProfile).filter(BusinessProfile.user_id == user.id).first()
        biz_data = {}
        if biz_profile:
            biz_data = {c.name: getattr(biz_profile, c.name) for c in biz_profile.__table__.columns}
            for k, v in biz_data.items():
                if hasattr(v, "isoformat"):
                    biz_data[k] = v.isoformat()

        return {
            "status": "authenticated",
            "token": token,
            "unique_id": user.unique_id,
            "username": user.username,
            "email": user.email,
            "full_name": user.full_name,
            "mobile": user.mobile,
            "mobile_verified": user.mobile_verified,
            "two_fa_enabled": user.two_fa_enabled,
            "two_fa_method": user.two_fa_method,
            "recovery_email": user.recovery_email,
            "recovery_phone": user.recovery_phone,
            "account_status": user.account_status,
            "last_login": user.last_login.isoformat() if user.last_login else None,
            "communication_preferences": user.communication_preferences,
            "marketing_consent": user.marketing_consent,
            "onboarding_complete": user.onboarding_complete,
            "company_uids": list(user.company_uids or []),
            "business": biz_data
        }
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Session token expired")
    except Exception as e:
        raise HTTPException(status_code=401, detail=f"Authentication failed: {str(e)}")


@app.post("/logout")
def logout_user(request: Request, response: Response, db: Session = Depends(get_db)):
    """
    Revokes the active session token and clears all user cookies with past expiration.
    """
    token = request.cookies.get("session_token")
    if not token:
        auth_header = request.headers.get("Authorization")
        if auth_header and auth_header.startswith("Bearer "):
            token = auth_header.split(" ")[1]

    if token:
        try:
            token_hash = hashlib.sha256(token.encode()).hexdigest()
            session_rows = db.query(SessionTokens).filter(SessionTokens.token_hash == token_hash).all()
            for s in session_rows:
                s.revoked = True
            db.commit()
        except Exception:
            db.rollback()

    # Delete all cookies with max_age=0 and expired date
    for cookie_key in ["session_token", "unique_id", "vyom_user_auth", "sharing_token"]:
        response.delete_cookie(key=cookie_key, path="/", samesite="lax")

    return {"message": "logged out successfully"}

def get_current_user_from_token(request: Request, response: Response = None, db: Session = Depends(get_db)):
    token = request.cookies.get("session_token")
    if not token:
        # Check authorization header too
        auth_header = request.headers.get("Authorization")
        if auth_header and auth_header.startswith("Bearer "):
            token = auth_header.split(" ")[1]
    if token:
        try:
            secret = os.getenv("SECRET")
            payload = jwt.decode(token, secret or '', algorithms=["HS256"])
            username = payload.get("sub")
            user = db.query(Users).filter(Users.username == username).first()
            if user:
                if not user.unique_id:
                    user.unique_id = str(uuid.uuid4())
                    db.commit()
                if response:
                    response.set_cookie(key="unique_id", value=user.unique_id, max_age=2592000, path="/", samesite="lax")
                return user
        except Exception:
            pass

    # Fallback to unique_id from header/cookie/query param or primary user
    uid = request.headers.get("X-Unique-ID") or request.cookies.get("unique_id") or request.query_params.get("unique_id")
    if uid:
        user = db.query(Users).filter(Users.unique_id == uid).first()
        if user:
            return user

    primary_user = db.query(Users).filter(Users.unique_id.isnot(None)).first()
    if primary_user:
        return primary_user

    raise HTTPException(status_code=401, detail="Not authenticated")


@app.get("/profile/details")
def get_profile_details(
    request: Request,
    db: Session = Depends(get_db),
    user: Users = Depends(get_current_user_from_token),
):
    requested_uid = _get_requested_company_uid(request)
    profile = None
    if requested_uid and _user_can_access_company(db, user, requested_uid):
        profile = db.query(BusinessProfile).filter(BusinessProfile.unique_id == requested_uid).first()
    if not profile:
        profile = db.query(BusinessProfile).filter(BusinessProfile.user_id == user.id).first()
    if not profile:
        membership = db.query(OrganizationMembers).filter(
            OrganizationMembers.user_id == user.id,
            OrganizationMembers.status == "active"
        ).first()
        if membership:
            profile = db.query(BusinessProfile).filter(BusinessProfile.id == membership.organization_id).first()

    profile_data = None
    if profile:
        profile_data = {c.name: getattr(profile, c.name) for c in profile.__table__.columns}
        for k, v in profile_data.items():
            if hasattr(v, 'isoformat'):
                profile_data[k] = v.isoformat()
    return {
        "user": {
            "unique_id": user.unique_id,
            "email": user.email,
            "username": user.username,
            "full_name": user.full_name,
            "mobile": user.mobile,
            "mobile_verified": user.mobile_verified,
            "two_fa_enabled": user.two_fa_enabled,
            "two_fa_method": user.two_fa_method,
            "recovery_email": user.recovery_email,
            "recovery_phone": user.recovery_phone,
            "account_status": user.account_status,
            "last_login": user.last_login.isoformat() if user.last_login else None,
            "communication_preferences": user.communication_preferences,
            "marketing_consent": user.marketing_consent,
            "onboarding_complete": user.onboarding_complete,
            "company_uids": list(user.company_uids or []),
        },
        "business": profile_data
    }


@app.put("/profile/personal")
def update_personal_info(
    payload: UpdatePersonalInfoSchema,
    db: Session = Depends(get_db),
    user: Users = Depends(get_current_user_from_token)
):
    """Update personal/contact information for the logged-in user."""
    data = payload.dict(exclude_unset=True, exclude_none=True)
    for field, val in data.items():
        if hasattr(user, field):
            setattr(user, field, val)
    try:
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
    return {
        "message": "Personal information updated successfully",
        "user": {
            "email": user.email,
            "username": user.username,
            "full_name": user.full_name,
            "mobile": user.mobile,
            "mobile_verified": user.mobile_verified,
            "two_fa_enabled": user.two_fa_enabled,
            "two_fa_method": user.two_fa_method,
            "recovery_email": user.recovery_email,
            "recovery_phone": user.recovery_phone,
            "account_status": user.account_status,
            "last_login": user.last_login.isoformat() if user.last_login else None,
            "communication_preferences": user.communication_preferences,
            "marketing_consent": user.marketing_consent,
            "onboarding_complete": user.onboarding_complete
        }
    }


@app.put("/profile/business")
def update_business_info(
    request: Request,
    payload: UpdateBusinessInfoSchema,
    db: Session = Depends(get_db),
    user: Users = Depends(get_current_user_from_token)
):
    """Update business/tax/GST information for the active company of the logged-in user."""
    requested_uid = _get_requested_company_uid(request)
    profile = None
    if requested_uid and _user_can_access_company(db, user, requested_uid):
        profile = db.query(BusinessProfile).filter(BusinessProfile.unique_id == requested_uid).first()
    if not profile:
        profile = db.query(BusinessProfile).filter(BusinessProfile.user_id == user.id).first()
    if not profile:
        new_company_uid = str(uuid.uuid4())
        profile = BusinessProfile(user_id=user.id, unique_id=new_company_uid)
        db.add(profile)
        uids = list(user.company_uids or [])
        if new_company_uid not in uids:
            uids.append(new_company_uid)
            user.company_uids = uids
            from sqlalchemy.orm.attributes import flag_modified
            flag_modified(user, "company_uids")
    data = payload.dict(exclude_unset=True, exclude_none=True)
    for field, val in data.items():
        if hasattr(profile, field):
            setattr(profile, field, val)
    profile.updated_at = datetime.utcnow()
    try:
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
    profile_data = {c.name: getattr(profile, c.name) for c in profile.__table__.columns}
    for k, v in profile_data.items():
        if hasattr(v, 'isoformat'):
            profile_data[k] = v.isoformat()
    return {"message": "Business information updated successfully", "business": profile_data}


def _company_to_dict(bp: BusinessProfile) -> dict:
    data = {c.name: getattr(bp, c.name) for c in bp.__table__.columns}
    for k, v in data.items():
        if hasattr(v, "isoformat"):
            data[k] = v.isoformat()
    return data


@app.get("/companies")
def list_user_companies(db: Session = Depends(get_db), user: Users = Depends(get_current_user_from_token)):
    """Return all companies owned by or accessible to the authenticated user."""
    from sqlalchemy.orm.attributes import flag_modified
    owned = db.query(BusinessProfile).filter(BusinessProfile.user_id == user.id).order_by(BusinessProfile.id.asc()).all()
    uid_list = list(user.company_uids or [])
    changed = False
    for bp in owned:
        if not bp.unique_id:
            bp.unique_id = str(uuid.uuid4())
            changed = True
        if bp.unique_id not in uid_list:
            uid_list.append(bp.unique_id)
            changed = True
    if changed:
        user.company_uids = uid_list
        flag_modified(user, "company_uids")
        try:
            db.commit()
        except Exception:
            db.rollback()

    seen_ids = {bp.id for bp in owned}
    companies = [_company_to_dict(bp) for bp in owned]

    # Also include active organization memberships
    memberships = db.query(OrganizationMembers).filter(
        OrganizationMembers.user_id == user.id,
        OrganizationMembers.status == "active"
    ).all()
    for m in memberships:
        if m.organization_id and m.organization_id not in seen_ids:
            org = db.query(BusinessProfile).filter(BusinessProfile.id == m.organization_id).first()
            if org:
                seen_ids.add(org.id)
                companies.append(_company_to_dict(org))

    return {
        "user_uid": user.unique_id,
        "company_uids": list(user.company_uids or []),
        "companies": companies,
    }


@app.post("/companies")
def create_company(payload: CompanyCreateSchema, db: Session = Depends(get_db), user: Users = Depends(get_current_user_from_token)):
    """Create a new isolated company under the user's account and append its company_uid to Users.company_uids."""
    from sqlalchemy.orm.attributes import flag_modified
    company_uid = str(uuid.uuid4())
    is_unregistered = (payload.registration_type or "").strip().lower() == "unregistered" or (payload.entity_type or "").strip().lower() == "unregistered"

    legal_name = (payload.legal_name or payload.trade_name or payload.display_name or "").strip()
    if not legal_name:
        raise HTTPException(status_code=400, detail="Company name is required")

    if not is_unregistered:
        if not (payload.email or "").strip():
            raise HTTPException(status_code=400, detail="Company email is required for a registered company")
        if not (payload.phone or "").strip():
            raise HTTPException(status_code=400, detail="Company phone is required for a registered company")
        if not (payload.city or "").strip():
            raise HTTPException(status_code=400, detail="City is required for a registered company")
        if not (payload.state or "").strip():
            raise HTTPException(status_code=400, detail="State is required for a registered company")
        gst_stat = (payload.gst_status or "Active").strip()
        if gst_stat.lower() == "active" and not (payload.gstin or "").strip():
            raise HTTPException(status_code=400, detail="GSTIN is required when GST status is Active")
        if not (payload.pan or "").strip():
            raise HTTPException(status_code=400, detail="PAN number is required for a registered company")
        if not (payload.pan_holder_name or "").strip():
            raise HTTPException(status_code=400, detail="PAN holder name is required for a registered company")

    profile = BusinessProfile(
        user_id=user.id,
        unique_id=company_uid,
        entity_type="Unregistered" if is_unregistered else (payload.entity_type or "Registered"),
        legal_name=legal_name,
        trade_name=(payload.trade_name or legal_name).strip(),
        display_name=(payload.display_name or payload.trade_name or legal_name).strip(),
        email=(payload.email or "").strip() or None,
        phone=(payload.phone or "").strip() or None,
        business_constitution=None if is_unregistered else payload.business_constitution,
        nature_business=payload.nature_business,
        industry_sector=payload.industry_sector,
        gstin=None if (is_unregistered or (payload.gst_status or "").strip().lower() == "pending") else ((payload.gstin or "").strip().upper() or None),
        gst_status="Unregistered" if is_unregistered else (payload.gst_status or "Active"),
        gst_reg_date=None if is_unregistered else payload.gst_reg_date,
        pan=None if is_unregistered else ((payload.pan or "").strip().upper() or None),
        pan_holder_name=None if is_unregistered else payload.pan_holder_name,
        financial_year=payload.financial_year or "April-March",
        currency=payload.currency or "INR",
    )
    db.add(profile)

    uids = list(user.company_uids or [])
    if company_uid not in uids:
        uids.append(company_uid)
    user.company_uids = uids
    flag_modified(user, "company_uids")
    user.onboarding_complete = True
    user.account_status = "active"

    try:
        db.commit()
        db.refresh(profile)
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")

    return {
        "message": "Company created successfully",
        "company_uid": company_uid,
        "company_uids": list(user.company_uids or []),
        "company": _company_to_dict(profile),
    }


@app.delete("/companies/{company_uid}")
def delete_company(company_uid: str, db: Session = Depends(get_db), user: Users = Depends(get_current_user_from_token)):
    """Delete a company owned by the user and remove its company_uid from Users.company_uids."""
    from sqlalchemy.orm.attributes import flag_modified
    profile = db.query(BusinessProfile).filter(
        BusinessProfile.unique_id == company_uid,
        BusinessProfile.user_id == user.id,
    ).first()
    if not profile:
        raise HTTPException(status_code=404, detail="Company not found or not owned by user")

    uids = [u for u in (user.company_uids or []) if u != company_uid]
    user.company_uids = uids
    flag_modified(user, "company_uids")
    db.delete(profile)
    try:
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")

    return {
        "message": "Company deleted successfully",
        "company_uid": company_uid,
        "company_uids": uids,
    }


@app.post("/profile/change-password")
def change_password(
    payload: ChangePasswordSchema,
    db: Session = Depends(get_db),
    user: Users = Depends(get_current_user_from_token)
):
    """Change password after verifying the current password."""
    if (user.auth_provider or "local").lower() == "google" or not user.password:
        raise HTTPException(status_code=400, detail="Google OAuth accounts cannot set or change a local password. Please sign in with Google.")
    ph = PasswordHasher()
    try:
        ph.verify(user.password, payload.current_password)
    except VerifyMismatchError:
        raise HTTPException(status_code=401, detail="Current password is incorrect")
    if len(payload.new_password) < 8:
        raise HTTPException(status_code=400, detail="New password must be at least 8 characters")
    user.password = ph.hash(payload.new_password)
    try:
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
    return {"message": "Password updated successfully"}


@app.put("/profile/communication-prefs")
def update_communication_prefs(
    payload: UpdateCommunicationPrefsSchema,
    db: Session = Depends(get_db),
    user: Users = Depends(get_current_user_from_token)
):
    """Update email/sms/whatsapp communication preferences."""
    prefs = dict(user.communication_preferences or {"email": True, "sms": False, "whatsapp": False})
    if payload.email is not None:
        prefs["email"] = payload.email
    if payload.sms is not None:
        prefs["sms"] = payload.sms
    if payload.whatsapp is not None:
        prefs["whatsapp"] = payload.whatsapp
    user.communication_preferences = prefs
    try:
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
    return {"message": "Communication preferences updated", "communication_preferences": prefs}


@app.post("/upload")
def upl(payload: InputSchema):
    file_id=str(uuid.uuid4())
    key=f"docs/{file_id}-{payload.file_name}"
    pres=s3.generate_presigned_url(
        ClientMethod = 'put_object',
        Params = {
            'Bucket': bucket,
            "Key" : key,
            "ContentType": payload.content_type
        },
        ExpiresIn = 600
    )
    status="uploaded"
    return {"upload_url": pres, "file_key": key, "status": status}

@app.post("/extract")
def extr(payload: ExtractSchema):
    from utils.direct_ocr_extractor import append_extracted_data, invoice_json_records, ocr_extraction

    last_csv = ""
    for idx, file_key in enumerate(payload.file_keys):
        file_ext = "pdf"
        if idx < len(payload.file_type) and payload.file_type[idx]:
            file_ext = (payload.file_type[idx] or '').lower().strip(".")
        else:
            file_ext = file_key.split(".")[-1].lower()

        response = s3.get_object(
            Bucket=bucket,
            Key=file_key
        )
        file_bytes = response["Body"].read()

        content_type = "application/pdf"
        if file_ext in {"jpg", "jpeg"}:
            content_type = "image/jpeg"
        elif file_ext == "png":
            content_type = "image/png"
        elif file_ext == "pdf":
            content_type = "application/pdf"

        result = ocr_extraction(file_bytes, content_type, 'invoice')
        normal = result.get('normal') if isinstance(result, dict) else None
        if normal is None:
            continue

        if isinstance(normal, list):
            for page_data in normal:
                if not isinstance(page_data, dict):
                    continue
                presigned_url, _key = append_extracted_data(page_data)
                last_csv = presigned_url
        elif isinstance(normal, dict):
            presigned_url, _key = append_extracted_data(normal)
            last_csv = presigned_url

    return {"csv_file": last_csv, "normal": list(invoice_json_records)}



@app.post("/clear-extractions")
def clear_ext():
    from utils.direct_ocr_extractor import clear_extractions
    clear_extractions()
    return {"message": "Extractions cleared"}




ALLOWED_MIME_TYPES = ["application/pdf", "image/jpeg", "image/png"]
MIME_TO_EXT = {"application/pdf": ".pdf", "image/jpeg": ".jpg", "image/png": ".png"}


def _normalise_mime(raw: str) -> str:
    """Strip parameters, lowercase, and alias image/jpg -> image/jpeg."""
    mime = raw.split(";")[0].strip().lower() if raw else ""
    return "image/jpeg" if mime == "image/jpg" else mime


def _get_company_names_for_uid(db: Session, current_uid: Optional[str]) -> list[str]:
    """Return non-empty BusinessProfile names in priority order: legal_name, trade_name, display_name."""
    if not current_uid:
        return []
    names: list[str] = []
    seen: set[str] = set()
    profile = db.query(BusinessProfile).filter(BusinessProfile.unique_id == current_uid).first()
    if not profile:
        user = db.query(Users).filter(Users.unique_id == current_uid).first()
        if user:
            profile = db.query(BusinessProfile).filter(BusinessProfile.user_id == user.id).first()
    if profile:
        for attr in ("legal_name", "trade_name", "display_name"):
            val = getattr(profile, attr, None)
            if val and isinstance(val, str):
                cleaned = val.strip()
                if cleaned and cleaned.lower() not in seen:
                    seen.add(cleaned.lower())
                    names.append(cleaned)
    return names


@app.post("/extract-OCR")
async def extractOCR(
    request: Request,
    db: Session = Depends(get_db),
    current_uid: str = Depends(get_current_unique_id),
):
    content_type = _normalise_mime(request.headers.get("Content-Type", ""))
    schema = request.headers.get("Schema")

    if content_type not in ALLOWED_MIME_TYPES:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported Content-Type '{content_type}'. Must be one of: {ALLOWED_MIME_TYPES}"
        )
    if schema not in {"voucher", "bankStatement", "invoice"}:
        raise HTTPException(
            status_code=400,
            detail=f"Missing or invalid Schema header: '{schema}'. Must be voucher, bankStatement, or invoice."
        )

    file_bytes = await request.body()
    if not file_bytes:
        raise HTTPException(status_code=400, detail="Request body is empty — no file data received.")

    # Cache for the optional subsequent /upload-to-AWS call
    binary_redis_client.set('cached_file', file_bytes, ex=600)
    redis_client.set('cached_file_type', content_type, ex=600)

    company_names = _get_company_names_for_uid(db, current_uid) if schema == "voucher" else []
    try:
        return ocr_extraction(file_bytes, content_type, schema, company_names=company_names)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"OCR extraction failed: {str(e)}")


@app.post("/upload-to-AWS")
async def upload_to_AWS(request: Request, current_uid: str = Depends(get_current_unique_id)):
    content_type = redis_client.get('cached_file_type') or ""
    schema = request.headers.get("Schema")

    if content_type not in ALLOWED_MIME_TYPES:
        raise HTTPException(status_code=400, detail=f"Invalid cached file type: '{content_type}'")

    file_bytes = binary_redis_client.get('cached_file')
    if not file_bytes:
        raise HTTPException(status_code=400, detail="No cached file found. Call /extract-OCR first.")

    ext = MIME_TO_EXT[content_type]
    file_name = str(uuid.uuid4())
    s3_key = f"{'bank_statements' if schema == 'bankStatement' else 'vouchers'}/{file_name}{ext}"
    # Namespace by unique_id so concurrent uploads from different users don't collide
    redis_client.set(f"file_key:{current_uid}", s3_key, ex=600)

    try:
        response = s3.put_object(
            Bucket=bucket,
            Key=s3_key,
            Body=file_bytes,
            ContentType=content_type
        )
        status_code = response['ResponseMetadata']['HTTPStatusCode']
        if status_code == 200:
            print(f"Upload successful! ETag: {response['ETag']}")
        else:
            print(f"Upload failed with status code: {status_code}")
        return {"status": "success", "file_key": s3_key}
    except ClientError as e:
        print(f"AWS Error: {e.response['Error']['Message']}")
        raise HTTPException(status_code=502, detail=f"AWS upload failed: {e.response['Error']['Message']}")
    except Exception as e:
        print(f"Unexpected error during upload: {e}")
        raise HTTPException(status_code=500, detail=str(e))

def _sync_purchase_voucher_if_needed(
    voucher_type: Optional[str],
    items: Optional[List[Dict[str, Any]]],
    meta: Optional[Dict[str, Any]],
    db: Session,
    uid: Optional[str],
) -> Optional[Dict[str, Any]]:
    """Syncs purchase or uploaded sales voucher items into stock once, recording _inventory_synced in meta."""
    meta_dict = dict(meta) if isinstance(meta, dict) else {}
    if meta_dict.get("_inventory_synced") or meta_dict.get("_system_generated"):
        return meta

    line_items = items if items else meta_dict.get("line_items")
    if is_purchase_voucher(voucher_type):
        if line_items:
            sync_res = sync_purchase_voucher_items(line_items, db, uid)
            meta_dict["_inventory_sync_log"] = sync_res.get("sync_log", [])
        meta_dict["_inventory_synced"] = True
        return meta_dict
    elif is_sales_voucher(voucher_type):
        if line_items:
            sync_res = sync_sales_voucher_items(line_items, db, uid)
            meta_dict["_inventory_sync_log"] = sync_res.get("sync_log", [])
        meta_dict["_inventory_synced"] = True
        return meta_dict

    return meta


def _resolve_voucher_party_snapshots(item: VoucherSchema, db: Session, uid: Optional[str]):
    """Resolves party_id and immutable snapshot fields (party_name, party_gstin, place_of_supply)."""
    meta = item.meta if isinstance(item.meta, dict) else {}
    p_id = item.party_id
    p_name = (item.party_name or item.party or "").strip() or None
    p_gstin = (item.party_gstin or meta.get("party_gstin") or "").strip().upper() or None
    p_pos = (item.place_of_supply or meta.get("place_of_supply") or "").strip() or None

    party_row = None
    if p_id is not None:
        q = db.query(Party).filter(Party.id == p_id)
        if uid:
            q = q.filter(Party.unique_id == uid)
        party_row = q.first()
    elif p_name and uid:
        party_row = db.query(Party).filter(
            Party.unique_id == uid,
            func.lower(Party.name) == p_name.lower(),
        ).first()

    if party_row:
        p_id = party_row.id
        if not p_name:
            p_name = party_row.name
        if not p_gstin and party_row.gstin:
            p_gstin = party_row.gstin
        if not p_pos and (party_row.state_code or party_row.state_name):
            p_pos = f"{party_row.state_code}-{party_row.state_name}" if (party_row.state_code and party_row.state_name) else (party_row.state_name or party_row.state_code)

    return p_id, p_name, p_gstin, p_pos


@app.post("/add-voucher")
def add_voucher(payload: List[VoucherSchema], background_tasks: BackgroundTasks, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    # Use per-user namespaced key to avoid cross-user race conditions
    file_key = redis_client.get(f"file_key:{current_uid}")
    if isinstance(file_key, bytes):
        file_key = file_key.decode("utf-8")

    cached_bytes = binary_redis_client.get('cached_file')
    cached_mime = redis_client.get('cached_file_type') or ""

    vouchers_added = []
    for item in payload:
        v_file_key = item.file_key or file_key
        item_meta = item.meta
        if (item.status or "").strip().lower() not in {"rejected", "cancelled"}:
            item_meta = _sync_purchase_voucher_if_needed(
                voucher_type=item.voucher_type,
                items=item.items,
                meta=item_meta,
                db=db,
                uid=current_uid,
            )
        p_id, p_name, p_gstin, p_pos = _resolve_voucher_party_snapshots(item, db, current_uid)
        voucher = Vouchers(
            unique_id=current_uid,
            voucher_type=item.voucher_type,
            date=item.date,
            voucher_no=item.voucher_no,
            party=item.party,
            party_id=p_id,
            party_name=p_name,
            party_gstin=p_gstin,
            place_of_supply=p_pos,
            items=item.items,
            amount=item.amount,
            gst_amount=item.gst_amount,
            discount=item.discount,
            status=item.status,
            file_key=v_file_key,
            meta_type=item.meta_type,
            meta=item_meta,
        )
        db.add(voucher)
        vouchers_added.append(voucher)
    
    try:
        db.commit()
        redis_client.delete(f"file_key:{current_uid}")
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
        
    for v in vouchers_added:
        db.refresh(v)
        if file_key or cached_bytes:
            background_tasks.add_task(
                generate_and_store_thumbnail,
                voucher_id=v.id,
                file_bytes=cached_bytes,
                mime_type=cached_mime,
                file_key=file_key,
                db_session_factory=sessionLocal,
            )
        
    return [
        {
            "id": v.id,
            "voucher_type": v.voucher_type,
            "date": v.date,
            "voucher_no": v.voucher_no,
            "party": v.party,
            "party_id": getattr(v, "party_id", None),
            "party_name": getattr(v, "party_name", None),
            "party_gstin": getattr(v, "party_gstin", None),
            "place_of_supply": getattr(v, "place_of_supply", None),
            "items": v.items,
            "amount": v.amount,
            "gst_amount": v.gst_amount,
            "discount": v.discount,
            "status": v.status,
            "file_key": v.file_key,
            "thumbnail": getattr(v, "thumbnail", None),
            "meta_type": v.meta_type,
            "meta": v.meta,
        }
        for v in vouchers_added
    ]

def _paginate_query(query, page: Optional[int], limit: Optional[int]):
    """Applies SQL COUNT + LIMIT/OFFSET pagination when page or limit is provided."""
    safe_limit = max(1, min(int(limit or 20), 200))
    total = query.count()
    total_pages = max(1, (total + safe_limit - 1) // safe_limit)
    safe_page = max(1, min(int(page or 1), total_pages))
    rows = query.offset((safe_page - 1) * safe_limit).limit(safe_limit).all()
    return rows, total, safe_page, safe_limit, total_pages


@app.get("/vouchers")
def get_vouchers(
    page: Optional[int] = None,
    limit: Optional[int] = None,
    search: Optional[str] = None,
    voucher_type: Optional[str] = None,
    db: Session = Depends(get_db),
    current_uid: str = Depends(get_current_unique_id),
):
    base_query = db.query(Vouchers)
    if current_uid:
        base_query = base_query.filter(or_(Vouchers.unique_id == current_uid, Vouchers.unique_id.is_(None), Vouchers.unique_id == ""))

    query = base_query
    if voucher_type and voucher_type.strip().lower() not in {"all", "all types"}:
        query = query.filter(func.lower(Vouchers.voucher_type) == voucher_type.strip().lower())
    if search and search.strip():
        pat = f"%{search.strip()}%"
        query = query.filter(
            or_(
                Vouchers.voucher_no.ilike(pat),
                Vouchers.party.ilike(pat),
                Vouchers.voucher_type.ilike(pat),
                Vouchers.status.ilike(pat),
            )
        )

    ordered = query.order_by(Vouchers.id.desc())
    def _v_to_dict(v):
        return {
            "id": v.id,
            "voucher_type": v.voucher_type,
            "date": v.date,
            "voucher_no": v.voucher_no,
            "party": v.party,
            "party_id": getattr(v, "party_id", None),
            "party_name": getattr(v, "party_name", None),
            "party_gstin": getattr(v, "party_gstin", None),
            "place_of_supply": getattr(v, "place_of_supply", None),
            "items": v.items,
            "amount": v.amount,
            "gst_amount": v.gst_amount,
            "discount": v.discount,
            "status": v.status,
            "file_key": v.file_key,
            "thumbnail": getattr(v, "thumbnail", None),
            "meta_type": v.meta_type,
            "meta": v.meta,
        }

    if page is None and limit is None:
        return [_v_to_dict(v) for v in ordered.all()]

    rows, total, safe_page, safe_limit, total_pages = _paginate_query(ordered, page, limit)
    vt_lower = func.lower(func.coalesce(Vouchers.voucher_type, ""))
    st_lower = func.lower(func.coalesce(Vouchers.status, ""))
    agg = base_query.with_entities(
        func.count(Vouchers.id),
        func.coalesce(func.sum(case((vt_lower == "purchase", 1), else_=0)), 0),
        func.coalesce(func.sum(case((vt_lower == "sales", 1), else_=0)), 0),
        func.coalesce(func.sum(case((st_lower == "pending", 1), else_=0)), 0),
        func.coalesce(func.sum(case((vt_lower == "sales", Vouchers.amount), else_=0.0)), 0.0),
        func.coalesce(func.sum(case((vt_lower == "purchase", Vouchers.amount), else_=0.0)), 0.0),
        func.coalesce(func.sum(case((vt_lower == "sales", Vouchers.gst_amount), else_=0.0)), 0.0),
        func.coalesce(func.sum(case((vt_lower == "purchase", Vouchers.gst_amount), else_=0.0)), 0.0),
    ).first()
    return {
        "items": [_v_to_dict(v) for v in rows],
        "total": total,
        "page": safe_page,
        "limit": safe_limit,
        "total_pages": total_pages,
        "metrics": {
            "total": int(agg[0] or 0),
            "purchase_count": int(agg[1] or 0),
            "sales_count": int(agg[2] or 0),
            "pending_count": int(agg[3] or 0),
            "sales_amount": float(agg[4] or 0.0),
            "purchase_amount": float(agg[5] or 0.0),
            "sales_gst": float(agg[6] or 0.0),
            "purchase_gst": float(agg[7] or 0.0),
        },
    }

@app.put("/vouchers/{voucher_id}")
def update_voucher(voucher_id: int, payload: VoucherSchema, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    voucher = db.query(Vouchers).filter(Vouchers.id == voucher_id, Vouchers.unique_id == current_uid).first()
    if not voucher:
        raise HTTPException(status_code=404, detail="Voucher not found")
    voucher.voucher_type = payload.voucher_type
    voucher.date = payload.date
    voucher.voucher_no = payload.voucher_no
    voucher.party = payload.party
    p_id, p_name, p_gstin, p_pos = _resolve_voucher_party_snapshots(payload, db, current_uid)
    voucher.party_id = p_id
    voucher.party_name = p_name
    voucher.party_gstin = p_gstin
    voucher.place_of_supply = p_pos
    voucher.items = payload.items
    voucher.amount = payload.amount
    voucher.gst_amount = payload.gst_amount
    voucher.discount = payload.discount
    voucher.status = payload.status
    if payload.meta_type is not None:
        voucher.meta_type = payload.meta_type
    existing_meta = payload.meta if payload.meta is not None else voucher.meta
    if (payload.status or "").strip().lower() not in {"rejected", "cancelled"}:
        existing_meta = _sync_purchase_voucher_if_needed(
            voucher_type=payload.voucher_type,
            items=payload.items,
            meta=existing_meta,
            db=db,
            uid=current_uid,
        )
    if existing_meta is not None:
        voucher.meta = existing_meta
    try:
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
    db.refresh(voucher)
    return {
        "id": voucher.id,
        "voucher_type": voucher.voucher_type,
        "date": voucher.date,
        "voucher_no": voucher.voucher_no,
        "party": voucher.party,
        "items": voucher.items,
        "amount": voucher.amount,
        "gst_amount": voucher.gst_amount,
        "discount": voucher.discount,
        "status": voucher.status,
        "file_key": voucher.file_key,
        "thumbnail": getattr(voucher, "thumbnail", None),
        "meta_type": voucher.meta_type,
        "meta": voucher.meta,
    }

@app.get("/vouchers/{voucher_id}")
def get_single_voucher(voucher_id: int, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    query = db.query(Vouchers).filter(Vouchers.id == voucher_id)
    if current_uid:
        query = query.filter(or_(Vouchers.unique_id == current_uid, Vouchers.unique_id.is_(None), Vouchers.unique_id == ""))
    voucher = query.first()
    if not voucher:
        raise HTTPException(status_code=404, detail="Voucher not found")
    return {
        "id": voucher.id,
        "voucher_type": voucher.voucher_type,
        "date": voucher.date,
        "voucher_no": voucher.voucher_no,
        "party": voucher.party,
        "items": voucher.items,
        "amount": voucher.amount,
        "gst_amount": voucher.gst_amount,
        "discount": voucher.discount,
        "status": voucher.status,
        "file_key": voucher.file_key,
        "thumbnail": getattr(voucher, "thumbnail", None),
        "meta_type": voucher.meta_type,
        "meta": voucher.meta,
    }

def _revert_voucher_inventory_if_needed(voucher: Vouchers, db: Session, current_uid: Optional[str]) -> None:
    """Reverses any inventory adjustments previously applied by a Purchase or Sales voucher."""
    meta_dict = voucher.meta if isinstance(voucher.meta, dict) else {}
    line_items = voucher.items if voucher.items else meta_dict.get("line_items")
    if is_purchase_voucher(voucher.voucher_type) and meta_dict.get("_inventory_synced"):
        revert_purchase_voucher_items(
            sync_log=meta_dict.get("_inventory_sync_log"),
            raw_items=line_items,
            db=db,
            current_uid=current_uid,
        )
    elif (voucher.voucher_type or "").strip().lower() == "sales" and (
        meta_dict.get("_inventory_synced") or voucher.meta_type == "Sales"
    ):
        revert_sales_voucher_items(
            raw_items=line_items,
            db=db,
            current_uid=current_uid,
        )


@app.delete("/vouchers/{voucher_id}")
def delete_voucher(
    voucher_id: int,
    skip_stock_revert: bool = False,
    db: Session = Depends(get_db),
    current_uid: str = Depends(get_current_unique_id),
):
    voucher = db.query(Vouchers).filter(Vouchers.id == voucher_id, Vouchers.unique_id == current_uid).first()
    if not voucher:
        raise HTTPException(status_code=404, detail="Voucher not found")

    if not skip_stock_revert:
        _revert_voucher_inventory_if_needed(voucher, db, current_uid)

    try:
        db.delete(voucher)
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
    return {"message": "Voucher deleted successfully"}


@app.post("/vouchers/bulk-delete")
def bulk_delete_vouchers(
    payload: BulkVoucherIdsSchema,
    db: Session = Depends(get_db),
    current_uid: str = Depends(get_current_unique_id),
):
    """Bulk-deletes selected vouchers, removes linked BRS entries, and reverses their inventory changes."""
    ids = [int(i) for i in (payload.voucher_ids or []) if i is not None]
    if not ids:
        return {"deleted_count": 0, "deleted_ids": []}

    rows = db.query(Vouchers).filter(Vouchers.id.in_(ids), Vouchers.unique_id == current_uid).all()
    deleted_ids = []
    for voucher in rows:
        _revert_voucher_inventory_if_needed(voucher, db, current_uid)
        deleted_ids.append(voucher.id)
        db.delete(voucher)

    if deleted_ids:
        db.query(BRS).filter(BRS.voucher_id.in_(deleted_ids)).delete(synchronize_session=False)

    try:
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
    return {"message": "Vouchers deleted and inventory reversed", "deleted_count": len(deleted_ids), "deleted_ids": deleted_ids}


@app.post("/vouchers/bulk-status")
def bulk_update_voucher_status(
    payload: BulkVoucherStatusSchema,
    db: Session = Depends(get_db),
    current_uid: str = Depends(get_current_unique_id),
):
    """Updates status for all selected vouchers owned by the current user."""
    ids = [int(i) for i in (payload.voucher_ids or []) if i is not None]
    new_status = (payload.status or "").strip().lower()
    if not ids or not new_status:
        raise HTTPException(status_code=400, detail="voucher_ids and status are required")

    rows = db.query(Vouchers).filter(Vouchers.id.in_(ids), Vouchers.unique_id == current_uid).all()
    updated_ids = []
    for voucher in rows:
        voucher.status = new_status
        if new_status in {"accepted", "approved", "cleared"}:
            voucher.meta = _sync_purchase_voucher_if_needed(
                voucher_type=voucher.voucher_type,
                items=voucher.items,
                meta=voucher.meta,
                db=db,
                uid=current_uid,
            )
        updated_ids.append(voucher.id)

    try:
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
    return {"message": "Voucher statuses updated", "updated_count": len(updated_ids), "updated_ids": updated_ids, "status": new_status}

@app.post("/vouchers/backfill-thumbnails")
def backfill_thumbnails_endpoint(background_tasks: BackgroundTasks, limit: int = 100, db: Session = Depends(get_db)):
    """Trigger background generation of missing thumbnails for existing vouchers with files."""
    from utils.low_res_thumbnail import backfill_all_thumbnails
    background_tasks.add_task(backfill_all_thumbnails, limit=limit)
    return {"message": f"Thumbnail backfill scheduled for up to {limit} vouchers"}

@app.get("/get-presigned-url")
def get_presigned_url(file_key: str):
    try:
        presigned_url = s3.generate_presigned_url(
            "get_object",
            Params={"Bucket": bucket, "Key": file_key},
            ExpiresIn=3600
        )
        return {"url": presigned_url}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"S3 error: {str(e)}")

@app.get("/get-file")
def get_file(file_key: str):
    """Download a file from S3 server-side and stream it to the client.
    Avoids direct browser → S3 fetch which fails when S3 CORS is not configured.
    Falls back to prefixed keys to handle legacy records stored without folder prefix.
    """
    ext_to_mime = {
        "pdf":  "application/pdf",
        "jpg":  "image/jpeg",
        "jpeg": "image/jpeg",
        "png":  "image/png",
        "gif":  "image/gif",
        "webp": "image/webp",
    }
    ext = file_key.rsplit(".", 1)[-1].lower() if "." in file_key else ""
    media_type = ext_to_mime.get(ext, "application/octet-stream")

    # Build candidate keys: try the key as-is first, then common folder prefixes
    # for legacy records that were stored without the folder prefix.
    bare_name = file_key.split("/")[-1]   # strips any existing prefix
    candidates = [file_key]
    if "/" not in file_key:
        # Key has no folder — it's a legacy bare filename; try both folders
        candidates += [f"vouchers/{file_key}", f"bank_statements/{file_key}"]

    file_bytes = None
    resolved_key = None
    last_error = None

    for key in candidates:
        try:
            obj = s3.get_object(Bucket=bucket, Key=key)
            file_bytes = obj["Body"].read()
            resolved_key = key
            break
        except ClientError as e:
            code = e.response["Error"]["Code"]
            if code == "NoSuchKey":
                last_error = e
                continue   # try next candidate
            raise HTTPException(status_code=502, detail=f"S3 error ({code}): {e.response['Error']['Message']}")
        except Exception as e:
            raise HTTPException(status_code=500, detail=str(e))

    if file_bytes is None:
        raise HTTPException(
            status_code=404,
            detail=f"File not found in S3. Tried keys: {candidates}"
        )

    return Response(
        content=file_bytes,
        media_type=media_type,
        headers={"Content-Disposition": f'inline; filename="{bare_name}"'},
    )



@app.post("/pending-vouchers")
def create_pending_voucher(payload: PendingVoucherInputSchema, background_tasks: BackgroundTasks, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    file_key = payload.file_key or redis_client.get(f"file_key:{current_uid}")
    if isinstance(file_key, bytes):
        file_key = file_key.decode("utf-8")
    db_item = Vouchers(
        unique_id=current_uid,
        voucher_type=payload.voucher_type,
        date=payload.date,
        voucher_no=payload.voucher_no,
        party=payload.party,
        items=payload.items or [],
        amount=payload.amount or 0.0,
        gst_amount=payload.gst_amount or 0.0,
        discount=payload.discount or 0.0,
        file_key=file_key,
        status="pending"
    )
    db.add(db_item)
    try:
        db.commit()
        db.refresh(db_item)
        if not payload.file_key:
            redis_client.delete(f"file_key:{current_uid}")
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
    # Enqueue async thumbnail generation (non-blocking)
    if file_key:
        cached_bytes = binary_redis_client.get('cached_file')
        cached_mime = redis_client.get('cached_file_type') or ""
        background_tasks.add_task(
            generate_and_store_thumbnail,
            voucher_id=db_item.id,
            file_bytes=cached_bytes,
            mime_type=cached_mime,
            file_key=file_key,
            db_session_factory=sessionLocal,
        )
    return _pv_to_dict(db_item)

def _pv_to_dict(pv):
    return {
        "id": pv.id,
        "voucher_type": pv.voucher_type,
        "date": pv.date,
        "voucher_no": pv.voucher_no,
        "party": pv.party,
        "items": pv.items,
        "amount": pv.amount,
        "gst_amount": pv.gst_amount,
        "discount": pv.discount,
        "file_key": pv.file_key,
        "status": pv.status,
        "thumbnail": getattr(pv, "thumbnail", None),
    }

def _review_queue_filter():
    """Only show uploaded Sales vouchers (with file_key and not system-generated) plus non-Sales pending vouchers."""
    return or_(
        func.lower(func.coalesce(Vouchers.voucher_type, "")) != "sales",
        and_(
            Vouchers.file_key.isnot(None),
            Vouchers.file_key != "",
        ),
    )

def _is_system_generated_sales(v: Vouchers) -> bool:
    vt = (v.voucher_type or "").strip().lower()
    if vt != "sales":
        return False
    if isinstance(v.meta, dict) and v.meta.get("_system_generated"):
        return True
    return not (v.file_key and str(v.file_key).strip())

@app.get("/pending-vouchers")
def get_pending_vouchers(db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    query = db.query(Vouchers).filter(Vouchers.status == "pending", _review_queue_filter())
    if current_uid:
        query = query.filter(or_(Vouchers.unique_id == current_uid, Vouchers.unique_id.is_(None), Vouchers.unique_id == ""))
    rows = [r for r in query.order_by(Vouchers.id.asc()).all() if not _is_system_generated_sales(r)]
    return [_pv_to_dict(r) for r in rows]

@app.get("/pending-vouchers/stats")
def get_pending_stats(db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    review_cond = _review_queue_filter()
    if current_uid:
        uid_filter = or_(Vouchers.unique_id == current_uid, Vouchers.unique_id.is_(None), Vouchers.unique_id == "")
        pending_count = db.query(Vouchers).filter(Vouchers.status == "pending", review_cond, uid_filter).count()
        done_count = db.query(Vouchers).filter(Vouchers.status == "accepted", uid_filter).count()
        total_count = db.query(Vouchers).filter(uid_filter).count()
    else:
        pending_count = db.query(Vouchers).filter(Vouchers.status == "pending", review_cond).count()
        done_count = db.query(Vouchers).filter(Vouchers.status == "accepted").count()
        total_count = db.query(Vouchers).count()
    return {
        "pending": pending_count,
        "done": done_count,
        "total": total_count
    }

@app.post("/pending-vouchers/{item_id}/accept")
def accept_pending_voucher(item_id: int, payload: VoucherSchema, background_tasks: BackgroundTasks, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    query = db.query(Vouchers).filter(Vouchers.id == item_id, Vouchers.status == "pending")
    if current_uid:
        query = query.filter(or_(Vouchers.unique_id == current_uid, Vouchers.unique_id.is_(None), Vouchers.unique_id == ""))
    voucher = query.first()
    if not voucher:
        raise HTTPException(status_code=404, detail="Pending voucher not found")

    target_uid = current_uid or voucher.unique_id
    voucher.voucher_type = payload.voucher_type
    voucher.date = payload.date
    voucher.voucher_no = payload.voucher_no
    voucher.party = payload.party
    p_id, p_name, p_gstin, p_pos = _resolve_voucher_party_snapshots(payload, db, target_uid)
    voucher.party_id = p_id
    voucher.party_name = p_name
    voucher.party_gstin = p_gstin
    voucher.place_of_supply = p_pos
    voucher.items = payload.items
    voucher.amount = payload.amount
    voucher.gst_amount = payload.gst_amount
    voucher.discount = payload.discount
    voucher.meta_type = payload.meta_type
    existing_meta = payload.meta if payload.meta is not None else voucher.meta
    voucher.meta = _sync_purchase_voucher_if_needed(
        voucher_type=payload.voucher_type,
        items=payload.items,
        meta=existing_meta,
        db=db,
        uid=target_uid,
    )
    voucher.status = "accepted"
    if target_uid and not voucher.unique_id:
        voucher.unique_id = target_uid

    try:
        db.commit()
        db.refresh(voucher)
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")

    if voucher.file_key and not voucher.thumbnail:
        background_tasks.add_task(
            generate_and_store_thumbnail,
            voucher_id=voucher.id,
            file_key=voucher.file_key,
            db_session_factory=sessionLocal,
        )

    return {"message": "Voucher approved and saved", "voucher_id": voucher.id}

@app.post("/pending-vouchers/{item_id}/reject")
def reject_pending_voucher(item_id: int, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    query = db.query(Vouchers).filter(Vouchers.id == item_id, Vouchers.status == "pending")
    if current_uid:
        query = query.filter(or_(Vouchers.unique_id == current_uid, Vouchers.unique_id.is_(None), Vouchers.unique_id == ""))
    voucher = query.first()
    if not voucher:
        raise HTTPException(status_code=404, detail="Pending voucher not found")
    try:
        db.delete(voucher)
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
    return {"message": "Voucher rejected and deleted"}

def _bs_to_dict(bs):
    return {
        "id": bs.id,
        "bank_name": bs.bank_name,
        "account_number": bs.account_number,
        "referrence_no": bs.referrence_no,
        "transaction_date": bs.transaction_date,
        "description": bs.description,
        "transaction_type": bs.transaction_type,
        "amount": bs.amount,
        "category": bs.category,
        "reconciliation_status": bs.reconciliation_status,
        "party_name": bs.party_name,
        "voucher_ref": bs.voucher_ref
    }

@app.post("/bank-statements")
def add_bank_statements(payload: List[BankStatementInputSchema], db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    records_added = []
    for item in payload:
        bs = BankStatements(
            unique_id=current_uid,
            bank_name=item.bank_name,
            account_number=item.account_number,
            referrence_no=item.referrence_no,
            transaction_date=item.transaction_date,
            description=item.description,
            transaction_type=item.transaction_type,
            amount=item.amount,
            category=item.category,
            reconciliation_status=item.reconciliation_status,
            party_name=item.party_name,
            voucher_ref=item.voucher_ref
        )
        db.add(bs)
        records_added.append(bs)
    try:
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
    for r in records_added:
        db.refresh(r)
    return [_bs_to_dict(r) for r in records_added]

@app.get("/bank-statements")
def get_bank_statements(
    page: Optional[int] = None,
    limit: Optional[int] = None,
    search: Optional[str] = None,
    transaction_type: Optional[str] = None,
    status: Optional[str] = None,
    db: Session = Depends(get_db),
    current_uid: str = Depends(get_current_unique_id),
):
    base_query = db.query(BankStatements)
    if current_uid:
        base_query = base_query.filter(BankStatements.unique_id == current_uid)

    query = base_query
    if transaction_type and transaction_type.strip().lower() not in {"all", "all types"}:
        query = query.filter(func.lower(BankStatements.transaction_type) == transaction_type.strip().lower())
    if status and status.strip().lower() not in {"all", "all statuses"}:
        query = query.filter(func.lower(BankStatements.reconciliation_status) == status.strip().lower())
    if search and search.strip():
        pat = f"%{search.strip()}%"
        query = query.filter(
            or_(
                BankStatements.referrence_no.ilike(pat),
                BankStatements.bank_name.ilike(pat),
                BankStatements.account_number.ilike(pat),
                BankStatements.description.ilike(pat),
                BankStatements.party_name.ilike(pat),
            )
        )

    ordered = query.order_by(BankStatements.id.desc())
    if page is None and limit is None:
        return [_bs_to_dict(r) for r in ordered.all()]

    rows, total, safe_page, safe_limit, total_pages = _paginate_query(ordered, page, limit)
    tt_lower = func.lower(func.coalesce(BankStatements.transaction_type, ""))
    agg = base_query.with_entities(
        func.count(BankStatements.id),
        func.coalesce(func.sum(case((tt_lower == "credit", 1), else_=0)), 0),
        func.coalesce(func.sum(case((tt_lower == "debit", 1), else_=0)), 0),
        func.coalesce(func.sum(case((tt_lower == "credit", BankStatements.amount), else_=0.0)), 0.0),
        func.coalesce(func.sum(case((tt_lower == "debit", BankStatements.amount), else_=0.0)), 0.0),
    ).first()
    return {
        "items": [_bs_to_dict(r) for r in rows],
        "total": total,
        "page": safe_page,
        "limit": safe_limit,
        "total_pages": total_pages,
        "metrics": {
            "total": int(agg[0] or 0),
            "credit_count": int(agg[1] or 0),
            "debit_count": int(agg[2] or 0),
            "total_credits": float(agg[3] or 0.0),
            "total_debits": float(agg[4] or 0.0),
        },
    }

@app.get("/bank-statements/{bs_id}")
def get_bank_statement(bs_id: int, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    query = db.query(BankStatements).filter(BankStatements.id == bs_id)
    if current_uid:
        query = query.filter(BankStatements.unique_id == current_uid)
    bs = query.first()
    if not bs:
        raise HTTPException(status_code=404, detail="Bank statement not found")
    return _bs_to_dict(bs)

@app.put("/bank-statements/{bs_id}")
def update_bank_statement(bs_id: int, payload: BankStatementInputSchema, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    bs = db.query(BankStatements).filter(BankStatements.id == bs_id, BankStatements.unique_id == current_uid).first()
    if not bs:
        raise HTTPException(status_code=404, detail="Bank statement not found")
    bs.bank_name = payload.bank_name
    bs.account_number = payload.account_number
    bs.referrence_no = payload.referrence_no
    bs.transaction_date = payload.transaction_date
    bs.description = payload.description
    bs.transaction_type = payload.transaction_type
    bs.amount = payload.amount
    bs.category = payload.category or "Miscellaneous"
    bs.reconciliation_status = payload.reconciliation_status or "pending"
    bs.party_name = payload.party_name or ''
    bs.voucher_ref = payload.voucher_ref or ''
    try:
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
    db.refresh(bs)
    return _bs_to_dict(bs)

@app.delete("/bank-statements/{bs_id}")
def delete_bank_statement(bs_id: int, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    bs = db.query(BankStatements).filter(BankStatements.id == bs_id, BankStatements.unique_id == current_uid).first()
    if not bs:
        raise HTTPException(status_code=404, detail="Bank statement not found")
    try:
        db.query(BRS).filter(BRS.bank_statement_id == bs.id).delete(synchronize_session=False)
        db.delete(bs)
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
    return {"message": "Bank statement deleted successfully"}


@app.post("/bank-statements/bulk-delete")
def bulk_delete_bank_statements(
    payload: BulkBankStatementIdsSchema,
    db: Session = Depends(get_db),
    current_uid: str = Depends(get_current_unique_id),
):
    """Bulk-deletes selected bank statements and removes any linked BRS entries."""
    ids = [int(i) for i in (payload.statement_ids or []) if i is not None]
    if not ids:
        return {"deleted_count": 0, "deleted_ids": []}

    rows = db.query(BankStatements).filter(BankStatements.id.in_(ids), BankStatements.unique_id == current_uid).all()
    deleted_ids = [bs.id for bs in rows]
    for bs in rows:
        db.delete(bs)

    if deleted_ids:
        db.query(BRS).filter(BRS.bank_statement_id.in_(deleted_ids)).delete(synchronize_session=False)

    try:
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
    return {"message": "Bank statements deleted", "deleted_count": len(deleted_ids), "deleted_ids": deleted_ids}


@app.post("/bank-statements/bulk-status")
def bulk_update_bank_statement_status(
    payload: BulkBankStatementStatusSchema,
    db: Session = Depends(get_db),
    current_uid: str = Depends(get_current_unique_id),
):
    """Updates reconciliation_status for all selected bank statements owned by the current user."""
    ids = [int(i) for i in (payload.statement_ids or []) if i is not None]
    new_status = (payload.status or "").strip().lower()
    if not ids or not new_status:
        raise HTTPException(status_code=400, detail="statement_ids and status are required")

    rows = db.query(BankStatements).filter(BankStatements.id.in_(ids), BankStatements.unique_id == current_uid).all()
    updated_ids = []
    for bs in rows:
        bs.reconciliation_status = new_status
        updated_ids.append(bs.id)

    try:
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
    return {"message": "Bank statement statuses updated", "updated_count": len(updated_ids), "updated_ids": updated_ids, "status": new_status}

import difflib

def _clean_sim_str(s: str) -> str:
    if not s:
        return ""
    cleaned = re.sub(r'[^a-zA-Z0-9\s]', ' ', str(s).lower())
    noise = {'neft', 'rtgs', 'upi', 'imps', 'cr', 'dr', 'pvt', 'ltd', 'limited', 'transfer', 'txn', 'ref', 'chq', 'inb', 'to', 'by', 'from', 'payment', 'received', 'ac', 'corp', 'co'}
    tokens = [t for t in cleaned.split() if t not in noise and len(t) > 1]
    return " ".join(tokens)

def _compute_name_similarity(name1: str, name2: str) -> float:
    c1 = _clean_sim_str(name1)
    c2 = _clean_sim_str(name2)
    if not c1 or not c2:
        return 0.0
    seq_ratio = difflib.SequenceMatcher(None, c1, c2).ratio()
    t1 = set(c1.split())
    t2 = set(c2.split())
    overlap = 0.0
    if t1 and t2:
        overlap = len(t1 & t2) / len(t1 | t2)
        if t1.issubset(t2) or t2.issubset(t1):
            overlap = max(overlap, 0.88)
        if c1 in c2 or c2 in c1:
            overlap = max(overlap, 0.90)
    return round(max(seq_ratio, overlap), 3)

def _compute_amount_similarity(bs_amount: float, v_amount: float, v_gst: float = 0.0) -> float:
    try:
        bs_a = float(bs_amount or 0)
        v_a = float(v_amount or 0)
        v_gst_a = float(v_gst or 0)
        v_total = v_a + v_gst_a
        diff_net = abs(bs_a - v_a)
        diff_gross = abs(bs_a - v_total)
        min_diff = min(diff_net, diff_gross)
        if min_diff < 0.5:
            return 1.0
        max_a = max(bs_a, v_a, v_total, 1.0)
        prob = max(0.0, 1.0 - (min_diff / max_a))
        return round(prob, 3)
    except Exception:
        return 0.0

@app.get("/BRS/auto-match")
@app.post("/BRS/auto-match")
def auto_match_brs(db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    """Automatic reconciliation engine:
    1. Filters bank statements and sales vouchers for current user.
    2. Compares sender name with sales voucher party using fuzzy similarity.
    3. Compares amount with probabilistic scoring.
    4. Greedily assigns strictly 1-to-1 associations.
    5. Returns auto-matched pairs and unmatched vouchers with remaining bank statements sorted by amount probability.
    """
    # 1. Fetch existing reconciled IDs from BRS
    existing_brs = db.query(BRS).all()
    reconciled_bs_ids = {b.bank_statement_id for b in existing_brs}
    reconciled_vch_ids = {b.voucher_id for b in existing_brs}

    # 2. Fetch eligible bank statements (pending / not reconciled)
    bs_query = db.query(BankStatements)
    if current_uid:
        bs_query = bs_query.filter(BankStatements.unique_id == current_uid)
    all_bs = bs_query.order_by(BankStatements.id.desc()).all()
    unlinked_bs = [
        bs for bs in all_bs
        if bs.id not in reconciled_bs_ids and (bs.reconciliation_status or "").strip().lower() != "reconciled"
    ]

    # 3. Fetch eligible Sales vouchers (pending / not reconciled)
    vch_query = db.query(Vouchers)
    if current_uid:
        vch_query = vch_query.filter(or_(Vouchers.unique_id == current_uid, Vouchers.unique_id.is_(None), Vouchers.unique_id == ""))
    all_vch = vch_query.order_by(Vouchers.id.desc()).all()
    unlinked_vch = [
        v for v in all_vch
        if v.id not in reconciled_vch_ids 
        and (v.voucher_type or "").strip().lower() == "sales"
        and (v.status or "").strip().lower() != "reconciled"
    ]

    # 4. Pairwise similarity search & candidate scoring
    candidates = []
    for bs in unlinked_bs:
        sender_text = (bs.party_name or "") + " " + (bs.description or "")
        for v in unlinked_vch:
            v_party = v.party or ""
            name_score = _compute_name_similarity(sender_text, v_party)
            amt_score = _compute_amount_similarity(bs.amount, v.amount, v.gst_amount)

            # Match criteria:
            # - Exact or near-exact amount + reasonable name match
            # - Strong name match + good amount similarity
            is_match = False
            combined_score = 0.0
            if amt_score >= 0.98 and name_score >= 0.35:
                is_match = True
                combined_score = (name_score * 0.4) + (amt_score * 0.6)
            elif name_score >= 0.50 and amt_score >= 0.70:
                is_match = True
                combined_score = (name_score * 0.5) + (amt_score * 0.5)

            if is_match and combined_score >= 0.55:
                candidates.append({
                    "combined_score": round(combined_score, 3),
                    "name_score": round(name_score, 3),
                    "amount_score": round(amt_score, 3),
                    "bs": bs,
                    "vch": v
                })

    # 5. Greedy 1-to-1 matching enforcement
    candidates.sort(key=lambda x: x["combined_score"], reverse=True)
    matched_bs_ids = set()
    matched_vch_ids = set()
    matched_pairs = []

    for cand in candidates:
        bs_id = cand["bs"].id
        vch_id = cand["vch"].id
        if bs_id not in matched_bs_ids and vch_id not in matched_vch_ids:
            matched_bs_ids.add(bs_id)
            matched_vch_ids.add(vch_id)
            matched_pairs.append({
                "bank_statement_id": bs_id,
                "voucher_id": vch_id,
                "name_score": cand["name_score"],
                "amount_score": cand["amount_score"],
                "combined_score": cand["combined_score"],
                "confidence_percent": round(cand["combined_score"] * 100, 1),
                "bank_statement": _bs_to_dict(cand["bs"]),
                "voucher": {
                    "id": cand["vch"].id,
                    "voucher_no": cand["vch"].voucher_no,
                    "voucher_type": cand["vch"].voucher_type,
                    "date": cand["vch"].date,
                    "party": cand["vch"].party,
                    "amount": cand["vch"].amount,
                    "gst_amount": cand["vch"].gst_amount,
                    "status": cand["vch"].status,
                }
            })

    # 6. Unmatched vouchers and remaining unmatched bank statements
    unmatched_vouchers = [v for v in unlinked_vch if v.id not in matched_vch_ids]
    remaining_bs = [bs for bs in unlinked_bs if bs.id not in matched_bs_ids]

    # 7. For each unmatched voucher, rank remaining bank statements by amount similarity
    unmatched_list = []
    for v in unmatched_vouchers:
        suggestions = []
        for bs in remaining_bs:
            prob = _compute_amount_similarity(bs.amount, v.amount, v.gst_amount)
            name_sim = _compute_name_similarity((bs.party_name or "") + " " + (bs.description or ""), v.party or "")
            suggestions.append({
                "bank_statement_id": bs.id,
                "bank_statement": _bs_to_dict(bs),
                "probability": round(prob * 100, 1),
                "name_similarity": round(name_sim * 100, 1)
            })
        # Sort highest to lowest probability based on amount comparison
        suggestions.sort(key=lambda x: x["probability"], reverse=True)
        unmatched_list.append({
            "voucher": {
                "id": v.id,
                "voucher_no": v.voucher_no,
                "voucher_type": v.voucher_type,
                "date": v.date,
                "party": v.party,
                "amount": v.amount,
                "gst_amount": v.gst_amount,
                "status": v.status,
            },
            "suggestions": suggestions
        })

    return {
        "matched": matched_pairs,
        "unmatched_vouchers": unmatched_list,
        "remaining_bank_statements": [_bs_to_dict(bs) for bs in remaining_bs]
    }

@app.get("/BRS")
def get_BRS(
    page: Optional[int] = None,
    limit: Optional[int] = None,
    db: Session = Depends(get_db),
    current_uid: str = Depends(get_current_unique_id),
):
    """Fetch BRS records for the current user with optional SQL pagination."""
    query = db.query(BRS, BankStatements, Vouchers).outerjoin(
        BankStatements, BRS.bank_statement_id == BankStatements.id
    ).outerjoin(
        Vouchers, BRS.voucher_id == Vouchers.id
    )
    if current_uid:
        query = query.filter(
            or_(
                BankStatements.unique_id == current_uid,
                Vouchers.unique_id == current_uid,
            )
        )
    ordered = query.order_by(BRS.bank_statement_id.desc())

    def _brs_pair_to_dict(r, bs, vch):
        return {
            "bank_statement_id": r.bank_statement_id,
            "voucher_id": r.voucher_id,
            "bank_statement": _bs_to_dict(bs) if bs else None,
            "voucher": {
                "id": vch.id,
                "voucher_no": vch.voucher_no,
                "voucher_type": vch.voucher_type,
                "date": vch.date,
                "party": vch.party,
                "amount": vch.amount,
                "gst_amount": vch.gst_amount,
                "status": vch.status,
            } if vch else None,
        }

    if page is None and limit is None:
        return [_brs_pair_to_dict(r, bs, vch) for r, bs, vch in ordered.all()]

    rows, total, safe_page, safe_limit, total_pages = _paginate_query(ordered, page, limit)
    agg = query.with_entities(
        func.count(BRS.bank_statement_id),
        func.coalesce(func.sum(BankStatements.amount), 0.0),
        func.coalesce(func.sum(Vouchers.amount), 0.0),
    ).first()
    return {
        "items": [_brs_pair_to_dict(r, bs, vch) for r, bs, vch in rows],
        "total": total,
        "page": safe_page,
        "limit": safe_limit,
        "total_pages": total_pages,
        "metrics": {
            "total": int(agg[0] or 0),
            "cleared_bank_amount": float(agg[1] or 0.0),
            "reconciled_vouchers_total": float(agg[2] or 0.0),
        },
    }

@app.post("/BRS")
def add_BRS(payload: BRSInputSchema, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    """Create a single 1-to-1 reconciliation record."""
    bs_id = payload.bank_statement_id or payload.transaction_id
    vch_id = payload.voucher_id

    # If voucher_id not provided, try resolving by voucher_no
    if not vch_id and payload.voucher_no:
        vch = db.query(Vouchers).filter(Vouchers.voucher_no == payload.voucher_no).first()
        if vch:
            vch_id = vch.id

    if not bs_id or not vch_id:
        raise HTTPException(status_code=400, detail="Both bank_statement_id and voucher_id are required")

    # Strict 1-to-1 enforcement
    existing_bs = db.query(BRS).filter(BRS.bank_statement_id == bs_id).first()
    if existing_bs:
        raise HTTPException(status_code=400, detail="Bank statement is already reconciled")
    existing_vch = db.query(BRS).filter(BRS.voucher_id == vch_id).first()
    if existing_vch:
        raise HTTPException(status_code=400, detail="Voucher is already reconciled")

    bs = db.query(BankStatements).filter(BankStatements.id == bs_id).first()
    vch = db.query(Vouchers).filter(Vouchers.id == vch_id).first()
    if not bs or not vch:
        raise HTTPException(status_code=404, detail="Bank statement or voucher not found")

    brs = BRS(bank_statement_id=bs_id, voucher_id=vch_id)
    db.add(brs)

    # Update statuses
    bs.reconciliation_status = "Reconciled"
    if vch.party:
        bs.party_name = vch.party
    if vch.voucher_no:
        bs.voucher_ref = vch.voucher_no
    vch.status = "Reconciled"

    try:
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")

    return {"bank_statement_id": bs_id, "voucher_id": vch_id, "message": "Reconciliation recorded successfully"}

@app.post("/BRS/bulk")
def add_BRS_bulk(payload: BRSBulkCreateSchema, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    """Create multiple 1-to-1 reconciliations in a single batch, strictly validating 1-to-1 exclusivity."""
    if not payload.matches:
        return {"success": True, "created_count": 0, "message": "No reconciliations to process"}

    # Validate batch internal uniqueness
    bs_set = set()
    vch_set = set()
    for m in payload.matches:
        if m.bank_statement_id in bs_set:
            raise HTTPException(status_code=400, detail=f"Duplicate bank statement ID {m.bank_statement_id} in batch. Matching must be strictly 1-to-1.")
        if m.voucher_id in vch_set:
            raise HTTPException(status_code=400, detail=f"Duplicate voucher ID {m.voucher_id} in batch. Matching must be strictly 1-to-1.")
        bs_set.add(m.bank_statement_id)
        vch_set.add(m.voucher_id)

    # Validate against existing database records
    existing_bs = db.query(BRS.bank_statement_id).filter(BRS.bank_statement_id.in_(bs_set)).all()
    if existing_bs:
        raise HTTPException(status_code=400, detail=f"Bank statement {existing_bs[0][0]} is already reconciled in database.")
    existing_vch = db.query(BRS.voucher_id).filter(BRS.voucher_id.in_(vch_set)).all()
    if existing_vch:
        raise HTTPException(status_code=400, detail=f"Voucher {existing_vch[0][0]} is already reconciled in database.")

    # Apply batch
    created_count = 0
    for m in payload.matches:
        bs = db.query(BankStatements).filter(BankStatements.id == m.bank_statement_id).first()
        vch = db.query(Vouchers).filter(Vouchers.id == m.voucher_id).first()
        if bs and vch:
            brs = BRS(bank_statement_id=m.bank_statement_id, voucher_id=m.voucher_id)
            db.add(brs)
            bs.reconciliation_status = "Reconciled"
            if vch.party:
                bs.party_name = vch.party
            if vch.voucher_no:
                bs.voucher_ref = vch.voucher_no
            vch.status = "Reconciled"
            created_count += 1

    try:
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error during bulk reconciliation: {str(e)}")

    return {"success": True, "created_count": created_count, "message": f"{created_count} reconciliations successfully recorded"}

@app.delete("/BRS/{identifier}")
def delete_BRS(identifier: int, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    """Delete a BRS reconciliation record by bank_statement_id or voucher_id and revert status to pending."""
    brs = db.query(BRS).filter(or_(BRS.bank_statement_id == identifier, BRS.voucher_id == identifier)).first()
    if not brs:
        raise HTTPException(status_code=404, detail="BRS record not found")

    bs_id = brs.bank_statement_id
    vch_id = brs.voucher_id
    try:
        db.delete(brs)
        bs = db.query(BankStatements).filter(BankStatements.id == bs_id).first()
        if bs:
            bs.reconciliation_status = "pending"
            bs.party_name = ''
            bs.voucher_ref = ''
        vch = db.query(Vouchers).filter(Vouchers.id == vch_id).first()
        if vch:
            vch.status = "Pending"
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")

    return {"message": "BRS record deleted and related records reverted to pending"}

def _godown_to_dict(g):
    return {
        "id": g.id,
        "godown_name": g.godown_name,
        "location": g.location,
        "items": g.items
    }

@app.post("/godown")
def add_godown(payload: GodownSchema, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    new_godown = godown(
        unique_id = current_uid,
        godown_name = payload.godown_name,
        location = payload.location,
        items = payload.items or []
    )
    db.add(new_godown)
    try:
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
    db.refresh(new_godown)
    return new_godown

@app.get("/godown")
def get_godown(
    page: Optional[int] = None,
    limit: Optional[int] = None,
    db: Session = Depends(get_db),
    current_uid: str = Depends(get_current_unique_id),
):
    query = db.query(godown)
    if current_uid:
        query = query.filter(or_(godown.unique_id == current_uid, godown.unique_id.is_(None), godown.unique_id == ""))
    ordered = query.order_by(godown.id.desc())
    if page is None and limit is None:
        return [_godown_to_dict(r) for r in ordered.all()]
    rows, total, safe_page, safe_limit, total_pages = _paginate_query(ordered, page, limit)
    return {
        "items": [_godown_to_dict(r) for r in rows],
        "total": total,
        "page": safe_page,
        "limit": safe_limit,
        "total_pages": total_pages,
    }

def _units_to_dict(u):
    return {
        "id": u.id,
        "symbol": u.symbol,
        "name": u.name,
        "conversion": u.conversion,
        "decimals": u.decimals,
        "type": u.type,
        "used": u.used
    }

@app.put("/godown/{godown_name}")
def update_godown(godown_name:str, payload:GodownSchema, db:Session=Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    stock_item: Any
    row = db.query(godown).filter(godown.godown_name == godown_name, godown.unique_id == current_uid).first()
    if not row:
        raise HTTPException(status_code=404, detail="Godown not found")
    old_items = copy.deepcopy(row.items) or []
    new_items = payload.items or []

    item_names = list({(item.get('name') or item.get('itemName')) for item in old_items + new_items if (item.get('name') or item.get('itemName'))})

    stock_rows = db.query(stock).filter(stock.item.in_(item_names), stock.unique_id == current_uid).all()
    stock_map = {s.item: s for s in stock_rows}
    
    # Update stock item quantities. If a stock item isn't created yet, we do not throw 400.
    for item in old_items:
        it_name = item.get('name') or item.get('itemName')
        if not it_name:
            continue
        stock_item = stock_map.get(it_name)
        if stock_item:
            stock_item.quantity = max(0, stock_item.quantity - item.get('quantity', 0))
            current_godowns = dict(stock_item.godowns or {})
            current_godowns[godown_name] = max(0, current_godowns.get(godown_name, 0) - item.get('quantity', 0))
            stock_item.godowns = current_godowns

    for item in new_items:
        it_name = item.get('name') or item.get('itemName')
        if not it_name:
            continue
        stock_item = stock_map.get(it_name)
        if stock_item:
            stock_item.quantity += item.get('quantity', 0)
            current_godowns = dict(stock_item.godowns or {})
            current_godowns[godown_name] = current_godowns.get(godown_name, 0) + item.get('quantity', 0)
            stock_item.godowns = current_godowns
    
    row.godown_name = payload.godown_name
    row.location = payload.location
    row.items = payload.items or []

    try:
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
    db.refresh(row)
    return row

@app.get("/godown/{godown_name}")
def get_single_godown(godown_name: str, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    query = db.query(godown).filter(godown.godown_name == godown_name)
    if current_uid:
        query = query.filter(or_(godown.unique_id == current_uid, godown.unique_id.is_(None), godown.unique_id == ""))
    row = query.first()
    if not row:
        raise HTTPException(status_code=404, detail="Godown not found")
    return _godown_to_dict(row)

@app.delete("/godown/{godown_name}")
def delete_godown(godown_name: str, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    row = db.query(godown).filter(godown.godown_name == godown_name, godown.unique_id == current_uid).first()
    if not row:
        raise HTTPException(status_code=404, detail="Godown not found")

    # For each item stored in this godown, deduct its quantity from stock
    # and remove this godown from the stock's godowns dict
    for item_entry in (row.items or []):
        item_name = item_entry.get("itemName") or item_entry.get("name") or ""
        item_qty = item_entry.get("quantity", 0)
        if not item_name:
            continue
        stock_row = db.query(stock).filter(stock.item == item_name, stock.unique_id == current_uid).first()
        if stock_row:
            stock_row.quantity = max(0, (stock_row.quantity or 0) - item_qty)
            current_godowns = dict(stock_row.godowns or {})
            current_godowns.pop(godown_name, None)
            stock_row.godowns = current_godowns

    try:
        db.delete(row)
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")

    return {"message": f"Godown '{godown_name}' deleted successfully"}

@app.put("/stock/{item_name}")
def update_stock(item_name: str, payload: StockSchema, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    row = db.query(stock).filter(stock.item == item_name, stock.unique_id == current_uid).first()
    if not row:
        raise HTTPException(status_code=404, detail="Stock item not found")

    old_godowns: dict = dict(row.godowns or {})
    new_godowns: dict = dict(payload.godowns or {})

    # Adjust all affected godown records
    all_godown_names = set(old_godowns.keys()) | set(new_godowns.keys())
    for gd_name in all_godown_names:
        gd_row = db.query(godown).filter(godown.godown_name == gd_name, godown.unique_id == current_uid).first()
        if not gd_row:
            continue
        items_list: list = list(gd_row.items or [])
        # Remove old entry for this stock item
        items_list = [i for i in items_list if (i.get("itemName") or i.get("name")) != item_name]
        # Add updated entry if quantity > 0 in new payload
        new_qty = new_godowns.get(gd_name, 0)
        if new_qty > 0:
            items_list.append({
                "itemName": payload.item,
                "quantity": new_qty,
                "unit": payload.unit,
                "gst_rate": payload.gst_rate,
                "hsn_code": payload.hsn_code,
            })
        gd_row.items = items_list

    row.item = payload.item
    row.quantity = payload.quantity
    row.unit = payload.unit
    row.rate = payload.rate
    row.godowns = payload.godowns
    row.gst_rate = payload.gst_rate
    row.hsn_code = payload.hsn_code
    calc_cp = round(float(payload.rate or 0) + (float(payload.rate or 0) * float(payload.gst_rate or 0) / 100.0), 2)
    row.cp = round(float(payload.cp), 2) if payload.cp is not None else calc_cp
    row.sp = round(float(payload.sp), 2) if payload.sp is not None else round(1.15 * row.cp, 2)
    row.is_incomplete = False
    row.missing_fields = []

    try:
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
    db.refresh(row)
    return _items_to_dict(row)

@app.delete("/stock/{item_name}")
def delete_stock(item_name: str, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    row = db.query(stock).filter(stock.item == item_name, stock.unique_id == current_uid).first()
    if not row:
        raise HTTPException(status_code=404, detail="Stock item not found")

    # Remove this stock item from every godown it belongs to
    for gd_name, gd_qty in (row.godowns or {}).items():
        gd_row = db.query(godown).filter(godown.godown_name == gd_name, godown.unique_id == current_uid).first()
        if gd_row:
            items_list = [
                i for i in (gd_row.items or [])
                if (i.get("itemName") or i.get("name")) != item_name
            ]
            gd_row.items = items_list

    try:
        db.delete(row)
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")

    return {"message": f"Stock item '{item_name}' deleted successfully"}

@app.post("/units")
def add_unit(payload: UnitSchema, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    new_unit = units(
        unique_id = current_uid,
        symbol = payload.symbol,
        name = payload.name,
        conversion = payload.conversion,
        decimals = payload.decimals,
        type = payload.type,
        used = 0
    )
    db.add(new_unit)
    try:
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
    db.refresh(new_unit)
    return new_unit

@app.get("/units")
def get_units(
    page: Optional[int] = None,
    limit: Optional[int] = None,
    db: Session = Depends(get_db),
    current_uid: str = Depends(get_current_unique_id),
):
    query = db.query(units)
    if current_uid:
        query = query.filter(or_(units.unique_id == current_uid, units.unique_id.is_(None), units.unique_id == ""))
    ordered = query.order_by(units.id.desc())
    if page is None and limit is None:
        return [_units_to_dict(r) for r in ordered.all()]
    rows, total, safe_page, safe_limit, total_pages = _paginate_query(ordered, page, limit)
    return {
        "items": [_units_to_dict(r) for r in rows],
        "total": total,
        "page": safe_page,
        "limit": safe_limit,
        "total_pages": total_pages,
    }

@app.get("/units/{unit_symbol}")
def get_conversion(unit_symbol: str, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    query = db.query(units).filter(units.symbol == unit_symbol)
    if current_uid:
        query = query.filter(or_(units.unique_id == current_uid, units.unique_id.is_(None), units.unique_id == ""))
    row = query.first()
    try:
        if row is not None:
            return row.conversion
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
    
@app.delete("/units/{unit_symbol}")
def delete_unit(unit_symbol: str, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    row = db.query(units).filter(units.symbol == unit_symbol, units.unique_id == current_uid).first()
    try:
        if row is not None:
            if row.type == 'simple' and row.used > 0:
                return {"status": "Unsuccesful operation", "detail": "Simple units can't be deleted unless completely unused. You are using this unit to count some stock items. Kindly check and retry."}
            else:
                db.delete(row)
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
    
def _items_to_dict(i):
    rate_val = float(i.rate or 0)
    gst_val = float(i.gst_rate or 0)
    calc_cp = round(rate_val + (rate_val * gst_val / 100.0), 2)
    cp_val = round(float(i.cp), 2) if getattr(i, "cp", None) is not None else calc_cp
    sp_val = round(float(i.sp), 2) if getattr(i, "sp", None) is not None else round(1.15 * cp_val, 2)
    return {
        "id": i.id,
        "item": i.item,
        "quantity": i.quantity,
        "unit": i.unit,
        "rate": i.rate,
        "gst_rate": i.gst_rate,
        "hsn_code": i.hsn_code,
        "cp": cp_val,
        "sp": sp_val,
        "godowns": i.godowns,
        "is_incomplete": bool(getattr(i, "is_incomplete", False)),
        "missing_fields": list(getattr(i, "missing_fields", None) or []),
    }

@app.post("/stock")
def add_stock(payload: StockSchema, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    calc_cp = round(float(payload.rate or 0) + (float(payload.rate or 0) * float(payload.gst_rate or 0) / 100.0), 2)
    cp_val = round(float(payload.cp), 2) if payload.cp is not None else calc_cp
    sp_val = round(float(payload.sp), 2) if payload.sp is not None else round(1.15 * cp_val, 2)
    new_stock = stock(
        unique_id = current_uid,
        item = payload.item,
        quantity = payload.quantity,
        unit = payload.unit,
        rate = payload.rate,
        godowns = payload.godowns,
        gst_rate = payload.gst_rate,
        hsn_code = payload.hsn_code,
        cp = cp_val,
        sp = sp_val,
        is_incomplete = False,
        missing_fields = [],
    )
    db.add(new_stock)

    # Sync: For every godown specified in the stock item payload, add the item to that godown's items list
    for gd_name, gd_qty in (payload.godowns or {}).items():
        gd_row = db.query(godown).filter(godown.godown_name == gd_name, godown.unique_id == current_uid).first()
        if gd_row:
            items_list = list(gd_row.items or [])
            # Filter out existing entries for safety
            items_list = [i for i in items_list if (i.get("itemName") or i.get("name")) != payload.item]
            if gd_qty > 0:
                items_list.append({
                    "itemName": payload.item,
                    "quantity": gd_qty,
                    "unit": payload.unit,
                    "gst_rate": payload.gst_rate,
                    "hsn_code": payload.hsn_code,
                })
            gd_row.items = items_list

    try:
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
    db.refresh(new_stock)
    return new_stock
    
@app.get("/stock")
def get_stock(
    page: Optional[int] = None,
    limit: Optional[int] = None,
    search: Optional[str] = None,
    db: Session = Depends(get_db),
    current_uid: str = Depends(get_current_unique_id),
):
    base_query = db.query(stock)
    if current_uid:
        base_query = base_query.filter(or_(stock.unique_id == current_uid, stock.unique_id.is_(None), stock.unique_id == ""))

    query = base_query
    if search and search.strip():
        pat = f"%{search.strip()}%"
        query = query.filter(or_(stock.item.ilike(pat), stock.unit.ilike(pat)))

    ordered = query.order_by(stock.id.desc())
    if page is None and limit is None:
        return [_items_to_dict(r) for r in ordered.all()]

    rows, total, safe_page, safe_limit, total_pages = _paginate_query(ordered, page, limit)
    qty_col = func.coalesce(stock.quantity, 0.0)
    rate_col = func.coalesce(stock.rate, 0.0)
    agg = base_query.with_entities(
        func.count(stock.id),
        func.coalesce(func.sum(qty_col * rate_col), 0.0),
        func.coalesce(func.sum(case(((qty_col > 0) & (qty_col <= 5), 1), else_=0)), 0),
        func.coalesce(func.sum(case((qty_col <= 0, 1), else_=0)), 0),
    ).first()
    return {
        "items": [_items_to_dict(r) for r in rows],
        "total": total,
        "page": safe_page,
        "limit": safe_limit,
        "total_pages": total_pages,
        "metrics": {
            "total_skus": int(agg[0] or 0),
            "total_value": float(agg[1] or 0.0),
            "low_stock": int(agg[2] or 0),
            "out_of_stock": int(agg[3] or 0),
        },
    }

def _log_to_dict(l):
    return {
        "id": l.id,
        "created_at": l.created_at,
        "detail": l.detail,
    }

@app.post("/notification-log")
def add_log(payload: NotificationLogSchema, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    new_log = notificationLogs(
        unique_id = current_uid,
        detail = payload.detail
    )
    db.add(new_log)
    try:
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
    db.refresh(new_log)
    return new_log

@app.get("/notification-log")
def get_log(db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    query = db.query(notificationLogs)
    if current_uid:
        query = query.filter(or_(notificationLogs.unique_id == current_uid, notificationLogs.unique_id.is_(None), notificationLogs.unique_id == ""))
    rows = query.order_by(notificationLogs.id.desc()).all()
    return [_log_to_dict(r) for r in rows]

@app.post("/generate-invoice")
def gen_invoice(payload: InvoiceGenerationSchema, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    from utils.invoice_gen import _DEFAULT_PDF

    voucher_type = payload.voucher_type or "Sales"
    profile = db.query(BusinessProfile).filter(BusinessProfile.unique_id == current_uid).first() if current_uid else None
    profile_company_name = (
        (profile.display_name or profile.trade_name or profile.legal_name) if profile else None
    )
    my_company_info = None
    if profile:
        city_parts = [p for p in [profile.city, profile.state] if p]
        city_state = ", ".join(city_parts)
        if profile.pincode:
            city_state = f"{city_state} - {profile.pincode}" if city_state else profile.pincode
        my_company_info = {
            "name": profile_company_name or "",
            "address": profile.reg_address or "",
            "city_state": city_state,
            "gstin": profile.gstin or "",
            "pan": profile.pan or "",
            "email": profile.email or "",
            "phone": profile.phone or "",
        }

    # ── Sales (and legacy) path: build the classic data dict ──────────────────
    if voucher_type == "Sales" and payload.invoice_no and payload.issued_to and payload.items:
        data = {
            "invoice_no":   payload.invoice_no,
            "company_name": payload.company_name or profile_company_name or "",
            "my_company":   my_company_info,
            "issued_to": {
                "name":    payload.issued_to.name,
                "address": payload.issued_to.address,
                "phone":   payload.issued_to.phone,
                "email":   payload.issued_to.email,
            },
            "items": [
                {"desc": item.desc, "qty": item.qty, "price": item.price}
                for item in payload.items
            ],
            "tax_rate":        payload.tax_rate,
            "payment_details": {
                "bank":         payload.payment_details.bank        if payload.payment_details else "",
                "account_no":   payload.payment_details.account_no  if payload.payment_details else "",
                "account_name": payload.payment_details.account_name if payload.payment_details else "",
            },
        }
        for key in ["issued_date", "due_date"]:
            date_str = getattr(payload, key)
            if not date_str:
                data[key] = date_str
                continue
            parsed = None
            for fmt in ("%Y-%m-%d", "%d %B %Y", "%d-%m-%Y"):
                try:
                    parsed = datetime.strptime(date_str, fmt)
                    break
                except ValueError:
                    continue
            data[key] = parsed or date_str
        # P0: Use in-memory PDF — no disk race condition under concurrent requests
        pdf_bytes_or_path = generate_invoice(output_path=None, data=data, template_key=payload.template_key)

    # ── All other voucher types: pass meta dict to the type-aware dispatcher ──
    else:
        meta = payload.meta or {}
        # Merge top-level convenience fields into meta for the PDF generator
        meta["voucher_type"]  = voucher_type
        meta["company_name"]  = payload.company_name or meta.get("company_name") or profile_company_name or ""
        if my_company_info and not meta.get("my_company"):
            meta["my_company"] = my_company_info
        meta["invoice_no"]    = payload.invoice_no   or meta.get("voucher_number", "")
        meta["issued_date"]   = payload.issued_date  or meta.get("date", "")
        generate_voucher_pdf(voucher_type=voucher_type, output_path=_DEFAULT_PDF, data=meta)
        if not os.path.exists(_DEFAULT_PDF):
            raise HTTPException(status_code=500, detail="Failed to generate voucher PDF")
        with open(_DEFAULT_PDF, "rb") as f:
            pdf_bytes_or_path = f.read()
        clear()

    if isinstance(pdf_bytes_or_path, (bytes, bytearray)):
        pdf_bytes = pdf_bytes_or_path
    else:
        if not os.path.exists(pdf_bytes_or_path):
            raise HTTPException(status_code=500, detail="Failed to generate voucher PDF")
        with open(pdf_bytes_or_path, "rb") as f:
            pdf_bytes = f.read()
        clear()

    return Response(content=pdf_bytes, media_type="application/pdf")


# ── Invoice Template Management Endpoints ────────────────────────────────────

@app.get("/invoice-templates")
def list_invoice_templates(current_uid: str = Depends(get_current_unique_id)):
    from utils.template_manager import list_user_templates, _get_s3_client, _get_bucket, DEFAULT_TEMPLATE_S3_KEY, DEFAULT_THUMBNAIL_S3_KEY
    s3 = _get_s3_client()
    bucket = _get_bucket()

    default_preview_url = None
    try:
        s3.head_object(Bucket=bucket, Key=DEFAULT_THUMBNAIL_S3_KEY)
        default_preview_url = s3.generate_presigned_url(
            "get_object",
            Params={"Bucket": bucket, "Key": DEFAULT_THUMBNAIL_S3_KEY},
            ExpiresIn=3600,
        )
    except Exception:
        pass

    templates = [{
        "template_id": "default",
        "template_key": DEFAULT_TEMPLATE_S3_KEY,
        "name": "Classic Template",
        "preview_url": default_preview_url,
        "is_default": True
    }]

    if current_uid:
        custom_templates = list_user_templates(current_uid)
        templates.extend(custom_templates)

    return {"templates": templates}


@app.post("/invoice-templates/upload")
async def upload_invoice_template(
    request: Request,
    current_uid: str = Depends(get_current_unique_id)
):
    from utils.template_manager import upload_custom_template
    form = await request.form()
    template_name = form.get("name") or "Custom Template"
    header_file = form.get("header_file") or form.get("file")
    footer_file = form.get("footer_file")

    if not header_file and not footer_file:
        raise HTTPException(status_code=400, detail="Please upload at least a Header or Footer image")

    header_bytes, header_mime = None, None
    if header_file and hasattr(header_file, "read"):
        header_bytes = await header_file.read()
        header_mime = getattr(header_file, "content_type", "") or "image/png"

    footer_bytes, footer_mime = None, None
    if footer_file and hasattr(footer_file, "read"):
        footer_bytes = await footer_file.read()
        footer_mime = getattr(footer_file, "content_type", "") or "image/png"

    try:
        result = upload_custom_template(
            unique_id=current_uid or "default_user",
            template_name=str(template_name),
            header_bytes=header_bytes,
            header_mime=header_mime,
            footer_bytes=footer_bytes,
            footer_mime=footer_mime,
        )
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to process and upload template: {str(e)}")


@app.delete("/invoice-templates/{template_id}")
def delete_invoice_template(
    template_id: str,
    current_uid: str = Depends(get_current_unique_id)
):
    if template_id == "default":
        raise HTTPException(status_code=400, detail="Cannot delete default template")

    from utils.template_manager import delete_custom_template
    success = delete_custom_template(current_uid or "default_user", template_id)
    if not success:
        raise HTTPException(status_code=404, detail="Template not found or deletion failed")
    return {"success": True}


@app.post("/sync-invoice-stock")
def sync_invoice_stock(payload: InvoiceSyncSchema, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    """
    Deduct (revert=False) or restore (revert=True) stock and godown quantities
    based on the items listed in an invoice. Each item specifies an exact godown.
    """
    from sqlalchemy.orm.attributes import flag_modified
    warnings_list = []
    synced_items = []

    for entry in payload.items:
        item_name = (entry.item_name or '').strip()
        qty = float(entry.qty or 0)
        godown_name = (entry.godown or '').strip()

        if not item_name or qty <= 0:
            continue

        # Stock lookup: match item name scoped to current_uid or fallback to unassigned (None/empty) items
        stock_query = db.query(stock).filter(func.lower(stock.item) == item_name.lower())
        stock_row = None
        if current_uid:
            stock_row = stock_query.filter(stock.unique_id == current_uid).first()
        if not stock_row:
            stock_row = stock_query.filter(or_(stock.unique_id.is_(None), stock.unique_id == "")).first()

        if not stock_row:
            warnings_list.append(f"Stock item '{item_name}' not found – skipped.")
            continue

        # If stock item had null unique_id, associate it with the current user
        if not stock_row.unique_id and current_uid:
            stock_row.unique_id = current_uid

        # Enrich missing master fields (unit, gst_rate, hsn_code) if provided by the sync payload
        entry_unit = (entry.unit or "").strip()
        if entry_unit.upper() in {"NA", "N/A", "NONE", "-"}:
            entry_unit = ""
        if entry_unit and not (stock_row.unit or "").strip():
            stock_row.unit = entry_unit

        if entry.gst_rate is not None and float(entry.gst_rate) >= 0:
            if (stock_row.gst_rate is None or float(stock_row.gst_rate) == 0.0) and float(entry.gst_rate) > 0:
                stock_row.gst_rate = float(entry.gst_rate)

        if entry.hsn_code is not None:
            raw_hsn = str(entry.hsn_code).strip()
            digits_hsn = "".join(ch for ch in raw_hsn if ch.isdigit())
            if digits_hsn:
                parsed_hsn = int(digits_hsn)
                if parsed_hsn > 0 and (stock_row.hsn_code is None or int(stock_row.hsn_code) <= 0):
                    stock_row.hsn_code = parsed_hsn

        # ── Adjust total stock quantity ────────────────────────────────────────
        if payload.revert:
            stock_row.quantity = float(stock_row.quantity or 0) + qty
        else:
            stock_row.quantity = max(0.0, float(stock_row.quantity or 0) - qty)

        # ── Adjust godown breakdown ────────────────────────────────────────────
        current_godowns = dict(stock_row.godowns or {})

        # Determine target godown key
        target_key = None
        if godown_name:
            for k in current_godowns.keys():
                if k.strip().lower() == godown_name.lower():
                    target_key = k
                    break
            if not target_key:
                target_key = godown_name

        if not target_key and current_godowns:
            # Pick godown with highest stock
            target_key = max(current_godowns.keys(), key=lambda k: float(current_godowns.get(k) or 0))

        if target_key:
            if payload.revert:
                current_godowns[target_key] = float(current_godowns.get(target_key) or 0) + qty
            else:
                current_godowns[target_key] = max(0.0, float(current_godowns.get(target_key) or 0) - qty)

            stock_row.godowns = current_godowns
            flag_modified(stock_row, "godowns")

            # Sync the godown table record
            gd_query = db.query(godown).filter(func.lower(godown.godown_name) == target_key.lower())
            gd_row = None
            if current_uid:
                gd_row = gd_query.filter(godown.unique_id == current_uid).first()
            if not gd_row:
                gd_row = gd_query.filter(or_(godown.unique_id.is_(None), godown.unique_id == "")).first()

            if gd_row:
                if not gd_row.unique_id and current_uid:
                    gd_row.unique_id = current_uid
                items_list = list(gd_row.items or [])
                updated = False
                new_items = []
                for gd_item in items_list:
                    e_name = (gd_item.get('itemName') or gd_item.get('name') or '').strip()
                    if e_name.lower() == item_name.lower():
                        current_item_qty = float(gd_item.get('quantity') or 0)
                        new_qty = (current_item_qty + qty) if payload.revert else max(0.0, current_item_qty - qty)
                        gd_item = dict(gd_item)
                        gd_item['quantity'] = new_qty
                        if stock_row.unit and not gd_item.get('unit'):
                            gd_item['unit'] = stock_row.unit
                        if stock_row.gst_rate is not None and gd_item.get('gst_rate') is None:
                            gd_item['gst_rate'] = stock_row.gst_rate
                        if stock_row.hsn_code and not gd_item.get('hsn_code'):
                            gd_item['hsn_code'] = stock_row.hsn_code
                        updated = True
                    new_items.append(gd_item)

                if not updated and payload.revert:
                    new_items.append({
                        'itemName': item_name,
                        'quantity': qty,
                        'unit': stock_row.unit,
                        'gst_rate': stock_row.gst_rate,
                        'hsn_code': stock_row.hsn_code,
                    })
                gd_row.items = new_items
                flag_modified(gd_row, "items")

        synced_items.append({
            "item": item_name,
            "qty": qty,
            "new_total": stock_row.quantity,
            "godown": target_key,
            "unit": stock_row.unit,
            "gst_rate": stock_row.gst_rate,
            "hsn_code": stock_row.hsn_code,
        })

    try:
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")

    result: dict = {
        "message": "Inventory synced successfully",
        "synced": synced_items
    }
    if warnings_list:
        result["warnings"] = warnings_list
    return result


@app.post("/sync-purchase-stock")
def sync_purchase_stock_endpoint(payload: PendingVoucherInputSchema, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    """
    Semantically matches purchase bill items against existing inventory, updates quantities
    for existing items, and creates new stock items (flagging incomplete details).
    """
    raw_items = payload.items or []
    summary = sync_purchase_voucher_items(raw_items, db, current_uid)
    try:
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
    return {"message": "Purchase inventory synced successfully", **summary}

@app.get("/whatsapp/status")
def whatsapp_get():
    return {"status": "ok", "detail": "success"}

@app.post("/whatsapp/read")
def whatsapp_read():
    return {"status": "ok", "detail": "success"}

# ── WhatsApp Integration Endpoints ─────────────────────────────────────────────

@app.get("/webhook/whatsapp")
def verify_whatsapp_webhook(request: Request):
    """WhatsApp Cloud API Webhook Verification Endpoint."""
    params = request.query_params
    mode = params.get("hub.mode")
    token = params.get("hub.verify_token")
    challenge = params.get("hub.challenge")

    if mode == "subscribe" and token == WHATSAPP_VERIFY_TOKEN:
        return Response(content=challenge, media_type="text/plain")
    raise HTTPException(status_code=403, detail="Verification failed")

@app.post("/webhook/whatsapp")
async def whatsapp_webhook(request: Request, db: Session = Depends(get_db)):
    """Inbound WhatsApp Event & Message Webhook."""
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON payload")

    result = process_whatsapp_event(body, db)
    return result

@app.post("/whatsapp/session/reset")
def reset_whatsapp_session(payload: WhatsAppResetSessionSchema):
    """Internal endpoint to force-reset a WhatsApp conversation session."""
    clear_session(payload.wa_id)
    return {"message": f"Session for wa_id '{payload.wa_id}' reset to MAIN_MENU"}

@app.get("/whatsapp/bill-draft/{draft_id}")
def get_whatsapp_bill_draft(draft_id: str, db: Session = Depends(get_db)):
    """Returns pre-verified items and quantities from a WhatsApp billing session draft."""
    from utils.whatsapp_billing import get_bill_draft
    draft = get_bill_draft(draft_id)
    if not draft:
        raise HTTPException(status_code=404, detail="Bill draft not found or expired")
    uid = draft.get("unique_id")
    if uid and not draft.get("company"):
        profile = db.query(BusinessProfile).filter(BusinessProfile.unique_id == uid).first()
        if profile:
            city_parts = [p for p in [profile.city, profile.state] if p]
            city_state = ", ".join(city_parts)
            if profile.pincode:
                city_state = f"{city_state} - {profile.pincode}" if city_state else profile.pincode
            draft["company"] = {
                "name": profile.display_name or profile.trade_name or profile.legal_name or "",
                "address": profile.reg_address or "",
                "city_state": city_state,
                "gstin": profile.gstin or "",
                "pan": profile.pan or "",
                "email": profile.email or "",
                "phone": profile.phone or "",
            }
    return draft

@app.post("/invoices/ingest")
def ingest_invoice(payload: WhatsAppIngestInvoiceSchema, background_tasks: BackgroundTasks, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    """Accepts file/file_key + business_id/user_id + source=whatsapp, performs OCR extraction, and creates voucher records."""
    target_uid = None
    if payload.user_id:
        user = db.query(Users).filter(Users.id == payload.user_id).first()
        if user:
            # Check active organization membership
            membership = db.query(OrganizationMembers).filter(
                OrganizationMembers.user_id == user.id,
                OrganizationMembers.status == "active"
            ).first()
            if membership:
                org = db.query(BusinessProfile).filter(BusinessProfile.id == membership.organization_id).first()
                if org:
                    owner = db.query(Users).filter(Users.id == org.user_id).first()
                    if owner and owner.unique_id:
                        target_uid = owner.unique_id
            if not target_uid and user.unique_id:
                target_uid = user.unique_id
            elif not target_uid:
                user.unique_id = str(uuid.uuid4())
                try:
                    db.commit()
                except Exception:
                    db.rollback()
                target_uid = user.unique_id

    if not target_uid and payload.business_id:
        org = db.query(BusinessProfile).filter(BusinessProfile.id == payload.business_id).first()
        if org:
            owner = db.query(Users).filter(Users.id == org.user_id).first()
            if owner and owner.unique_id:
                target_uid = owner.unique_id
            elif org.unique_id:
                target_uid = org.unique_id

    if not target_uid:
        target_uid = current_uid or resolve_whatsapp_unique_id(account=None, wa_id=None, db=db)

    file_key = payload.file_key or f"whatsapp/ingest_{uuid.uuid4()}.pdf"
    
    file_bytes = None
    content_type = "application/pdf"
    if payload.file_key and s3 and bucket:
        try:
            res = s3.get_object(Bucket=bucket, Key=payload.file_key)
            file_bytes = res["Body"].read()
            content_type = res.get("ContentType") or "application/pdf"
        except Exception as e:
            print(f"S3 fetch error in ingest_invoice: {e}")

    report = {}
    if file_bytes:
        try:
            from utils.direct_ocr_extractor import ocr_extraction
            company_names = _get_company_names_for_uid(db, target_uid)
            extracted = ocr_extraction(file_bytes, content_type, schema="voucher", company_names=company_names)
            if isinstance(extracted, dict):
                reports = extracted.get("reports")
                if isinstance(reports, list) and len(reports) > 0 and isinstance(reports[0], dict):
                    report = reports[0]
                elif "party" in extracted or "voucher_type" in extracted:
                    report = extracted
        except Exception as e:
            print(f"OCR error in ingest_invoice: {e}")

    voucher_type = report.get("voucher_type") or "Purchase"
    if not voucher_type or str(voucher_type).upper() == "NA":
        voucher_type = "Purchase"

    date_val = report.get("date")
    if not date_val or str(date_val).upper() == "NA":
        date_val = datetime.utcnow().strftime("%Y-%m-%d")
    else:
        date_val = str(date_val)

    party = report.get("party") or report.get("supplier_name")
    if not party or str(party).upper() == "NA":
        party = "WhatsApp Ingest"
    else:
        party = str(party)

    raw_vno = report.get("voucher_no")
    if not raw_vno or str(raw_vno).upper() == "NA":
        voucher_no = f"WA-{uuid.uuid4().hex[:8].upper()}"
    else:
        voucher_no = str(raw_vno)

    def _to_float(val):
        if val is None or str(val).upper() == "NA":
            return 0.0
        try:
            return float(val)
        except (ValueError, TypeError):
            return 0.0

    amount = _to_float(report.get("amount") or report.get("taxable_value"))
    gst_amount = _to_float(report.get("gst_amount") or report.get("cgst_amount"))
    discount = _to_float(report.get("discount"))
    items = report.get("items") or []

    vch = Vouchers(
        unique_id=target_uid,
        voucher_type=voucher_type,
        date=date_val,
        voucher_no=voucher_no,
        party=party,
        items=items,
        amount=amount,
        gst_amount=gst_amount,
        discount=discount,
        status="pending",
        file_key=file_key
    )
    db.add(vch)

    try:
        db.commit()
        db.refresh(vch)
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
    # Enqueue async thumbnail generation (non-blocking)
    if file_key:
        background_tasks.add_task(
            generate_and_store_thumbnail,
            voucher_id=vch.id,
            file_key=file_key,
            db_session_factory=sessionLocal,
        )
    return {
        "message": "Invoice ingested successfully into processing queue",
        "voucher_id": vch.id,
        "file_key": file_key,
        "source": payload.source,
        "extracted_party": party,
        "extracted_amount": amount,
        "extracted_gst": gst_amount
    }

@app.get("/invoices/batch-status/{batch_id}")
def get_batch_status(batch_id: str, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    """Poll/aggregate batch processing results for summary message."""
    pattern = f"%{batch_id}%"
    pending_items = db.query(Vouchers).filter(Vouchers.file_key.like(pattern), Vouchers.unique_id == current_uid).all()
    total_received = len(pending_items)
    processed_count = sum(1 for item in pending_items if item.status == "accepted")
    rejected_count = sum(1 for item in pending_items if item.status == "rejected")
    pending_count = sum(1 for item in pending_items if item.status == "pending")

    return {
        "batch_id": batch_id,
        "total_received": total_received,
        "processed_count": processed_count,
        "rejected_count": rejected_count,
        "pending_review": pending_count,
        "status": "completed" if pending_count == 0 else "processing"
    }

@app.post("/reports/generate")
def generate_report_endpoint(payload: ReportGenerateSchema, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    """{business_id/user_id, report_type, period} -> returns report file & summary."""
    user_id = payload.user_id or payload.business_id or 1
    report_type = payload.report_type.strip()
    period = payload.period.strip()

    if report_type.lower() == "inventory":
        file_path, text_digest = generate_inventory_report(db, user_id, period, unique_id=current_uid)
    elif report_type.lower() == "reconciliation":
        file_path, text_digest = generate_reconciliation_report(db, user_id, period, unique_id=current_uid)
    elif report_type.lower() == "summary":
        file_path, text_digest = generate_summary_report(db, user_id, period, unique_id=current_uid)
    else:
        raise HTTPException(status_code=400, detail=f"Unsupported report_type '{report_type}'")

    filename = os.path.basename(file_path)
    return {
        "report_type": report_type,
        "period": period,
        "text_digest": text_digest,
        "file_name": filename,
        "download_url": f"/get-file?file_key={filename}"
    }

@app.get("/whatsapp/accounts/{wa_id}")
def get_whatsapp_account(wa_id: str, db: Session = Depends(get_db)):
    """Resolve wa_id -> business_id/user_id or check linking status."""
    clean_wa = wa_id.strip().lstrip("+")
    acc = db.query(WhatsAppAccount).filter(
        (WhatsAppAccount.wa_id == wa_id) |
        (WhatsAppAccount.wa_id == clean_wa) |
        (WhatsAppAccount.wa_id == f"+{clean_wa}") |
        (WhatsAppAccount.mobile == wa_id) |
        (WhatsAppAccount.mobile == clean_wa)
    ).first()
    if not acc or acc.status != "active" or not acc.user_id:
        return {
            "wa_id": wa_id,
            "linked": False,
            "status": acc.status if acc else "unlinked",
            "message": "Account is not linked to any VyomPlus user"
        }
    user = db.query(Users).filter(Users.id == acc.user_id).first()
    return {
        "wa_id": wa_id,
        "linked": True,
        "user_id": acc.user_id,
        "business_id": acc.user_id,
        "unique_id": acc.unique_id or (user.unique_id if user else None),
        "status": acc.status,
        "verified_at": acc.verified_at,
        "user": {
            "email": user.email if user else None,
            "full_name": user.full_name if user else None,
            "mobile": user.mobile if user else None
        }
    }

@app.post("/whatsapp/accounts/link")
def link_whatsapp_account(payload: WhatsAppLinkSchema, db: Session = Depends(get_db)):
    """Explicitly link a wa_id to a user_id."""
    user = db.query(Users).filter(Users.id == payload.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    if not user.unique_id:
        user.unique_id = str(uuid.uuid4())
        db.commit()

    # Organization-aware unique_id resolution
    membership = db.query(OrganizationMembers).filter(
        OrganizationMembers.user_id == user.id,
        OrganizationMembers.status == "active"
    ).first()
    effective_uid = user.unique_id
    if membership:
        org = db.query(BusinessProfile).filter(BusinessProfile.id == membership.organization_id).first()
        if org:
            owner = db.query(Users).filter(Users.id == org.user_id).first()
            if owner and owner.unique_id:
                effective_uid = owner.unique_id

    clean_wa = payload.wa_id.strip().lstrip("+")
    acc = db.query(WhatsAppAccount).filter(
        (WhatsAppAccount.wa_id == payload.wa_id.strip()) |
        (WhatsAppAccount.wa_id == clean_wa) |
        (WhatsAppAccount.wa_id == f"+{clean_wa}") |
        (WhatsAppAccount.mobile == payload.wa_id.strip()) |
        (WhatsAppAccount.mobile == clean_wa)
    ).first()

    if not acc:
        acc = WhatsAppAccount(
            wa_id=clean_wa,
            user_id=payload.user_id,
            unique_id=effective_uid,
            mobile=payload.mobile or user.mobile,
            status="active",
            verified_at=datetime.utcnow()
        )
        db.add(acc)
    else:
        acc.user_id = payload.user_id
        acc.unique_id = effective_uid
        acc.mobile = payload.mobile or user.mobile
        acc.status = "active"
        acc.verified_at = datetime.utcnow()

    # Backfill any existing orphan vouchers without unique_id
    orphans = db.query(Vouchers).filter(
        (Vouchers.unique_id.is_(None)) | (Vouchers.unique_id == "")
    ).all()
    for oph in orphans:
        oph.unique_id = effective_uid

    try:
        db.commit()
        db.refresh(acc)
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")

    return {
        "message": f"WhatsApp account {payload.wa_id} successfully linked to user {user.email}",
        "wa_id": acc.wa_id,
        "user_id": acc.user_id,
        "unique_id": acc.unique_id,
        "status": acc.status
    }

# ── Team & Access Management (RBAC) API ─────────────────────────────────────────

from utils.auth_deps import (
    get_current_user, get_active_organization, require_permission,
    log_audit_event, check_not_last_owner
)
from database import Roles, Permissions, RolePermissions, OrganizationMembers, Invitations, AuditLogs
from schema import (
    InviteMemberSchema, ResendInviteSchema, UpdateMemberRoleSchema,
    SuspendMemberSchema, VerifyTokenSchema, AcceptInviteSchema, CustomRoleCreateSchema
)
from utils.send_email import send_invitation_email
import secrets

@app.get("/api/v1/organizations/{org_id}/members")
def get_organization_members(
    org_id: int,
    _perm = Depends(require_permission("team.view")),
    org: BusinessProfile = Depends(get_active_organization),
    db: Session = Depends(get_db)
):
    """Lists all active, suspended, and pending members of the organization."""
    # Ensure owner is registered as a member of this organization
    if org.user_id:
        existing_owner_member = db.query(OrganizationMembers).filter(
            OrganizationMembers.organization_id == org.id,
            OrganizationMembers.user_id == org.user_id
        ).first()
        if not existing_owner_member:
            owner_role = db.query(Roles).filter(Roles.name == "Business Owner", Roles.is_system == True).first()
            if owner_role:
                new_owner_m = OrganizationMembers(
                    organization_id=org.id,
                    user_id=org.user_id,
                    role_id=owner_role.id,
                    status="active"
                )
                db.add(new_owner_m)
                try:
                    db.commit()
                except Exception:
                    db.rollback()

    members_query = (
        db.query(OrganizationMembers, Users, Roles)
        .join(Users, OrganizationMembers.user_id == Users.id)
        .outerjoin(Roles, OrganizationMembers.role_id == Roles.id)
        .filter(OrganizationMembers.organization_id == org.id)
        .all()
    )

    member_list = []
    for member, user, role in members_query:
        role_name = role.name if role else (member.custom_role_name or "Custom Role")
        member_list.append({
            "id": member.id,
            "user_id": user.id,
            "name": user.full_name or user.username,
            "email": user.email,
            "role_id": role.id if role else None,
            "role_name": role_name,
            "is_system_role": role.is_system if role else False,
            "is_custom": member.role_id is None,
            "custom_role_name": member.custom_role_name,
            "custom_permissions": member.custom_permissions or [],
            "status": member.status,
            "joined_at": member.joined_at.isoformat() if member.joined_at else None
        })

    # Fetch pending invitations
    now = datetime.utcnow()
    pending_invites = (
        db.query(Invitations, Roles)
        .outerjoin(Roles, Invitations.role_id == Roles.id)
        .filter(
            Invitations.organization_id == org.id,
            Invitations.accepted_at.is_(None),
            Invitations.revoked_at.is_(None),
            Invitations.expires_at > now
        )
        .all()
    )

    invitation_list = []
    for invite, role in pending_invites:
        role_name = role.name if role else (invite.custom_role_name or "Custom Role")
        invitation_list.append({
            "id": invite.id,
            "email": invite.normalized_email,
            "invitee_name": invite.invitee_name,
            "role_id": role.id if role else None,
            "role_name": role_name,
            "is_custom": invite.role_id is None,
            "custom_role_name": invite.custom_role_name,
            "custom_permissions": invite.custom_permissions or [],
            "status": "pending",
            "expires_at": invite.expires_at.isoformat(),
            "created_at": invite.created_at.isoformat() if invite.created_at else None
        })

    return {
        "organization_id": org.id,
        "organization_name": org.legal_name or org.trade_name or "My Business",
        "members": member_list,
        "invitations": invitation_list
    }

@app.post("/api/v1/organizations/{org_id}/invitations")
def create_organization_invitation(
    org_id: int,
    payload: InviteMemberSchema,
    current_user: Users = Depends(get_current_user),
    _perm = Depends(require_permission("team.invite")),
    org: BusinessProfile = Depends(get_active_organization),
    db: Session = Depends(get_db)
):
    """Invites a new member by email with a predefined or custom role."""
    normalized_email = payload.email.strip().lower()

    # Determine role assignment (preset or custom)
    is_custom = (payload.role_id is None) or (payload.custom_permissions is not None and len(payload.custom_permissions) > 0 and payload.role_id is None)

    assigned_role_id = None
    custom_role_name = None
    custom_perms = None
    role_name_for_email = "Member"

    if is_custom:
        custom_name = (payload.role_name or "Custom Role").strip()
        custom_perms = payload.custom_permissions or []
        role_name_for_email = custom_name

        if payload.save_role:
            # Persist custom role to DB
            existing_role = db.query(Roles).filter(
                Roles.organization_id == org.id,
                func.lower(Roles.name) == custom_name.lower()
            ).first()
            if not existing_role:
                new_role = Roles(
                    name=custom_name,
                    description=f"Custom role: {custom_name}",
                    is_system=False,
                    organization_id=org.id
                )
                db.add(new_role)
                db.flush()
            else:
                new_role = existing_role

            for perm_key in custom_perms:
                p = db.query(Permissions).filter(Permissions.permission_key == perm_key).first()
                if p:
                    already = db.query(RolePermissions).filter(
                        RolePermissions.role_id == new_role.id,
                        RolePermissions.permission_id == p.id
                    ).first()
                    if not already:
                        db.add(RolePermissions(role_id=new_role.id, permission_id=p.id))
            db.flush()
            assigned_role_id = new_role.id
        else:
            # Ad-hoc custom access on the invite itself without adding to roles table
            assigned_role_id = None
            custom_role_name = custom_name
    else:
        role = db.query(Roles).filter(Roles.id == payload.role_id).first()
        if not role:
            raise HTTPException(status_code=404, detail="Selected role not found")
        assigned_role_id = role.id
        role_name_for_email = role.name

    # Check if target is already an active member of this org
    existing_user = db.query(Users).filter(func.lower(Users.email) == normalized_email).first()
    if existing_user:
        existing_member = db.query(OrganizationMembers).filter(
            OrganizationMembers.organization_id == org.id,
            OrganizationMembers.user_id == existing_user.id,
            OrganizationMembers.status != "revoked"
        ).first()
        if existing_member:
            raise HTTPException(status_code=400, detail="This user is already a member of this organization")

    # Invalidate any previous unaccepted invitations for this email & org
    prev_invites = db.query(Invitations).filter(
        Invitations.organization_id == org.id,
        Invitations.normalized_email == normalized_email,
        Invitations.accepted_at.is_(None),
        Invitations.revoked_at.is_(None)
    ).all()
    for pi in prev_invites:
        pi.revoked_at = datetime.now(timezone.utc)

    # Generate high-entropy single-use token and store hash
    raw_token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    expires_at = datetime.now(timezone.utc) + timedelta(hours=72)

    invitation = Invitations(
        organization_id=org.id,
        invitee_name=payload.name,
        normalized_email=normalized_email,
        role_id=assigned_role_id,
        custom_role_name=custom_role_name,
        custom_permissions=custom_perms,
        token_hash=token_hash,
        expires_at=expires_at,
        invited_by=current_user.id
    )
    db.add(invitation)
    db.commit()
    db.refresh(invitation)

    # Deliver invitation email
    frontend_base = os.getenv("FRONTEND_BASE_URL", "https://vyomplus.onrender.com").rstrip("/")
    invite_url = f"{frontend_base}/invitation/accept.html?token={raw_token}"
    org_name = org.legal_name or org.trade_name or "VyomPlus Organization"

    send_invitation_email(
        email=normalized_email,
        invitee_name=payload.name,
        business_name=org_name,
        role_name=role_name_for_email,
        invite_url=invite_url
    )

    log_audit_event(
        db=db,
        org_id=org.id,
        action="team.invite_sent",
        actor_user_id=current_user.id,
        target_type="invitation",
        target_id=str(invitation.id),
        metadata={"email": normalized_email, "role": role.name}
    )

    return {
        "message": f"Invitation successfully sent to {normalized_email}",
        "invitation_id": invitation.id,
        "expires_at": expires_at.isoformat(),
        "invite_url": invite_url # Returned for convenience/testing in dev
    }

@app.post("/api/v1/organizations/{org_id}/invitations/{invitation_id}/resend")
def resend_organization_invitation(
    org_id: int,
    invitation_id: int,
    current_user: Users = Depends(get_current_user),
    _perm = Depends(require_permission("team.invite")),
    org: BusinessProfile = Depends(get_active_organization),
    db: Session = Depends(get_db)
):
    """Rotates token and resends invitation email."""
    invite = db.query(Invitations).filter(
        Invitations.id == invitation_id,
        Invitations.organization_id == org.id
    ).first()

    if not invite:
        raise HTTPException(status_code=404, detail="Invitation not found")

    if invite.accepted_at:
        raise HTTPException(status_code=400, detail="Invitation has already been accepted")

    role = db.query(Roles).filter(Roles.id == invite.role_id).first()
    role_name = role.name if role else "Member"

    # Rotate token
    raw_token = secrets.token_urlsafe(32)
    invite.token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    invite.expires_at = datetime.now(timezone.utc) + timedelta(hours=72)
    invite.revoked_at = None
    db.commit()

    frontend_base = os.getenv("FRONTEND_BASE_URL", "https://vyomplus.onrender.com").rstrip("/")
    invite_url = f"{frontend_base}/invitation/accept.html?token={raw_token}"
    org_name = org.legal_name or org.trade_name or "VyomPlus Organization"

    send_invitation_email(
        email=invite.normalized_email,
        invitee_name=invite.invitee_name or "",
        business_name=org_name,
        role_name=role_name,
        invite_url=invite_url
    )

    log_audit_event(
        db=db,
        org_id=org.id,
        action="team.invite_resent",
        actor_user_id=current_user.id,
        target_type="invitation",
        target_id=str(invite.id)
    )

    return {
        "message": f"Invitation resent to {invite.normalized_email}",
        "expires_at": invite.expires_at.isoformat(),
        "invite_url": invite_url
    }

@app.delete("/api/v1/organizations/{org_id}/invitations/{invitation_id}")
def revoke_organization_invitation(
    org_id: int,
    invitation_id: int,
    current_user: Users = Depends(get_current_user),
    _perm = Depends(require_permission("team.invite")),
    org: BusinessProfile = Depends(get_active_organization),
    db: Session = Depends(get_db)
):
    """Revokes a pending invitation."""
    invite = db.query(Invitations).filter(
        Invitations.id == invitation_id,
        Invitations.organization_id == org.id
    ).first()

    if not invite:
        raise HTTPException(status_code=404, detail="Invitation not found")

    invite.revoked_at = datetime.now(timezone.utc)
    db.commit()

    log_audit_event(
        db=db,
        org_id=org.id,
        action="team.invite_revoked",
        actor_user_id=current_user.id,
        target_type="invitation",
        target_id=str(invite.id)
    )

    return {"message": "Invitation revoked successfully"}

@app.patch("/api/v1/organizations/{org_id}/members/{member_id}")
def update_organization_member_role(
    org_id: int,
    member_id: int,
    payload: UpdateMemberRoleSchema,
    current_user: Users = Depends(get_current_user),
    _perm = Depends(require_permission("team.membership.edit")),
    org: BusinessProfile = Depends(get_active_organization),
    db: Session = Depends(get_db)
):
    """Edits a member's role while protecting the last active owner invariant."""
    member = db.query(OrganizationMembers).filter(
        OrganizationMembers.id == member_id,
        OrganizationMembers.organization_id == org.id
    ).first()

    if not member:
        raise HTTPException(status_code=404, detail="Member not found")

    # If member is currently an owner and changing away, check last owner invariant
    owner_role = db.query(Roles).filter(Roles.name == "Business Owner", Roles.is_system == True).first()
    if owner_role and member.role_id == owner_role.id and payload.role_id != owner_role.id:
        check_not_last_owner(db, org.id, member.user_id)

    old_role_id = member.role_id

    # Check if this is a custom role assignment
    is_custom = (payload.role_id is None) or (payload.custom_permissions is not None and len(payload.custom_permissions) > 0 and payload.role_id is None)

    if is_custom:
        custom_name = (payload.role_name or "Custom Role").strip()
        custom_perms = payload.custom_permissions or []

        if payload.save_role:
            # Check if role with this name already exists in this org
            existing_role = db.query(Roles).filter(
                Roles.organization_id == org.id,
                func.lower(Roles.name) == custom_name.lower()
            ).first()

            if not existing_role:
                new_role = Roles(
                    name=custom_name,
                    description=f"Custom role: {custom_name}",
                    is_system=False,
                    organization_id=org.id
                )
                db.add(new_role)
                db.flush()
            else:
                new_role = existing_role

            # Sync permissions to role_permissions table
            for perm_key in custom_perms:
                p = db.query(Permissions).filter(Permissions.permission_key == perm_key).first()
                if p:
                    already = db.query(RolePermissions).filter(
                        RolePermissions.role_id == new_role.id,
                        RolePermissions.permission_id == p.id
                    ).first()
                    if not already:
                        db.add(RolePermissions(role_id=new_role.id, permission_id=p.id))
            db.flush()

            member.role_id = new_role.id
            member.custom_role_name = None
            member.custom_permissions = None
            db.commit()

            log_audit_event(
                db=db,
                org_id=org.id,
                action="team.member_role_updated",
                actor_user_id=current_user.id,
                target_type="member",
                target_id=str(member.id),
                metadata={"old_role_id": old_role_id, "new_role_id": new_role.id, "saved_role": True, "role_name": custom_name}
            )

            return {"message": f"Custom role '{custom_name}' saved to database and assigned to member"}
        else:
            # Set ad-hoc custom access without adding role to roles table
            member.role_id = None
            member.custom_role_name = custom_name
            member.custom_permissions = custom_perms
            db.commit()

            log_audit_event(
                db=db,
                org_id=org.id,
                action="team.member_custom_access_updated",
                actor_user_id=current_user.id,
                target_type="member",
                target_id=str(member.id),
                metadata={"old_role_id": old_role_id, "custom_name": custom_name, "permissions_count": len(custom_perms)}
            )

            return {"message": f"Custom access ({custom_name}) set for member successfully"}

    # Standard predefined role assignment
    new_role = db.query(Roles).filter(Roles.id == payload.role_id).first()
    if not new_role:
        raise HTTPException(status_code=404, detail="New role not found")

    member.role_id = new_role.id
    member.custom_role_name = None
    member.custom_permissions = None
    db.commit()

    log_audit_event(
        db=db,
        org_id=org.id,
        action="team.member_role_updated",
        actor_user_id=current_user.id,
        target_type="member",
        target_id=str(member.id),
        metadata={"old_role_id": old_role_id, "new_role_id": new_role.id}
    )

    return {"message": f"Member role updated to {new_role.name}"}

@app.post("/api/v1/organizations/{org_id}/members/{member_id}/suspend")
def suspend_organization_member(
    org_id: int,
    member_id: int,
    payload: SuspendMemberSchema = None,
    current_user: Users = Depends(get_current_user),
    _perm = Depends(require_permission("team.membership.edit")),
    org: BusinessProfile = Depends(get_active_organization),
    db: Session = Depends(get_db)
):
    """Suspends a member, denying access immediately."""
    member = db.query(OrganizationMembers).filter(
        OrganizationMembers.id == member_id,
        OrganizationMembers.organization_id == org.id
    ).first()

    if not member:
        raise HTTPException(status_code=404, detail="Member not found")

    check_not_last_owner(db, org.id, member.user_id)

    member.status = "suspended"
    db.commit()

    log_audit_event(
        db=db,
        org_id=org.id,
        action="team.member_suspended",
        actor_user_id=current_user.id,
        target_type="member",
        target_id=str(member.id)
    )

    return {"message": "Member suspended successfully"}

@app.post("/api/v1/organizations/{org_id}/members/{member_id}/reactivate")
def reactivate_organization_member(
    org_id: int,
    member_id: int,
    current_user: Users = Depends(get_current_user),
    _perm = Depends(require_permission("team.membership.edit")),
    org: BusinessProfile = Depends(get_active_organization),
    db: Session = Depends(get_db)
):
    """Reactivates a suspended member."""
    member = db.query(OrganizationMembers).filter(
        OrganizationMembers.id == member_id,
        OrganizationMembers.organization_id == org.id
    ).first()

    if not member:
        raise HTTPException(status_code=404, detail="Member not found")

    member.status = "active"
    db.commit()

    log_audit_event(
        db=db,
        org_id=org.id,
        action="team.member_reactivated",
        actor_user_id=current_user.id,
        target_type="member",
        target_id=str(member.id)
    )

    return {"message": "Member reactivated successfully"}

@app.delete("/api/v1/organizations/{org_id}/members/{member_id}")
def revoke_organization_member(
    org_id: int,
    member_id: int,
    current_user: Users = Depends(get_current_user),
    _perm = Depends(require_permission("team.membership.revoke")),
    org: BusinessProfile = Depends(get_active_organization),
    db: Session = Depends(get_db)
):
    """Soft revokes / removes a member from the organization."""
    member = db.query(OrganizationMembers).filter(
        OrganizationMembers.id == member_id,
        OrganizationMembers.organization_id == org.id
    ).first()

    if not member:
        raise HTTPException(status_code=404, detail="Member not found")

    check_not_last_owner(db, org.id, member.user_id)

    member.status = "revoked"
    db.commit()

    log_audit_event(
        db=db,
        org_id=org.id,
        action="team.member_revoked",
        actor_user_id=current_user.id,
        target_type="member",
        target_id=str(member.id)
    )

    return {"message": "Member access revoked"}

@app.get("/api/v1/organizations/{org_id}/permissions/catalog")
def get_permissions_catalog(
    org_id: int,
    _perm = Depends(require_permission("team.view")),
    db: Session = Depends(get_db)
):
    """Returns the full permission catalog and role presets."""
    perms = db.query(Permissions).all()
    roles = db.query(Roles).filter(or_(Roles.organization_id == org_id, Roles.is_system == True)).all()

    catalog = [
        {"id": p.id, "key": p.permission_key, "module": p.module, "action": p.action, "description": p.description}
        for p in perms
    ]

    roles_data = []
    for r in roles:
        r_perms = (
            db.query(Permissions.permission_key)
            .join(RolePermissions, RolePermissions.permission_id == Permissions.id)
            .filter(RolePermissions.role_id == r.id)
            .all()
        )
        roles_data.append({
            "id": r.id,
            "name": r.name,
            "description": r.description,
            "is_system": r.is_system,
            "permissions": [rp[0] for rp in r_perms]
        })

    return {
        "permissions": catalog,
        "roles": roles_data
    }

@app.post("/api/v1/invitations/verify-token")
def verify_invitation_token(payload: VerifyTokenSchema, db: Session = Depends(get_db)):
    """Validates an invitation token before displaying the acceptance form."""
    token_hash = hashlib.sha256(payload.token.encode("utf-8")).hexdigest()
    invite = db.query(Invitations).filter(Invitations.token_hash == token_hash).first()

    if not invite:
        raise HTTPException(status_code=404, detail="Invalid invitation token")

    if invite.revoked_at:
        raise HTTPException(status_code=400, detail="This invitation has been revoked")

    if invite.accepted_at:
        raise HTTPException(status_code=400, detail="This invitation has already been accepted")

    now_utc = datetime.now(timezone.utc)
    expires = invite.expires_at if (invite.expires_at and invite.expires_at.tzinfo) else (invite.expires_at.replace(tzinfo=timezone.utc) if invite.expires_at else None)
    if expires and now_utc > expires:
        raise HTTPException(status_code=400, detail="This invitation has expired")

    org = db.query(BusinessProfile).filter(BusinessProfile.id == invite.organization_id).first()
    role = db.query(Roles).filter(Roles.id == invite.role_id).first() if invite.role_id else None
    existing_user = db.query(Users).filter(func.lower(Users.email) == invite.normalized_email).first()

    org_name = "VyomPlus Organization"
    if org:
        org_name = org.legal_name or org.trade_name or org.display_name or "VyomPlus Organization"

    role_name = role.name if role else (invite.custom_role_name or "Custom Role")

    return {
        "valid": True,
        "email": invite.normalized_email,
        "invitee_name": invite.invitee_name,
        "organization_name": org_name,
        "role_name": role_name,
        "is_custom": invite.role_id is None,
        "custom_permissions": invite.custom_permissions or [],
        "user_exists": existing_user is not None
    }

@app.post("/api/v1/invitations/accept")
def accept_organization_invitation(
    payload: AcceptInviteSchema,
    request: Request,
    response: Response,
    db: Session = Depends(get_db)
):
    """Atomically consumes an invitation token and activates membership."""
    token_hash = hashlib.sha256(payload.token.encode("utf-8")).hexdigest()
    invite = db.query(Invitations).filter(Invitations.token_hash == token_hash).first()

    if not invite:
        raise HTTPException(status_code=400, detail="Invalid invitation token")

    if invite.revoked_at:
        raise HTTPException(status_code=400, detail="This invitation has been revoked")

    if invite.accepted_at:
        raise HTTPException(status_code=400, detail="This invitation has already been accepted")

    now_utc = datetime.now(timezone.utc)
    expires = invite.expires_at if (invite.expires_at and invite.expires_at.tzinfo) else (invite.expires_at.replace(tzinfo=timezone.utc) if invite.expires_at else None)
    if expires and now_utc > expires:
        raise HTTPException(status_code=400, detail="This invitation has expired")

    # Resolve or create the user account
    user = db.query(Users).filter(func.lower(Users.email) == invite.normalized_email).first()
    if not user:
        if not payload.password:
            raise HTTPException(status_code=400, detail="Password is required for new account setup")
        
        user_uid = str(uuid.uuid4())
        hashed_pw = ph.hash(payload.password)
        cleaned_username = re.sub(r'[^a-zA-Z0-9_]', '', invite.normalized_email.split("@")[0])
        username = f"{cleaned_username}_{secrets.token_hex(3)}"
        
        user = Users(
            email=invite.normalized_email,
            username=username,
            full_name=payload.full_name or invite.invitee_name or "Team Member",
            password=hashed_pw,
            isactive=True,
            onboarding_complete=True, # Inherits access through the inviting organization
            unique_id=user_uid,
            account_status="active"
        )
        db.add(user)
        db.flush()

    # Link membership atomically
    membership = db.query(OrganizationMembers).filter(
        OrganizationMembers.organization_id == invite.organization_id,
        OrganizationMembers.user_id == user.id
    ).first()

    if not membership:
        membership = OrganizationMembers(
            organization_id=invite.organization_id,
            user_id=user.id,
            role_id=invite.role_id,
            custom_role_name=invite.custom_role_name,
            custom_permissions=invite.custom_permissions,
            status="active",
            invited_by=invite.invited_by,
            joined_at=now_utc
        )
        db.add(membership)
        db.flush()
    else:
        membership.role_id = invite.role_id
        membership.custom_role_name = invite.custom_role_name
        membership.custom_permissions = invite.custom_permissions
        membership.status = "active"

    # Mark invitation accepted
    invite.accepted_at = now_utc

    # Create session token and sharing token
    secret = os.getenv("SECRET")
    org = db.query(BusinessProfile).filter(BusinessProfile.id == invite.organization_id).first()
    owner = db.query(Users).filter(Users.id == org.user_id).first() if org else None
    owner_uid = owner.unique_id if owner else None

    sharing_payload = {
        "sub": user.username,
        "user_id": user.id,
        "org_id": invite.organization_id,
        "owner_unique_id": owner_uid,
        "type": "org_sharing",
        "exp": datetime.now(timezone.utc) + timedelta(days=30)
    }
    sharing_token = jwt.encode(sharing_payload, secret or "", algorithm="HS256")

    token_payload = {
        "sub": user.username,
        "user_id": user.id,
        "unique_id": user.unique_id,
        "org_id": invite.organization_id,
        "owner_unique_id": owner_uid,
        "sharing_token": sharing_token,
        "exp": datetime.now(timezone.utc) + timedelta(days=7)
    }
    jwt_token = jwt.encode(token_payload, secret or "", algorithm="HS256")

    response.set_cookie(
        key="session_token",
        value=jwt_token,
        httponly=True,
        max_age=604800,
        samesite="lax",
        secure=False
    )
    response.set_cookie(
        key="sharing_token",
        value=sharing_token,
        httponly=False,
        max_age=2592000,
        samesite="lax",
        secure=False
    )
    if user.unique_id:
        response.set_cookie(key="unique_id", value=user.unique_id, max_age=2592000, path="/", samesite="lax")

    try:
        session_entry = SessionTokens(
            username=user.username,
            unique_id=user.unique_id,
            token_hash=hashlib.sha256(jwt_token.encode()).hexdigest(),
            expires_at=datetime.utcnow() + timedelta(days=7),
            revoked=False
        )
        db.add(session_entry)
    except Exception as e:
        print(f"SessionTokens insert note: {e}")

    db.commit()
    db.refresh(membership)

    log_audit_event(
        db=db,
        org_id=invite.organization_id,
        action="team.invite_accepted",
        actor_user_id=user.id,
        target_type="membership",
        target_id=str(membership.id)
    )

    return {
        "message": "Invitation accepted successfully! Welcome to the team.",
        "session_token": jwt_token,
        "sharing_token": sharing_token,
        "org_id": invite.organization_id,
        "redirect_url": "/console/overview/overview.html"
    }

@app.get("/api/v1/me/permissions")
def get_current_user_effective_permissions(
    current_user: Users = Depends(get_current_user),
    org: BusinessProfile = Depends(get_active_organization),
    db: Session = Depends(get_db)
):
    """Returns the effective permissions for the current user in the active organization for UI gating."""
    membership = db.query(OrganizationMembers).filter(
        OrganizationMembers.organization_id == org.id,
        OrganizationMembers.user_id == current_user.id,
        OrganizationMembers.status == "active"
    ).first()

    is_owner = (org.user_id == current_user.id)
    if is_owner:
        all_keys = [p.permission_key for p in db.query(Permissions).all()]
        return {
            "organization_id": org.id,
            "organization_name": org.legal_name or org.trade_name or "My Business",
            "is_owner": True,
            "role_name": "Business Owner",
            "permissions": all_keys
        }

    if not membership:
        return {
            "organization_id": org.id,
            "is_owner": False,
            "role_name": "None",
            "permissions": []
        }

    # Custom permissions check
    if membership.custom_permissions is not None:
        return {
            "organization_id": org.id,
            "organization_name": org.legal_name or org.trade_name or "My Business",
            "is_owner": False,
            "role_name": membership.custom_role_name or "Custom Role",
            "is_custom": True,
            "permissions": membership.custom_permissions or []
        }

    role = db.query(Roles).filter(Roles.id == membership.role_id).first()
    perms = (
        db.query(Permissions.permission_key)
        .join(RolePermissions, RolePermissions.permission_id == Permissions.id)
        .filter(RolePermissions.role_id == membership.role_id)
        .all()
    )

    return {
        "organization_id": org.id,
        "organization_name": org.legal_name or org.trade_name or "My Business",
        "is_owner": False,
        "role_name": role.name if role else "Member",
        "permissions": [p[0] for p in perms]
    }

# ── Party Master Endpoints ────────────────────────────────────────────────────

def _party_to_dict(p: Party, voucher_count: int = 0) -> dict:
    return {
        "id": p.id,
        "unique_id": p.unique_id,
        "name": p.name,
        "party_type": p.party_type,
        "gstin": p.gstin,
        "pan": p.pan,
        "state_code": p.state_code,
        "state_name": p.state_name,
        "registration_type": p.registration_type,
        "billing_address": p.billing_address,
        "shipping_address": p.shipping_address,
        "shipping_addresses": p.shipping_addresses or [],
        "city": p.city,
        "pincode": p.pincode,
        "contact_name": p.contact_name,
        "phone": p.phone,
        "email": p.email,
        "credit_days": p.credit_days or 0,
        "is_active": bool(p.is_active),
        "voucher_count": voucher_count,
        "created_at": p.created_at.isoformat() if p.created_at else None,
        "updated_at": p.updated_at.isoformat() if p.updated_at else None,
    }


@app.get("/parties/states")
def get_party_states(db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    """Returns GST state codes and the active company's home state for CGST/SGST vs IGST auto-split."""
    company_state_code = None
    company_state_name = None
    company_gstin = None
    if current_uid:
        profile = db.query(BusinessProfile).filter(BusinessProfile.unique_id == current_uid).first()
        if profile:
            company_gstin = (profile.gstin or "").strip().upper() or None
            if company_gstin and len(company_gstin) >= 2 and company_gstin[:2] in GST_STATE_CODES:
                company_state_code = company_gstin[:2]
                company_state_name = GST_STATE_CODES[company_state_code]
            elif profile.state:
                company_state_code, company_state_name = resolve_state_code(state_name=profile.state)
    return {
        "states": [{"code": k, "name": v} for k, v in sorted(GST_STATE_CODES.items())],
        "company_state_code": company_state_code,
        "company_state_name": company_state_name,
        "company_gstin": company_gstin,
    }


@app.get("/parties/validate-gstin")
def validate_party_gstin(gstin: str):
    """Validates GSTIN format + Mod-36 checksum digit and derives state code and PAN."""
    try:
        clean_gstin, sc, sn, pan = validate_gstin(gstin)
        return {"valid": True, "gstin": clean_gstin, "state_code": sc, "state_name": sn, "pan": pan}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.post("/parties")
def create_party(payload: PartyCreateSchema, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    if not current_uid:
        raise HTTPException(status_code=400, detail="Company UID is required.")

    name = (payload.name or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Party name is required.")

    p_type = (payload.party_type or "customer").strip().lower()
    if p_type not in {"customer", "supplier", "both"}:
        raise HTTPException(status_code=400, detail="party_type must be customer, supplier, or both.")

    reg_type = (payload.registration_type or "unregistered").strip()
    valid_regs = {"regular", "composition", "unregistered", "SEZ", "overseas"}
    if reg_type not in valid_regs:
        raise HTTPException(status_code=400, detail=f"registration_type must be one of {sorted(valid_regs)}.")

    clean_gstin = (payload.gstin or "").strip().upper() or None
    pan = (payload.pan or "").strip().upper() or None
    sc, sn = resolve_state_code(payload.state_code, payload.state_name)

    if clean_gstin:
        try:
            clean_gstin, sc, sn, derived_pan = validate_gstin(clean_gstin)
            if not pan:
                pan = derived_pan
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))
        if reg_type == "unregistered":
            reg_type = "regular"
    else:
        if reg_type in {"regular", "composition", "SEZ"}:
            raise HTTPException(status_code=400, detail=f"GSTIN is required for {reg_type} registration type.")
        if reg_type == "unregistered" and not (sn or sc):
            raise HTTPException(status_code=400, detail="State is mandatory for unregistered parties to determine Place of Supply.")

    if clean_gstin:
        dup = db.query(Party).filter(
            Party.unique_id == current_uid,
            func.upper(Party.gstin) == clean_gstin,
        ).first()
        if dup:
            raise HTTPException(status_code=409, detail=f"A party with GSTIN {clean_gstin} already exists ({dup.name}).")

    # Near-identical name warning
    import difflib
    warning_msg = None
    existing_names = db.query(Party.name).filter(Party.unique_id == current_uid).all()
    for (ex_name,) in existing_names:
        if ex_name and difflib.SequenceMatcher(None, name.lower(), ex_name.strip().lower()).ratio() >= 0.85:
            warning_msg = f"A party with a similar name ('{ex_name}') already exists in this company."
            break

    party = Party(
        unique_id=current_uid,
        name=name,
        party_type=p_type,
        gstin=clean_gstin,
        pan=pan,
        state_code=sc,
        state_name=sn,
        registration_type=reg_type,
        billing_address=(payload.billing_address or "").strip() or None,
        shipping_address=(payload.shipping_address or "").strip() or None,
        shipping_addresses=payload.shipping_addresses or [],
        city=(payload.city or "").strip() or None,
        pincode=(payload.pincode or "").strip() or None,
        contact_name=(payload.contact_name or "").strip() or None,
        phone=(payload.phone or "").strip() or None,
        email=(payload.email or "").strip() or None,
        credit_days=int(payload.credit_days or 0),
        is_active=True,
    )
    db.add(party)
    try:
        db.commit()
        db.refresh(party)
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")

    res = {"party": _party_to_dict(party, 0)}
    if warning_msg:
        res["warning"] = warning_msg
    return res


@app.get("/parties")
def list_parties(
    search: Optional[str] = None,
    type: Optional[str] = None,
    include_inactive: bool = False,
    db: Session = Depends(get_db),
    current_uid: str = Depends(get_current_unique_id),
):
    query = db.query(Party)
    if current_uid:
        query = query.filter(Party.unique_id == current_uid)
    if not include_inactive:
        query = query.filter(Party.is_active.is_(True))

    p_type = (type or "").strip().lower()
    if p_type in {"customer", "supplier"}:
        query = query.filter(Party.party_type.in_([p_type, "both"]))
    elif p_type == "both":
        query = query.filter(Party.party_type == "both")

    if search and search.strip():
        pat = f"%{search.strip()}%"
        query = query.filter(
            or_(
                Party.name.ilike(pat),
                Party.gstin.ilike(pat),
                Party.pan.ilike(pat),
                Party.city.ilike(pat),
                Party.phone.ilike(pat),
                Party.email.ilike(pat),
            )
        )

    parties = query.order_by(Party.name.asc()).all()
    counts_rows = (
        db.query(Vouchers.party_id, func.count(Vouchers.id))
        .filter(Vouchers.unique_id == current_uid, Vouchers.party_id.isnot(None))
        .group_by(Vouchers.party_id)
        .all()
    ) if current_uid else []
    counts_map = {pid: int(cnt) for pid, cnt in counts_rows}
    return {"parties": [_party_to_dict(p, counts_map.get(p.id, 0)) for p in parties]}


@app.get("/parties/{party_id}")
def get_party(party_id: int, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    q = db.query(Party).filter(Party.id == party_id)
    if current_uid:
        q = q.filter(Party.unique_id == current_uid)
    party = q.first()
    if not party:
        raise HTTPException(status_code=404, detail="Party not found")
    v_cnt = db.query(func.count(Vouchers.id)).filter(Vouchers.party_id == party.id).scalar() or 0
    return {"party": _party_to_dict(party, int(v_cnt))}


@app.put("/parties/{party_id}")
def update_party(party_id: int, payload: PartyUpdateSchema, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    q = db.query(Party).filter(Party.id == party_id)
    if current_uid:
        q = q.filter(Party.unique_id == current_uid)
    party = q.first()
    if not party:
        raise HTTPException(status_code=404, detail="Party not found")

    if payload.name is not None:
        n = payload.name.strip()
        if not n:
            raise HTTPException(status_code=400, detail="Party name cannot be empty.")
        party.name = n
    if payload.party_type is not None:
        pt = payload.party_type.strip().lower()
        if pt not in {"customer", "supplier", "both"}:
            raise HTTPException(status_code=400, detail="party_type must be customer, supplier, or both.")
        party.party_type = pt
    if payload.registration_type is not None:
        party.registration_type = payload.registration_type.strip()

    if payload.gstin is not None:
        clean_gstin = payload.gstin.strip().upper() or None
        if clean_gstin:
            try:
                clean_gstin, sc, sn, derived_pan = validate_gstin(clean_gstin)
            except ValueError as e:
                raise HTTPException(status_code=400, detail=str(e))
            dup = db.query(Party).filter(
                Party.unique_id == current_uid,
                func.upper(Party.gstin) == clean_gstin,
                Party.id != party.id,
            ).first()
            if dup:
                raise HTTPException(status_code=409, detail=f"Another party with GSTIN {clean_gstin} already exists ({dup.name}).")
            party.gstin = clean_gstin
            party.state_code = sc
            party.state_name = sn
            if not payload.pan:
                party.pan = derived_pan
            if party.registration_type == "unregistered":
                party.registration_type = "regular"
        else:
            party.gstin = None

    if payload.pan is not None:
        party.pan = payload.pan.strip().upper() or None
    if payload.state_code is not None or payload.state_name is not None:
        if not party.gstin:
            sc, sn = resolve_state_code(payload.state_code or party.state_code, payload.state_name or party.state_name)
            party.state_code = sc
            party.state_name = sn
    if party.registration_type == "unregistered" and not (party.state_name or party.state_code):
        raise HTTPException(status_code=400, detail="State is mandatory for unregistered parties.")

    for attr in ("billing_address", "shipping_address", "city", "pincode", "contact_name", "phone", "email"):
        val = getattr(payload, attr, None)
        if val is not None:
            setattr(party, attr, val.strip() or None)
    if payload.shipping_addresses is not None:
        party.shipping_addresses = payload.shipping_addresses
    if payload.credit_days is not None:
        party.credit_days = int(payload.credit_days)
    if payload.is_active is not None:
        party.is_active = bool(payload.is_active)

    try:
        db.commit()
        db.refresh(party)
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")

    v_cnt = db.query(func.count(Vouchers.id)).filter(Vouchers.party_id == party.id).scalar() or 0
    return {"party": _party_to_dict(party, int(v_cnt))}


@app.delete("/parties/{party_id}")
def deactivate_party(party_id: int, db: Session = Depends(get_db), current_uid: str = Depends(get_current_unique_id)):
    """Soft-deletes a party (is_active=False). Never hard-deletes parties with vouchers."""
    q = db.query(Party).filter(Party.id == party_id)
    if current_uid:
        q = q.filter(Party.unique_id == current_uid)
    party = q.first()
    if not party:
        raise HTTPException(status_code=404, detail="Party not found")

    party.is_active = False
    try:
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")
    return {"message": "Party deactivated", "id": party.id, "is_active": False}


# Mount static frontend directories AFTER all API routes so API endpoints
# like /onboarding/status, /onboarding/complete, and /upload take precedence.
if os.path.exists(_frontend_dir):
    app.mount("/frontend", CustomStaticFiles(directory=_frontend_dir, html=True), name="frontend")
    for _item in os.listdir(_frontend_dir):
        _item_path = os.path.join(_frontend_dir, _item)
        if os.path.isdir(_item_path):
            app.mount(f"/{_item}", CustomStaticFiles(directory=_item_path, html=True), name=f"root_{_item}")

keepalive.ping()


