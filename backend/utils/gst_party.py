import re
from typing import Optional, Tuple, Dict
from sqlalchemy.orm import Session
from sqlalchemy import func

GST_STATE_CODES: Dict[str, str] = {
    "01": "Jammu & Kashmir",
    "02": "Himachal Pradesh",
    "03": "Punjab",
    "04": "Chandigarh",
    "05": "Uttarakhand",
    "06": "Haryana",
    "07": "Delhi",
    "08": "Rajasthan",
    "09": "Uttar Pradesh",
    "10": "Bihar",
    "11": "Sikkim",
    "12": "Arunachal Pradesh",
    "13": "Nagaland",
    "14": "Manipur",
    "15": "Mizoram",
    "16": "Tripura",
    "17": "Meghalaya",
    "18": "Assam",
    "19": "West Bengal",
    "20": "Jharkhand",
    "21": "Odisha",
    "22": "Chhattisgarh",
    "23": "Madhya Pradesh",
    "24": "Gujarat",
    "25": "Daman & Diu",
    "26": "Dadra & Nagar Haveli",
    "27": "Maharashtra",
    "28": "Andhra Pradesh (Old)",
    "29": "Karnataka",
    "30": "Goa",
    "31": "Lakshadweep",
    "32": "Kerala",
    "33": "Tamil Nadu",
    "34": "Puducherry",
    "35": "Andaman & Nicobar Islands",
    "36": "Telangana",
    "37": "Andhra Pradesh",
    "38": "Ladakh",
    "97": "Other Territory",
    "99": "Centre Jurisdiction",
}

_STATE_NAME_TO_CODE: Dict[str, str] = {
    re.sub(r"[^a-z0-9]", "", name.lower()): code
    for code, name in GST_STATE_CODES.items()
}
_STATE_NAME_TO_CODE.update({
    "mh": "27",
    "dl": "07",
    "ka": "29",
    "tn": "33",
    "gj": "24",
    "rj": "08",
    "up": "09",
    "wb": "19",
    "ts": "36",
    "ap": "37",
    "kl": "32",
    "hr": "06",
    "pb": "03",
    "mp": "23",
    "or": "21",
    "od": "21",
    "br": "10",
    "jh": "20",
    "cg": "22",
    "ga": "30",
    "as": "18",
    "uk": "05",
    "hp": "02",
    "jk": "01",
    "jammuandkashmir": "01",
    "andamanandnicobarislands": "35",
    "dadraandnagarhaveli": "26",
    "damananddiu": "25",
})

_GSTIN_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
_GSTIN_REGEX = re.compile(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$")


def compute_gstin_checksum(gstin_14: str) -> str:
    """Computes the official Mod-36 GSTIN check digit for the first 14 characters."""
    factor = 2
    total = 0
    for idx in range(len(gstin_14) - 1, -1, -1):
        code_point = _GSTIN_CHARS.index(gstin_14[idx])
        addend = factor * code_point
        factor = 1 if factor == 2 else 2
        addend = (addend // 36) + (addend % 36)
        total += addend
    remainder = total % 36
    check_code_point = (36 - remainder) % 36
    return _GSTIN_CHARS[check_code_point]


def validate_gstin(raw_gstin: str) -> Tuple[str, str, str, str]:
    """
    Validates 15-char GSTIN format, state code, and Mod-36 checksum digit.
    Returns (gstin, state_code, state_name, pan) or raises ValueError.
    """
    gstin = re.sub(r"\s+", "", (raw_gstin or "").upper())
    if not _GSTIN_REGEX.match(gstin):
        raise ValueError("Invalid GSTIN format. Must be a 15-character alphanumeric GSTIN (e.g. 27AABCU9603R1ZM).")

    state_code = gstin[:2]
    if state_code not in GST_STATE_CODES:
        raise ValueError(f"Invalid GSTIN state code '{state_code}'.")

    expected_check = compute_gstin_checksum(gstin[:14])
    if gstin[14] != expected_check:
        raise ValueError(f"Invalid GSTIN checksum digit (expected '{expected_check}', got '{gstin[14]}').")

    pan = gstin[2:12]
    state_name = GST_STATE_CODES[state_code]
    return gstin, state_code, state_name, pan


def resolve_state_code(state_code: Optional[str] = None, state_name: Optional[str] = None) -> Tuple[Optional[str], Optional[str]]:
    """Resolves a 2-digit state code and canonical state name from either input."""
    sc = (state_code or "").strip()
    if sc and sc.isdigit():
        sc2 = sc.zfill(2)
        if sc2 in GST_STATE_CODES:
            return sc2, GST_STATE_CODES[sc2]

    sn = (state_name or "").strip()
    if sn:
        # Handle formats like "Maharashtra (27)" or "27-Maharashtra"
        m = re.search(r"\b(\d{2})\b", sn)
        if m and m.group(1) in GST_STATE_CODES:
            c = m.group(1)
            return c, GST_STATE_CODES[c]
        norm = re.sub(r"[^a-z0-9]", "", sn.lower())
        if norm in _STATE_NAME_TO_CODE:
            c = _STATE_NAME_TO_CODE[norm]
            return c, GST_STATE_CODES[c]
    return (sc or None), (sn or None)


def backfill_parties_from_vouchers(db: Session) -> Dict[str, int]:
    """
    Idempotently backfills Party records from distinct existing vouchers.party values
    and links vouchers.party_id + snapshot fields where party_id IS NULL.
    """
    from database import Party, Vouchers

    unlinked = (
        db.query(Vouchers)
        .filter(Vouchers.party_id.is_(None), Vouchers.party.isnot(None))
        .all()
    )
    if not unlinked:
        return {"parties_created": 0, "vouchers_linked": 0}

    existing_parties = db.query(Party).all()
    party_map: Dict[Tuple[str, str], Party] = {}
    for p in existing_parties:
        key = (p.unique_id or "", (p.name or "").strip().lower())
        party_map[key] = p

    created_count = 0
    linked_count = 0

    for v in unlinked:
        raw_name = (v.party or "").strip()
        if not raw_name or raw_name.lower() in {"na", "n/a", "none", "general entry", "general", "-"}:
            continue

        uid = v.unique_id or ""
        key = (uid, raw_name.lower())
        p = party_map.get(key)

        meta = v.meta if isinstance(v.meta, dict) else {}
        v_gstin = (v.party_gstin or meta.get("party_gstin") or "").strip().upper() or None
        v_pos = (v.place_of_supply or meta.get("place_of_supply") or "").strip() or None

        if p is None:
            vt_l = (v.voucher_type or "").strip().lower()
            p_type = "supplier" if "purchase" in vt_l or "debit" in vt_l else "customer"
            sc, sn = resolve_state_code(state_name=v_pos)
            pan = None
            reg_type = "unregistered"
            valid_gstin = None
            if v_gstin:
                try:
                    valid_gstin, sc, sn, pan = validate_gstin(v_gstin)
                    reg_type = "regular"
                except ValueError:
                    valid_gstin = None

            p = Party(
                unique_id=v.unique_id,
                name=raw_name,
                party_type=p_type,
                gstin=valid_gstin,
                pan=pan,
                state_code=sc,
                state_name=sn,
                registration_type=reg_type,
                is_active=True,
            )
            db.add(p)
            db.flush()
            party_map[key] = p
            created_count += 1

        v.party_id = p.id
        if not v.party_name:
            v.party_name = raw_name
        if not v.party_gstin and (v_gstin or p.gstin):
            v.party_gstin = v_gstin or p.gstin
        if not v.place_of_supply and (v_pos or p.state_name or p.state_code):
            v.place_of_supply = v_pos or (f"{p.state_code}-{p.state_name}" if p.state_code and p.state_name else (p.state_name or p.state_code))
        linked_count += 1

    if created_count > 0 or linked_count > 0:
        db.commit()
    return {"parties_created": created_count, "vouchers_linked": linked_count}
