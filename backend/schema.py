from pydantic import BaseModel, Field
from typing import Any, Optional, List, Dict

class InputSchema(BaseModel):
    file_name: str = Field(..., description="Original filename including extension of the uploaded document (e.g., 'invoice_001.pdf').")
    content_type: Optional[str] = Field(default=None, description="MIME type or file format of the uploaded document, such as 'application/pdf', 'image/png', or 'pdf'.")

class ExtractSchema(BaseModel):
    file_type: List[Optional[str]] = Field(..., description="List of file types or MIME types corresponding to each file key, e.g., 'pdf' or 'image/jpeg'.")
    file_keys: List[str] = Field(..., description="List of storage keys or object identifiers for the uploaded files to be extracted.")

class CreateSchema(BaseModel):
    email: str = Field(..., description="Primary email address of the user registering an account.")
    full_name: str = Field(..., description="Full legal name of the user.")
    mobile: str = Field(..., description="10-digit mobile phone number of the user (with or without country code).")
    password: str = Field(..., description="Account password chosen by the user during registration.")
    recovery_email: Optional[str] = Field(default=None, description="Optional secondary email address used for account recovery and OTP fallback.")

class EmailSchema(BaseModel):
    otp: str = Field(..., description="One-time verification code sent to the user's email address.")
    email: str = Field(..., description="Email address associated with the OTP verification request.")

class LoginSchema(BaseModel):
    email: str = Field(..., description="User's registered email address or mobile number used to sign in.")
    password: str = Field(..., description="User's account password.")

class GoogleOAuthSchema(BaseModel):
    credential: Optional[str] = Field(default=None, description="Google Sign-In ID token (JWT credential) returned by Google Identity Services.")
    access_token: Optional[str] = Field(default=None, description="OAuth2 access token from Google used to fetch user profile and phone details.")
    mode: str = Field(default="login", description='Authentication flow mode: "login" for existing users or "register" for new sign-ups.')
    consent_tos: bool = Field(default=False, description="Whether the user has accepted the Terms of Service.")
    consent_privacy: bool = Field(default=False, description="Whether the user has accepted the Privacy Policy.")

class ForgotPasswordRequestSchema(BaseModel):
    identifier: str = Field(..., description="Registered email address or mobile number of the account requesting a password reset.")

class ForgotPasswordVerifySchema(BaseModel):
    identifier: str = Field(..., description="Registered email address or mobile number associated with the reset request.")
    otp: str = Field(..., description="One-time password (OTP) sent to the user's email to verify identity.")

class ForgotPasswordResetSchema(BaseModel):
    identifier: str = Field(..., description="Registered email address or mobile number of the account.")
    otp: str = Field(..., description="Verified one-time password (OTP) authorizing the password change.")
    new_password: str = Field(..., description="New password to set for the account.")
    confirm_password: str = Field(..., description="Confirmation of the new password; must match new_password.")

class CompanyCreateSchema(BaseModel):
    registration_type: str = Field(default="registered", description='Company registration status: "registered" for GST/PAN-registered entities or "unregistered" for basic entities.')
    entity_type: Optional[str] = Field(default=None, description="Legal structure of the business (e.g., 'Private Limited', 'Proprietorship', 'Partnership', 'LLP').")
    legal_name: Optional[str] = Field(default=None, description="Official registered legal name of the company as per government/PAN/GST records.")
    trade_name: Optional[str] = Field(default=None, description="Commercial trade or brand name under which the company operates.")
    display_name: Optional[str] = Field(default=None, description="Short display name shown in the dashboard and console UI.")
    email: Optional[str] = Field(default=None, description="Official business contact email address of the company.")
    phone: Optional[str] = Field(default=None, description="Official business contact phone or mobile number of the company.")
    business_constitution: Optional[str] = Field(default=None, description="Legal constitution of the business as registered under GST or company law.")
    nature_business: Optional[str] = Field(default=None, description="Primary business activity (e.g., 'Wholesale', 'Retail', 'Manufacturing', 'Services').")
    industry_sector: Optional[str] = Field(default=None, description="Industry vertical or sector (e.g., 'IT & Software', 'FMCG', 'Textiles').")
    gstin: Optional[str] = Field(default=None, description="15-character alphanumeric GST Identification Number (GSTIN), if GST status is active.")
    gst_status: Optional[str] = Field(default=None, description="Current GST registration status (e.g., 'Active', 'Pending', 'Unregistered').")
    gst_reg_date: Optional[str] = Field(default=None, description="Date of GST registration in yyyy-mm-dd format.")
    pan: Optional[str] = Field(default=None, description="10-character alphanumeric Permanent Account Number (PAN) of the business.")
    pan_holder_name: Optional[str] = Field(default=None, description="Full name of the entity or individual as printed on the PAN card.")
    financial_year: Optional[str] = Field(default="April-March", description="Financial year cycle used for accounting (default 'April-March').")
    currency: Optional[str] = Field(default="INR", description="Default reporting and billing currency ISO code (default 'INR').")
    reg_address: Optional[str] = Field(default=None, description="Registered street address of the company.")
    state: Optional[str] = Field(default=None, description="State or union territory of the company's registered address.")
    city: Optional[str] = Field(default=None, description="City or town of the company's registered address.")
    pincode: Optional[str] = Field(default=None, description="6-digit postal PIN code of the company's registered address.")


class BusinessProfileSchema(BaseModel):
    entity_type: Optional[str] = Field(default=None, description="Legal entity type (e.g., 'Private Limited', 'LLP', 'Proprietorship').")
    legal_name: Optional[str] = Field(default=None, description="Official registered legal name of the business.")
    trade_name: Optional[str] = Field(default=None, description="Trade or brand name of the business.")
    display_name: Optional[str] = Field(default=None, description="Short display name used across the UI.")
    date_incorporation: Optional[str] = Field(default=None, description="Date of incorporation or formation in yyyy-mm-dd format.")
    date_commenced: Optional[str] = Field(default=None, description="Date business operations commenced in yyyy-mm-dd format.")
    business_constitution: Optional[str] = Field(default=None, description="Legal constitution of the business.")
    nature_business: Optional[str] = Field(default=None, description="Primary nature of business activities.")
    business_description: Optional[str] = Field(default=None, description="Brief description of products or services offered.")
    industry_sector: Optional[str] = Field(default=None, description="Industry sector classification.")
    website: Optional[str] = Field(default=None, description="Official company website URL.")
    email: Optional[str] = Field(default=None, description="Official business email address.")
    phone: Optional[str] = Field(default=None, description="Official business phone number.")
    employee_count: Optional[int] = Field(default=None, description="Total number of employees in the organization.")
    annual_turnover: Optional[str] = Field(default=None, description="Reported annual turnover bracket or amount.")
    expected_turnover: Optional[str] = Field(default=None, description="Projected annual turnover bracket or amount.")
    financial_year: Optional[str] = Field(default="April-March", description="Financial year period (default 'April-March').")
    accounting_start: Optional[str] = Field(default=None, description="Start date of the accounting period in yyyy-mm-dd format.")
    currency: Optional[str] = Field(default="INR", description="Default accounting currency ISO code (default 'INR').")
    timezone: Optional[str] = Field(default="IST", description="Timezone used for timestamps and reports (default 'IST').")
    books_from_date: Optional[str] = Field(default=None, description="Date from which accounting books begin in yyyy-mm-dd format.")
    previous_software: Optional[str] = Field(default=None, description="Name of any accounting software used previously (e.g., 'Tally', 'Zoho Books').")
    
    # PAN Info
    pan: Optional[str] = Field(default=None, description="10-character alphanumeric Permanent Account Number (PAN).")
    pan_holder_name: Optional[str] = Field(default=None, description="Name printed on the business PAN card.")
    pan_type: Optional[str] = Field(default=None, description="PAN category (e.g., 'Company', 'Individual', 'Firm').")
    pan_verified: Optional[bool] = Field(default=False, description="Whether the PAN has been verified.")
    pan_doc_url: Optional[str] = Field(default=None, description="Storage URL of the uploaded PAN document.")
    tan: Optional[str] = Field(default=None, description="10-character alphanumeric Tax Deduction and Collection Account Number (TAN).")
    tan_holder_name: Optional[str] = Field(default=None, description="Name registered on the TAN allotment.")
    tan_doc_url: Optional[str] = Field(default=None, description="Storage URL of the uploaded TAN document.")
    tax_jurisdiction: Optional[str] = Field(default=None, description="Income tax jurisdiction or ward/circle.")
    assessing_officer: Optional[str] = Field(default=None, description="Assigned income tax assessing officer code or details.")
    itr_filing_status: Optional[str] = Field(default=None, description="Status of Income Tax Return (ITR) filings.")
    tax_audit_applicable: Optional[bool] = Field(default=False, description="Whether statutory tax audit is applicable to the business.")
    tax_regime: Optional[str] = Field(default=None, description="Selected income tax regime (e.g., 'Old', 'New', 'Section 115BAA').")
    tds_applicable: Optional[bool] = Field(default=False, description="Whether Tax Deducted at Source (TDS) compliance applies.")
    tcs_applicable: Optional[bool] = Field(default=False, description="Whether Tax Collected at Source (TCS) compliance applies.")
    
    # GST Info
    gstin: Optional[str] = Field(default=None, description="15-character alphanumeric Goods and Services Tax Identification Number (GSTIN).")
    gst_status: Optional[str] = Field(default=None, description="GST registration status (e.g., 'Active', 'Pending', 'Inactive').")
    gst_reg_date: Optional[str] = Field(default=None, description="GST registration date in yyyy-mm-dd format.")
    gst_effective_date: Optional[str] = Field(default=None, description="Effective date of GST liability in yyyy-mm-dd format.")
    
    # Security Settings (User Table mapping)
    two_fa_enabled: Optional[bool] = Field(default=False, description="Whether two-factor authentication (2FA) is enabled for the user.")
    two_fa_method: Optional[str] = Field(default="Email", description="Preferred 2FA delivery method (default 'Email').")
    transaction_pin: Optional[str] = Field(default=None, description="Optional numeric PIN for authorizing sensitive transactions.")
    recovery_email: Optional[str] = Field(default=None, description="Backup email address for account recovery.")


class ItemSchema(BaseModel):
    item_name: str = Field(..., description='Name or description of the item bought or sold.')
    qty: float = Field(..., description='Quantity of the item.')
    rate: float = Field(..., description='Price per unit excluding GST.')
    hsn_code: str = Field(..., description='HSN or SAC code of the item as printed on the invoice/voucher (typically 4, 6, or 8 digits long, e.g., "8471", "998314", "85171290"). Check the HSN/SAC column or item description; return "NA" only if not mentioned.')
    gst_rate: float = Field(..., description='Total GST rate percentage for the item (e.g., 18, 12, 5, 0). Look in the GST %, Tax %, or IGST % column; if CGST % and SGST % are shown separately for the item, sum them (e.g., 9 + 9 = 18). Return 0 only if not mentioned.')
    unit: str = Field(..., description='Unit of measurement (UOM / Unit / Per) for the item as printed on the invoice/voucher (e.g., "PCS", "NOS", "KG", "BOX", "LTR", "MTR", "SET", "UNT"). Check the Unit/UOM/Per column or unit suffix next to quantity; return "NA" only if not mentioned.')

class InvoiceExtractionSchema(BaseModel):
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

class VoucherExtractionSchema(BaseModel):
    voucher_type: str = Field(description='The type of voucher being created Sales/Purchase/Payment/Receipt/Journal.')
    date: str = Field(description='The date the mentioned in the invoice.')
    voucher_no: str = Field(description='Create a new voucher number according to the format \"VCH-yyyymmdd-hhnnss\" where \"y\" is for year, \"m\" is for month and \"d\" is for day, \"hhnnss\" is the time stamp in 24hr format.')
    party: str = Field(description='The name of the party (person or entity) recieving the payment.')
    seller_name: str = Field(..., description='The name of the seller / supplier / vendor (e.g. "Sold By", "From", "Supplier") on the invoice or voucher, or "NA" if not found.')
    buyer_name: str = Field(..., description='The name of the buyer / customer / recipient (e.g. "Bill To", "Billed To", "Buyer") on the invoice or voucher, or "NA" if not found.')
    items: List[ItemSchema] = Field(..., description='List of line items extracted from the invoice or voucher, each following ItemSchema.')
    amount: float = Field(description='The net amount shown on the bill exclusive of GST.')
    gst_amount: float = Field(description='The net GST amount shown on the bill inclusive of all types of GST.')
    discount: float = Field(description='Discount percentage if any mentioned in the invoice else 0.')
    status: str = Field(description='Status of the bill will always be \"Pending\" by default.')
    meta_type: Optional[str] = Field(None, description='Type tag for type-specific fields if any, e.g. "Sales", "Purchase", etc.')
    meta: Optional[Dict[str, Any]] = Field(None, description='Arbitrary type-specific fields stored as a dictionary.')

class VoucherReportList(BaseModel):
    reports: List[VoucherExtractionSchema] = Field(..., description='List of extracted voucher reports parsed from the document(s).')

class VoucherSchema(BaseModel):
    voucher_type: str = Field(..., description='Type of voucher: "Sales", "Purchase", "Payment", "Receipt", or "Journal".')
    date: str = Field(..., description='Voucher date in yyyy-mm-dd format.')
    voucher_no: str = Field(..., description='Unique voucher reference number (e.g., "VCH-20261213-120000").')
    party: str = Field(..., description='Name of the counterparty (customer, vendor, or ledger party) for the voucher.')
    party_id: Optional[int] = Field(default=None, description='Foreign key ID of the linked Party record, if selected from Party Master.')
    party_name: Optional[str] = Field(default=None, description='Immutable snapshot of the party name at the time the voucher was issued.')
    party_gstin: Optional[str] = Field(default=None, description='Immutable snapshot of the party 15-character GSTIN at the time the voucher was issued.')
    place_of_supply: Optional[str] = Field(default=None, description='Immutable snapshot of the Place of Supply state or code at the time the voucher was issued.')
    items: List[Dict[str, Any]] = Field(..., description='List of line-item dictionaries containing item_name, qty, rate, hsn_code, gst_rate, and unit.')
    amount: float = Field(..., description='Net taxable amount of the voucher excluding GST.')
    gst_amount: float = Field(..., description='Total GST tax amount applicable to the voucher.')
    discount: float = Field(..., description='Discount percentage or value applied to the voucher.')
    status: str = Field(..., description='Approval or workflow status of the voucher (e.g., "Pending", "Approved", "Rejected").')
    file_key: Optional[str] = Field(default=None, description='Storage key of the source invoice or attachment file, if any.')
    # NEW: type tag + arbitrary type-specific fields stored as JSONB
    meta_type: Optional[str] = Field(default=None, description='Optional voucher sub-type tag for routing type-specific metadata.')
    meta: Optional[Dict[str, Any]] = Field(default=None, description='Optional dictionary of type-specific extra fields stored as JSONB.')

class BulkVoucherIdsSchema(BaseModel):
    voucher_ids: List[int] = Field(..., description='List of database IDs of vouchers to operate on in bulk.')

class BulkVoucherStatusSchema(BaseModel):
    voucher_ids: List[int] = Field(..., description='List of database IDs of vouchers whose status should be updated.')
    status: str = Field(..., description='Target status to apply to all specified vouchers (e.g., "Approved", "Rejected", "Pending").')

class BulkBankStatementIdsSchema(BaseModel):
    statement_ids: List[int] = Field(..., description='List of database IDs of bank statement entries to operate on in bulk.')

class BulkBankStatementStatusSchema(BaseModel):
    statement_ids: List[int] = Field(..., description='List of database IDs of bank statement entries whose reconciliation status should be updated.')
    status: str = Field(..., description='Target reconciliation status to apply (e.g., "reconciled", "pending").')

class BankStatementSchema(BaseModel):
    bank_name: str = Field(description='Name of the bank mentioned in the transaction.')
    account_number: str = Field(description='Account number from/to which the transaction was made in the format \"xxxxxxxx####\" and replace only the # with the last 4 digits of the account number.')
    referrence_no: str = Field(description='The transaction id/ UPI transaction id/ cheque number/ transaction id/ referrence number etc mentioned in the transaction.')
    transaction_date: str = Field(description='The date of transaction mentioned in the transaction.')
    description: str = Field(description='A small note about any of the details of the transaction.')
    transaction_type: str = Field(description='The type of transaction, wether Credit or Debit.')
    amount: float = Field(description='The amount of money in the transaction.')

class BankStatementReportList(BaseModel):
    reports: List[BankStatementSchema] = Field(..., description='List of parsed bank statement transactions extracted from the uploaded statement.')

class BankStatementInputSchema(BaseModel):
    bank_name: str = Field(..., description='Name of the bank for the statement entry.')
    account_number: str = Field(..., description='Masked or formatted bank account number (e.g., "xxxxxxxx1234").')
    referrence_no: str = Field(..., description='Transaction reference, UTR, UPI ID, or cheque number.')
    transaction_date: str = Field(..., description='Date of the bank transaction in yyyy-mm-dd format.')
    description: str = Field(..., description='Narration or short note describing the bank transaction.')
    transaction_type: str = Field(..., description='Direction of funds: "Credit" or "Debit".')
    amount: float = Field(..., description='Monetary amount of the bank transaction.')
    category: Optional[str] = Field(default='Miscellaneous', description="Expense or income category assigned to the transaction (default 'Miscellaneous').")
    reconciliation_status: Optional[str] = Field(default='pending', description="Reconciliation state of the entry (e.g., 'pending', 'reconciled').")
    party_name: Optional[str] = Field(default=None, description='Name of the counterparty matched or associated with this transaction.')
    voucher_ref: Optional[str] = Field(default=None, description='Reference number of the linked accounting voucher, if reconciled.')

class BRSItemSchema(BaseModel):
    bank_statement_id: int = Field(..., description='Database ID of the bank statement transaction being reconciled.')
    voucher_id: int = Field(..., description='Database ID of the accounting voucher matched to the bank transaction.')

class BRSBulkCreateSchema(BaseModel):
    matches: List[BRSItemSchema] = Field(..., description='List of bank-statement-to-voucher match pairs for bulk reconciliation.')

class BRSInputSchema(BaseModel):
    bank_statement_id: Optional[int] = Field(default=None, description='Database ID of the bank statement entry to reconcile.')
    voucher_id: Optional[int] = Field(default=None, description='Database ID of the voucher to reconcile against.')
    # Optional legacy fields for backward compatibility
    transaction_id: Optional[int] = Field(default=None, description='Legacy transaction ID field kept for backward compatibility.')
    voucher_no: Optional[str] = Field(default=None, description='Legacy voucher number reference for backward compatibility.')
    description: Optional[str] = Field(default=None, description='Optional reconciliation note or description.')
    amount: Optional[float] = Field(default=None, description='Optional reconciled transaction amount.')
    gst_amount: Optional[float] = Field(default=None, description='Optional GST amount associated with the reconciled entry.')

class GodownSchema(BaseModel):
    godown_name: str = Field(..., description='Name of the warehouse or godown location.')
    location: str = Field(..., description='Physical address or city of the godown.')
    items: Optional[List[Dict[str, Any]]] = Field(default=None, description='Optional list of inventory items and quantities stored in this godown.')

class UnitSchema(BaseModel):
    symbol: str = Field(..., description='Short unit symbol (e.g., "PCS", "KG", "LTR", "NOS").')
    name: str = Field(..., description='Full human-readable unit name (e.g., "Pieces", "Kilograms").')
    conversion: Dict[str, Any] = Field(..., description='Conversion mapping to base or alternate units.')
    decimals: int = Field(..., description='Number of decimal places allowed for quantities in this unit.')
    type: str = Field(..., description='Unit classification type (e.g., "Simple", "Compound").')
    used: int = Field(..., description='Count of inventory items currently using this unit.')

class StockSchema(BaseModel):
    item: str = Field(..., description='Name of the inventory stock item.')
    quantity: float = Field(..., description='Current available quantity of the stock item.')
    unit: str = Field(..., description='Unit of measurement for the stock item (e.g., "PCS", "KG", "NOS").')
    rate: float = Field(..., description='Base unit price (rolling average rate) of the item excluding GST.')
    godowns: Dict[str, Any] = Field(..., description='Mapping of godown names to stock quantities held in each location.')
    gst_rate: float = Field(..., description='Applicable GST percentage rate for the item (e.g., 18.0, 12.0, 5.0, 0.0).')
    hsn_code: int = Field(..., description='Numeric HSN or SAC code for the item (typically 4 or 6 digits long).')
    cp: Optional[float] = Field(default=None, description='Cost Price (CP) inclusive of GST, calculated as rate + (rate * gst_rate / 100).')
    sp: Optional[float] = Field(default=None, description='Selling Price (SP) per unit, defaulting to 1.15 * CP if not explicitly provided.')

class NotificationLogSchema(BaseModel):
    detail: str = Field(..., description='Message text describing the notification or audit event.')

class IssuedToSchema(BaseModel):
    name: Optional[str] = Field(default="Customer", description='Name of the customer or recipient to whom the invoice is issued.')
    address: Optional[List[str]] = Field(default=None, description='Multi-line postal address of the recipient as a list of address lines.')
    phone: Optional[str] = Field(default="", description='Contact phone number of the recipient.')
    email: Optional[str] = Field(default="", description='Contact email address of the recipient.')

class InvoiceItemSchema(BaseModel):
    desc: Optional[str] = Field(default="Item", description='Description or name of the billed line item.')
    qty: Optional[float] = Field(default=1, description='Quantity of the billed line item.')
    price: Optional[float] = Field(default=0, description='Unit selling price of the billed line item.')

class PaymentDetailsSchema(BaseModel):
    bank: Optional[str] = Field(default="", description='Beneficiary bank name for invoice payment instructions.')
    account_no: Optional[str] = Field(default="", description='Beneficiary bank account number.')
    account_name: Optional[str] = Field(default="", description='Account holder name for the beneficiary bank account.')

class InvoiceGenerationSchema(BaseModel):
    # NEW: voucher type for routing to the correct PDF generator
    voucher_type: Optional[str] = Field(default="Sales", description='Voucher type used to route PDF generation (e.g., "Sales", "Purchase", "Payment", "Receipt").')
    # NEW: all type-specific extra fields (GST, TDS, IRN, ledger entries, etc.)
    meta: Optional[Dict[str, Any]] = Field(default=None, description='Dictionary of type-specific extra fields such as GST breakup, TDS, IRN, or ledger entries.')

    # Existing Sales invoice fields — all made Optional so non-Sales types don't fail validation
    invoice_no: Optional[str] = Field(default=None, description='Invoice or document number to print on the generated PDF.')
    company_name: Optional[str] = Field(default=None, description='Issuing company name displayed on the invoice header.')
    issued_to: Optional[IssuedToSchema] = Field(default=None, description='Recipient customer details block.')
    issued_date: Optional[str] = Field(default=None, description='Invoice issue date in yyyy-mm-dd format.')
    due_date: Optional[str] = Field(default=None, description='Payment due date in yyyy-mm-dd format.')
    items: Optional[List[InvoiceItemSchema]] = Field(default=None, description='Line items included in the generated invoice.')
    tax_rate: Optional[float] = Field(default=0.18, description='Tax rate expressed as a decimal fraction (e.g., 0.18 for 18% GST).')
    payment_details: Optional[PaymentDetailsSchema] = Field(default=None, description='Bank payment details printed on the invoice.')
    template_key: Optional[str] = Field(default=None, description='Identifier of the HTML/PDF invoice template to render.')

class InvoiceSyncItemSchema(BaseModel):
    item_name: str = Field(..., description='Name of the inventory item to synchronize with the invoice.')
    qty: float = Field(..., description='Quantity of the item to deduct or revert in inventory.')
    godown: Optional[str] = Field(default=None, description='Target godown/warehouse name from which stock is adjusted.')
    unit: Optional[str] = Field(default=None, description='Unit of measurement for the item (e.g., "PCS", "KG").')
    gst_rate: Optional[float] = Field(default=None, description='GST percentage rate applicable to the item.')
    hsn_code: Optional[Any] = Field(default=None, description='HSN or SAC code of the item (4 or 6 digits).')

class InvoiceSyncSchema(BaseModel):
    items: List[InvoiceSyncItemSchema] = Field(..., description='List of billed items to sync against inventory stock.')
    revert: bool = Field(default=False, description='If True, adds quantities back to stock (reverting an invoice); otherwise deducts stock.')

class PendingVoucherInputSchema(BaseModel):
    voucher_type: Optional[str] = Field(default=None, description='Voucher category (e.g., "Sales", "Purchase", "Payment", "Receipt").')
    date: Optional[str] = Field(default=None, description='Voucher date in yyyy-mm-dd format.')
    voucher_no: Optional[str] = Field(default=None, description='Voucher reference number.')
    party: Optional[str] = Field(default=None, description='Counterparty name (customer or supplier).')
    items: Optional[List[Dict[str, Any]]] = Field(default=None, description='List of line-item dictionaries on the voucher.')
    amount: Optional[float] = Field(default=0.0, description='Net taxable amount excluding GST.')
    gst_amount: Optional[float] = Field(default=0.0, description='Total GST tax amount.')
    discount: Optional[float] = Field(default=0.0, description='Discount percentage or amount.')
    file_key: Optional[str] = Field(default=None, description='Storage key of the uploaded voucher document.')

class WhatsAppResetSessionSchema(BaseModel):
    wa_id: str = Field(..., description='WhatsApp user ID (phone number) whose bot session should be reset.')

class WhatsAppIngestInvoiceSchema(BaseModel):
    user_id: Optional[int] = Field(default=None, description='Database ID of the user ingesting the invoice via WhatsApp.')
    business_id: Optional[int] = Field(default=None, description='Database ID of the selected company/business profile.')
    file_key: Optional[str] = Field(default=None, description='Storage key of the invoice file uploaded via WhatsApp.')
    file_name: Optional[str] = Field(default=None, description='Original filename of the WhatsApp invoice attachment.')
    source: str = Field(default="whatsapp", description='Ingestion channel identifier (default "whatsapp").')

class ReportGenerateSchema(BaseModel):
    user_id: Optional[int] = Field(default=None, description='Database ID of the requesting user.')
    business_id: Optional[int] = Field(default=None, description='Database ID of the company for which the report is generated.')
    report_type: str = Field(..., description='Type of report to generate: "Inventory", "Reconciliation", or "Summary".')
    period: str = Field(..., description='Reporting period: "Daily", "Monthly", "Quarterly", "Half-Yearly", or "Yearly".')

class WhatsAppLinkSchema(BaseModel):
    wa_id: str = Field(..., description='WhatsApp user ID (phone number) to link.')
    user_id: int = Field(..., description='Database ID of the Vyom+ user account.')
    mobile: Optional[str] = Field(default=None, description='Optional mobile number associated with the WhatsApp account.')


class UpdatePersonalInfoSchema(BaseModel):
    full_name: Optional[str] = Field(default=None, description='Updated full name of the user.')
    mobile: Optional[str] = Field(default=None, description='Updated mobile phone number of the user.')
    designation: Optional[str] = Field(default=None, description='Job title or designation of the user.')
    department: Optional[str] = Field(default=None, description='Department within the organization.')
    recovery_email: Optional[str] = Field(default=None, description='Updated recovery email address.')
    recovery_phone: Optional[str] = Field(default=None, description='Updated recovery phone number.')
    marketing_consent: Optional[bool] = Field(default=None, description='Whether the user consents to marketing communications.')

class UpdateBusinessInfoSchema(BaseModel):
    # Basic business info
    legal_name: Optional[str] = Field(default=None, description='Official registered legal name of the company.')
    trade_name: Optional[str] = Field(default=None, description='Trade or brand name of the company.')
    display_name: Optional[str] = Field(default=None, description='Short display name shown in the UI.')
    entity_type: Optional[str] = Field(default=None, description='Legal entity structure (e.g., "Private Limited", "LLP").')
    business_constitution: Optional[str] = Field(default=None, description='Legal constitution of the business.')
    nature_business: Optional[str] = Field(default=None, description='Primary business activity type.')
    business_description: Optional[str] = Field(default=None, description='Short description of business operations.')
    industry_sector: Optional[str] = Field(default=None, description='Industry sector classification.')
    website: Optional[str] = Field(default=None, description='Company website URL.')
    email: Optional[str] = Field(default=None, description='Company contact email address.')
    phone: Optional[str] = Field(default=None, description='Company contact phone number.')
    employee_count: Optional[int] = Field(default=None, description='Number of employees.')
    annual_turnover: Optional[str] = Field(default=None, description='Annual turnover figure or bracket.')
    expected_turnover: Optional[str] = Field(default=None, description='Expected annual turnover figure or bracket.')
    financial_year: Optional[str] = Field(default=None, description='Financial year cycle (e.g., "April-March").')
    accounting_start: Optional[str] = Field(default=None, description='Accounting start date in yyyy-mm-dd format.')
    currency: Optional[str] = Field(default=None, description='Default currency ISO code (e.g., "INR").')
    timezone: Optional[str] = Field(default=None, description='Company timezone (e.g., "IST").')
    books_from_date: Optional[str] = Field(default=None, description='Date from which accounting books are maintained in yyyy-mm-dd format.')
    previous_software: Optional[str] = Field(default=None, description='Previously used accounting software.')
    # Tax info
    pan: Optional[str] = Field(default=None, description='10-character alphanumeric Permanent Account Number (PAN).')
    pan_holder_name: Optional[str] = Field(default=None, description='Name printed on the PAN card.')
    pan_type: Optional[str] = Field(default=None, description='PAN holder category.')
    tan: Optional[str] = Field(default=None, description='10-character alphanumeric Tax Deduction and Collection Account Number (TAN).')
    tan_holder_name: Optional[str] = Field(default=None, description='Name registered on the TAN.')
    tax_jurisdiction: Optional[str] = Field(default=None, description='Income tax jurisdiction or ward.')
    assessing_officer: Optional[str] = Field(default=None, description='Income tax assessing officer code.')
    itr_filing_status: Optional[str] = Field(default=None, description='Income Tax Return filing status.')
    tax_audit_applicable: Optional[bool] = Field(default=None, description='Whether tax audit is applicable.')
    tax_regime: Optional[str] = Field(default=None, description='Applicable tax regime.')
    tds_applicable: Optional[bool] = Field(default=None, description='Whether TDS is applicable.')
    tcs_applicable: Optional[bool] = Field(default=None, description='Whether TCS is applicable.')
    # GST
    gstin: Optional[str] = Field(default=None, description='15-character alphanumeric GST Identification Number (GSTIN).')
    gst_status: Optional[str] = Field(default=None, description='GST registration status (e.g., "Active", "Pending").')
    gst_reg_date: Optional[str] = Field(default=None, description='GST registration date in yyyy-mm-dd format.')
    gst_effective_date: Optional[str] = Field(default=None, description='Effective date of GST registration in yyyy-mm-dd format.')

class ChangePasswordSchema(BaseModel):
    current_password: str = Field(..., description='User\'s existing account password for verification.')
    new_password: str = Field(..., description='New password to replace the current password.')

class UpdateCommunicationPrefsSchema(BaseModel):
    email: Optional[bool] = Field(default=None, description='Enable or disable email notifications.')
    sms: Optional[bool] = Field(default=None, description='Enable or disable SMS notifications.')
    whatsapp: Optional[bool] = Field(default=None, description='Enable or disable WhatsApp notifications.')

# ── Team & Access Management Schemas ──────────────────────────────────────────

class InviteMemberSchema(BaseModel):
    name: str = Field(..., description='Full name of the team member being invited.')
    email: str = Field(..., description='Email address to send the team invitation to.')
    role_id: Optional[int] = Field(default=None, description='ID of an existing role to assign to the invited member.')
    role_name: Optional[str] = Field(default=None, description='Custom role name when creating or labeling a role during invitation.')
    custom_permissions: Optional[List[str]] = Field(default=None, description='List of ad-hoc permission keys granted to the invited member.')
    save_role: Optional[bool] = Field(default=False, description='If True, saves the custom role_name and permissions as a reusable role in the database.')

class ResendInviteSchema(BaseModel):
    invitation_id: int = Field(..., description='Database ID of the pending team invitation to resend.')

class UpdateMemberRoleSchema(BaseModel):
    role_id: Optional[int] = Field(default=None, description='ID of the role to assign to the team member.')
    role_name: Optional[str] = Field(default=None, description='Custom role label, used when save_role is True or for display.')
    custom_permissions: Optional[List[str]] = Field(default=None, description='List of ad-hoc permission keys assigned to the member.')
    save_role: Optional[bool] = Field(default=False, description='If True, persists the custom role as a reusable role in the database.')

class SuspendMemberSchema(BaseModel):
    reason: Optional[str] = Field(default=None, description='Optional reason for suspending the team member\'s access.')

class VerifyTokenSchema(BaseModel):
    token: str = Field(..., description='Invitation or verification token string to validate.')

class AcceptInviteSchema(BaseModel):
    token: str = Field(..., description='Team invitation token received by the invitee.')
    full_name: Optional[str] = Field(default=None, description='Full name of the user accepting the invite (for new accounts).')
    password: Optional[str] = Field(default=None, description='Password set by the user accepting the invite (for new accounts).')

class CustomRoleCreateSchema(BaseModel):
    name: str = Field(..., description='Unique name of the custom team role.')
    description: Optional[str] = Field(default=None, description='Human-readable summary of what this role allows.')
    permission_keys: List[str] = Field(..., description='List of granular permission keys included in this role.')


# ── Party Master Schemas ──────────────────────────────────────────────────────

class PartyCreateSchema(BaseModel):
    name: str = Field(..., description='Legal or trade name of the customer or supplier.')
    party_type: str = Field(default="customer", description='Role of the party: "customer", "supplier", or "both".')
    gstin: Optional[str] = Field(default=None, description='15-character alphanumeric GSTIN of the party, or None if unregistered.')
    pan: Optional[str] = Field(default=None, description='10-character alphanumeric PAN of the party.')
    state_code: Optional[str] = Field(default=None, description='2-digit GST state code (derived from GSTIN first 2 digits or selected state).')
    state_name: Optional[str] = Field(default=None, description='State name (mandatory for unregistered parties to determine Place of Supply).')
    registration_type: str = Field(default="unregistered", description='GST registration type: "regular", "composition", "unregistered", "SEZ", or "overseas".')
    billing_address: Optional[str] = Field(default=None, description='Primary billing street address.')
    shipping_address: Optional[str] = Field(default=None, description='Primary shipping street address.')
    shipping_addresses: Optional[List[Dict[str, Any]]] = Field(default=None, description='Optional list of multiple branch/shipping address objects.')
    city: Optional[str] = Field(default=None, description='City of the party.')
    pincode: Optional[str] = Field(default=None, description='6-digit postal PIN code.')
    contact_name: Optional[str] = Field(default=None, description='Primary contact person name.')
    phone: Optional[str] = Field(default=None, description='Contact phone or mobile number.')
    email: Optional[str] = Field(default=None, description='Contact email address.')
    credit_days: Optional[int] = Field(default=0, description='Default payment credit period in days.')


class PartyUpdateSchema(BaseModel):
    name: Optional[str] = Field(default=None, description='Updated legal or trade name of the party.')
    party_type: Optional[str] = Field(default=None, description='Updated party role: "customer", "supplier", or "both".')
    gstin: Optional[str] = Field(default=None, description='Updated 15-character GSTIN, or empty/None for unregistered.')
    pan: Optional[str] = Field(default=None, description='Updated 10-character PAN.')
    state_code: Optional[str] = Field(default=None, description='Updated 2-digit GST state code.')
    state_name: Optional[str] = Field(default=None, description='Updated state name.')
    registration_type: Optional[str] = Field(default=None, description='Updated GST registration type.')
    billing_address: Optional[str] = Field(default=None, description='Updated billing address.')
    shipping_address: Optional[str] = Field(default=None, description='Updated primary shipping address.')
    shipping_addresses: Optional[List[Dict[str, Any]]] = Field(default=None, description='Updated list of branch/shipping addresses.')
    city: Optional[str] = Field(default=None, description='Updated city.')
    pincode: Optional[str] = Field(default=None, description='Updated PIN code.')
    contact_name: Optional[str] = Field(default=None, description='Updated contact person name.')
    phone: Optional[str] = Field(default=None, description='Updated phone number.')
    email: Optional[str] = Field(default=None, description='Updated email address.')
    credit_days: Optional[int] = Field(default=None, description='Updated credit days.')
    is_active: Optional[bool] = Field(default=None, description='Whether the party is active (True) or deactivated (False).')


