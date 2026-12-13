import json
import os
import re
import uuid
from io import StringIO
from typing import Optional

import boto3
import pandas as pd
from dotenv import load_dotenv
from google import genai
from google.genai import types
from pydantic import BaseModel, Field
from schema import VoucherReportList, BankStatementReportList

class LLMSchema(BaseModel):
    invoice_number: str = Field(default="NA", description='Invoice or voucher number as printed on the document (e.g., "INV-2026-001"), or "NA" if not present.')
    invoice_date: str = Field(default="NA", description='Date of invoice or voucher formatted strictly as yyyy-mm-dd, or "NA" if not present.')
    invoice_type: str = Field(default="NA", description='Category or type of invoice (e.g., "Tax Invoice", "Bill of Supply", "Credit Note", "Debit Note", "Receipt"), or "NA" if not present.')
    supplier_gstin: str = Field(default="NA", description='15-character alphanumeric GSTIN of the supplier/seller (e.g., "27AABCU9603R1ZM"), or "NA" if not present.')
    buyer_gstin: str = Field(default="NA", description='15-character alphanumeric GSTIN of the buyer/recipient (e.g., "29ABCDE1234F1Z5"), or "NA" if not present.')
    supplier_name: str = Field(default="NA", description='Legal or trade name of the supplier/seller issuing the invoice, or "NA" if not present.')
    place_of_supply: str = Field(default="NA", description='Place of supply state name or state code (e.g., "Maharashtra (27)"), or "NA" if not present.')
    hsn_sac_code: str = Field(default="NA", description='HSN or SAC code for the goods or services; code can be 4 or 6 digits long (e.g., "8471" or "998314"), or "NA" if not present.')
    item_description: str = Field(default="NA", description='Primary description or name of the billed goods or services, or "NA" if not present.')
    quantity: str = Field(default="NA", description='Quantity of the billed item/service as a string (e.g., "10" or "5.5"), or "NA" if not present.')
    unit_price: str = Field(default="NA", description='Price per unit before tax as a numeric string without currency symbols, or "NA" if not present.')
    taxable_value: str = Field(default="NA", description='Total taxable value before GST taxes as a numeric string without currency symbols, or "NA" if not present.')
    gst_rate: str = Field(default="NA", description='Applicable GST percentage rate (e.g., "18" or "18%"), or "NA" if not present.')
    cgst_amount: str = Field(default="NA", description='Central GST (CGST) tax amount as a numeric string without currency symbols, or "NA" if not present.')
    sgst_amount: str = Field(default="NA", description='State GST (SGST) tax amount as a numeric string without currency symbols, or "NA" if not present.')
    igst_amount: str = Field(default="NA", description='Integrated GST (IGST) tax amount as a numeric string without currency symbols, or "NA" if not present.')
    cess_amount: str = Field(default="NA", description='GST Compensation Cess amount as a numeric string without currency symbols, or "NA" if not present.')
    total_invoice_value: str = Field(default="NA", description='Grand total invoice value including all taxes and charges as a numeric string without currency symbols, or "NA" if not present.')
    reverse_charge: str = Field(default="NA", description='Whether Reverse Charge Mechanism (RCM) applies: "Yes", "No", or "NA" if not specified.')

load_dotenv()

s3 = boto3.client(
    "s3",
    region_name=os.getenv("S3_REGION"),
    aws_access_key_id=os.getenv("AWS_ACCESS_KEY_ID"),
    aws_secret_access_key=os.getenv("AWS_SECRET_ACCESS_KEY")
)
bucket = os.getenv("S3_BUCKET_NAME")

# Same rolling memory as the previous agent-based flow
invoice_rows = []
invoice_json_records = []
global_rows = invoice_rows
global_json_records = invoice_json_records


def clear_extractions():
    invoice_rows.clear()
    invoice_json_records.clear()
    global_rows.clear()
    global_json_records.clear()


def _normalize_invoice_record(data: dict) -> dict:
    normalized = {}
    for field in [
        "invoice_number",
        "invoice_date",
        "invoice_type",
        "supplier_gstin",
        "buyer_gstin",
        "supplier_name",
        "place_of_supply",
        "hsn_sac_code",
        "item_description",
        "quantity",
        "unit_price",
        "taxable_value",
        "gst_rate",
        "cgst_amount",
        "sgst_amount",
        "igst_amount",
        "cess_amount",
        "total_invoice_value",
        "reverse_charge",
    ]:
        normalized[field] = data.get(field) or "NA"
    return normalized


def append_extracted_data(data: dict):
    normalized_data = _normalize_invoice_record(data)
    invoice_json_records.append(normalized_data)

    invoice_row = {
        "invoice_number": normalized_data.get("invoice_number"),
        "invoice_date": normalized_data.get("invoice_date"),
        "supplier_name": normalized_data.get("supplier_name"),
        "buyer_name": normalized_data.get("buyer_name") if normalized_data.get("buyer_name") else "NA",
        "grand_total": normalized_data.get("total_invoice_value") or normalized_data.get("grand_total") or "NA",
        "invoice_type": normalized_data.get("invoice_type"),
        "supplier_gstin": normalized_data.get("supplier_gstin"),
        "place_of_supply": normalized_data.get("place_of_supply"),
        "hsn_sac_code": normalized_data.get("hsn_sac_code"),
        "item_description": normalized_data.get("item_description"),
        "quantity": normalized_data.get("quantity"),
        "unit_price": normalized_data.get("unit_price"),
        "taxable_value": normalized_data.get("taxable_value"),
        "gst_rate": normalized_data.get("gst_rate"),
        "cgst_amount": normalized_data.get("cgst_amount"),
        "sgst_amount": normalized_data.get("sgst_amount"),
        "igst_amount": normalized_data.get("igst_amount"),
        "cess_amount": normalized_data.get("cess_amount"),
        "total_invoice_value": normalized_data.get("total_invoice_value"),
        "reverse_charge": normalized_data.get("reverse_charge"),
    }

    invoice_rows.append(invoice_row)

    buffer = StringIO()
    pd.DataFrame(invoice_rows).to_csv(buffer, index=False)

    filename = f"{uuid.uuid4()}.csv"
    s3_key = f"processed-csv/{filename}"

    s3.put_object(
        Bucket=bucket,
        Key=s3_key,
        Body=buffer.getvalue(),
        ContentType="text/csv"
    )

    presigned_url = s3.generate_presigned_url(
        "get_object",
        Params={"Bucket": bucket, "Key": s3_key},
        ExpiresIn=3600
    )
    return presigned_url, s3_key


_LEGAL_ENTITY_SUFFIXES = (
    "private limited",
    "pvt limited",
    "private ltd",
    "pvt ltd",
    "corporation",
    "limited",
    "ltd",
    "pvt",
    "llp",
    "llc",
    "inc",
    "corp",
    "co",
)


def _normalize_company_name(name: Optional[str]) -> str:
    """Normalize a company or party name for case- and punctuation-insensitive comparison."""
    if not name or not isinstance(name, str):
        return ""
    cleaned = re.sub(r"[^a-z0-9\s]", " ", name.lower())
    collapsed = " ".join(cleaned.split())
    if collapsed in {"", "na", "n a", "none", "null"}:
        return ""
    return collapsed


def _strip_legal_suffixes(norm_name: str) -> str:
    """Strip common trailing corporate suffixes when enough core name remains."""
    core = norm_name
    changed = True
    while changed and core:
        changed = False
        for suffix in _LEGAL_ENTITY_SUFFIXES:
            token = f" {suffix}"
            if core.endswith(token):
                candidate = core[: -len(token)].strip()
                if len(candidate) >= 3:
                    core = candidate
                    changed = True
                    break
    return core


def _names_match(extracted_name: Optional[str], company_names: list[str]) -> bool:
    """Return True if an extracted buyer/seller name matches any of the company account names."""
    norm_ext = _normalize_company_name(extracted_name)
    if not norm_ext:
        return False
    core_ext = _strip_legal_suffixes(norm_ext)

    for comp in company_names:
        norm_comp = _normalize_company_name(comp)
        if not norm_comp:
            continue
        if norm_ext == norm_comp:
            return True
        core_comp = _strip_legal_suffixes(norm_comp)
        if len(core_ext) >= 3 and len(core_comp) >= 3 and core_ext == core_comp:
            return True
    return False


def classify_voucher_type_by_company(parsed: dict, company_names: list[str]) -> dict:
    """Classify extracted vouchers as Purchase or Sales by comparing buyer/seller names against the company account."""
    if not company_names or not isinstance(parsed, dict):
        return parsed
    reports = parsed.get("reports")
    if not isinstance(reports, list):
        return parsed

    for rec in reports:
        if not isinstance(rec, dict):
            continue
        buyer_name = rec.get("buyer_name")
        seller_name = rec.get("seller_name")

        matched_role = None
        for comp_name in company_names:
            if _names_match(buyer_name, [comp_name]):
                matched_role = "Purchase"
                break
            if _names_match(seller_name, [comp_name]):
                matched_role = "Sales"
                break

        if matched_role == "Purchase":
            rec["voucher_type"] = "Purchase"
            if rec.get("meta_type") in (None, "", "Sales", "Purchase"):
                rec["meta_type"] = "Purchase"
            if (
                not rec.get("party")
                or str(rec.get("party")).strip().upper() == "NA"
                or _names_match(rec.get("party"), company_names)
            ) and seller_name and str(seller_name).strip().upper() != "NA":
                rec["party"] = str(seller_name).strip()
        elif matched_role == "Sales":
            rec["voucher_type"] = "Sales"
            if rec.get("meta_type") in (None, "", "Sales", "Purchase"):
                rec["meta_type"] = "Sales"
            if (
                not rec.get("party")
                or str(rec.get("party")).strip().upper() == "NA"
                or _names_match(rec.get("party"), company_names)
            ) and buyer_name and str(buyer_name).strip().upper() != "NA":
                rec["party"] = str(buyer_name).strip()

    return parsed


def ocr_extraction(file_bytes, content_type, schema, company_names: Optional[list[str]] = None):
    client = genai.Client()
    if schema in {'invoice', 'invoiceExtraction', 'invoice-extraction', 'invoice_extraction'}:
        output_schema = LLMSchema.model_json_schema()
        schema_prompt = 'Analyse the uploaded invoice/document and extract the required invoice fields according to the output schema. If a field is not found, return "NA".'
    elif schema == 'voucher':
        output_schema = VoucherReportList.model_json_schema()
        schema_prompt = (
            'Analyse the uploaded invoice/voucher file and extract all voucher and line-item fields '
            'according to the output schema. For every line item in `items`, you MUST extract `item_name`, '
            '`qty`, `rate`, `hsn_code` (4, 6, or 8-digit HSN/SAC code from the HSN/SAC column or item details), '
            '`gst_rate` (total GST percentage for the item — if CGST % and SGST % are shown separately, sum them; '
            'otherwise use IGST % or GST/Tax %), and `unit` (UOM / Unit / Per such as PCS, NOS, KG, BOX, LTR, '
            'checking both dedicated Unit/UOM/Per columns and unit labels next to quantity). '
            'Only write "NA" or 0 if a field is genuinely not present in the document.'
        )
    elif schema == 'bankStatement':
        output_schema = BankStatementReportList.model_json_schema()
        schema_prompt = 'Analyse the file and extract the text required according to the output schema and for any field where you are confused or can\'t find the correct data write NA or 0'
    else:
        raise ValueError(f"Unsupported OCR extraction schema: {schema}")

    response = client.models.generate_content(
        model='gemini-3.5-flash-lite',
        contents=[
            types.Part(
                inline_data=types.Blob(
                    mime_type=content_type,
                    data=file_bytes
                )
            ),
            schema_prompt
        ],
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_json_schema=output_schema,
            temperature=0.1
        )
    )

    parsed = None
    if hasattr(response, 'parsed') and response.parsed is not None:
        parsed = response.parsed
    elif hasattr(response, 'text') and response.text:
        try:
            parsed = json.loads(response.text)
        except Exception:
            parsed = None

    if schema in {'invoice', 'invoiceExtraction', 'invoice-extraction', 'invoice_extraction'}:
        if isinstance(parsed, BaseModel):
            parsed = parsed.model_dump()
        if isinstance(parsed, dict):
            normalized = _normalize_invoice_record(parsed)
            return {
                'normal': normalized,
                'raw_response': response,
                'csv_file': None,
            }
        if isinstance(parsed, list):
            normalized_list = []
            for item in parsed:
                if isinstance(item, BaseModel):
                    item = item.model_dump()
                normalized_list.append(_normalize_invoice_record(item))
            return {
                'normal': normalized_list,
                'raw_response': response,
                'csv_file': None,
            }

    # For other schemas like voucher / bankStatement, return the parsed schema object directly
    # so that the root JSON object has the 'reports' key directly as expected by the frontend.
    if parsed is None:
        return {"reports": []}
    if isinstance(parsed, BaseModel):
        parsed = parsed.model_dump()
    if schema == 'voucher' and company_names:
        parsed = classify_voucher_type_by_company(parsed, company_names)
    return parsed