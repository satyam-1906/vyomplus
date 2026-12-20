import io, os
from datetime import datetime
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import cm
from reportlab.platypus import (
    BaseDocTemplate, PageTemplate, Frame, Table, TableStyle, Paragraph, Image as PlatypusImage
)
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_RIGHT
from reportlab.lib import colors
from PIL import Image as PILImage
import fitz

def _money(amount):
    try:
        val = float(amount or 0)
        return f"₹{val:,.2f}"
    except Exception:
        return f"₹{amount}"

def _fmt_date(raw):
    if not raw:
        return ""
    if isinstance(raw, datetime):
        return raw.strftime("%d-%b-%Y")
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d %B %Y", "%Y-%m-%dT%H:%M:%S"):
        try:
            return datetime.strptime(str(raw).split("T")[0], fmt.split("T")[0]).strftime("%d-%b-%Y")
        except ValueError:
            continue
    return str(raw)

def generate_reportlab_invoice(output_path=None, data=None, header_image_path=None, footer_image_path=None):
    w, h = A4
    frame = Frame(0, 0, w, h, id='normal', topPadding=0, bottomPadding=0, leftPadding=0, rightPadding=0)
    # doc instantiation deferred — see bottom of function for in-memory vs disk branching

    styles = getSampleStyleSheet()
    style_normal = ParagraphStyle('Norm', fontName='Helvetica', fontSize=7.5, leading=9.5, textColor=colors.HexColor('#0f172a'))
    style_bold = ParagraphStyle('Bold', fontName='Helvetica-Bold', fontSize=7.5, leading=9.5, textColor=colors.HexColor('#0f172a'))
    style_section_hdr = ParagraphStyle('SecHdr', fontName='Helvetica-Bold', fontSize=7.5, leading=9.5, textColor=colors.HexColor('#475569'))
    style_company = ParagraphStyle('Comp', fontName='Helvetica-Bold', fontSize=18, leading=22, textColor=colors.HexColor('#0f172a'), alignment=TA_CENTER)
    style_right = ParagraphStyle('Right', fontName='Helvetica', fontSize=7.5, leading=9.5, textColor=colors.HexColor('#0f172a'), alignment=TA_RIGHT)
    style_right_bold = ParagraphStyle('RightBold', fontName='Helvetica-Bold', fontSize=7.5, leading=9.5, textColor=colors.HexColor('#0f172a'), alignment=TA_RIGHT)
    style_center = ParagraphStyle('Center', fontName='Helvetica', fontSize=7.5, leading=9.5, textColor=colors.HexColor('#0f172a'), alignment=TA_CENTER)
    style_center_bold = ParagraphStyle('CenterBold', fontName='Helvetica-Bold', fontSize=7.5, leading=9.5, textColor=colors.HexColor('#0f172a'), alignment=TA_CENTER)

    d = data or {}
    company_name = (d.get("company_name") or "").strip() or "VYOM+ Business"
    inv_no = d.get("invoice_no") or d.get("voucher_number") or "INV-001"
    inv_date = _fmt_date(d.get("issued_date") or d.get("date") or datetime.now())
    due_date = _fmt_date(d.get("due_date"))

    # ── 1. Header (13.97 x 4.53 cm) + (7.03 x 4.53 cm) ──────────────────────────
    h_box_w = 13.97 * cm
    h_box_h = 4.53 * cm

    if header_image_path and os.path.exists(header_image_path):
        try:
            with PILImage.open(header_image_path) as pimg:
                iw, ih = pimg.size
            aspect = iw / ih
            max_w = (13.97 - 0.4) * cm
            max_h = (4.53 - 0.4) * cm
            fit_w = min(max_w, max_h * aspect)
            fit_h = fit_w / aspect
            header_left = PlatypusImage(header_image_path, width=fit_w, height=fit_h)
        except Exception:
            header_left = Paragraph(f"<br/><br/><b>{company_name}</b>", style_company)
    else:
        header_left = Paragraph(f"<br/><br/><b>{company_name}</b>", style_company)

    pos_val = (d.get("place_of_supply") or "").strip()
    inv_title = (d.get("invoice_type") or "TAX INVOICE").upper()
    header_right_lines = [
        f"<b><font size=11>{inv_title}</font></b><br/>",
        f"<b>Invoice No:</b> {inv_no}",
        f"<b>Date:</b> {inv_date}",
    ]
    if due_date:
        header_right_lines.append(f"<b>Due Date:</b> {due_date}")
    if pos_val:
        header_right_lines.append(f"<b>Place of Supply:</b> {pos_val}")
    header_right = Paragraph("<br/>".join(header_right_lines), style_normal)

    t_header = Table([[header_left, header_right]], colWidths=[13.97 * cm, 7.03 * cm], rowHeights=[4.53 * cm])
    t_header.setStyle(TableStyle([
        ('BOX', (0, 0), (-1, -1), 1.2, colors.black),
        ('INNERGRID', (0, 0), (-1, -1), 1.2, colors.black),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('ALIGN', (0, 0), (0, 0), 'CENTER'),
        ('TOPPADDING', (0, 0), (-1, -1), 4),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
        ('LEFTPADDING', (0, 0), (-1, -1), 6),
        ('RIGHTPADDING', (0, 0), (-1, -1), 6),
    ]))

    # ── 2. Details Row (7 x 5.5 cm) x 3 = 21 cm ─────────────────────────────────
    my_company = d.get("my_company") or {}
    seller_lines = [
        "<b><font color='#475569'>SELLER (SOLD BY):</font></b>",
        f"<b>{my_company.get('name') or company_name}</b>",
    ]
    if my_company.get("address"):
        seller_lines.append(str(my_company["address"]))
    if my_company.get("city_state"):
        seller_lines.append(str(my_company["city_state"]))
    seller_gstin = (my_company.get("gstin") or d.get("seller_gstin") or "").strip()
    if seller_gstin:
        seller_lines.append(f"<b>GSTIN:</b> {seller_gstin}")
    if my_company.get("pan"):
        seller_lines.append(f"<b>PAN:</b> {my_company['pan']}")
    if my_company.get("email"):
        seller_lines.append(f"<b>Email:</b> {my_company['email']}")
    if my_company.get("phone"):
        seller_lines.append(f"<b>Phone:</b> {my_company['phone']}")
    c1 = Paragraph("<br/>".join(seller_lines), style_normal)

    it = d.get("issued_to") or {}
    buyer_name = (it.get("name") or d.get("party_name") or d.get("customer_name") or d.get("party") or "").strip() or "Customer"
    buyer_lines = [
        "<b><font color='#475569'>BUYER (BILLED TO):</font></b>",
        f"<b>{buyer_name}</b>",
    ]
    addr_lines = it.get("address")
    if isinstance(addr_lines, list) and addr_lines:
        buyer_lines.extend([str(a) for a in addr_lines if str(a).strip()])
    elif isinstance(addr_lines, str) and addr_lines.strip():
        buyer_lines.append(addr_lines.strip())
    no_gstin = bool(d.get("no_gstin_needed"))
    buyer_gstin = "" if no_gstin else (d.get("party_gstin") or it.get("gstin") or "").strip()
    if buyer_gstin:
        buyer_lines.append(f"<b>GSTIN:</b> {buyer_gstin}")
    if it.get("phone"):
        buyer_lines.append(f"<b>Phone:</b> {it['phone']}")
    if it.get("email"):
        buyer_lines.append(f"<b>Email:</b> {it['email']}")
    c2 = Paragraph("<br/>".join(buyer_lines), style_normal)

    transit = d.get("transit_details") or {}
    c3_lines = ["<b><font color='#475569'>DISPATCH &amp; DETAILS:</font></b>"]
    if transit.get("eway_bill") or d.get("eway_bill_no"):
        c3_lines.append(f"<b>e-Way Bill No:</b> {transit.get('eway_bill') or d.get('eway_bill_no')}")
    if transit.get("po_no") or d.get("po_number"):
        c3_lines.append(f"<b>PO No &amp; Date:</b> {transit.get('po_no') or d.get('po_number')}")
    if transit.get("mode"):
        c3_lines.append(f"<b>Transport Mode:</b> {transit['mode']}")
    if transit.get("vehicle_no") or d.get("vehicle_number"):
        c3_lines.append(f"<b>Vehicle No:</b> {transit.get('vehicle_no') or d.get('vehicle_number')}")
    c3_lines.append(f"<b>Date of Supply:</b> {inv_date}")
    c3_lines.append(f"<b>Reverse Charge:</b> {'Yes' if d.get('reverse_charge') else 'No'}")
    if d.get("gstr1_section"):
        c3_lines.append(f"<b>GSTR-1 Section:</b> {d['gstr1_section']}")
    c3 = Paragraph("<br/>".join(c3_lines), style_normal)

    t_details = Table([[c1, c2, c3]], colWidths=[7.0 * cm, 7.0 * cm, 7.0 * cm], rowHeights=[5.5 * cm])
    t_details.setStyle(TableStyle([
        ('BOX', (0, 0), (-1, -1), 1.2, colors.black),
        ('INNERGRID', (0, 0), (-1, -1), 1.2, colors.black),
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('TOPPADDING', (0, 0), (-1, -1), 5),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 5),
        ('LEFTPADDING', (0, 0), (-1, -1), 5),
        ('RIGHTPADDING', (0, 0), (-1, -1), 5),
    ]))

    # ── 3. Column Headers (21 x 1.25 cm) ────────────────────────────────────────
    col_widths = [1.2 * cm, 7.8 * cm, 2.5 * cm, 2.0 * cm, 2.5 * cm, 2.2 * cm, 2.8 * cm]
    hdr_row = [
        Paragraph("<b>S.N.</b>", style_center_bold),
        Paragraph("<b>Description of Goods / Services</b>", style_bold),
        Paragraph("<b>HSN/SAC</b>", style_center_bold),
        Paragraph("<b>Qty</b>", style_center_bold),
        Paragraph("<b>Rate (₹)</b>", style_right_bold),
        Paragraph("<b>GST Rate</b>", style_center_bold),
        Paragraph("<b>Total (₹)</b>", style_right_bold)
    ]
    t_col_hdr = Table([hdr_row], colWidths=col_widths, rowHeights=[1.25 * cm])
    t_col_hdr.setStyle(TableStyle([
        ('BOX', (0, 0), (-1, -1), 1.2, colors.black),
        ('INNERGRID', (0, 0), (-1, -1), 1.2, colors.black),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('BACKGROUND', (0, 0), (-1, -1), colors.HexColor('#f8fafc')),
        ('TOPPADDING', (0, 0), (-1, -1), 2),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 2),
    ]))

    # ── 4. Items List (21 x 12.35 cm) ───────────────────────────────────────────
    items = d.get("items") or d.get("line_items") or [
        {"desc": "Product Photography\nCustom Branding Shot", "qty": 10, "price": 500, "hsn": "998311", "gst": 18},
        {"desc": "Social Media Reel\nBasic Package", "qty": 6, "price": 1000, "hsn": "998313", "gst": 18},
    ]

    items_rows = []
    subtotal = 0.0
    total_tax = 0.0

    for idx, item in enumerate(items, 1):
        desc = item.get("desc") or item.get("item_name") or item.get("item") or f"Item {idx}"
        qty = float(item.get("qty") or item.get("quantity") or 1)
        rate = float(item.get("price") or item.get("rate") or 0)
        hsn = item.get("hsn") or item.get("hsn_code") or "820540"
        gst_r = float(item.get("gst") or item.get("gst_rate") or d.get("tax_rate", 0.18) * (100 if d.get("tax_rate", 0) <= 1 else 1) or 18)
        line_total = qty * rate
        subtotal += line_total
        tax_amt = line_total * (gst_r / 100.0)
        total_tax += tax_amt

        items_rows.append([
            Paragraph(str(idx), style_center),
            Paragraph(desc.replace("\n", "<br/>"), style_normal),
            Paragraph(str(hsn), style_center),
            Paragraph(f"{qty:g}", style_center),
            Paragraph(f"{rate:,.2f}", style_right),
            Paragraph(f"{gst_r:.0f}%", style_center),
            Paragraph(f"{line_total:,.2f}", style_right),
        ])

    target_items_height = 12.35 * cm
    row_h = 1.3 * cm
    used_h = len(items_rows) * row_h
    remaining_h = max(0.5 * cm, target_items_height - used_h)

    t_items = Table(items_rows + [["", "", "", "", "", "", ""]], colWidths=col_widths, rowHeights=[row_h]*len(items_rows) + [remaining_h])
    t_items.setStyle(TableStyle([
        ('BOX', (0, 0), (-1, -1), 1.2, colors.black),
        ('INNERGRID', (0, 0), (-1, -2), 0.5, colors.HexColor('#cbd5e1')),
        ('LINEBEFORE', (1, 0), (-1, -1), 1.2, colors.black),
        ('LINEBEFORE', (2, 0), (-1, -1), 1.2, colors.black),
        ('LINEBEFORE', (3, 0), (-1, -1), 1.2, colors.black),
        ('LINEBEFORE', (4, 0), (-1, -1), 1.2, colors.black),
        ('LINEBEFORE', (5, 0), (-1, -1), 1.2, colors.black),
        ('LINEBEFORE', (6, 0), (-1, -1), 1.2, colors.black),
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('TOPPADDING', (0, 0), (-1, -1), 4),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
        ('LEFTPADDING', (0, 0), (-1, -1), 4),
        ('RIGHTPADDING', (0, 0), (-1, -1), 4),
    ]))

    # ── 5. Calculations & Authorization (14 x 3.5 cm) + (7 x 3.5 cm) ────────────
    pd = d.get("payment_details") or {}
    bank_name = pd.get("bank", "HDFC Bank Ltd")
    ac_no = pd.get("account_no", "5020 0012 3456 78")
    ac_name = pd.get("account_name", company_name)
    ifsc = pd.get("ifsc", "HDFC0001234")

    auth_notes_text = f"""
    <b>BANK & PAYMENT DETAILS:</b><br/>
    Bank: {bank_name} | A/C: {ac_no} | IFSC: {ifsc}<br/>
    A/C Name: {ac_name}<br/>
    <b>Notes / Terms:</b> Goods once sold will not be accepted back.<br/>
    <font size=6.5 color='#64748b'>Certified that particulars given are true and correct.</font>
    """
    auth_p = Paragraph(auth_notes_text, style_normal)
    sign_p = Paragraph(f"<br/><b>For {company_name}</b><br/><br/><br/>Authorised Signatory", style_center)

    inner_auth_table = Table([[auth_p, sign_p]], colWidths=[9.0 * cm, 5.0 * cm], rowHeights=[3.5 * cm])
    inner_auth_table.setStyle(TableStyle([
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('LINEBEFORE', (1, 0), (1, -1), 0.8, colors.HexColor('#cbd5e1')),
        ('TOPPADDING', (0, 0), (-1, -1), 4),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
        ('LEFTPADDING', (0, 0), (-1, -1), 4),
        ('RIGHTPADDING', (0, 0), (-1, -1), 4),
    ]))

    grand_total = subtotal + total_tax
    totals_text = f"""
    <b>Taxable Value:</b> {_money(subtotal)}<br/>
    <b>CGST (9%):</b> {_money(total_tax / 2)}<br/>
    <b>SGST (9%):</b> {_money(total_tax / 2)}<br/>
    <b>Round Off:</b> ₹0.00<br/>
    <b><font size=9.5 color='#0f172a'>Grand Total: {_money(grand_total)}</font></b>
    """
    totals_p = Paragraph(totals_text, style_normal)

    t_bottom = Table([[inner_auth_table, totals_p]], colWidths=[14.0 * cm, 7.0 * cm], rowHeights=[3.5 * cm])
    t_bottom.setStyle(TableStyle([
        ('BOX', (0, 0), (-1, -1), 1.2, colors.black),
        ('INNERGRID', (0, 0), (-1, -1), 1.2, colors.black),
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('TOPPADDING', (0, 0), (-1, -1), 4),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
        ('LEFTPADDING', (0, 0), (-1, -1), 5),
        ('RIGHTPADDING', (0, 0), (-1, -1), 5),
    ]))

    # ── 6. Footer (21 x 2.58 cm) ────────────────────────────────────────────────
    if footer_image_path and os.path.exists(footer_image_path):
        try:
            with PILImage.open(footer_image_path) as pimg:
                iw, ih = pimg.size
            aspect = iw / ih
            max_w = (21.0 - 0.4) * cm
            max_h = (2.57 - 0.2) * cm
            fit_w = min(max_w, max_h * aspect)
            fit_h = fit_w / aspect
            p_footer = PlatypusImage(footer_image_path, width=fit_w, height=fit_h)
        except Exception:
            footer_text = "<br/><b><font size=11 color='#1e293b'>Thank You for Your Business!</font></b><br/><font size=7.5 color='#64748b'>This is a computer-generated tax invoice and does not require a physical seal.</font>"
            p_footer = Paragraph(footer_text, style_center)
    else:
        footer_text = "<br/><b><font size=11 color='#1e293b'>Thank You for Your Business!</font></b><br/><font size=7.5 color='#64748b'>This is a computer-generated tax invoice and does not require a physical seal.</font>"
        p_footer = Paragraph(footer_text, style_center)

    t_footer = Table([[p_footer]], colWidths=[21.0 * cm], rowHeights=[2.57 * cm])
    t_footer.setStyle(TableStyle([
        ('BOX', (0, 0), (-1, -1), 1.2, colors.black),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
        ('BACKGROUND', (0, 0), (-1, -1), colors.HexColor('#f8fafc')),
    ]))

    if output_path is None:
        _buf = io.BytesIO()
        _doc = BaseDocTemplate(_buf, pagesize=A4, pageTemplates=[PageTemplate(id='all', frames=frame)])
        _doc.build([t_header, t_details, t_col_hdr, t_items, t_bottom, t_footer])
        _buf.seek(0)
        return _buf.read()
    else:
        _doc = BaseDocTemplate(output_path, pagesize=A4, pageTemplates=[PageTemplate(id='all', frames=frame)])
        _doc.build([t_header, t_details, t_col_hdr, t_items, t_bottom, t_footer])
        return output_path

if __name__ == '__main__':
    out = r"c:\Users\scien\Desktop\upgraded-palm-tree\backend\Invoices\invoice.pdf"
    generate_reportlab_invoice(out, {})
    doc_fitz = fitz.open(out)
    print("Generated invoice page count:", len(doc_fitz))
    pix = doc_fitz[0].get_pixmap(dpi=150)
    pix.save(r"c:\Users\scien\Desktop\upgraded-palm-tree\backend\Invoices\default_preview.jpg")
    print("Saved preview thumbnail!")

