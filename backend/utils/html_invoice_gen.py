"""
html_invoice_gen.py
────────────────────
Jinja2 + WeasyPrint based invoice generation with S3 template storage.
Handles default template seeding, custom template conversion (PDF/JPG/PNG -> HTML),
S3 storage/retrieval, and HTML-to-PDF compilation.
"""

from __future__ import annotations

import io
import os
import uuid
import logging
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional
import base64

from dotenv import load_dotenv

# Ensure .env is loaded
_env_path = Path(__file__).resolve().parent.parent / ".env"
if _env_path.exists():
    load_dotenv(dotenv_path=_env_path)
else:
    load_dotenv()

# Setup Windows DLL directories for WeasyPrint & Cairo/Pango
for _dll_dir in [r"C:\Program Files\Tesseract-OCR", r"C:\Program Files\GTK3-Runtime Win64\bin"]:
    if os.path.exists(_dll_dir) and hasattr(os, "add_dll_directory"):
        try:
            os.add_dll_directory(_dll_dir)
        except Exception:
            pass

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError
from jinja2 import Environment, BaseLoader
from PIL import Image, ImageOps
import fitz  # PyMuPDF

logger = logging.getLogger(__name__)

DEFAULT_TEMPLATE_S3_KEY = "templates/default/invoice_template.html"
DEFAULT_THUMBNAIL_S3_KEY = "templates/thumbnails/default.jpg"


# ── Helpers ───────────────────────────────────────────────────────────────────
def _get_s3_client():
    return boto3.client(
        "s3",
        region_name=os.getenv("S3_REGION", "eu-north-1"),
        aws_access_key_id=os.getenv("AWS_ACCESS_KEY_ID"),
        aws_secret_access_key=os.getenv("AWS_SECRET_ACCESS_KEY"),
        config=Config(signature_version="s3v4", s3={"addressing_style": "virtual"}),
    )


def _get_bucket() -> str:
    return os.getenv("S3_BUCKET_NAME", "gst-project-s3-trial")


def _money(amount: Any) -> str:
    try:
        val = float(amount or 0)
        return f"${val:,.2f}"
    except Exception:
        return f"${amount}"


def _inr(amount: Any) -> str:
    try:
        val = float(amount or 0)
        return f"\u20b9{val:,.2f}"
    except Exception:
        return f"\u20b9{amount}"


def _fmt_date(raw: Any) -> str:
    if not raw:
        return ""
    if isinstance(raw, datetime):
        return raw.strftime("%d-%b-%Y")
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d %B %Y"):
        try:
            return datetime.strptime(str(raw), fmt).strftime("%d-%b-%Y")
        except ValueError:
            continue
    return str(raw)


def _get_local_default_template_path() -> Path:
    return Path(__file__).resolve().parent / "templates" / "invoice_default.html"


def _generate_thumbnail_from_image(img: Image.Image, width: int = 320, height: int = 240) -> bytes:
    """Creates a fitted thumbnail on a white letterboxed canvas."""
    img = img.convert("RGB")
    thumb = ImageOps.contain(img, (width, height), Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", (width, height), (255, 255, 255))
    offset = ((width - thumb.width) // 2, (height - thumb.height) // 2)
    canvas.paste(thumb, offset)
    buf = io.BytesIO()
    canvas.save(buf, format="JPEG", quality=75)
    return buf.getvalue()


# ── S3 Template Operations ───────────────────────────────────────────────────
def upload_default_template_to_s3(force: bool = False) -> bool:
    """
    Seeds the default Jinja2 template to S3 if not already present.
    Also creates and uploads a preview thumbnail.
    """
    try:
        s3 = _get_s3_client()
        bucket = _get_bucket()
        local_path = _get_local_default_template_path()

        if not local_path.exists():
            logger.error(f"[template] Default template file not found at {local_path}")
            return False

        with open(local_path, "r", encoding="utf-8") as f:
            template_html = f.read()

        # Check if already exists in S3 unless force=True
        if not force:
            try:
                s3.head_object(Bucket=bucket, Key=DEFAULT_TEMPLATE_S3_KEY)
                logger.info("[template] Default template already in S3")
                return True
            except ClientError:
                pass

        # Upload default HTML template
        s3.put_object(
            Bucket=bucket,
            Key=DEFAULT_TEMPLATE_S3_KEY,
            Body=template_html.encode("utf-8"),
            ContentType="text/html",
        )
        logger.info(f"[template] Uploaded default template to s3://{bucket}/{DEFAULT_TEMPLATE_S3_KEY}")

        # Render sample invoice to PDF and generate default thumbnail
        try:
            sample_data = {
                "invoice_no": "1001",
                "company_name": "VYOM ENTERPRISES",
                "issued_to": {
                    "name": "Acme Global Solutions",
                    "address": ["42 Business Park Avenue", "Tech City, TC 56001"],
                    "phone": "+91 98765 43210",
                    "email": "billing@acme.example.com",
                },
                "issued_date": datetime.now(),
                "due_date": datetime.now(),
                "items": [
                    {"desc": "Enterprise Cloud Subscription\nAnnual billing tier", "qty": 1, "price": 1200},
                    {"desc": "Implementation & Setup Support", "qty": 5, "price": 150},
                ],
                "tax_rate": 0.18,
                "payment_details": {
                    "bank": "HDFC Bank",
                    "account_no": "5020 0012 3456 78",
                    "account_name": "Vyom Enterprises Ltd",
                },
            }
            sample_html = render_invoice_html(sample_data, template_html)
            sample_pdf = html_to_pdf(sample_html)
            doc = fitz.open(stream=sample_pdf, filetype="pdf")
            if len(doc) > 0:
                pix = doc[0].get_pixmap(dpi=100)
                img = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
                thumb_bytes = _generate_thumbnail_from_image(img, 320, 240)
                s3.put_object(
                    Bucket=bucket,
                    Key=DEFAULT_THUMBNAIL_S3_KEY,
                    Body=thumb_bytes,
                    ContentType="image/jpeg",
                )
                logger.info(f"[template] Uploaded default template thumbnail to s3://{bucket}/{DEFAULT_THUMBNAIL_S3_KEY}")
        except Exception as e:
            logger.warning(f"[template] Could not generate default template thumbnail: {e}")

        return True
    except Exception as e:
        logger.error(f"[template] Failed to seed default template to S3: {e}")
        return False


def get_template_html(template_key: Optional[str] = None) -> str:
    """
    Downloads HTML template from S3.
    Falls back to local invoice_default.html on failure.
    """
    target_key = template_key or DEFAULT_TEMPLATE_S3_KEY
    try:
        s3 = _get_s3_client()
        bucket = _get_bucket()
        obj = s3.get_object(Bucket=bucket, Key=target_key)
        return obj["Body"].read().decode("utf-8")
    except Exception as e:
        logger.warning(f"[template] Could not fetch template '{target_key}' from S3: {e}. Falling back to local file.")
        local_path = _get_local_default_template_path()
        if local_path.exists():
            with open(local_path, "r", encoding="utf-8") as f:
                return f.read()
        raise RuntimeError("No template found in S3 or local disk")


def list_user_templates(unique_id: str) -> List[Dict[str, Any]]:
    """
    Lists custom templates for the user from S3.
    Returns list of dicts with template_id, template_key, name, preview_url.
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
            if not key.endswith(".html"):
                continue

            # Extract template_id from key
            filename = key.split("/")[-1]
            template_id = filename.replace(".html", "")

            # Check for thumbnail
            thumb_key = f"templates/thumbnails/{unique_id}/{template_id}.jpg"
            preview_url = None
            try:
                s3.head_object(Bucket=bucket, Key=thumb_key)
                preview_url = s3.generate_presigned_url(
                    "get_object",
                    Params={"Bucket": bucket, "Key": thumb_key},
                    ExpiresIn=3600,
                )
            except Exception:
                pass

            # Friendly template name from template_id or S3 metadata
            clean_name = template_id.replace("_", " ").replace("-", " ").title()

            templates.append({
                "template_id": template_id,
                "template_key": key,
                "name": f"Custom: {clean_name}",
                "preview_url": preview_url,
                "is_default": False,
                "last_modified": obj["LastModified"].isoformat() if "LastModified" in obj else None,
            })
    except Exception as e:
        logger.error(f"[template] Error listing templates for user {unique_id}: {e}")

    return templates


def upload_custom_template(
    unique_id: str,
    file_bytes: bytes,
    mime_type: str,
    template_name: str,
) -> Dict[str, Any]:
    """
    Conversion Engine:
    Converts uploaded PDF, JPG, or PNG into an HTML template,
    generates a low-res thumbnail, saves both to Amazon S3,
    and returns template details.
    """
    s3 = _get_s3_client()
    bucket = _get_bucket()
    template_id = f"tpl_{uuid.uuid4().hex[:8]}"

    # Process image / PDF to extract first page as high-res PIL Image
    pil_image: Optional[Image.Image] = None

    if "pdf" in mime_type.lower():
        doc = fitz.open(stream=file_bytes, filetype="pdf")
        if len(doc) == 0:
            raise ValueError("Uploaded PDF is empty")
        page = doc[0]
        pix = page.get_pixmap(dpi=150)
        pil_image = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
    else:
        # Standard image (jpg/png)
        pil_image = Image.open(io.BytesIO(file_bytes)).convert("RGB")

    # 1. Generate low-res thumbnail (320x240)
    thumb_bytes = _generate_thumbnail_from_image(pil_image, 320, 240)
    thumb_key = f"templates/thumbnails/{unique_id}/{template_id}.jpg"
    s3.put_object(
        Bucket=bucket,
        Key=thumb_key,
        Body=thumb_bytes,
        ContentType="image/jpeg",
    )

    # 2. Convert to printable HTML template
    # Save the background image as optimized JPEG base64 string
    bg_buf = io.BytesIO()
    # Fit into standard A4 ratio (1240 x 1754 approx)
    bg_img = ImageOps.contain(pil_image, (1240, 1754), Image.Resampling.LANCZOS)
    bg_img.save(bg_buf, format="JPEG", quality=85)
    bg_base64 = base64.b64encode(bg_buf.getvalue()).decode("utf-8")

    # Generate full Jinja2-compatible HTML template that wraps the design
    html_template = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<style>
  @page {{
    size: A4 portrait;
    margin: 0;
  }}
  * {{
    box-sizing: border-box;
    margin: 0;
    padding: 0;
  }}
  body {{
    font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif;
    position: relative;
    width: 100vw;
    height: 100vh;
    background: #ffffff;
    color: #0f172a;
    overflow: hidden;
  }}
  .template-bg {{
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    z-index: 1;
  }}
  .overlay-content {{
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    z-index: 2;
    padding: 28mm 18mm 25mm 18mm;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }}
  .top-meta {{
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
  }}
  .invoice-tag {{
    font-size: 16px;
    font-weight: 800;
    color: #2563eb;
    letter-spacing: 1px;
  }}
  .client-block {{
    font-size: 12px;
    line-height: 1.4;
    margin-top: 15px;
  }}
  .items-container {{
    margin: 20px 0;
    flex: 1;
  }}
  .custom-items-table {{
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }}
  .custom-items-table th {{
    border-bottom: 2px solid #0f172a;
    padding: 8px 6px;
    text-align: left;
    font-weight: 700;
    text-transform: uppercase;
  }}
  .custom-items-table td {{
    padding: 8px 6px;
    border-bottom: 1px solid #e2e8f0;
  }}
  .totals-row {{
    display: flex;
    justify-content: flex-end;
    margin-top: 10px;
    font-size: 14px;
    font-weight: 700;
  }}
</style>
</head>
<body>
  <!-- Background Design Template -->
  <img class="template-bg" src="data:image/jpeg;base64,{bg_base64}" alt="Template Background" />

  <!-- Data Overlay -->
  <div class="overlay-content">
    <div class="top-meta">
      <div class="invoice-tag">INVOICE #{{{{ invoice_no or '' }}}}</div>
      <div style="text-align:right;font-size:12px;">
        <div><strong>Date:</strong> {{{{ formatted_issued_date or issued_date or '' }}}}</div>
        <div><strong>Due:</strong> {{{{ formatted_due_date or due_date or '' }}}}</div>
      </div>
    </div>

    <div class="client-block">
      <strong>Issued To:</strong> {{{{ issued_to.name if issued_to else '' }}}}<br>
      {{{{ issued_to.phone if issued_to and issued_to.phone else '' }}}}
    </div>

    <div class="items-container">
      <table class="custom-items-table">
        <thead>
          <tr>
            <th>Description</th>
            <th style="text-align:center;width:50px;">Qty</th>
            <th style="text-align:right;width:90px;">Price</th>
            <th style="text-align:right;width:100px;">Total</th>
          </tr>
        </thead>
        <tbody>
          {{% for item in items %}}
          <tr>
            <td>{{{{ item.first_line or item.desc }}}}</td>
            <td style="text-align:center;">{{{{ item.qty }}}}</td>
            <td style="text-align:right;">{{{{ item.formatted_price }}}}</td>
            <td style="text-align:right;">{{{{ item.formatted_total }}}}</td>
          </tr>
          {{% endfor %}}
        </tbody>
      </table>

      <div class="totals-row">
        Total: &nbsp; {{{{ formatted_total }}}}
      </div>
    </div>
  </div>
</body>
</html>"""

    # 3. Upload HTML to S3
    html_key = f"templates/custom/{unique_id}/{template_id}.html"
    s3.put_object(
        Bucket=bucket,
        Key=html_key,
        Body=html_template.encode("utf-8"),
        ContentType="text/html",
    )

    # 4. Generate presigned URL for the thumbnail
    preview_url = s3.generate_presigned_url(
        "get_object",
        Params={"Bucket": bucket, "Key": thumb_key},
        ExpiresIn=3600,
    )

    logger.info(f"[template] Successfully created custom template {template_id} for user {unique_id}")

    return {
        "success": True,
        "template_id": template_id,
        "template_key": html_key,
        "name": template_name or f"Custom Template {template_id}",
        "preview_url": preview_url,
    }


def delete_custom_template(unique_id: str, template_id: str) -> bool:
    """Deletes custom template HTML and thumbnail from S3."""
    try:
        s3 = _get_s3_client()
        bucket = _get_bucket()
        html_key = f"templates/custom/{unique_id}/{template_id}.html"
        thumb_key = f"templates/thumbnails/{unique_id}/{template_id}.jpg"

        s3.delete_object(Bucket=bucket, Key=html_key)
        try:
            s3.delete_object(Bucket=bucket, Key=thumb_key)
        except Exception:
            pass
        return True
    except Exception as e:
        logger.error(f"[template] Failed to delete template {template_id}: {e}")
        return False


# ── Invoice Data & Rendering Pipeline ─────────────────────────────────────────
def render_invoice_html(data: Dict[str, Any], template_html: str) -> str:
    """
    Renders Jinja2 template using invoice data dictionary.
    Formats numbers, dates, and line items.
    """
    ctx = dict(data)

    # Format dates
    ctx["formatted_issued_date"] = _fmt_date(ctx.get("issued_date"))
    ctx["formatted_due_date"] = _fmt_date(ctx.get("due_date"))

    # Process items and calculate totals
    raw_items = ctx.get("items") or []
    processed_items = []
    subtotal = 0.0

    for item in raw_items:
        desc = item.get("desc", "")
        qty = float(item.get("qty", 1))
        price = float(item.get("price", 0))
        total = qty * price
        subtotal += total

        lines = desc.split("\n") if desc else [""]
        processed_items.append({
            "desc": desc,
            "first_line": lines[0],
            "extra_lines": lines[1:] if len(lines) > 1 else [],
            "qty": int(qty) if qty.is_integer() else qty,
            "price": price,
            "total": total,
            "formatted_price": _money(price),
            "formatted_total": _money(total),
        })

    ctx["items"] = processed_items

    tax_rate = float(ctx.get("tax_rate", 0.18))
    tax_amount = subtotal * tax_rate
    grand_total = subtotal + tax_amount

    ctx["subtotal"] = subtotal
    ctx["formatted_subtotal"] = _money(subtotal)
    ctx["tax_amount"] = tax_amount
    ctx["formatted_tax"] = _money(tax_amount)
    ctx["tax_percentage"] = int(tax_rate * 100)
    ctx["total_amount"] = grand_total
    ctx["formatted_total"] = _money(grand_total)

    env = Environment(loader=BaseLoader(), autoescape=False)
    template = env.from_string(template_html)
    return template.render(**ctx)


def html_to_pdf(html_str: str) -> bytes:
    """Compiles HTML string to PDF bytes using WeasyPrint."""
    import weasyprint
    return weasyprint.HTML(string=html_str).write_pdf()

