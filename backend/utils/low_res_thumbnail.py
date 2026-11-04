"""
low_res_thumbnail.py
────────────────────
Creates a low-resolution thumbnail from an image or PDF file (bytes),
uploads it to Cloudinary under the folder 'vyomplus' on cloud 'k56sdihn',
and writes the resulting Cloudinary secure_url back to the vouchers.thumbnail
column.

Designed to run as a FastAPI BackgroundTask — never blocks the request thread.

Environment variables required (read from .env):
    CLOUDINARY_CLOUD_NAME   k56sdihn
    CLOUDINARY_API_KEY      <your api key>
    CLOUDINARY_API_SECRET   <your api secret>
"""

from __future__ import annotations

import io
import os
import uuid
import logging

import cloudinary
import cloudinary.uploader
from PIL import Image
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)

# ── Thumbnail settings ──────────────────────────────────────────────────────────
# Fixed 4:3 canvas; image is fitted inside with letterboxing (white fill)
THUMB_WIDTH  = 320
THUMB_HEIGHT = 240
THUMB_BG     = (255, 255, 255)   # white letterbox fill
JPEG_QUALITY = 40                # 0-95 — lower = smaller file


# ── Cloudinary client ───────────────────────────────────────────────────────────
def _init_cloudinary() -> bool:
    """Configure cloudinary from env vars. Returns True if creds are present."""
    cloud_name  = os.getenv("CLOUDINARY_CLOUD_NAME")
    api_key     = os.getenv("CLOUDINARY_API_KEY")
    api_secret  = os.getenv("CLOUDINARY_API_SECRET")
    if not all([cloud_name, api_key, api_secret]):
        logger.warning("[thumbnail] Cloudinary credentials missing — skipping thumbnail generation.")
        return False
    cloudinary.config(
        cloud_name=cloud_name,
        api_key=api_key,
        api_secret=api_secret,
        secure=True,
    )
    return True


# ── Core image helpers ──────────────────────────────────────────────────────────
def _bytes_to_pil(raw: bytes, mime_type: str = "") -> Image.Image | None:
    """
    Convert raw file bytes to a PIL Image.
    Handles JPEG, PNG, and PDF (first page via pdf2image, falls back gracefully).
    """
    # Try direct PIL open first (works for JPG / PNG / WEBP …)
    try:
        img = Image.open(io.BytesIO(raw))
        img.load()
        return img
    except Exception:
        pass

    # PDF fallback: render first page via pdf2image if available
    if "pdf" in mime_type.lower() or raw[:4] == b"%PDF":
        try:
            from pdf2image import convert_from_bytes  # type: ignore
            pages = convert_from_bytes(raw, first_page=1, last_page=1, dpi=72)
            if pages:
                return pages[0]
        except Exception as exc:
            logger.debug("[thumbnail] pdf2image not available or failed: %s", exc)

    return None


def _make_thumbnail(img: Image.Image) -> bytes:
    """
    Fit `img` into a THUMB_WIDTH × THUMB_HEIGHT canvas (4:3) with white
    letterboxing, maintaining the original aspect ratio.
    Returns JPEG bytes.
    """
    # Convert to RGB (handles RGBA, P, L, …)
    if img.mode != "RGB":
        bg = Image.new("RGB", img.size, THUMB_BG)
        if img.mode == "RGBA":
            bg.paste(img, mask=img.split()[3])
        else:
            bg.paste(img.convert("RGB"))
        img = bg

    # Fit inside the fixed canvas preserving aspect ratio
    img.thumbnail((THUMB_WIDTH, THUMB_HEIGHT), Image.Resampling.LANCZOS)

    # Letterbox onto the fixed canvas
    canvas = Image.new("RGB", (THUMB_WIDTH, THUMB_HEIGHT), THUMB_BG)
    offset_x = (THUMB_WIDTH  - img.width)  // 2
    offset_y = (THUMB_HEIGHT - img.height) // 2
    canvas.paste(img, (offset_x, offset_y))

    buf = io.BytesIO()
    canvas.save(buf, format="JPEG", quality=JPEG_QUALITY, optimize=True)
    buf.seek(0)
    return buf.read()


# ── Cloudinary upload ───────────────────────────────────────────────────────────
def _upload_to_cloudinary(thumb_bytes: bytes, public_id: str) -> str | None:
    """
    Upload JPEG bytes to Cloudinary folder 'vyomplus'.
    Returns the secure_url string, or None on failure.
    """
    try:
        result = cloudinary.uploader.upload(
            thumb_bytes,
            folder="vyomplus",
            public_id=public_id,
            resource_type="image",
            overwrite=True,
            format="jpg",
        )
        return result.get("secure_url")
    except Exception as exc:
        logger.error("[thumbnail] Cloudinary upload failed: %s", exc)
        return None


# ── Main background task ────────────────────────────────────────────────────────
def generate_and_store_thumbnail(
    voucher_id: int,
    file_bytes: bytes,
    mime_type: str,
    db_session_factory,          # callable → Session  (pass sessionLocal)
) -> None:
    """
    Background task entry point.

    1. Converts file_bytes → PIL Image (supports JPEG, PNG, PDF).
    2. Creates a fixed-aspect-ratio low-res thumbnail (320×240, JPEG).
    3. Uploads to Cloudinary under folder 'vyomplus'.
    4. Writes the resulting secure_url into Vouchers.thumbnail for voucher_id.

    Call via FastAPI BackgroundTasks:
        background_tasks.add_task(
            generate_and_store_thumbnail,
            voucher_id=vch.id,
            file_bytes=raw_bytes,
            mime_type=content_type,
            db_session_factory=sessionLocal,
        )
    """
    if not _init_cloudinary():
        return

    # Step 1 — decode image
    img = _bytes_to_pil(file_bytes, mime_type)
    if img is None:
        logger.warning("[thumbnail] Could not decode image for voucher %s — skipping.", voucher_id)
        return

    # Step 2 — create thumbnail
    try:
        thumb_bytes = _make_thumbnail(img)
    except Exception as exc:
        logger.error("[thumbnail] Thumbnail creation failed for voucher %s: %s", voucher_id, exc)
        return

    # Step 3 — upload
    public_id = f"voucher_{voucher_id}_{uuid.uuid4().hex[:8]}"
    secure_url = _upload_to_cloudinary(thumb_bytes, public_id)
    if not secure_url:
        return

    # Step 4 — persist url into DB
    db: Session = db_session_factory()
    try:
        from database import Vouchers  # local import to avoid circular deps
        voucher = db.query(Vouchers).filter(Vouchers.id == voucher_id).first()
        if voucher:
            voucher.thumbnail = secure_url
            db.commit()
            logger.info("[thumbnail] Stored thumbnail for voucher %s → %s", voucher_id, secure_url)
        else:
            logger.warning("[thumbnail] Voucher %s not found when saving thumbnail.", voucher_id)
    except Exception as exc:
        db.rollback()
        logger.error("[thumbnail] DB write failed for voucher %s: %s", voucher_id, exc)
    finally:
        db.close()
