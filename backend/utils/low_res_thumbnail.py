"""
low_res_thumbnail.py
────────────────────
Creates a low-resolution thumbnail from an image or PDF file (bytes or S3 key),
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
from pathlib import Path

from dotenv import load_dotenv

# Ensure .env is loaded regardless of current working directory
_env_path = Path(__file__).resolve().parent.parent / ".env"
if _env_path.exists():
    load_dotenv(dotenv_path=_env_path)
else:
    load_dotenv()

import cloudinary
import cloudinary.uploader
from PIL import Image, ImageOps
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


# ── S3 fetching helper ─────────────────────────────────────────────────────────
def _fetch_s3_bytes(file_key: str) -> tuple[bytes | None, str]:
    """
    Fetch raw file bytes and MIME type from S3.
    Attempts key as-is, then prepends 'vouchers/' or other folder prefixes if needed.
    """
    try:
        import boto3
        from botocore.config import Config
        s3 = boto3.client(
            "s3",
            region_name=os.getenv("S3_REGION"),
            aws_access_key_id=os.getenv("AWS_ACCESS_KEY_ID"),
            aws_secret_access_key=os.getenv("AWS_SECRET_ACCESS_KEY"),
            config=Config(signature_version="s3v4", s3={"addressing_style": "virtual"}),
        )
        bucket = os.getenv("S3_BUCKET_NAME")
        if not bucket:
            logger.warning("[thumbnail] S3_BUCKET_NAME is not set.")
            return None, ""

        bare_name = file_key.split("/")[-1]
        candidates = [file_key]
        if "/" not in file_key:
            candidates += [f"vouchers/{file_key}", f"bank_statements/{file_key}"]
        elif not file_key.startswith("vouchers/"):
            candidates.append(f"vouchers/{bare_name}")

        for k in candidates:
            try:
                obj = s3.get_object(Bucket=bucket, Key=k)
                content_type = obj.get("ContentType", "")
                data = obj["Body"].read()
                if data:
                    return data, content_type
            except Exception:
                continue
    except Exception as exc:
        logger.error("[thumbnail] S3 client error fetching %s: %s", file_key, exc)
    return None, ""


# ── Core image helpers ──────────────────────────────────────────────────────────
def _bytes_to_pil(raw: bytes, mime_type: str = "") -> Image.Image | None:
    """
    Convert raw file bytes to a PIL Image.
    Handles JPEG, PNG, WEBP, and PDF (first page via PyMuPDF/fitz or pdf2image).
    """
    if not raw:
        return None

    # 1. PDF handling: render first page using PyMuPDF (fitz) or pdf2image
    is_pdf = "pdf" in (mime_type or "").lower() or raw[:4] == b"%PDF"
    if is_pdf:
        # PyMuPDF / fitz (primary and fast)
        try:
            import fitz
            doc = fitz.open(stream=raw, filetype="pdf")
            if len(doc) > 0:
                pix = doc[0].get_pixmap(dpi=72)
                img = Image.open(io.BytesIO(pix.tobytes("png")))
                img.load()
                doc.close()
                return img
        except Exception as exc:
            logger.debug("[thumbnail] PyMuPDF conversion failed: %s", exc)

        # Fallback to pdf2image if installed
        try:
            from pdf2image import convert_from_bytes  # type: ignore
            pages = convert_from_bytes(raw, first_page=1, last_page=1, dpi=72)
            if pages:
                return pages[0]
        except Exception as exc:
            logger.debug("[thumbnail] pdf2image not available or failed: %s", exc)

    # 2. Standard image formats (JPG, PNG, WEBP, etc.)
    try:
        img = Image.open(io.BytesIO(raw))
        img.load()
        # Correct orientation based on EXIF (crucial for mobile/camera uploads)
        try:
            img = ImageOps.exif_transpose(img) or img
        except Exception:
            pass
        return img
    except Exception as exc:
        logger.debug("[thumbnail] PIL Image.open failed: %s", exc)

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
    file_bytes: bytes | None = None,
    mime_type: str = "",
    file_key: str | None = None,
    db_session_factory = None,
) -> str | None:
    """
    Background task entry point.

    1. Obtains file bytes either from provided `file_bytes` or asynchronously
       fetches from S3 using `file_key`.
    2. Converts file_bytes → PIL Image (supports JPEG, PNG, and PDF via PyMuPDF).
    3. Creates a fixed-aspect-ratio low-res thumbnail (320×240, JPEG).
    4. Uploads to Cloudinary under folder 'vyomplus'.
    5. Writes the resulting secure_url into Vouchers.thumbnail for voucher_id.
    """
    if not _init_cloudinary():
        return None

    # Step 0 — resolve bytes if not directly provided
    if not file_bytes:
        if file_key:
            file_bytes, s3_mime = _fetch_s3_bytes(file_key)
            if not mime_type and s3_mime:
                mime_type = s3_mime
        else:
            # Try fetching file_key from DB
            try:
                if db_session_factory is None:
                    from database import sessionLocal
                    db_session_factory = sessionLocal
                db = db_session_factory()
                from database import Vouchers
                v = db.query(Vouchers).filter(Vouchers.id == voucher_id).first()
                if v and v.file_key:
                    file_key = v.file_key
                    file_bytes, mime_type = _fetch_s3_bytes(file_key)
                db.close()
            except Exception as exc:
                logger.error("[thumbnail] Failed to lookup file_key from DB for voucher %s: %s", voucher_id, exc)

    if not file_bytes:
        logger.warning("[thumbnail] No file bytes available for voucher %s (file_key=%s) — skipping.", voucher_id, file_key)
        return None

    # Step 1 — decode image
    img = _bytes_to_pil(file_bytes, mime_type)
    if img is None:
        logger.warning("[thumbnail] Could not decode image for voucher %s — skipping.", voucher_id)
        return None

    # Step 2 — create thumbnail
    try:
        thumb_bytes = _make_thumbnail(img)
    except Exception as exc:
        logger.error("[thumbnail] Thumbnail creation failed for voucher %s: %s", voucher_id, exc)
        return None

    # Step 3 — upload to Cloudinary
    public_id = f"voucher_{voucher_id}_{uuid.uuid4().hex[:8]}"
    secure_url = _upload_to_cloudinary(thumb_bytes, public_id)
    if not secure_url:
        return None

    # Step 4 — persist url into DB
    if db_session_factory is None:
        from database import sessionLocal
        db_session_factory = sessionLocal

    db: Session = db_session_factory()
    try:
        from database import Vouchers  # local import to avoid circular deps
        voucher = db.query(Vouchers).filter(Vouchers.id == voucher_id).first()
        if voucher:
            voucher.thumbnail = secure_url
            db.commit()
            logger.info("[thumbnail] Stored thumbnail for voucher %s → %s", voucher_id, secure_url)
            return secure_url
        else:
            logger.warning("[thumbnail] Voucher %s not found when saving thumbnail.", voucher_id)
    except Exception as exc:
        db.rollback()
        logger.error("[thumbnail] DB write failed for voucher %s: %s", voucher_id, exc)
    finally:
        db.close()

    return secure_url


def backfill_all_thumbnails(limit: int = 100) -> dict[str, int]:
    """
    Finds vouchers that have a file_key but no thumbnail,
    and generates/stores thumbnails for them.
    """
    from database import sessionLocal, Vouchers
    db = sessionLocal()
    processed = 0
    succeeded = 0
    failed = 0
    try:
        rows = (
            db.query(Vouchers)
            .filter(Vouchers.file_key != None, Vouchers.file_key != "", Vouchers.thumbnail == None)
            .order_by(Vouchers.id.desc())
            .limit(limit)
            .all()
        )
        for v in rows:
            processed += 1
            url = generate_and_store_thumbnail(
                voucher_id=v.id,
                file_key=v.file_key,
                db_session_factory=sessionLocal,
            )
            if url:
                succeeded += 1
            else:
                failed += 1
    finally:
        db.close()
    return {"processed": processed, "succeeded": succeeded, "failed": failed}
