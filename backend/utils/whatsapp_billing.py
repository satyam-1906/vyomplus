import os
import re
import json
import uuid
import difflib
from typing import List, Dict, Any, Optional, Tuple
from pydantic import BaseModel, Field
from google import genai
from google.genai import types
from sqlalchemy.orm import Session
from sqlalchemy import or_

from database import stock


# ── Predefined Extraction Schema ───────────────────────────────────────────────
class ExtractedBillItem(BaseModel):
    item_name: str = Field(description="Name of the item requested.")
    quantity: Optional[float] = Field(
        default=None,
        description="Numeric quantity requested. Set to null if no quantity was mentioned."
    )


class ExtractedBillItemList(BaseModel):
    items: List[ExtractedBillItem] = Field(default_factory=list)


# Fallback in-memory draft store when Redis is unavailable
_IN_MEMORY_BILL_DRAFTS: Dict[str, Dict[str, Any]] = {}


def save_bill_draft(unique_id: str, items: List[Dict[str, Any]], ttl: int = 86400) -> str:
    """Stores confirmed WhatsApp bill items under a short draft token."""
    draft_id = uuid.uuid4().hex[:12]
    payload = {
        "draft_id": draft_id,
        "unique_id": unique_id or "",
        "items": items,
    }
    _IN_MEMORY_BILL_DRAFTS[draft_id] = payload
    try:
        from main import redis_client
        redis_client.setex(f"wa_bill_draft:{draft_id}", ttl, json.dumps(payload))
    except Exception:
        pass
    return draft_id


def get_bill_draft(draft_id: str) -> Optional[Dict[str, Any]]:
    """Retrieves a previously saved WhatsApp bill draft by token."""
    if not draft_id:
        return None
    try:
        from main import redis_client
        raw = redis_client.get(f"wa_bill_draft:{draft_id}")
        if raw:
            return json.loads(raw)
    except Exception:
        pass
    return _IN_MEMORY_BILL_DRAFTS.get(draft_id)


def _clean_mime(mime_type: Optional[str], default: str) -> str:
    if not mime_type:
        return default
    return mime_type.split(";")[0].strip().lower() or default


def _parse_gemini_items(response: Any) -> List[Dict[str, Any]]:
    parsed = None
    if hasattr(response, "parsed") and response.parsed is not None:
        parsed = response.parsed
    elif hasattr(response, "text") and response.text:
        try:
            parsed = json.loads(response.text)
        except Exception:
            parsed = None

    if parsed is None:
        return []
    if isinstance(parsed, BaseModel):
        parsed = parsed.model_dump()

    raw_items = parsed.get("items", []) if isinstance(parsed, dict) else []
    cleaned: List[Dict[str, Any]] = []
    for entry in raw_items:
        if isinstance(entry, BaseModel):
            entry = entry.model_dump()
        if not isinstance(entry, dict):
            continue
        name = str(entry.get("item_name") or "").strip()
        if not name:
            continue
        qty_raw = entry.get("quantity")
        qty: Optional[float] = None
        if qty_raw is not None and str(qty_raw).strip() != "":
            try:
                val = float(qty_raw)
                if val > 0:
                    qty = int(val) if val.is_integer() else val
            except (ValueError, TypeError):
                qty = None
        cleaned.append({"item_name": name, "quantity": qty})
    return cleaned


def _get_gemini_model() -> str:
    return os.getenv("GEMINI_BILLING_MODEL", "gemini-3.5-flash-lite")


# ── Pipeline 1: Voice Note Transcription + Schema Extraction ───────────────────
def extract_items_from_voice(audio_bytes: bytes, mime_type: Optional[str] = None) -> List[Dict[str, Any]]:
    """Transcribes a WhatsApp voice note and extracts items + quantities into the predefined schema."""
    if not audio_bytes:
        return []
    clean_mime = _clean_mime(mime_type, "audio/ogg")
    prompt = (
        "Listen carefully to this voice note. Transcribe the spoken list of items "
        "and extract every item name and its requested quantity into the JSON schema. "
        "Convert spoken numbers (e.g. 'two', 'five', 'ek', 'do') into numeric values. "
        "If only the item name is spoken and no quantity is mentioned, set quantity to null."
    )
    try:
        client = genai.Client()
        response = client.models.generate_content(
            model=_get_gemini_model(),
            contents=[
                types.Part(
                    inline_data=types.Blob(
                        mime_type=clean_mime,
                        data=audio_bytes,
                    )
                ),
                prompt,
            ],
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_json_schema=ExtractedBillItemList.model_json_schema(),
                temperature=0.1,
            ),
        )
        return _parse_gemini_items(response)
    except Exception as e:
        print(f"[WA Billing Voice Pipeline] Error: {e}")
        return []


# ── Pipeline 2: Image VLM OCR + Schema Extraction ──────────────────────────────
def extract_items_from_image(image_bytes: bytes, mime_type: Optional[str] = None) -> List[Dict[str, Any]]:
    """Runs VLM OCR on a printed or handwritten item list image and extracts items + quantities."""
    if not image_bytes:
        return []
    clean_mime = _clean_mime(mime_type, "image/jpeg")
    prompt = (
        "Perform VLM OCR on this image of a printed or handwritten list of items. "
        "Extract every item name and its requested quantity into the JSON schema. "
        "If an item has no quantity written next to it, set quantity to null."
    )
    try:
        client = genai.Client()
        response = client.models.generate_content(
            model=_get_gemini_model(),
            contents=[
                types.Part(
                    inline_data=types.Blob(
                        mime_type=clean_mime,
                        data=image_bytes,
                    )
                ),
                prompt,
            ],
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_json_schema=ExtractedBillItemList.model_json_schema(),
                temperature=0.1,
            ),
        )
        return _parse_gemini_items(response)
    except Exception as e:
        print(f"[WA Billing Image VLM Pipeline] Error: {e}")
        return []


# ── Pipeline 3: Textual List Extraction ────────────────────────────────────────
def _fallback_parse_text_list(text: str) -> List[Dict[str, Any]]:
    """Deterministic fallback parser for comma/newline separated item lists."""
    chunks = [c.strip() for c in re.split(r"[\n,;]+", text or "") if c.strip()]
    results: List[Dict[str, Any]] = []
    for chunk in chunks:
        # Remove leading bullets like "-", "*", "1."
        chunk = re.sub(r"^(?:[-*]|\d+\.)\s+", "", chunk).strip()
        if not chunk:
            continue
        # Pattern 1: "5 Rice" or "5x Rice" or "5 kg Rice"
        m_lead = re.match(r"^(\d+(?:\.\d+)?)\s*(?:x|pcs?|nos?|units?|kgs?|g|ltrs?|l)?\s+(.+)$", chunk, re.IGNORECASE)
        if m_lead:
            val = float(m_lead.group(1))
            results.append({
                "item_name": m_lead.group(2).strip(),
                "quantity": int(val) if val.is_integer() else val,
            })
            continue
        # Pattern 2: "Rice - 5" or "Rice x 5" or "Rice 5"
        m_trail = re.match(r"^(.+?)\s*[-:x×]?\s*(\d+(?:\.\d+)?)\s*(?:pcs?|nos?|units?|kgs?|g|ltrs?|l)?$", chunk, re.IGNORECASE)
        if m_trail and not m_trail.group(1).strip().isdigit():
            val = float(m_trail.group(2))
            results.append({
                "item_name": m_trail.group(1).strip(" -:"),
                "quantity": int(val) if val.is_integer() else val,
            })
            continue
        # Pattern 3: Item name only, no quantity
        results.append({"item_name": chunk, "quantity": None})
    return results


def extract_items_from_text(text: str) -> List[Dict[str, Any]]:
    """Extracts item names and quantities from a textual list into the predefined schema."""
    if not text or not text.strip():
        return []
    prompt = (
        "Extract every item name and its requested quantity from the user's message below "
        "into the JSON schema. If only an item name is mentioned with no quantity, set quantity to null.\n\n"
        f"User message:\n{text.strip()}"
    )
    try:
        client = genai.Client()
        response = client.models.generate_content(
            model=_get_gemini_model(),
            contents=[prompt],
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_json_schema=ExtractedBillItemList.model_json_schema(),
                temperature=0.1,
            ),
        )
        items = _parse_gemini_items(response)
        if items:
            return items
    except Exception as e:
        print(f"[WA Billing Text Pipeline] Gemini failed, using fallback parser: {e}")

    return _fallback_parse_text_list(text)


# ── Inventory Matching & Cross-Checking ────────────────────────────────────────
def _match_stock_item(requested_name: str, stock_rows: List[stock]) -> Optional[stock]:
    """Finds the best matching stock row using exact, substring, and fuzzy similarity."""
    req = (requested_name or "").strip().lower()
    if not req or not stock_rows:
        return None

    # 1. Exact case-insensitive match
    for row in stock_rows:
        if (row.item or "").strip().lower() == req:
            return row

    # 2. Substring / token containment match
    substring_matches = []
    for row in stock_rows:
        item_l = (row.item or "").strip().lower()
        if not item_l:
            continue
        if req in item_l or item_l in req:
            score = difflib.SequenceMatcher(None, req, item_l).ratio()
            substring_matches.append((score, row))
    if substring_matches:
        substring_matches.sort(key=lambda x: x[0], reverse=True)
        return substring_matches[0][1]

    # 3. Fuzzy similarity fallback
    best_score = 0.0
    best_row = None
    for row in stock_rows:
        item_l = (row.item or "").strip().lower()
        if not item_l:
            continue
        score = difflib.SequenceMatcher(None, req, item_l).ratio()
        if score > best_score:
            best_score = score
            best_row = row

    if best_score >= 0.65:
        return best_row
    return None


def cross_check_and_append_items(
    extracted_items: List[Dict[str, Any]],
    existing_bill_items: List[Dict[str, Any]],
    db: Session,
    user_uid: Optional[str] = None,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], List[Dict[str, Any]]]:
    """
    Cross-checks extracted items against available inventory and appends valid items
    to existing_bill_items.

    Returns:
        (updated_bill_items, batch_available, batch_unavailable_or_deficient)
    """
    if not user_uid:
        return list(existing_bill_items or []), [], []
    stock_rows = db.query(stock).filter(stock.unique_id == user_uid).all()

    updated_bill_items = list(existing_bill_items or [])
    batch_available: List[Dict[str, Any]] = []
    batch_unavailable_or_deficient: List[Dict[str, Any]] = []

    for ext in extracted_items:
        req_name = (ext.get("item_name") or "").strip()
        req_qty = ext.get("quantity")
        if not req_name:
            continue

        matched = _match_stock_item(req_name, stock_rows)
        if not matched:
            batch_unavailable_or_deficient.append({
                "item": req_name,
                "requested_qty": req_qty,
                "available_qty": 0,
                "unit": "",
                "status": "not_found",
            })
            continue

        total_avail = float(matched.quantity or 0)
        unit = matched.unit or "pcs"
        rate = float(matched.sp if getattr(matched, "sp", None) is not None else (matched.rate or 0))

        # Account for quantities of the same item already accumulated in this bill session
        already_queued = sum(
            float(entry.get("qty") or 0)
            for entry in updated_bill_items
            if (entry.get("item") or "").strip().lower() == (matched.item or "").strip().lower()
            and entry.get("qty") is not None
        )
        remaining_avail = max(0.0, total_avail - already_queued)

        if total_avail <= 0 or remaining_avail <= 0:
            batch_unavailable_or_deficient.append({
                "item": matched.item,
                "requested_qty": req_qty,
                "available_qty": 0,
                "unit": unit,
                "status": "out_of_stock",
            })
            continue

        if req_qty is None:
            # Item is available in inventory, no quantity specified -> keep qty as None (empty in UI)
            entry = {
                "item": matched.item,
                "qty": None,
                "rate": rate,
                "unit": unit,
                "available_qty": total_avail,
            }
            updated_bill_items.append(entry)
            batch_available.append(entry)
        elif float(req_qty) <= remaining_avail:
            clean_qty = int(req_qty) if float(req_qty).is_integer() else float(req_qty)
            entry = {
                "item": matched.item,
                "qty": clean_qty,
                "rate": rate,
                "unit": unit,
                "available_qty": total_avail,
            }
            updated_bill_items.append(entry)
            batch_available.append(entry)
        else:
            batch_unavailable_or_deficient.append({
                "item": matched.item,
                "requested_qty": req_qty,
                "available_qty": int(remaining_avail) if remaining_avail.is_integer() else remaining_avail,
                "unit": unit,
                "status": "deficient",
            })

    return updated_bill_items, batch_available, batch_unavailable_or_deficient


def format_bill_check_prompt(
    batch_available: List[Dict[str, Any]],
    batch_unavailable: List[Dict[str, Any]],
    all_bill_items: List[Dict[str, Any]],
) -> str:
    """Formats the WhatsApp inventory check summary prompt."""
    lines: List[str] = ["🧾 *Inventory Check Results*\n"]

    lines.append("✅ *Available & Added to Bill:*")
    if batch_available:
        for item in batch_available:
            avail_fmt = int(item["available_qty"]) if float(item["available_qty"]).is_integer() else item["available_qty"]
            if item.get("qty") is None:
                lines.append(f"• *{item['item']}* — Qty: _Not specified_ (In stock: {avail_fmt} {item['unit']})")
            else:
                lines.append(f"• *{item['item']}* — Qty: {item['qty']} {item['unit']} (In stock: {avail_fmt} {item['unit']})")
    else:
        lines.append("• _None from this message_")

    if batch_unavailable:
        lines.append("\n⚠️ *Not Available / Deficient Quantity:*")
        for u in batch_unavailable:
            if u["status"] == "not_found":
                qty_note = f" (Requested: {u['requested_qty']})" if u.get("requested_qty") is not None else ""
                lines.append(f"• *{u['item']}*{qty_note} — _Not found in inventory_")
            elif u["status"] == "out_of_stock":
                qty_note = f" (Requested: {u['requested_qty']})" if u.get("requested_qty") is not None else ""
                lines.append(f"• *{u['item']}*{qty_note} — _Out of stock (0 {u['unit']} available)_")
            else:
                lines.append(
                    f"• *{u['item']}* — Requested: {u['requested_qty']} {u['unit']}, "
                    f"Available: {u['available_qty']} {u['unit']}"
                )

    lines.append(f"\n📋 *Current Bill List ({len(all_bill_items)}):*")
    if all_bill_items:
        for idx, entry in enumerate(all_bill_items, start=1):
            unit_str = f" {entry['unit']}" if entry.get("unit") else ""
            if entry.get("qty") is None:
                lines.append(f"{idx}. *{entry['item']}* — Qty: _Not specified_")
            else:
                lines.append(f"{idx}. *{entry['item']}* — Qty: {entry['qty']}{unit_str}")
    else:
        lines.append("• _List is currently empty_")

    lines.append(
        "\nSend another *text list*, *voice note* 🎤, or *picture* 📷 to append more items, "
        "or choose an option below (*continue* / *cancel*):"
    )
    return "\n".join(lines)
