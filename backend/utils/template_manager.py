"""
template_manager.py
───────────────────
Manages invoice billing templates with Amazon S3 persistence and ReportLab Platypus integration.
Supports:
- Default template (large bold company name in header space, thank you message in footer space)
- Custom templates with user-uploaded Header (13.97 x 4.53 cm) and Footer (21 x 2.58 cm) designs
- S3 asset storage and presigned thumbnail preview generation
"""

from __future__ import annotations

import io
import os
import json
import uuid
import logging
import tempfile
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError
from PIL import Image as PILImage, ImageOps
import fitz  # PyMuPDF
from dotenv import load_dotenv

# Ensure .env is loaded
_env_path = Path(__file__).resolve().parent.parent / ".env"
if _env_path.exists():
    load_dotenv(dotenv_path=_env_path)
else:
    load_dotenv()

logger = logging.getLogger(__name__)

DEFAULT_TEMPLATE_ID = "default"
DEFAULT_TEMPLATE_S3_KEY = "templates/default/template_config.json"
DEFAULT_THUMBNAIL_S3_KEY = "templates/thumbnails/default.jpg"

# Local cache directory for downloaded header/footer images and thumbnails
_CACHE_DIR = Path(__file__).resolve().parent.parent / "Invoices" / "template_cache"
_CACHE_DIR.mkdir(parents=True, exist_ok=True)


# P1: S3 client singleton — created once and reused across all requests
_s3_client = None
_s3_client_lock = None

def _get_s3_client():
    global _s3_client, _s3_client_lock
    if _s3_client_lock is None:
        import threading
        _s3_client_lock = threading.Lock()
    if _s3_client is None:
        with _s3_client_lock:
            if _s3_client is None:
                _s3_client = boto3.client(
                    "s3",
                    region_name=os.getenv("S3_REGION", "eu-north-1"),
                    aws_access_key_id=os.getenv("AWS_ACCESS_KEY_ID"),
                    aws_secret_access_key=os.getenv("AWS_SECRET_ACCESS_KEY"),
                    config=Config(signature_version="s3v4", s3={"addressing_style": "virtual"}),
                )
    return _s3_client


def _get_bucket() -> str:
    return os.getenv("S3_BUCKET_NAME", "gst-project-s3-trial")


def _generate_thumbnail_from_image(img: PILImage.Image, width: int = 400, height: int = 565) -> bytes:
    """Creates a high quality fitted thumbnail of the invoice page."""
    img = img.convert("RGB")
    thumb = ImageOps.contain(img, (width, height), PILImage.Resampling.LANCZOS)
    canvas = PILImage.new("RGB", (width, height), (255, 255, 255))
    offset = ((width - thumb.width) // 2, (height - thumb.height) // 2)
    canvas.paste(thumb, offset)
    buf = io.BytesIO()
    canvas.save(buf, format="JPEG", quality=85)
    return buf.getvalue()


def _render_sample_preview_bytes(header_path: Optional[str] = None, footer_path: Optional[str] = None) -> bytes:
    """
    Renders a sample invoice with ReportLab Platypus and converts page 1 to JPEG bytes.
    """
    from utils.reportlab_invoice_gen import generate_reportlab_invoice

    with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as tmp_pdf:
        tmp_pdf_path = tmp_pdf.name

    try:
        sample_data = {
            "invoice_no": "INV-2025-001",
            "company_name": "LICERIA & CO.",
            "issued_to": {
                "name": "Acme Global Solutions Ltd",
                "address": ["42 Business Park Avenue", "Tech City, TC 56001"],
                "phone": "+91 98765 43210",
                "email": "billing@acme.example.com"
            },
            "issued_date": datetime.now(),
            "due_date": datetime.now(),
            "items": [
                {"desc": "Industrial Precision Screwdriver Set\nChrome vanadium alloy steel", "qty": 10, "price": 450, "hsn": "820540", "gst": 18},
                {"desc": "High Tensile Fastener Screws M8\nGalvanized grade 8.8 pack", "qty": 5, "price": 820, "hsn": "731815", "gst": 18},
                {"desc": "Digital Multi-meter Diagnostic Tool\nAuto-ranging 600V CAT III", "qty": 2, "price": 1750, "hsn": "903031", "gst": 18},
            ],
            "tax_rate": 0.18,
            "payment_details": {
                "bank": "HDFC Bank Ltd",
                "account_no": "5020 0012 3456 78",
                "account_name": "Liceria Enterprises Ltd",
                "ifsc": "HDFC0001234"
            }
        }
        generate_reportlab_invoice(
            output_path=tmp_pdf_path,
            data=sample_data,
            header_image_path=header_path,
            footer_image_path=footer_path
        )

        doc = fitz.open(tmp_pdf_path)
        if len(doc) == 0:
            raise RuntimeError("ReportLab rendered an empty PDF")
        page = doc[0]
        pix = page.get_pixmap(dpi=120)
        img = PILImage.frombytes("RGB", [pix.width, pix.height], pix.samples)
        return _generate_thumbnail_from_image(img, 400, 565)
    finally:
        try:
            if os.path.exists(tmp_pdf_path):
                os.remove(tmp_pdf_path)
        except Exception:
            pass


def seed_default_template_to_s3(force: bool = False) -> bool:
    """
    Renders the default template thumbnail using ReportLab Platypus and seeds it to S3.
    """
    try:
        s3 = _get_s3_client()
        bucket = _get_bucket()

        if not force:
            try:
                s3.head_object(Bucket=bucket, Key=DEFAULT_THUMBNAIL_S3_KEY)
                logger.info(f"[template] Default template thumbnail already present in s3://{bucket}/{DEFAULT_THUMBNAIL_S3_KEY}")
                return True
            except Exception:
                pass

        thumb_bytes = _render_sample_preview_bytes(None, None)
        s3.put_object(
            Bucket=bucket,
            Key=DEFAULT_THUMBNAIL_S3_KEY,
            Body=thumb_bytes,
            ContentType="image/jpeg"
        )

        default_cfg = {
            "template_id": DEFAULT_TEMPLATE_ID,
            "name": "Classic Template",
            "is_default": True,
            "header_key": None,
            "footer_key": None,
            "created_at": datetime.now().isoformat()
        }
        s3.put_object(
            Bucket=bucket,
            Key=DEFAULT_TEMPLATE_S3_KEY,
            Body=json.dumps(default_cfg, indent=2).encode("utf-8"),
            ContentType="application/json"
        )
        logger.info(f"[template] Seeded default template and preview thumbnail to S3 successfully.")
        return True
    except Exception as e:
        logger.warning(f"[template] Could not seed default template to S3: {e}")
        return False


def list_user_templates(unique_id: str) -> List[Dict[str, Any]]:
    """
    Lists custom templates for the user from S3.
    """
    templates: List[Dict[str, Any]] = []
    if not unique_id:
        return templates

    try:
        s3 = _get_s3_client()
        bucket = _get_bucket()
        prefix = f"templates/custom/{unique_id}/"
        response = s3.list_objects_v2(Bucket=bucket, Prefix=prefix)

        for obj in response.get("Contents", []):
            key = obj["Key"]
            if not key.endswith(".json"):
                continue

            template_id = key.split("/")[-1].replace(".json", "")
            try:
                cfg_obj = s3.get_object(Bucket=bucket, Key=key)
                cfg = json.loads(cfg_obj["Body"].read().decode("utf-8"))
            except Exception:
                cfg = {"name": template_id.replace("_", " ").title()}

            # Skip soft-deleted templates
            if cfg.get("deleted"):
                continue

            thumb_key = f"templates/thumbnails/{unique_id}/{template_id}.jpg"
            preview_url = None
            try:
                s3.head_object(Bucket=bucket, Key=thumb_key)
                preview_url = s3.generate_presigned_url(
                    "get_object",
                    Params={"Bucket": bucket, "Key": thumb_key},
                    ExpiresIn=3600
                )
            except Exception:
                pass

            templates.append({
                "template_id": template_id,
                "template_key": key,
                "name": cfg.get("name") or f"Custom: {template_id}",
                "preview_url": preview_url,
                "is_default": False,
                "header_key": cfg.get("header_key"),
                "footer_key": cfg.get("footer_key"),
                "last_modified": obj.get("LastModified", datetime.now()).isoformat() if hasattr(obj.get("LastModified"), "isoformat") else None,
            })
    except Exception as e:
        logger.error(f"[template] Error listing templates for user {unique_id}: {e}")

    return templates


def upload_custom_template(
    unique_id: str,
    template_name: str,
    header_bytes: Optional[bytes] = None,
    header_mime: Optional[str] = None,
    footer_bytes: Optional[bytes] = None,
    footer_mime: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Saves user-uploaded Header and/or Footer images to S3,
    renders a sample preview using ReportLab Platypus, and stores the template definition.
    """
    s3 = _get_s3_client()
    bucket = _get_bucket()
    template_id = f"tpl_{uuid.uuid4().hex[:8]}"

    header_key = None
    footer_key = None
    tmp_header_path = None
    tmp_footer_path = None

    try:
        if header_bytes and len(header_bytes) > 0:
            ext = "png" if (header_mime and "png" in header_mime.lower()) else "jpg"
            header_key = f"templates/assets/{unique_id}/{template_id}_header.{ext}"
            s3.put_object(
                Bucket=bucket,
                Key=header_key,
                Body=header_bytes,
                ContentType=header_mime or "image/png"
            )
            with tempfile.NamedTemporaryFile(suffix=f".{ext}", delete=False) as hf:
                hf.write(header_bytes)
                tmp_header_path = hf.name

        if footer_bytes and len(footer_bytes) > 0:
            ext = "png" if (footer_mime and "png" in footer_mime.lower()) else "jpg"
            footer_key = f"templates/assets/{unique_id}/{template_id}_footer.{ext}"
            s3.put_object(
                Bucket=bucket,
                Key=footer_key,
                Body=footer_bytes,
                ContentType=footer_mime or "image/png"
            )
            with tempfile.NamedTemporaryFile(suffix=f".{ext}", delete=False) as ff:
                ff.write(footer_bytes)
                tmp_footer_path = ff.name

        # Generate sample invoice preview thumbnail
        thumb_bytes = _render_sample_preview_bytes(tmp_header_path, tmp_footer_path)
        thumb_key = f"templates/thumbnails/{unique_id}/{template_id}.jpg"
        s3.put_object(
            Bucket=bucket,
            Key=thumb_key,
            Body=thumb_bytes,
            ContentType="image/jpeg"
        )

        # Save template config JSON
        cfg_key = f"templates/custom/{unique_id}/{template_id}.json"
        cfg_data = {
            "template_id": template_id,
            "name": template_name or f"Custom Template {template_id}",
            "header_key": header_key,
            "footer_key": footer_key,
            "thumbnail_key": thumb_key,
            "created_at": datetime.now().isoformat()
        }
        s3.put_object(
            Bucket=bucket,
            Key=cfg_key,
            Body=json.dumps(cfg_data, indent=2).encode("utf-8"),
            ContentType="application/json"
        )

        preview_url = s3.generate_presigned_url(
            "get_object",
            Params={"Bucket": bucket, "Key": thumb_key},
            ExpiresIn=3600
        )

        return {
            "template_id": template_id,
            "template_key": cfg_key,
            "name": cfg_data["name"],
            "preview_url": preview_url,
            "is_default": False
        }
    finally:
        for p in [tmp_header_path, tmp_footer_path]:
            if p and os.path.exists(p):
                try:
                    os.remove(p)
                except Exception:
                    pass


# P1: In-memory cache for template config JSON (avoids S3 round-trip per invoice)
_template_cfg_cache: dict = {}

def get_template_assets(template_key: Optional[str] = None) -> Tuple[Optional[str], Optional[str]]:
    """
    Downloads or retrieves cached Header and Footer images for a given template_key.
    Returns (header_file_path, footer_file_path).
    """
    if not template_key or template_key == DEFAULT_TEMPLATE_ID or template_key == DEFAULT_TEMPLATE_S3_KEY:
        return None, None

    try:
        s3 = _get_s3_client()
        bucket = _get_bucket()

        global _template_cfg_cache
        if template_key in _template_cfg_cache:
            cfg = _template_cfg_cache[template_key]
        else:
            obj = s3.get_object(Bucket=bucket, Key=template_key)
            cfg = json.loads(obj["Body"].read().decode("utf-8"))
            _template_cfg_cache[template_key] = cfg

        header_key = cfg.get("header_key")
        footer_key = cfg.get("footer_key")

        header_path = None
        footer_path = None

        if header_key:
            fname = header_key.replace("/", "_")
            local_target = _CACHE_DIR / fname
            if not local_target.exists():
                h_obj = s3.get_object(Bucket=bucket, Key=header_key)
                with open(local_target, "wb") as f:
                    f.write(h_obj["Body"].read())
            header_path = str(local_target)

        if footer_key:
            fname = footer_key.replace("/", "_")
            local_target = _CACHE_DIR / fname
            if not local_target.exists():
                f_obj = s3.get_object(Bucket=bucket, Key=footer_key)
                with open(local_target, "wb") as f:
                    f.write(f_obj["Body"].read())
            footer_path = str(local_target)

        return header_path, footer_path
    except Exception as e:
        logger.warning(f"[template] Could not fetch assets for template {template_key}: {e}")
        return None, None


def delete_custom_template(unique_id: str, template_id: str) -> bool:
    """
    Deletes a custom template configuration. Uses soft-delete via S3 PutObject
    to ensure success even if the IAM user does not have DeleteObject permissions.
    """
    try:
        s3 = _get_s3_client()
        bucket = _get_bucket()

        cfg_key = f"templates/custom/{unique_id}/{template_id}.json"
        
        # Soft-delete by marking deleted: True
        deleted_cfg = {
            "template_id": template_id,
            "deleted": True,
            "deleted_at": datetime.now().isoformat()
        }
        s3.put_object(
            Bucket=bucket,
            Key=cfg_key,
            Body=json.dumps(deleted_cfg, indent=2).encode("utf-8"),
            ContentType="application/json"
        )

        # Attempt hard delete of asset objects if IAM permits, ignoring AccessDenied
        thumb_key = f"templates/thumbnails/{unique_id}/{template_id}.jpg"
        for key in [thumb_key]:
            try:
                s3.delete_object(Bucket=bucket, Key=key)
            except Exception:
                pass

        return True
    except Exception as e:
        logger.error(f"[template] Failed to delete template {template_id} for user {unique_id}: {e}")
        return False
