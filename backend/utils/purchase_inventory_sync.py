import os
import re
import json
import difflib
from typing import List, Dict, Any, Optional, Tuple
from pydantic import BaseModel, Field
from google import genai
from google.genai import types
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified
from sqlalchemy import or_, func

from database import stock, godown, notificationLogs


_PLACEHOLDER_ITEM_NAMES = {"", "na", "n/a", "none", "general item", "item"}
_UNIT_NOISE_TOKENS = {
    "pc", "pcs", "nos", "no", "unit", "units", "kg", "kgs", "gm", "gms",
    "g", "ltr", "ltrs", "l", "ml", "box", "boxes", "pack", "packs", "pkt",
    "set", "sets", "pair", "pairs", "bottle", "bottles", "bag", "bags",
}


class SemanticMatchPair(BaseModel):
    purchase_item: str = Field(description="Original item name from the purchase bill.")
    matched_inventory_item: Optional[str] = Field(
        default=None,
        description="Exact name from the existing inventory list if semantically the same product, otherwise null.",
    )


class SemanticMatchBatchResponse(BaseModel):
    matches: List[SemanticMatchPair] = Field(default_factory=list)


def is_purchase_voucher(voucher_type: Optional[str]) -> bool:
    """Returns True for Purchase bills/vouchers (excluding PurchaseOrder and Purchase Return)."""
    vt = (voucher_type or "").strip().lower()
    if not vt:
        return False
    if "order" in vt or "return" in vt or "debitnote" in vt or "debit note" in vt:
        return False
    return "purchase" in vt


def is_sales_voucher(voucher_type: Optional[str]) -> bool:
    """Returns True for Sales invoices/vouchers (excluding SalesOrder, Sales Return, and Credit Note)."""
    vt = (voucher_type or "").strip().lower()
    if not vt:
        return False
    if "order" in vt or "return" in vt or "creditnote" in vt or "credit note" in vt:
        return False
    return "sales" in vt or vt == "sale"


def _normalize_text(text: str) -> str:
    cleaned = re.sub(r"[^a-z0-9\s]+", " ", (text or "").strip().lower())
    return re.sub(r"\s+", " ", cleaned).strip()


def _stem_token(tok: str) -> str:
    if len(tok) > 4 and tok.endswith("ies"):
        return tok[:-3] + "y"
    if len(tok) > 3 and tok.endswith("es") and not tok.endswith(("ses", "xes", "zes")):
        return tok[:-2]
    if len(tok) > 3 and tok.endswith("s") and not tok.endswith("ss"):
        return tok[:-1]
    return tok


def _meaningful_tokens(text: str) -> List[str]:
    norm = _normalize_text(text)
    if not norm:
        return []
    tokens = [_stem_token(t) for t in norm.split() if t and t not in _UNIT_NOISE_TOKENS]
    return tokens or [_stem_token(t) for t in norm.split() if t]


def _deterministic_match(req_name: str, stock_rows: List[stock]) -> Optional[stock]:
    """Fast exact and normalized token/fuzzy matching before invoking LLM semantic matching."""
    req_raw = (req_name or "").strip().lower()
    req_norm = _normalize_text(req_name)
    if not req_raw or not stock_rows:
        return None

    # 1. Exact lowercase match
    for row in stock_rows:
        if (row.item or "").strip().lower() == req_raw:
            return row

    # 2. Punctuation/whitespace-normalized match
    for row in stock_rows:
        if _normalize_text(row.item or "") == req_norm and req_norm:
            return row

    # 3. Stemmed token-set equality (handles reordered words / simple plurals, e.g. "Dell Laptop" vs "Laptops Dell")
    req_tokens = set(_meaningful_tokens(req_name))
    if req_tokens:
        for row in stock_rows:
            inv_tokens = set(_meaningful_tokens(row.item or ""))
            if inv_tokens and req_tokens == inv_tokens:
                return row

    # 4. High-threshold fuzzy similarity fallback
    best_score = 0.0
    best_row = None
    for row in stock_rows:
        inv_norm = _normalize_text(row.item or "")
        if not inv_norm:
            continue
        seq = difflib.SequenceMatcher(None, req_norm, inv_norm).ratio()
        inv_tokens = set(_meaningful_tokens(row.item or ""))
        if req_tokens and inv_tokens:
            jaccard = len(req_tokens & inv_tokens) / len(req_tokens | inv_tokens)
            combined = 0.55 * seq + 0.45 * jaccard
        else:
            combined = seq
        if combined > best_score:
            best_score = combined
            best_row = row

    if best_score >= 0.80:
        return best_row
    return None


def _llm_semantic_match(unmatched_names: List[str], stock_rows: List[stock]) -> Dict[str, stock]:
    """Uses Gemini in one batched call to semantically match purchase items to existing inventory."""
    if not unmatched_names or not stock_rows:
        return {}
    if not (os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")):
        return {}

    inventory_lookup = {(r.item or "").strip().lower(): r for r in stock_rows if (r.item or "").strip()}
    inventory_names = [r.item for r in stock_rows if (r.item or "").strip()]
    if not inventory_names:
        return {}

    model_name = os.getenv("GEMINI_BILLING_MODEL", "gemini-3.5-flash-lite")
    prompt = (
        "You are matching extracted purchase invoice item names against an existing inventory master list.\n"
        "For each purchase item, determine whether it refers to the exact same product already in the "
        "existing inventory list (accounting for abbreviations, word reordering, minor spelling variants, "
        "pack descriptions, or synonyms). Do NOT match distinct products that merely share a category word "
        "(e.g., 'Office Chair' vs 'Office Table' must NOT match; 'iPhone 14' vs 'iPhone 15' must NOT match).\n"
        "If there is no confident semantic match, return matched_inventory_item as null.\n\n"
        f"Existing inventory items:\n{json.dumps(inventory_names, ensure_ascii=False)}\n\n"
        f"Purchase bill items to match:\n{json.dumps(unmatched_names, ensure_ascii=False)}"
    )

    try:
        client = genai.Client()
        response = client.models.generate_content(
            model=model_name,
            contents=[prompt],
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_json_schema=SemanticMatchBatchResponse.model_json_schema(),
                temperature=0.0,
            ),
        )
        parsed = None
        if hasattr(response, "parsed") and response.parsed is not None:
            parsed = response.parsed
        elif hasattr(response, "text") and response.text:
            parsed = json.loads(response.text)

        if isinstance(parsed, BaseModel):
            parsed = parsed.model_dump()
        if not isinstance(parsed, dict):
            return {}

        resolved: Dict[str, stock] = {}
        for pair in parsed.get("matches", []):
            if isinstance(pair, BaseModel):
                pair = pair.model_dump()
            if not isinstance(pair, dict):
                continue
            p_name = (pair.get("purchase_item") or "").strip()
            m_name = (pair.get("matched_inventory_item") or "").strip()
            if p_name and m_name:
                matched_row = inventory_lookup.get(m_name.lower())
                if matched_row:
                    resolved[p_name.lower()] = matched_row
        return resolved
    except Exception as e:
        print(f"[Purchase Inventory Sync] LLM semantic match skipped: {e}")
        return {}


def _to_float(val: Any) -> Optional[float]:
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, str):
        s = val.strip()
        if not s or s.upper() == "NA":
            return None
        s = re.sub(r"[,%\s]+", "", s)
        try:
            return float(s)
        except ValueError:
            return None
    try:
        return float(val)
    except (TypeError, ValueError):
        return None


def _to_hsn_int(val: Any) -> Optional[int]:
    if val is None or isinstance(val, bool):
        return None
    digits = re.sub(r"\D+", "", str(val).strip())
    if not digits:
        return None
    try:
        num = int(digits)
        return num if num > 0 else None
    except ValueError:
        return None


def _extract_item_fields(entry: Dict[str, Any]) -> Dict[str, Any]:
    """Normalizes line-item dicts from OCR, Vouchers, Review Queue, or Billing portals."""
    name = str(
        entry.get("item_name")
        or entry.get("name")
        or entry.get("itemName")
        or entry.get("item")
        or entry.get("desc")
        or entry.get("item_description")
        or ""
    ).strip()

    raw_qty = entry.get("qty") if entry.get("qty") is not None else entry.get("quantity")
    qty = _to_float(raw_qty)
    qty_provided = qty is not None and qty > 0

    raw_rate = (
        entry.get("rate")
        if entry.get("rate") is not None
        else (entry.get("price") if entry.get("price") is not None else entry.get("unit_price"))
    )
    rate = _to_float(raw_rate)

    raw_unit = entry.get("unit") or entry.get("uom") or ""
    unit = str(raw_unit).strip()
    if unit.upper() in {"NA", "N/A", "NONE", "-"}:
        unit = ""

    raw_gst = entry.get("gst_rate") if entry.get("gst_rate") is not None else entry.get("tax_rate")
    gst_rate = _to_float(raw_gst)

    raw_hsn = (
        entry.get("hsn_code")
        if entry.get("hsn_code") is not None
        else (entry.get("hsn") if entry.get("hsn") is not None else entry.get("hsn_sac_code"))
    )
    hsn_code = _to_hsn_int(raw_hsn)

    raw_gd = entry.get("godown") or entry.get("godown_id") or entry.get("godown_name") or ""
    gd_name = str(raw_gd).strip()
    if gd_name.lower().startswith("select") or gd_name.upper() in {"NA", "N/A", "NONE"}:
        gd_name = ""

    return {
        "item_name": name,
        "qty": qty if qty_provided else 0.0,
        "qty_provided": qty_provided,
        "rate": rate if (rate is not None and rate >= 0) else None,
        "unit": unit,
        "gst_rate": gst_rate if (gst_rate is not None and gst_rate >= 0) else None,
        "hsn_code": hsn_code,
        "godown": gd_name,
    }


def evaluate_stock_completeness(
    unit: str,
    rate: Optional[float],
    gst_rate: Optional[float],
    hsn_code: Optional[int],
    godowns: Optional[Dict[str, Any]],
    quantity: Optional[float],
    qty_provided: bool = True,
) -> Tuple[bool, List[str]]:
    """Checks whether any mandatory inventory master field is missing or placeholder."""
    missing: List[str] = []
    if not qty_provided or quantity is None or float(quantity) <= 0:
        missing.append("Quantity")
    if not (unit or "").strip():
        missing.append("Unit")
    if rate is None or float(rate) <= 0:
        missing.append("Rate")
    if gst_rate is None:
        missing.append("GST Rate")
    if hsn_code is None or int(hsn_code) <= 0:
        missing.append("HSN Code")
    if not godowns or len(godowns) == 0:
        missing.append("Godown")
    return (len(missing) > 0, missing)


def _sync_godown_table(
    db: Session,
    current_uid: Optional[str],
    godown_name: str,
    stock_item_name: str,
    add_qty: float,
    unit: str,
    gst_rate: Optional[float] = None,
    hsn_code: Optional[int] = None,
) -> None:
    """Adds add_qty for stock_item_name inside the matching godown row if that godown exists."""
    if not godown_name or add_qty <= 0:
        return

    gd_query = db.query(godown).filter(func.lower(godown.godown_name) == godown_name.lower())
    gd_row = None
    if current_uid:
        gd_row = gd_query.filter(godown.unique_id == current_uid).first()
    if not gd_row:
        gd_row = gd_query.filter(or_(godown.unique_id.is_(None), godown.unique_id == "")).first()
    if not gd_row:
        return

    if not gd_row.unique_id and current_uid:
        gd_row.unique_id = current_uid

    items_list = list(gd_row.items or [])
    new_items = []
    updated = False
    for entry in items_list:
        e_name = (entry.get("itemName") or entry.get("name") or "").strip()
        if e_name.lower() == stock_item_name.lower():
            cur_qty = float(entry.get("quantity") or 0)
            entry_copy = dict(entry)
            entry_copy["quantity"] = cur_qty + add_qty
            if unit and not entry_copy.get("unit"):
                entry_copy["unit"] = unit
            if gst_rate is not None and entry_copy.get("gst_rate") is None:
                entry_copy["gst_rate"] = float(gst_rate)
            if hsn_code is not None and int(hsn_code) > 0 and not entry_copy.get("hsn_code"):
                entry_copy["hsn_code"] = int(hsn_code)
            new_items.append(entry_copy)
            updated = True
        else:
            new_items.append(entry)

    if not updated:
        new_entry = {
            "itemName": stock_item_name,
            "quantity": add_qty,
            "unit": unit or "",
        }
        if gst_rate is not None:
            new_entry["gst_rate"] = float(gst_rate)
        if hsn_code is not None and int(hsn_code) > 0:
            new_entry["hsn_code"] = int(hsn_code)
        new_items.append(new_entry)

    gd_row.items = new_items
    flag_modified(gd_row, "items")


def sync_purchase_voucher_items(
    raw_items: Optional[List[Dict[str, Any]]],
    db: Session,
    current_uid: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Semantically matches purchase bill/voucher items against inventory (`stock`),
    increments quantities for matched items, and inserts new items (flagging any
    missing required master details with `is_incomplete=True` and `missing_fields`).
    """
    summary = {"updated": [], "created": [], "skipped": [], "sync_log": []}
    if not raw_items:
        return summary

    parsed_items: List[Dict[str, Any]] = []
    for raw in raw_items:
        if not isinstance(raw, dict):
            continue
        parsed = _extract_item_fields(raw)
        name_l = parsed["item_name"].lower()
        if not name_l or name_l in _PLACEHOLDER_ITEM_NAMES:
            summary["skipped"].append(parsed["item_name"] or "")
            continue
        parsed_items.append(parsed)

    if not parsed_items:
        return summary

    query = db.query(stock)
    if current_uid:
        query = query.filter(
            or_(stock.unique_id == current_uid, stock.unique_id.is_(None), stock.unique_id == "")
        )
    stock_rows: List[stock] = query.all()

    # Pass 1: Fast deterministic match against existing stock rows
    det_matches: Dict[int, Optional[stock]] = {}
    unmatched_names: List[str] = []
    for idx, item in enumerate(parsed_items):
        matched = _deterministic_match(item["item_name"], stock_rows)
        det_matches[idx] = matched
        if matched is None and item["item_name"] not in unmatched_names:
            unmatched_names.append(item["item_name"])

    # Pass 2: Batched LLM semantic match for remaining unmatched items
    llm_map = _llm_semantic_match(unmatched_names, stock_rows) if unmatched_names and stock_rows else {}

    for idx, item in enumerate(parsed_items):
        req_name = item["item_name"]
        add_qty = float(item["qty"] or 0.0)
        gd_hint = item["godown"]

        # Re-check deterministic match too in case an earlier line in the same bill created this item
        matched_row = det_matches.get(idx) or llm_map.get(req_name.lower())
        if matched_row is None:
            matched_row = _deterministic_match(req_name, stock_rows)

        if matched_row is not None:
            if not matched_row.unique_id and current_uid:
                matched_row.unique_id = current_uid

            existing_qty = max(0.0, float(matched_row.quantity or 0.0))
            existing_rate = float(matched_row.rate or 0.0)
            new_rate = float(item["rate"]) if item.get("rate") is not None else 0.0

            # Enrich missing master fields if the purchase bill supplied them
            if not (matched_row.unit or "").strip() and item["unit"]:
                matched_row.unit = item["unit"]
            if (matched_row.hsn_code is None or int(matched_row.hsn_code) <= 0) and item["hsn_code"]:
                matched_row.hsn_code = int(item["hsn_code"])
            if item["gst_rate"] is not None:
                if (getattr(matched_row, "is_incomplete", False) and matched_row.missing_fields and "GST Rate" in matched_row.missing_fields) or (
                    (matched_row.gst_rate is None or float(matched_row.gst_rate) == 0.0) and float(item["gst_rate"]) > 0
                ):
                    matched_row.gst_rate = float(item["gst_rate"])

            # Rolling weighted-average rate + recalculated CP & SP
            gst_val = float(matched_row.gst_rate or 0.0)
            if new_rate > 0:
                if existing_qty > 0 and existing_rate > 0 and add_qty > 0:
                    avg_rate = round((existing_rate * existing_qty + new_rate * add_qty) / (existing_qty + add_qty), 2)
                else:
                    avg_rate = round(new_rate, 2)
                matched_row.rate = avg_rate
                calc_cp = round(avg_rate + (avg_rate * gst_val / 100.0), 2)
                matched_row.cp = calc_cp
                matched_row.sp = round(1.15 * calc_cp, 2)
            elif existing_rate > 0 and (getattr(matched_row, "cp", None) is None or getattr(matched_row, "sp", None) is None):
                calc_cp = round(existing_rate + (existing_rate * gst_val / 100.0), 2)
                matched_row.cp = calc_cp
                matched_row.sp = round(1.15 * calc_cp, 2)

            matched_row.quantity = existing_qty + add_qty

            current_godowns = dict(matched_row.godowns or {})
            target_gd = None
            if gd_hint:
                for k in current_godowns.keys():
                    if k.strip().lower() == gd_hint.lower():
                        target_gd = k
                        break
                if not target_gd:
                    target_gd = gd_hint
            elif current_godowns:
                target_gd = max(current_godowns.keys(), key=lambda k: float(current_godowns.get(k) or 0))

            if target_gd and add_qty > 0:
                current_godowns[target_gd] = float(current_godowns.get(target_gd) or 0) + add_qty
                matched_row.godowns = current_godowns
                flag_modified(matched_row, "godowns")
                _sync_godown_table(
                    db,
                    current_uid,
                    target_gd,
                    matched_row.item,
                    add_qty,
                    matched_row.unit,
                    gst_rate=matched_row.gst_rate,
                    hsn_code=matched_row.hsn_code,
                )

            # Re-evaluate completeness if the item was previously incomplete
            if getattr(matched_row, "is_incomplete", False):
                still_missing_gst = (
                    "GST Rate" in (matched_row.missing_fields or []) and item["gst_rate"] is None
                )
                is_inc, missing = evaluate_stock_completeness(
                    unit=matched_row.unit,
                    rate=matched_row.rate,
                    gst_rate=None if still_missing_gst else matched_row.gst_rate,
                    hsn_code=matched_row.hsn_code,
                    godowns=matched_row.godowns,
                    quantity=matched_row.quantity,
                    qty_provided=float(matched_row.quantity or 0) > 0,
                )
                matched_row.is_incomplete = is_inc
                matched_row.missing_fields = missing

            summary["updated"].append({
                "requested_item": req_name,
                "matched_item": matched_row.item,
                "added_qty": add_qty,
                "new_quantity": matched_row.quantity,
                "unit": matched_row.unit or "",
                "gst_rate": matched_row.gst_rate,
                "hsn_code": matched_row.hsn_code,
            })
            summary["sync_log"].append({
                "action": "updated",
                "stock_item": matched_row.item,
                "qty": add_qty,
                "godown": target_gd or "",
            })
        else:
            godowns_dict = {gd_hint: add_qty} if (gd_hint and add_qty > 0) else ({gd_hint: 0.0} if gd_hint else {})
            is_inc, missing = evaluate_stock_completeness(
                unit=item["unit"],
                rate=item["rate"],
                gst_rate=item["gst_rate"],
                hsn_code=item["hsn_code"],
                godowns=godowns_dict,
                quantity=add_qty,
                qty_provided=item["qty_provided"],
            )

            init_rate = float(item["rate"]) if item["rate"] is not None else 0.0
            init_gst = float(item["gst_rate"]) if item["gst_rate"] is not None else 0.0
            init_cp = round(init_rate + (init_rate * init_gst / 100.0), 2)
            init_sp = round(1.15 * init_cp, 2)

            new_stock = stock(
                unique_id=current_uid,
                item=req_name,
                quantity=add_qty,
                unit=item["unit"] or "",
                rate=init_rate,
                godowns=godowns_dict,
                gst_rate=init_gst,
                hsn_code=int(item["hsn_code"]) if item["hsn_code"] is not None else 0,
                cp=init_cp,
                sp=init_sp,
                is_incomplete=is_inc,
                missing_fields=missing,
            )
            db.add(new_stock)
            stock_rows.append(new_stock)

            if gd_hint and add_qty > 0:
                _sync_godown_table(
                    db,
                    current_uid,
                    gd_hint,
                    req_name,
                    add_qty,
                    item["unit"],
                    gst_rate=new_stock.gst_rate,
                    hsn_code=new_stock.hsn_code,
                )

            summary["created"].append({
                "item": req_name,
                "quantity": add_qty,
                "unit": new_stock.unit,
                "gst_rate": new_stock.gst_rate,
                "hsn_code": new_stock.hsn_code,
                "is_incomplete": is_inc,
                "missing_fields": missing,
            })
            summary["sync_log"].append({
                "action": "created",
                "stock_item": req_name,
                "qty": add_qty,
                "godown": gd_hint or "",
            })

    return summary


def sync_sales_voucher_items(
    raw_items: Optional[List[Dict[str, Any]]],
    db: Session,
    current_uid: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Semantically matches uploaded sales voucher items against inventory (`stock`),
    deducts quantities for existing items, and creates missing items with negative
    quantity (back-calculating CP and rate from SP) while logging a negative-stock
    alert in notificationLogs.
    """
    summary: Dict[str, Any] = {
        "updated": [],
        "created": [],
        "skipped": [],
        "sync_log": [],
        "negative_alerts": [],
    }
    if not raw_items:
        return summary

    parsed_items: List[Dict[str, Any]] = []
    for raw in raw_items:
        if not isinstance(raw, dict):
            continue
        parsed = _extract_item_fields(raw)
        name_l = parsed["item_name"].lower()
        if not name_l or name_l in _PLACEHOLDER_ITEM_NAMES:
            summary["skipped"].append(parsed["item_name"] or "")
            continue
        parsed_items.append(parsed)

    if not parsed_items:
        return summary

    query = db.query(stock)
    if current_uid:
        query = query.filter(
            or_(stock.unique_id == current_uid, stock.unique_id.is_(None), stock.unique_id == "")
        )
    stock_rows: List[stock] = query.all()

    det_matches: Dict[int, Optional[stock]] = {}
    unmatched_names: List[str] = []
    for idx, item in enumerate(parsed_items):
        matched = _deterministic_match(item["item_name"], stock_rows)
        det_matches[idx] = matched
        if matched is None and item["item_name"] not in unmatched_names:
            unmatched_names.append(item["item_name"])

    llm_map = _llm_semantic_match(unmatched_names, stock_rows) if unmatched_names and stock_rows else {}

    def _add_negative_alert(item_name: str, qty_val: float, created: bool) -> None:
        qty_str = f"{round(qty_val, 2):g}"
        if created:
            msg = (
                f"Negative stock alert: '{item_name}' was added from a sales voucher with quantity {qty_str}. "
                "A purchase voucher for this item may be missing."
            )
        else:
            msg = (
                f"Negative stock alert: '{item_name}' quantity dropped to {qty_str} after a sales voucher. "
                "A purchase voucher for this item may be missing."
            )
        db.add(notificationLogs(unique_id=current_uid, detail=msg))
        summary["negative_alerts"].append({"item": item_name, "quantity": qty_val, "detail": msg})

    for idx, item in enumerate(parsed_items):
        req_name = item["item_name"]
        sold_qty = float(item["qty"] or 0.0)
        gd_hint = item["godown"]

        matched_row = det_matches.get(idx) or llm_map.get(req_name.lower())
        if matched_row is None:
            matched_row = _deterministic_match(req_name, stock_rows)

        if matched_row is not None:
            if not matched_row.unique_id and current_uid:
                matched_row.unique_id = current_uid

            existing_qty = float(matched_row.quantity or 0.0)
            new_qty = round(existing_qty - sold_qty, 4)

            if not (matched_row.unit or "").strip() and item["unit"]:
                matched_row.unit = item["unit"]
            if (matched_row.hsn_code is None or int(matched_row.hsn_code) <= 0) and item["hsn_code"]:
                matched_row.hsn_code = int(item["hsn_code"])
            if item["gst_rate"] is not None:
                if (getattr(matched_row, "is_incomplete", False) and matched_row.missing_fields and "GST Rate" in matched_row.missing_fields) or (
                    (matched_row.gst_rate is None or float(matched_row.gst_rate) == 0.0) and float(item["gst_rate"]) > 0
                ):
                    matched_row.gst_rate = float(item["gst_rate"])

            # Keep existing rate/CP/SP rules; backfill CP/SP if missing
            existing_rate = float(matched_row.rate or 0.0)
            gst_val = float(matched_row.gst_rate or 0.0)
            if existing_rate > 0 and (getattr(matched_row, "cp", None) is None or getattr(matched_row, "sp", None) is None):
                calc_cp = round(existing_rate + (existing_rate * gst_val / 100.0), 2)
                matched_row.cp = calc_cp
                matched_row.sp = round(1.15 * calc_cp, 2)

            matched_row.quantity = new_qty

            current_godowns = dict(matched_row.godowns or {})
            target_gd = None
            if gd_hint:
                for k in current_godowns.keys():
                    if k.strip().lower() == gd_hint.lower():
                        target_gd = k
                        break
                if not target_gd:
                    target_gd = gd_hint
            elif current_godowns:
                target_gd = max(current_godowns.keys(), key=lambda k: float(current_godowns.get(k) or 0))

            if target_gd and sold_qty > 0:
                current_godowns[target_gd] = round(float(current_godowns.get(target_gd) or 0) - sold_qty, 4)
                matched_row.godowns = current_godowns
                flag_modified(matched_row, "godowns")
                _adjust_godown_table_delta(db, current_uid, target_gd, matched_row.item, -sold_qty, unit=matched_row.unit)

            if getattr(matched_row, "is_incomplete", False):
                still_missing_gst = (
                    "GST Rate" in (matched_row.missing_fields or []) and item["gst_rate"] is None
                )
                is_inc, missing = evaluate_stock_completeness(
                    unit=matched_row.unit,
                    rate=matched_row.rate,
                    gst_rate=None if still_missing_gst else matched_row.gst_rate,
                    hsn_code=matched_row.hsn_code,
                    godowns=matched_row.godowns,
                    quantity=abs(float(matched_row.quantity or 0)),
                    qty_provided=float(matched_row.quantity or 0) != 0,
                )
                matched_row.is_incomplete = is_inc
                matched_row.missing_fields = missing

            if new_qty < 0:
                _add_negative_alert(matched_row.item, new_qty, created=False)

            summary["updated"].append({
                "requested_item": req_name,
                "matched_item": matched_row.item,
                "deducted_qty": sold_qty,
                "new_quantity": matched_row.quantity,
                "unit": matched_row.unit or "",
                "gst_rate": matched_row.gst_rate,
                "hsn_code": matched_row.hsn_code,
            })
            summary["sync_log"].append({
                "action": "updated",
                "stock_item": matched_row.item,
                "qty": sold_qty,
                "godown": target_gd or "",
            })
        else:
            # In sales voucher, extracted rate is SP; back-calculate CP and base rate
            sold_sp = round(float(item["rate"]), 2) if item["rate"] is not None else 0.0
            init_gst = float(item["gst_rate"]) if item["gst_rate"] is not None else 0.0
            init_cp = round(sold_sp / 1.15, 2) if sold_sp > 0 else 0.0
            init_rate = round(init_cp / (1.0 + init_gst / 100.0), 2) if init_cp > 0 else 0.0
            neg_qty = -abs(sold_qty) if sold_qty > 0 else 0.0

            godowns_dict = {gd_hint: neg_qty} if (gd_hint and neg_qty != 0) else ({gd_hint: 0.0} if gd_hint else {})
            is_inc, missing = evaluate_stock_completeness(
                unit=item["unit"],
                rate=init_rate if init_rate > 0 else None,
                gst_rate=item["gst_rate"],
                hsn_code=item["hsn_code"],
                godowns=godowns_dict,
                quantity=abs(neg_qty),
                qty_provided=item["qty_provided"],
            )

            new_stock = stock(
                unique_id=current_uid,
                item=req_name,
                quantity=neg_qty,
                unit=item["unit"] or "",
                rate=init_rate,
                godowns=godowns_dict,
                gst_rate=init_gst,
                hsn_code=int(item["hsn_code"]) if item["hsn_code"] is not None else 0,
                cp=init_cp,
                sp=sold_sp,
                is_incomplete=is_inc,
                missing_fields=missing,
            )
            db.add(new_stock)
            stock_rows.append(new_stock)

            if neg_qty < 0:
                _add_negative_alert(req_name, neg_qty, created=True)

            summary["created"].append({
                "item": req_name,
                "quantity": neg_qty,
                "unit": new_stock.unit,
                "rate": new_stock.rate,
                "cp": new_stock.cp,
                "sp": new_stock.sp,
                "gst_rate": new_stock.gst_rate,
                "hsn_code": new_stock.hsn_code,
                "is_incomplete": is_inc,
                "missing_fields": missing,
            })
            summary["sync_log"].append({
                "action": "created",
                "stock_item": req_name,
                "qty": sold_qty,
                "godown": gd_hint or "",
            })

    return summary


def _adjust_godown_table_delta(
    db: Session,
    current_uid: Optional[str],
    godown_name: str,
    stock_item_name: str,
    delta_qty: float,
    unit: str = "",
    remove_if_zero: bool = False,
) -> None:
    """Applies a signed quantity delta to a stock item inside a godown's JSONB items list."""
    if not godown_name or not stock_item_name or delta_qty == 0:
        return

    gd_query = db.query(godown).filter(func.lower(godown.godown_name) == godown_name.lower())
    gd_row = None
    if current_uid:
        gd_row = gd_query.filter(godown.unique_id == current_uid).first()
    if not gd_row:
        gd_row = gd_query.filter(or_(godown.unique_id.is_(None), godown.unique_id == "")).first()
    if not gd_row:
        return

    items_list = list(gd_row.items or [])
    new_items = []
    found = False
    for entry in items_list:
        e_name = (entry.get("itemName") or entry.get("name") or "").strip()
        if e_name.lower() == stock_item_name.lower():
            cur_qty = float(entry.get("quantity") or 0)
            new_qty = max(0.0, cur_qty + delta_qty)
            found = True
            if remove_if_zero and new_qty <= 0:
                continue
            entry_copy = dict(entry)
            entry_copy["quantity"] = new_qty
            new_items.append(entry_copy)
        else:
            new_items.append(entry)

    if not found and delta_qty > 0:
        new_items.append({"itemName": stock_item_name, "quantity": delta_qty, "unit": unit or ""})

    gd_row.items = new_items
    flag_modified(gd_row, "items")


def _find_stock_row(stock_name: str, stock_rows: List[stock]) -> Optional[stock]:
    name_l = (stock_name or "").strip().lower()
    if not name_l:
        return None
    for row in stock_rows:
        if (row.item or "").strip().lower() == name_l:
            return row
    return _deterministic_match(stock_name, stock_rows)


def revert_purchase_voucher_items(
    sync_log: Optional[List[Dict[str, Any]]],
    raw_items: Optional[List[Dict[str, Any]]],
    db: Session,
    current_uid: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Reverses inventory additions caused by an accepted purchase voucher/bill.
    Deletes auto-created stock rows if their remaining quantity drops to 0.
    """
    summary = {"reverted": [], "deleted_items": []}
    entries: List[Dict[str, Any]] = []

    if isinstance(sync_log, list) and len(sync_log) > 0:
        for e in sync_log:
            if isinstance(e, dict) and e.get("stock_item"):
                entries.append({
                    "action": e.get("action", "updated"),
                    "stock_item": str(e.get("stock_item") or "").strip(),
                    "qty": float(e.get("qty") or 0),
                    "godown": str(e.get("godown") or "").strip(),
                })
    elif raw_items:
        for raw in raw_items:
            if not isinstance(raw, dict):
                continue
            parsed = _extract_item_fields(raw)
            if parsed["item_name"] and parsed["item_name"].lower() not in _PLACEHOLDER_ITEM_NAMES:
                entries.append({
                    "action": "updated",
                    "stock_item": parsed["item_name"],
                    "qty": float(parsed["qty"] or 0),
                    "godown": parsed["godown"],
                })

    if not entries:
        return summary

    query = db.query(stock)
    if current_uid:
        query = query.filter(
            or_(stock.unique_id == current_uid, stock.unique_id.is_(None), stock.unique_id == "")
        )
    stock_rows: List[stock] = query.all()

    for entry in entries:
        row = _find_stock_row(entry["stock_item"], stock_rows)
        if not row:
            continue

        qty = float(entry["qty"] or 0)
        new_qty = max(0.0, float(row.quantity or 0) - qty)
        row.quantity = new_qty

        current_godowns = dict(row.godowns or {})
        target_gd = entry["godown"]
        if not target_gd and current_godowns:
            target_gd = max(current_godowns.keys(), key=lambda k: float(current_godowns.get(k) or 0))
        elif target_gd:
            for k in current_godowns.keys():
                if k.strip().lower() == target_gd.lower():
                    target_gd = k
                    break

        is_created = entry["action"] == "created"
        if target_gd and qty > 0:
            if target_gd in current_godowns:
                gd_new = max(0.0, float(current_godowns.get(target_gd) or 0) - qty)
                if is_created and gd_new <= 0:
                    current_godowns.pop(target_gd, None)
                else:
                    current_godowns[target_gd] = gd_new
                row.godowns = current_godowns
                flag_modified(row, "godowns")
            _adjust_godown_table_delta(
                db, current_uid, target_gd, row.item, -qty, unit=row.unit, remove_if_zero=is_created
            )

        if is_created and new_qty <= 0:
            db.delete(row)
            if row in stock_rows:
                stock_rows.remove(row)
            summary["deleted_items"].append(row.item)
        else:
            summary["reverted"].append({"item": row.item, "deducted_qty": qty, "new_quantity": new_qty})

    return summary


def revert_sales_voucher_items(
    raw_items: Optional[List[Dict[str, Any]]],
    db: Session,
    current_uid: Optional[str] = None,
) -> Dict[str, Any]:
    """Restores stock quantities when a synced Sales voucher is deleted."""
    summary = {"restored": []}
    if not raw_items:
        return summary

    query = db.query(stock)
    if current_uid:
        query = query.filter(
            or_(stock.unique_id == current_uid, stock.unique_id.is_(None), stock.unique_id == "")
        )
    stock_rows: List[stock] = query.all()

    for raw in raw_items:
        if not isinstance(raw, dict):
            continue
        parsed = _extract_item_fields(raw)
        qty = float(parsed["qty"] or 0)
        if not parsed["item_name"] or qty <= 0:
            continue

        row = _find_stock_row(parsed["item_name"], stock_rows)
        if not row:
            continue

        row.quantity = float(row.quantity or 0) + qty
        current_godowns = dict(row.godowns or {})
        target_gd = parsed["godown"]
        if target_gd:
            for k in current_godowns.keys():
                if k.strip().lower() == target_gd.lower():
                    target_gd = k
                    break
        elif current_godowns:
            target_gd = max(current_godowns.keys(), key=lambda k: float(current_godowns.get(k) or 0))

        if target_gd:
            current_godowns[target_gd] = float(current_godowns.get(target_gd) or 0) + qty
            row.godowns = current_godowns
            flag_modified(row, "godowns")
            _adjust_godown_table_delta(db, current_uid, target_gd, row.item, qty, unit=row.unit)

        summary["restored"].append({"item": row.item, "restored_qty": qty, "new_quantity": row.quantity})

    return summary
