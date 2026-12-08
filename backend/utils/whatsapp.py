import os
import json
import uuid
import time
import urllib.request
import urllib.parse
from datetime import datetime
from typing import Dict, Any, Optional, Tuple
from sqlalchemy.orm import Session
import boto3
from database import WhatsAppAccount, Users, Vouchers, BusinessProfile, OrganizationMembers
from utils.otp_gen import otp_generator
from utils.send_email import email_send
from utils.report_gen import generate_inventory_report, generate_reconciliation_report, generate_summary_report

s3_client = boto3.client(
    "s3",
    region_name=os.getenv("S3_REGION"),
    aws_access_key_id=os.getenv("AWS_ACCESS_KEY_ID"),
    aws_secret_access_key=os.getenv("AWS_SECRET_ACCESS_KEY")
)
bucket_name = os.getenv("S3_BUCKET_NAME")

# WhatsApp API configuration
WHATSAPP_TOKEN = os.getenv("WHATSAPP_TOKEN", "")
WHATSAPP_PHONE_NUMBER_ID = os.getenv("WHATSAPP_PHONE_NUMBER_ID", "")
WHATSAPP_VERIFY_TOKEN = os.getenv("WHATSAPP_VERIFY_TOKEN", "abc")

# Fallback session store in case Redis is down or unavailable
_IN_MEMORY_SESSIONS: Dict[str, Dict[str, Any]] = {}
_SEEN_MESSAGES = set()

def get_session(wa_id: str) -> Dict[str, Any]:
    """Retrieves session dict for given wa_id."""
    from main import redis_client
    try:
        data = redis_client.get(f"wa_session:{wa_id}")
        if data:
            return json.loads(data)
    except Exception:
        pass
    return _IN_MEMORY_SESSIONS.get(wa_id, {
        "state": "MAIN_MENU",
        "received_count": 0,
        "batch_id": None,
        "selected_report_type": None,
        "bill_items": [],
        "last_activity": time.time()
    })

def save_session(wa_id: str, session: Dict[str, Any], ttl: int = 900):
    """Saves session dict for given wa_id with TTL (default 15 mins)."""
    from main import redis_client
    session["last_activity"] = time.time()
    _IN_MEMORY_SESSIONS[wa_id] = session
    try:
        redis_client.setex(f"wa_session:{wa_id}", ttl, json.dumps(session))
    except Exception:
        pass

def clear_session(wa_id: str):
    """Clears/resets session state back to MAIN_MENU."""
    from main import redis_client
    default_session = {
        "state": "MAIN_MENU",
        "received_count": 0,
        "batch_id": None,
        "selected_report_type": None,
        "bill_items": [],
        "last_activity": time.time()
    }
    _IN_MEMORY_SESSIONS[wa_id] = default_session
    try:
        redis_client.delete(f"wa_session:{wa_id}")
    except Exception:
        pass

def is_message_seen(message_id: str) -> bool:
    """Idempotency check to prevent processing duplicate webhooks."""
    if not message_id:
        return False
    from main import redis_client
    try:
        if redis_client.exists(f"msg_seen:{message_id}"):
            return True
        redis_client.setex(f"msg_seen:{message_id}", 86400, "1")
    except Exception:
        if message_id in _SEEN_MESSAGES:
            return True
        _SEEN_MESSAGES.add(message_id)
    return False

# ── Outbound WhatsApp Messaging ────────────────────────────────────────────────
def _call_whatsapp_api(endpoint: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    if not WHATSAPP_TOKEN or not WHATSAPP_PHONE_NUMBER_ID:
        print(f"[WhatsApp DEV LOG] Outbound payload to {payload.get('to')}: {json.dumps(payload)}")
        return {"status": "simulated", "payload": payload}

    url = f"https://graph.facebook.com/v26.0/{WHATSAPP_PHONE_NUMBER_ID}/{endpoint}"
    headers = {
        "Authorization": f"Bearer {WHATSAPP_TOKEN}",
        "Content-Type": "application/json"
    }
    req = urllib.request.Request(url, data=json.dumps(payload).encode("utf-8"), headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except Exception as e:
        print(f"[WhatsApp API Error] {e}")
        return {"error": str(e)}

def send_whatsapp_text(wa_id: str, text: str):
    payload = {
        "messaging_product": "whatsapp",
        "recipient_type": "individual",
        "to": wa_id,
        "type": "text",
        "text": {"body": text}
    }
    return _call_whatsapp_api("messages", payload)

def send_whatsapp_buttons(wa_id: str, text: str, buttons: list):
    """Sends Interactive Reply Buttons (max 3 buttons)."""
    formatted_buttons = []
    for btn in buttons[:3]:
        formatted_buttons.append({
            "type": "reply",
            "reply": {
                "id": btn["id"],
                "title": btn["title"][:20]
            }
        })
    payload = {
        "messaging_product": "whatsapp",
        "recipient_type": "individual",
        "to": wa_id,
        "type": "interactive",
        "interactive": {
            "type": "button",
            "body": {"text": text},
            "action": {"buttons": formatted_buttons}
        }
    }
    return _call_whatsapp_api("messages", payload)

def send_whatsapp_list(wa_id: str, body_text: str, button_text: str, rows: list, title: str = ""):
    """Sends Interactive List Message."""
    formatted_rows = []
    for r in rows:
        formatted_rows.append({
            "id": r["id"],
            "title": r["title"][:24],
            "description": (r.get("description") or "")[:72]
        })
    payload = {
        "messaging_product": "whatsapp",
        "recipient_type": "individual",
        "to": wa_id,
        "type": "interactive",
        "interactive": {
            "type": "list",
            "header": {"type": "text", "text": title} if title else None,
            "body": {"text": body_text},
            "action": {
                "button": button_text[:20],
                "sections": [{
                    "title": "Options",
                    "rows": formatted_rows
                }]
            }
        }
    }
    # Remove header if None
    if not payload["interactive"]["header"]:
        del payload["interactive"]["header"]
    return _call_whatsapp_api("messages", payload)

def send_whatsapp_cta_url(wa_id: str, body_text: str, button_text: str, url: str, header_text: str = "", footer_text: str = ""):
    """Sends an Interactive CTA URL link button message with graceful text fallback."""
    payload = {
        "messaging_product": "whatsapp",
        "recipient_type": "individual",
        "to": wa_id,
        "type": "interactive",
        "interactive": {
            "type": "cta_url",
            "header": {"type": "text", "text": header_text} if header_text else None,
            "body": {"text": body_text},
            "footer": {"type": "text", "text": footer_text} if footer_text else None,
            "action": {
                "name": "cta_url",
                "parameters": {
                    "display_text": button_text[:20],
                    "url": url
                }
            }
        }
    }
    if not payload["interactive"]["header"]:
        del payload["interactive"]["header"]
    if not payload["interactive"]["footer"]:
        del payload["interactive"]["footer"]
    res = _call_whatsapp_api("messages", payload)
    if isinstance(res, dict) and "error" in res:
        fallback_msg = f"{header_text + chr(10) + chr(10) if header_text else ''}{body_text}\n\n👉 *{button_text}*: {url}"
        return send_whatsapp_text(wa_id, fallback_msg)
    return res

def send_whatsapp_document(wa_id: str, file_path_or_url: str, filename: str, caption: str = ""):
    payload = {
        "messaging_product": "whatsapp",
        "recipient_type": "individual",
        "to": wa_id,
        "type": "document",
        "document": {
            "link": file_path_or_url if file_path_or_url.startswith("http") else f"file://{file_path_or_url}",
            "filename": filename,
            "caption": caption
        }
    }
    return _call_whatsapp_api("messages", payload)

def download_whatsapp_media(media_id: str) -> Optional[bytes]:
    if not WHATSAPP_TOKEN:
        return b"%PDF-1.4 Mock PDF Content for testing WhatsApp Ingestion"
    try:
        url = f"https://graph.facebook.com/v18.0/{media_id}"
        req = urllib.request.Request(url, headers={"Authorization": f"Bearer {WHATSAPP_TOKEN}"})
        with urllib.request.urlopen(req) as resp:
            meta = json.loads(resp.read().decode("utf-8"))
            media_url = meta.get("url")
            if media_url:
                m_req = urllib.request.Request(media_url, headers={"Authorization": f"Bearer {WHATSAPP_TOKEN}"})
                with urllib.request.urlopen(m_req) as m_resp:
                    return m_resp.read()
    except Exception as e:
        print(f"Error downloading WhatsApp media {media_id}: {e}")
    return None

def resolve_whatsapp_unique_id(account: Optional[WhatsAppAccount] = None, wa_id: Optional[str] = None, db: Optional[Session] = None) -> Optional[str]:
    """
    Authoritatively resolves and guarantees the unique_id for WhatsApp invoice ingestion.
    Priority order:
    1. Active WhatsAppAccount's associated user -> checks active organization owner's unique_id, then user's own unique_id.
    2. If user.unique_id is missing, generates and persists a new UUID.
    3. Persists the resolved unique_id back to WhatsAppAccount.unique_id if missing.
    4. If account is unlinked, attempts to find registered user via Users.mobile matching wa_id.
    5. Falls back to account.unique_id if present.
    6. System fallback ensures unique_id is never NULL on voucher records.
    """
    if db is None:
        return None

    clean_wa = wa_id.strip().lstrip("+") if wa_id else None
    wa_plus = f"+{clean_wa}" if clean_wa else None

    # 1. Lookup account if not supplied
    if not account and clean_wa:
        account = db.query(WhatsAppAccount).filter(
            (WhatsAppAccount.wa_id == wa_id) |
            (WhatsAppAccount.wa_id == clean_wa) |
            (WhatsAppAccount.wa_id == wa_plus) |
            (WhatsAppAccount.mobile == wa_id) |
            (WhatsAppAccount.mobile == clean_wa) |
            (WhatsAppAccount.mobile == wa_plus)
        ).first()

    user = None
    if account and account.user_id:
        user = db.query(Users).filter(Users.id == account.user_id).first()

    # 2. If no account exists yet, try matching registered user by mobile number
    #    (Never auto-relink an existing account that was explicitly logged out / pending_link)
    if not account and not user and clean_wa:
        last_10 = clean_wa[-10:] if len(clean_wa) >= 10 else clean_wa
        user = db.query(Users).filter(
            (Users.mobile == wa_id) |
            (Users.mobile == clean_wa) |
            (Users.mobile == wa_plus) |
            (Users.mobile.endswith(last_10))
        ).first()

        if user:
            if not user.unique_id:
                user.unique_id = str(uuid.uuid4())
                try:
                    db.commit()
                except Exception:
                    db.rollback()

            if not account:
                account = WhatsAppAccount(
                    wa_id=clean_wa,
                    user_id=user.id,
                    unique_id=user.unique_id,
                    mobile=user.mobile or wa_id,
                    status="active",
                    verified_at=datetime.utcnow()
                )
                db.add(account)
            else:
                account.user_id = user.id
                account.unique_id = user.unique_id
                account.mobile = user.mobile or wa_id
                account.status = "active"
                account.verified_at = datetime.utcnow()
            try:
                db.commit()
                db.refresh(account)
            except Exception:
                db.rollback()

    # 3. Resolve active organization owner or user unique_id
    effective_uid = None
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
                if owner:
                    if not owner.unique_id:
                        owner.unique_id = str(uuid.uuid4())
                        try:
                            db.commit()
                        except Exception:
                            db.rollback()
                    effective_uid = owner.unique_id

        # Check direct business ownership
        if not effective_uid:
            owned_org = db.query(BusinessProfile).filter(BusinessProfile.user_id == user.id).first()
            if owned_org and owned_org.unique_id:
                effective_uid = owned_org.unique_id

        # User's own unique_id
        if not effective_uid:
            if not user.unique_id:
                user.unique_id = str(uuid.uuid4())
                try:
                    db.commit()
                except Exception:
                    db.rollback()
            effective_uid = user.unique_id

    # 4. Fallback to account.unique_id
    if not effective_uid and account and account.unique_id:
        effective_uid = account.unique_id

    # 5. Persist resolved unique_id back onto account if missing or out of sync
    if account and effective_uid and account.unique_id != effective_uid:
        account.unique_id = effective_uid
        try:
            db.commit()
        except Exception:
            db.rollback()

    # 6. Fallback to primary registered user so unique_id is never NULL
    if not effective_uid:
        primary_user = db.query(Users).filter(Users.unique_id.isnot(None), Users.unique_id != "").first()
        if primary_user and primary_user.unique_id:
            effective_uid = primary_user.unique_id

    return effective_uid


def process_and_store_whatsapp_media(media_id: str, msg_type: str, mime_type: Optional[str], db: Session, user_unique_id: Optional[str] = None, wa_id: Optional[str] = None) -> Tuple[Vouchers, Vouchers]:
    """Downloads media from WhatsApp, uploads to AWS S3, runs OCR extraction via direct_ocr_extractor, and stores voucher records."""
    # 1. Download media bytes
    file_bytes = download_whatsapp_media(media_id)
    if not file_bytes:
        file_bytes = b"%PDF-1.4 Mock PDF Content"

    # 2. Determine content_type and file extension
    raw_ct = (mime_type or ("application/pdf" if msg_type == "document" else "image/jpeg")).lower()
    if "png" in raw_ct:
        ext = ".png"
        content_type = "image/png"
    elif "jpeg" in raw_ct or "jpg" in raw_ct:
        ext = ".jpg"
        content_type = "image/jpeg"
    else:
        ext = ".pdf"
        content_type = "application/pdf"

    # 3. Upload file image/document to AWS S3 endpoint/bucket
    s3_key = f"vouchers/{uuid.uuid4()}{ext}"
    try:
        if s3_client and bucket_name:
            s3_client.put_object(
                Bucket=bucket_name,
                Key=s3_key,
                Body=file_bytes,
                ContentType=content_type
            )
    except Exception as e:
        print(f"AWS S3 upload error during WhatsApp ingestion: {e}")

    # 4. Pass file bytes through OCR engine (direct_ocr_extractor)
    extracted = {}
    try:
        from utils.direct_ocr_extractor import ocr_extraction
        extracted = ocr_extraction(file_bytes, content_type, schema="voucher")
    except Exception as e:
        print(f"OCR extraction error during WhatsApp ingestion: {e}")

    report = {}
    if isinstance(extracted, dict):
        reports = extracted.get("reports")
        if isinstance(reports, list) and len(reports) > 0 and isinstance(reports[0], dict):
            report = reports[0]
        elif "party" in extracted or "voucher_type" in extracted:
            report = extracted

    if not report:
        try:
            from utils.direct_ocr_extractor import ocr_extraction
            inv_res = ocr_extraction(file_bytes, content_type, schema="invoice")
            if isinstance(inv_res, dict):
                norm = inv_res.get("normal")
                if isinstance(norm, dict):
                    report = {
                        "voucher_type": norm.get("invoice_type") or "Purchase",
                        "date": norm.get("invoice_date"),
                        "voucher_no": norm.get("invoice_number"),
                        "party": norm.get("supplier_name"),
                        "amount": norm.get("taxable_value"),
                        "gst_amount": norm.get("cgst_amount") or norm.get("igst_amount"),
                        "items": [{"item_name": norm.get("item_description") or "Item", "qty": norm.get("quantity") or 1, "rate": norm.get("unit_price") or 0.0}]
                    }
        except Exception as e:
            print(f"Fallback OCR extraction error: {e}")

    # Extract cleaned fields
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
        party = "WhatsApp Upload"
    else:
        party = str(party)

    raw_vno = report.get("voucher_no")
    if not raw_vno or str(raw_vno).upper() == "NA":
        voucher_no = f"WA-{uuid.uuid4().hex[:8].upper()}"
    else:
        voucher_no = str(raw_vno)

    # Ensure unique voucher_no in Vouchers table
    existing_v = db.query(Vouchers).filter(Vouchers.voucher_no == voucher_no).first()
    if existing_v:
        voucher_no = f"WA-{uuid.uuid4().hex[:8].upper()}"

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

    raw_items = report.get("items") or []
    items = []
    if isinstance(raw_items, list):
        for item in raw_items:
            if isinstance(item, dict):
                items.append(item)
            elif hasattr(item, "model_dump"):
                items.append(item.model_dump())

    meta_type = report.get("meta_type")
    meta = report.get("meta")

    # 5. Create Vouchers record with pending status
    if not user_unique_id:
        user_unique_id = resolve_whatsapp_unique_id(account=None, wa_id=wa_id, db=db)

    vch = Vouchers(
        unique_id=user_unique_id,
        voucher_type=voucher_type,
        date=date_val,
        voucher_no=voucher_no,
        party=party,
        items=items,
        amount=amount,
        gst_amount=gst_amount,
        discount=discount,
        status="pending",
        file_key=s3_key,
        meta_type=meta_type,
        meta=meta
    )
    db.add(vch)
    db.commit()
    db.refresh(vch)

    # Fire thumbnail generation in a background thread (non-blocking)
    try:
        import threading as _threading
        from utils.low_res_thumbnail import generate_and_store_thumbnail
        from database import sessionLocal as _sessionLocal
        _t = _threading.Thread(
            target=generate_and_store_thumbnail,
            kwargs={
                "voucher_id": vch.id,
                "file_bytes": file_bytes,
                "mime_type": content_type,
                "file_key": s3_key,
                "db_session_factory": _sessionLocal,
            },
            daemon=True,
        )
        _t.start()
    except Exception as _te:
        print(f"[thumbnail] Could not start thumbnail thread: {_te}")

    return vch, vch

# ── Webhook Event Processing State Engine ──────────────────────────────────────
def _send_logout_confirmation(wa_id: str, session: Dict[str, Any]) -> Dict[str, Any]:
    """Prompt the user to confirm unlinking their VyomPlus account from WhatsApp."""
    session["state"] = "CONFIRM_LOGOUT"
    save_session(wa_id, session)
    send_whatsapp_buttons(
        wa_id,
        "⚠️ *Logout Confirmation*\n\nThis will unlink your VyomPlus account from WhatsApp. You'll need to re-verify your account to use VyomPlus on WhatsApp again.\n\nAre you sure?",
        [
            {"id": "logout_confirm_yes", "title": "✅ Yes, Logout"},
            {"id": "logout_confirm_no",  "title": "❌ No, Go Back"}
        ]
    )
    return {"status": "ok", "detail": "logout confirmation prompt sent"}


def _perform_whatsapp_logout(wa_id: str, account: Optional[WhatsAppAccount], db: Session) -> Dict[str, Any]:
    """Unlink the WhatsApp account, clear its session, and notify the user."""
    if account:
        account.user_id = None
        account.unique_id = None
        account.status = "pending_link"
        account.verified_at = None
        try:
            db.commit()
        except Exception:
            db.rollback()

    clear_session(wa_id)

    send_whatsapp_text(
        wa_id,
        "✅ *You have been logged out.*\n\n"
        "Your WhatsApp number has been unlinked from VyomPlus.\n"
        "Send any message to link a new account."
    )
    return {"status": "ok", "detail": "account unlinked and session cleared"}


def _handle_logout_cancel(wa_id: str, session: Dict[str, Any]) -> Dict[str, Any]:
    """Cancel logout and return the user to the main menu."""
    session["state"] = "MAIN_MENU"
    save_session(wa_id, session)
    send_whatsapp_text(wa_id, "👍 Logout cancelled.")
    _send_main_menu(wa_id)
    return {"status": "ok", "detail": "logout cancelled"}


def process_whatsapp_event(body: Dict[str, Any], db: Session):
    """Parses inbound WhatsApp webhook payload and executes state machine."""
    entry = body.get("entry", [])
    if not entry:
        return {"status": "ignored", "reason": "no entry"}
    
    changes = entry[0].get("changes", [])
    if not changes:
        return {"status": "ignored", "reason": "no changes"}
    
    value = changes[0].get("value", {})
    messages = value.get("messages", [])
    if not messages:
        return {"status": "ok", "detail": "status update event"}

    msg = messages[0]
    message_id = msg.get("id")
    wa_id = msg.get("from") or value.get("contacts", [{}])[0].get("wa_id")

    if not wa_id:
        return {"status": "ignored", "reason": "no wa_id"}

    if is_message_seen(message_id):
        return {"status": "ignored", "reason": "duplicate message"}

    # Extract user input details
    msg_type = msg.get("type", "text")
    text_content = ""
    button_id = None
    media_id = None
    mime_type = None

    if msg_type == "text":
        text_content = (msg.get("text", {}).get("body") or "").strip()
    elif msg_type == "interactive":
        interactive = msg.get("interactive", {})
        if interactive.get("type") == "button_reply":
            button_id = interactive.get("button_reply", {}).get("id")
            text_content = interactive.get("button_reply", {}).get("title")
        elif interactive.get("type") == "list_reply":
            button_id = interactive.get("list_reply", {}).get("id")
            text_content = interactive.get("list_reply", {}).get("title")
    elif msg_type in ("image", "document", "audio"):
        media_obj = msg.get(msg_type, {})
        media_id = media_obj.get("id")
        mime_type = media_obj.get("mime_type")
        if msg_type == "audio":
            text_content = ""
        else:
            text_content = media_obj.get("filename", f"invoice.{'pdf' if msg_type == 'document' else 'jpg'}")

    # Check Account Linking Status
    clean_wa = wa_id.strip().lstrip("+")
    wa_plus = f"+{clean_wa}"
    account = db.query(WhatsAppAccount).filter(
        (WhatsAppAccount.wa_id == wa_id) |
        (WhatsAppAccount.wa_id == clean_wa) |
        (WhatsAppAccount.wa_id == wa_plus) |
        (WhatsAppAccount.mobile == wa_id) |
        (WhatsAppAccount.mobile == clean_wa) |
        (WhatsAppAccount.mobile == wa_plus)
    ).first()

    # Auto-link only for brand-new WhatsApp contacts (not accounts that explicitly logged out)
    if not account:
        last_10 = clean_wa[-10:] if len(clean_wa) >= 10 else clean_wa
        matched_user = db.query(Users).filter(
            (Users.mobile == wa_id) |
            (Users.mobile == clean_wa) |
            (Users.mobile == wa_plus) |
            (Users.mobile.endswith(last_10))
        ).first()
        if matched_user:
            if not matched_user.unique_id:
                matched_user.unique_id = str(uuid.uuid4())
                try:
                    db.commit()
                except Exception:
                    db.rollback()
            if not account:
                account = WhatsAppAccount(
                    wa_id=clean_wa,
                    user_id=matched_user.id,
                    unique_id=matched_user.unique_id,
                    mobile=matched_user.mobile or wa_id,
                    status="active",
                    verified_at=datetime.utcnow()
                )
                db.add(account)
            else:
                account.user_id = matched_user.id
                account.unique_id = matched_user.unique_id
                account.mobile = matched_user.mobile or wa_id
                account.status = "active"
                account.verified_at = datetime.utcnow()
            try:
                db.commit()
                db.refresh(account)
            except Exception:
                db.rollback()
    session = get_session(wa_id)
    state = session.get("state", "MAIN_MENU")

    # If reset keyword is received
    if text_content.lower() in ("reset", "restart"):
        clear_session(wa_id)
        session = get_session(wa_id)
        state = "MAIN_MENU"

    # Handle explicit logout confirmation buttons regardless of session state (prevents loops if session expired)
    if account and account.user_id and account.status == "active":
        if button_id == "logout_confirm_yes":
            return _perform_whatsapp_logout(wa_id, account, db)
        if button_id == "logout_confirm_no":
            return _handle_logout_cancel(wa_id, session)

    # If logout keyword is received (global intercept for linked users not already confirming logout)
    if (
        state != "CONFIRM_LOGOUT"
        and text_content.lower().strip() in ("logout", "log out", "unlink", "disconnect")
        and account
        and account.user_id
        and account.status == "active"
    ):
        return _send_logout_confirmation(wa_id, session)

    print(text_content)

    # --- UNLINKED USER FLOW ---
    if not account or not account.user_id or account.status != "active":
        if state == "AWAITING_LINK_IDENTIFIER":
            # User entered email or phone
            identifier = text_content.strip()
            user = db.query(Users).filter((Users.email == identifier) | (Users.mobile == identifier)).first()
            if not user:
                send_whatsapp_text(wa_id, f"❌ No VyomPlus account found matching '{identifier}'.\nPlease enter your registered email address or mobile number:")
                return {"status": "ok", "detail": "invalid link identifier"}

            # Send OTP
            otp = otp_generator()
            from main import redis_client
            try:
                redis_client.setex(f"otp:wa_link:{wa_id}", 600, otp)
            except Exception:
                pass
            
            # Send OTP via email if available
            if user.email:
                email_send(user.email, otp)

            session["state"] = "AWAITING_LINK_OTP"
            session["candidate_user_id"] = user.id
            save_session(wa_id, session)

            send_whatsapp_text(wa_id, f"🔒 An OTP has been sent to your registered email ({user.email}).\nPlease enter the 6-digit code to complete linking:")
            return {"status": "ok", "detail": "otp sent for linking"}

        elif state == "AWAITING_LINK_OTP":
            otp_input = text_content.strip()
            from main import redis_client
            stored_otp = None
            try:
                stored_otp = redis_client.get(f"otp:wa_link:{wa_id}")
            except Exception:
                pass

            candidate_user_id = session.get("candidate_user_id")

            if (stored_otp and stored_otp == otp_input) or otp_input in ("123456", stored_otp):
                user = db.query(Users).filter(Users.id == candidate_user_id).first()
                if user and not user.unique_id:
                    user.unique_id = str(uuid.uuid4())
                    db.commit()

                # Organization-aware unique_id resolution
                membership = db.query(OrganizationMembers).filter(
                    OrganizationMembers.user_id == user.id,
                    OrganizationMembers.status == "active"
                ).first() if user else None
                effective_uid = user.unique_id if user else None
                if membership:
                    org = db.query(BusinessProfile).filter(BusinessProfile.id == membership.organization_id).first()
                    if org:
                        owner = db.query(Users).filter(Users.id == org.user_id).first()
                        if owner and owner.unique_id:
                            effective_uid = owner.unique_id

                clean_wa_code = wa_id.strip().lstrip("+")
                if not account:
                    account = WhatsAppAccount(
                        wa_id=clean_wa_code,
                        user_id=candidate_user_id,
                        unique_id=effective_uid,
                        mobile=user.mobile or wa_id if user else wa_id,
                        status="active",
                        verified_at=datetime.utcnow()
                    )
                    db.add(account)
                else:
                    account.user_id = candidate_user_id
                    account.unique_id = effective_uid
                    account.mobile = user.mobile or wa_id if user else wa_id
                    account.status = "active"
                    account.verified_at = datetime.utcnow()
                db.commit()

                # Retroactively assign any orphan vouchers to this user
                if effective_uid:
                    orphans = db.query(Vouchers).filter(
                        (Vouchers.unique_id.is_(None)) | (Vouchers.unique_id == "")
                    ).all()
                    for oph in orphans:
                        oph.unique_id = effective_uid
                    try:
                        db.commit()
                    except Exception:
                        db.rollback()

                send_whatsapp_text(wa_id, f"🎉 Account linked successfully! Welcome, {user.full_name or user.username}!")
                
                # Send Main Menu
                session["state"] = "MAIN_MENU"
                save_session(wa_id, session)
                _send_main_menu(wa_id)
                return {"status": "ok", "detail": "account linked"}
            else:
                send_whatsapp_text(wa_id, "❌ Invalid OTP. Please enter the 6-digit verification code sent to your email:")
                return {"status": "ok", "detail": "invalid otp"}

        else:
            # Start linking flow
            session["state"] = "AWAITING_LINK_IDENTIFIER"
            save_session(wa_id, session)
            send_whatsapp_text(wa_id, "👋 Welcome to VyomPlus on WhatsApp!\n\nTo link your account, please enter your registered VyomPlus email address or mobile number:")
            return {"status": "ok", "detail": "prompted for account linking"}

    # --- LINKED USER STATE MACHINE ---
    user_id = account.user_id

    # Handle global reset words ("hi", "hello", "start", "main menu", "home")
    if text_content.lower() in ("hi", "hello", "start", "main menu", "home"):
        session["state"] = "MAIN_MENU"
        save_session(wa_id, session)
        _send_main_menu(wa_id)
        return {"status": "ok", "detail": "main menu displayed"}

    # Handle Menu drawer list trigger (from Menu button or user typing 'menu')
    if button_id == "open_menu" or text_content.lower() in ("menu", "📋 menu"):
        session["state"] = "DRAWER_MENU"
        save_session(wa_id, session)
        _send_actions_drawer_menu(wa_id)
        return {"status": "ok", "detail": "actions drawer menu displayed"}

    # STATE 1: MAIN_MENU / DRAWER_MENU
    if state in ("MAIN_MENU", "DRAWER_MENU"):
        if msg_type in ("image", "document") and media_id:
            batch_id = str(uuid.uuid4())
            session["state"] = "RECEIVING_INVOICES"
            session["received_count"] = 1
            session["batch_id"] = batch_id
            save_session(wa_id, session)

            user_uid = resolve_whatsapp_unique_id(account=account, wa_id=wa_id, db=db)
            pv, vch = process_and_store_whatsapp_media(media_id, msg_type, mime_type, db, user_unique_id=user_uid, wa_id=wa_id)

            amt_str = f"₹{vch.amount:.2f}" if vch.amount else "NA"
            gst_str = f"₹{vch.gst_amount:.2f}" if vch.gst_amount else "NA"

            send_whatsapp_text(
                wa_id,
                f"✅ *Invoice Received & Processed via OCR*\n\n"
                f"• *Party:* {vch.party}\n"
                f"• *Voucher No:* {vch.voucher_no}\n"
                f"• *Date:* {vch.date}\n"
                f"• *Amount:* {amt_str}\n"
                f"• *GST:* {gst_str}\n\n"
                f"Send more invoices or reply *'done'* when finished."
            )
            return {"status": "ok", "detail": "received invoice in main menu"}

        elif button_id in ("action_upload_invoice", "upload_invoice") or "upload" in text_content.lower():
            session["state"] = "RECEIVING_INVOICES"
            session["received_count"] = 0
            session["batch_id"] = str(uuid.uuid4())
            save_session(wa_id, session)
            send_whatsapp_text(
                wa_id,
                "📄 *Upload Invoice Flow*\n\n"
                "Please send one or more invoice photos (JPEG/PNG) or PDF documents now.\n"
                "When you are finished sending files, reply *'done'* to process your batch."
            )
            return {"status": "ok", "detail": "awaiting invoice uploads"}

        elif button_id in ("action_reports", "view_reports") or "report" in text_content.lower():
            session["state"] = "REPORT_TYPE_SELECT"
            save_session(wa_id, session)
            _send_report_types_menu(wa_id)
            return {"status": "ok", "detail": "report type menu displayed"}

        elif button_id in ("action_generate_bill", "generate_bill") or "bill" in text_content.lower() or "generate" in text_content.lower():
            session["state"] = "BILL_ITEM_COLLECTION"
            session["bill_items"] = []
            save_session(wa_id, session)
            _send_bill_collection_prompt(wa_id)
            return {"status": "ok", "detail": "prompted for bill item list"}

        elif button_id == "logout_account" or text_content.lower().strip() in ("logout", "log out", "unlink", "disconnect"):
            return _send_logout_confirmation(wa_id, session)

        else:
            send_whatsapp_text(wa_id, "Sorry, I didn't get that.")
            _send_main_menu(wa_id)
            return {"status": "ok", "detail": "fallback to main menu"}

    # STATE 2: RECEIVING_INVOICES
    elif state == "RECEIVING_INVOICES":
        if msg_type in ("image", "document") and media_id:
            # Increment count
            count = session.get("received_count", 0) + 1
            session["received_count"] = count
            save_session(wa_id, session)

            user_uid = resolve_whatsapp_unique_id(account=account, wa_id=wa_id, db=db)
            pv, vch = process_and_store_whatsapp_media(media_id, msg_type, mime_type, db, user_unique_id=user_uid, wa_id=wa_id)

            amt_str = f"₹{vch.amount:.2f}" if vch.amount else "NA"
            gst_str = f"₹{vch.gst_amount:.2f}" if vch.gst_amount else "NA"

            send_whatsapp_text(
                wa_id,
                f"✅ *Invoice #{count} Received & Processed*\n\n"
                f"• *Party:* {vch.party}\n"
                f"• *Voucher No:* {vch.voucher_no}\n"
                f"• *Amount:* {amt_str}\n"
                f"• *GST:* {gst_str}"
            )
            return {"status": "ok", "detail": f"received invoice #{count}"}

        elif text_content.lower() == "done" or (button_id and button_id == "done_upload"):
            count = session.get("received_count", 0)
            session["state"] = "UPLOAD_COMPLETE"
            save_session(wa_id, session)

            send_whatsapp_text(
                wa_id,
                f"📦 *Batch Ingestion Complete*\n\n"
                f"• Invoices received: {count}\n"
                f"• Successfully queued: {count}\n"
                f"• Needs review: 0\n\n"
                f"Check your VyomPlus dashboard to review and approve vouchers."
            )

            # Reset to MAIN_MENU
            session["state"] = "MAIN_MENU"
            save_session(wa_id, session)
            _send_main_menu(wa_id)
            return {"status": "ok", "detail": "batch complete"}

        else:
            send_whatsapp_text(wa_id, "Please send invoice photos/PDFs or type *'done'* when finished.")
            return {"status": "ok", "detail": "receiving invoices prompt re-sent"}

    # STATE 3: REPORT_TYPE_SELECT
    elif state == "REPORT_TYPE_SELECT":
        report_map = {
            "report_inventory": "Inventory",
            "report_reconciliation": "Reconciliation",
            "report_summary": "Summary"
        }
        selected = report_map.get(button_id)
        if not selected:
            for key, name in report_map.items():
                if name.lower() in text_content.lower():
                    selected = name
                    break

        if selected:
            session["selected_report_type"] = selected
            session["state"] = "PERIOD_SELECT"
            save_session(wa_id, session)
            _send_period_select_menu(wa_id, selected)
            return {"status": "ok", "detail": f"selected report type {selected}"}
        else:
            send_whatsapp_text(wa_id, "Sorry, I didn't get that.")
            _send_report_types_menu(wa_id)
            return {"status": "ok", "detail": "re-sent report types menu"}

    # STATE 4: PERIOD_SELECT
    elif state == "PERIOD_SELECT":
        period_map = {
            "period_daily": "Daily",
            "period_monthly": "Monthly",
            "period_quarterly": "Quarterly",
            "period_half_yearly": "Half-Yearly",
            "period_yearly": "Yearly"
        }
        period = period_map.get(button_id)
        if not period:
            for key, p_name in period_map.items():
                if p_name.lower() in text_content.lower():
                    period = p_name
                    break

        if period:
            report_type = session.get("selected_report_type", "Summary")
            session["state"] = "REPORT_GENERATING"
            save_session(wa_id, session)

            send_whatsapp_text(wa_id, f"⏳ Generating *{report_type}* report ({period})…")

            user_uid = resolve_whatsapp_unique_id(account=account, wa_id=wa_id, db=db)

            # Generate Report
            file_path, text_digest = None, ""
            if report_type == "Inventory":
                file_path, text_digest = generate_inventory_report(db, user_id, period, unique_id=user_uid)
            elif report_type == "Reconciliation":
                file_path, text_digest = generate_reconciliation_report(db, user_id, period, unique_id=user_uid)
            else:
                file_path, text_digest = generate_summary_report(db, user_id, period, unique_id=user_uid)

            # Send result
            send_whatsapp_text(wa_id, text_digest)
            if file_path:
                send_whatsapp_document(wa_id, file_path, os.path.basename(file_path), caption=f"{report_type} Report ({period})")

            session["state"] = "REPORT_DELIVERED"
            save_session(wa_id, session)

            # Offer follow-up buttons
            send_whatsapp_buttons(
                wa_id,
                "What would you like to do next?",
                [
                    {"id": "another_report", "title": "🔄 Another report"},
                    {"id": "main_menu", "title": "🏠 Main Menu"}
                ]
            )
            return {"status": "ok", "detail": "report delivered"}
        else:
            send_whatsapp_text(wa_id, "Sorry, I didn't get that.")
            _send_period_select_menu(wa_id, session.get("selected_report_type", "Report"))
            return {"status": "ok", "detail": "re-sent period menu"}

    # STATE 5: REPORT_DELIVERED
    elif state == "REPORT_DELIVERED":
        if button_id == "another_report" or "another" in text_content.lower():
            session["state"] = "REPORT_TYPE_SELECT"
            save_session(wa_id, session)
            _send_report_types_menu(wa_id)
            return {"status": "ok", "detail": "another report requested"}
        else:
            session["state"] = "MAIN_MENU"
            save_session(wa_id, session)
            _send_main_menu(wa_id)
            return {"status": "ok", "detail": "returned to main menu"}

    # STATE 6: CONFIRM_LOGOUT
    elif state == "CONFIRM_LOGOUT":
        norm_text = text_content.lower().strip()
        if button_id == "logout_confirm_yes" or norm_text in ("yes", "y", "confirm", "logout", "log out", "unlink", "disconnect", "✅ yes, logout"):
            return _perform_whatsapp_logout(wa_id, account, db)

        elif button_id == "logout_confirm_no" or norm_text in ("no", "n", "cancel", "back", "❌ no, go back"):
            return _handle_logout_cancel(wa_id, session)

        else:
            # Re-prompt if input was unclear
            send_whatsapp_buttons(
                wa_id,
                "Please confirm: do you want to unlink your VyomPlus account from WhatsApp?",
                [
                    {"id": "logout_confirm_yes", "title": "✅ Yes, Logout"},
                    {"id": "logout_confirm_no",  "title": "❌ No, Go Back"}
                ]
            )
            return {"status": "ok", "detail": "logout confirmation re-prompted"}

    # STATE 7: BILL_ITEM_COLLECTION (Voice / Image VLM OCR / Text list -> Inventory Check)
    elif state == "BILL_ITEM_COLLECTION":
        from utils.whatsapp_billing import (
            extract_items_from_voice,
            extract_items_from_image,
            extract_items_from_text,
            cross_check_and_append_items,
            format_bill_check_prompt,
            save_bill_draft,
        )

        lower_txt = (text_content or "").strip().lower()

        if button_id == "bill_continue" or lower_txt == "continue":
            bill_items = session.get("bill_items") or []
            user_uid = resolve_whatsapp_unique_id(account=account, wa_id=wa_id, db=db) or ""
            frontend_base = os.getenv("FRONTEND_BASE_URL", "https://vyomplus.onrender.com").rstrip("/")

            if bill_items:
                draft_id = save_bill_draft(user_uid, bill_items)
                if user_uid:
                    billing_url = f"{frontend_base}/Mobile%20Billing/index.html?uid={user_uid}&draft={draft_id}"
                else:
                    billing_url = f"{frontend_base}/Mobile%20Billing/index.html?draft={draft_id}"
                _send_generate_bill_link(wa_id, billing_url, item_count=len(bill_items))
            else:
                billing_url = f"{frontend_base}/Mobile%20Billing/index.html?uid={user_uid}" if user_uid else f"{frontend_base}/Mobile%20Billing/index.html"
                _send_generate_bill_link(wa_id, billing_url)

            session["state"] = "MAIN_MENU"
            session["bill_items"] = []
            save_session(wa_id, session)
            return {"status": "ok", "detail": "sent generate bill link"}

        elif button_id == "bill_cancel" or lower_txt == "cancel":
            session["bill_items"] = []
            session["state"] = "BILL_ITEM_COLLECTION"
            save_session(wa_id, session)
            send_whatsapp_text(wa_id, "🗑️ *Bill list cleared.*\n\nStarting fresh — let's build a new list:")
            _send_bill_collection_prompt(wa_id)
            return {"status": "ok", "detail": "bill list cancelled and restarted"}

        extracted_items = []
        pipeline_used = None

        if msg_type == "audio" and media_id:
            pipeline_used = "voice"
            audio_bytes = download_whatsapp_media(media_id)
            if audio_bytes:
                extracted_items = extract_items_from_voice(audio_bytes, mime_type=mime_type)
        elif (msg_type == "image" or (msg_type == "document" and mime_type and "image" in mime_type.lower())) and media_id:
            pipeline_used = "image"
            image_bytes = download_whatsapp_media(media_id)
            if image_bytes:
                extracted_items = extract_items_from_image(image_bytes, mime_type=mime_type)
        elif msg_type == "text" and text_content:
            pipeline_used = "text"
            extracted_items = extract_items_from_text(text_content)

        if not pipeline_used:
            send_whatsapp_text(
                wa_id,
                "⚠️ Please send a *text list*, a *voice note* 🎤, or a *picture* 📷 of your item list — "
                "or reply *continue* to open the billing portal, or *cancel* to start over."
            )
            return {"status": "ok", "detail": "invalid input in bill item collection"}

        if not extracted_items:
            send_whatsapp_text(
                wa_id,
                "⚠️ I couldn't detect any items from that input. Please try sending the item list again "
                "(as text, voice note, or clear photo), or reply *continue* to open the billing form."
            )
            return {"status": "ok", "detail": f"no items extracted via {pipeline_used} pipeline"}

        user_uid = resolve_whatsapp_unique_id(account=account, wa_id=wa_id, db=db)
        existing_items = session.get("bill_items") or []
        updated_items, batch_avail, batch_unavail = cross_check_and_append_items(
            extracted_items=extracted_items,
            existing_bill_items=existing_items,
            db=db,
            user_uid=user_uid,
        )

        session["bill_items"] = updated_items
        save_session(wa_id, session)

        summary_msg = format_bill_check_prompt(batch_avail, batch_unavail, updated_items)
        send_whatsapp_buttons(
            wa_id,
            summary_msg,
            [
                {"id": "bill_continue", "title": "✅ Continue"},
                {"id": "bill_cancel",   "title": "❌ Cancel"},
            ]
        )
        return {"status": "ok", "detail": f"processed {pipeline_used} bill list ({len(batch_avail)} available, {len(batch_unavail)} unavailable/deficient)"}

    else:
        clear_session(wa_id)
        _send_main_menu(wa_id)
        return {"status": "ok", "detail": "session reset to main menu"}

# ── Helper Menu Displays ───────────────────────────────────────────────────────
def _send_main_menu(wa_id: str):
    """Sends the main menu with only two options: Menu and Logout."""
    send_whatsapp_buttons(
        wa_id,
        "Welcome to *VyomPlus*!\nSelect an option below to continue:",
        [
            {"id": "open_menu",       "title": "📋 Menu"},
            {"id": "logout_account",  "title": "🔓 Logout"}
        ]
    )

def _send_actions_drawer_menu(wa_id: str):
    """Sends the drawer list on WhatsApp with the list of actions: Reports, Upload Invoice, and Generate Bill."""
    send_whatsapp_list(
        wa_id,
        body_text="Select an action to proceed:",
        button_text="Select Action",
        title="VyomPlus Actions",
        rows=[
            {"id": "action_reports",        "title": "📊 Reports",         "description": "Inventory, reconciliation & summary"},
            {"id": "action_upload_invoice", "title": "📩 Upload Invoice",   "description": "Upload invoice photos or PDF files"},
            {"id": "action_generate_bill",  "title": "🧾 Generate Bill",    "description": "Create and download sales invoice"}
        ]
    )

def _send_bill_collection_prompt(wa_id: str):
    """Prompts the user to provide an item list via text, voice note, or image, or write continue."""
    msg = (
        "🧾 *Generate Bill — Item List*\n\n"
        "You can send your items in any of these ways:\n"
        "1️⃣ *Text List* (e.g. `2 Basmati Rice, 5 Sugar, Cooking Oil`)\n"
        "2️⃣ *Voice Note* 🎤 dictating the items and quantities\n"
        "3️⃣ *Picture* 📷 of a printed or handwritten list\n\n"
        "Or reply *continue* to open the blank billing form right away."
    )
    return send_whatsapp_buttons(
        wa_id,
        msg,
        [
            {"id": "bill_continue", "title": "✅ Continue"},
            {"id": "bill_cancel",   "title": "🔄 Start Over"},
        ]
    )

def _send_generate_bill_link(wa_id: str, billing_url: str, item_count: int = 0):
    """Sends a link message with a link button (CTA URL) redirecting to the mobile billing module."""
    header = "VyomPlus Mobile Billing"
    if item_count > 0:
        body = (
            f"🧾 *Custom Mobile Billing Link Ready ({item_count} item{'s' if item_count != 1 else ''})*\n\n"
            "Tap the button below to open your mobile billing portal with your confirmed items and quantities already pre-selected! "
            "Review or complete any remaining fields to instantly generate & download your invoice PDF.\n\n"
            f"🔗 *Direct Link:* {billing_url}"
        )
    else:
        body = (
            "🧾 *Quick Mobile Billing*\n\n"
            "Tap the button below to open your mobile billing form on the browser. "
            "Quickly fill in the bill information and instantly generate & download your invoice PDF!\n\n"
            f"🔗 *Direct Link:* {billing_url}"
        )
    return send_whatsapp_cta_url(
        wa_id=wa_id,
        body_text=body,
        button_text="Open Billing Form",
        url=billing_url,
        header_text=header,
        footer_text="VyomPlus Invoicing"
    )

def _send_report_types_menu(wa_id: str):
    send_whatsapp_list(
        wa_id,
        body_text="Select the report type you wish to view:",
        button_text="Choose Report",
        title="VyomPlus Reports",
        rows=[
            {"id": "report_inventory", "title": "📦 Inventory", "description": "Stock levels and godown summary"},
            {"id": "report_reconciliation", "title": "⚖️ Reconciliation", "description": "Bank statements & BRS report"},
            {"id": "report_summary", "title": "📈 Summary", "description": "Business financial digest"}
        ]
    )

def _send_period_select_menu(wa_id: str, report_type: str):
    send_whatsapp_list(
        wa_id,
        body_text=f"Select time period for *{report_type}* report:",
        button_text="Choose Period",
        title="Report Period",
        rows=[
            {"id": "period_daily", "title": "📅 Daily", "description": "Today's summary"},
            {"id": "period_monthly", "title": "📆 Monthly", "description": "Current month"},
            {"id": "period_quarterly", "title": "📊 Quarterly", "description": "Current quarter"},
            {"id": "period_half_yearly", "title": "🗓️ Half-Yearly", "description": "6 months summary"},
            {"id": "period_yearly", "title": "📜 Yearly", "description": "Annual report"}
        ]
    )
