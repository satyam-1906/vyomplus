from pydantic import BaseModel, Field
from typing import Any, Optional, List, Dict

class InputSchema(BaseModel):
    file_name: str
    content_type: Optional[str] = Field(description="pdf")

class ExtractSchema(BaseModel):
    file_type:List[Optional[str]] = Field(description="pdf")
    file_keys:List[str]

class CreateSchema(BaseModel):
    email: str
    full_name: str
    mobile: str
    password: str
    recovery_email: Optional[str] = None

class EmailSchema(BaseModel):
    otp: str
    email: str

class LoginSchema(BaseModel):
    email: str
    password: str

class GoogleOAuthSchema(BaseModel):
    credential: Optional[str] = None
    access_token: Optional[str] = None
    mode: str = "login"  # "login" | "register"
    consent_tos: bool = False
    consent_privacy: bool = False

class ForgotPasswordRequestSchema(BaseModel):
    identifier: str

class ForgotPasswordVerifySchema(BaseModel):
    identifier: str
    otp: str

class ForgotPasswordResetSchema(BaseModel):
    identifier: str
    otp: str
    new_password: str
    confirm_password: str

class CompanyCreateSchema(BaseModel):
    registration_type: str = "registered"  # "registered" | "unregistered"
    entity_type: Optional[str] = None
    legal_name: Optional[str] = None
    trade_name: Optional[str] = None
    display_name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    business_constitution: Optional[str] = None
    nature_business: Optional[str] = None
    industry_sector: Optional[str] = None
    gstin: Optional[str] = None
    gst_status: Optional[str] = None
    gst_reg_date: Optional[str] = None
    pan: Optional[str] = None
    pan_holder_name: Optional[str] = None
    financial_year: Optional[str] = "April-March"
    currency: Optional[str] = "INR"
    reg_address: Optional[str] = None
    state: Optional[str] = None
    city: Optional[str] = None
    pincode: Optional[str] = None


class BusinessProfileSchema(BaseModel):
    entity_type: Optional[str] = None
    legal_name: Optional[str] = None
    trade_name: Optional[str] = None
    display_name: Optional[str] = None
    date_incorporation: Optional[str] = None
    date_commenced: Optional[str] = None
    business_constitution: Optional[str] = None
    nature_business: Optional[str] = None
    business_description: Optional[str] = None
    industry_sector: Optional[str] = None
    website: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    employee_count: Optional[int] = None
    annual_turnover: Optional[str] = None
    expected_turnover: Optional[str] = None
    financial_year: Optional[str] = "April-March"
    accounting_start: Optional[str] = None
    currency: Optional[str] = "INR"
    timezone: Optional[str] = "IST"
    books_from_date: Optional[str] = None
    previous_software: Optional[str] = None
    
    # PAN Info
    pan: Optional[str] = None
    pan_holder_name: Optional[str] = None
    pan_type: Optional[str] = None
    pan_verified: Optional[bool] = False
    pan_doc_url: Optional[str] = None
    tan: Optional[str] = None
    tan_holder_name: Optional[str] = None
    tan_doc_url: Optional[str] = None
    tax_jurisdiction: Optional[str] = None
    assessing_officer: Optional[str] = None
    itr_filing_status: Optional[str] = None
    tax_audit_applicable: Optional[bool] = False
    tax_regime: Optional[str] = None
    tds_applicable: Optional[bool] = False
    tcs_applicable: Optional[bool] = False
    
    # GST Info
    gstin: Optional[str] = None
    gst_status: Optional[str] = None
    gst_reg_date: Optional[str] = None
    gst_effective_date: Optional[str] = None
    
    # Security Settings (User Table mapping)
    two_fa_enabled: Optional[bool] = False
    two_fa_method: Optional[str] = "Email"
    transaction_pin: Optional[str] = None
    recovery_email: Optional[str] = None


class ItemSchema(BaseModel):
    item_name: str = Field(description='Name of the item bought or sold.')
    qty: int = Field(description='Qyantity of the item.')
    rate: float = Field(description='Price per unit.')
    hsn_code: Optional[str] = Field(default="NA", description='HSN or SAC code of the item if mentioned on the invoice/voucher, else "NA".')
    gst_rate: Optional[float] = Field(default=0.0, description='GST rate percentage for the item (e.g. 18, 12, 5, 0) if mentioned, else 0.')
    unit: Optional[str] = Field(default="NA", description='Unit of measurement for the item (e.g. PCS, KG, NOS, BOX, LTR) if mentioned, else "NA".')

class InvoiceExtractionSchema(BaseModel):
    invoice_number: str = Field(default="NA")
    invoice_date: str = Field(default="NA")
    invoice_type: str = Field(default="NA")
    supplier_gstin: str = Field(default="NA")
    buyer_gstin: str = Field(default="NA")
    supplier_name: str = Field(default="NA")
    place_of_supply: str = Field(default="NA")
    hsn_sac_code: str = Field(default="NA")
    item_description: str = Field(default="NA")
    quantity: str = Field(default="NA")
    unit_price: str = Field(default="NA")
    taxable_value: str = Field(default="NA")
    gst_rate: str = Field(default="NA")
    cgst_amount: str = Field(default="NA")
    sgst_amount: str = Field(default="NA")
    igst_amount: str = Field(default="NA")
    cess_amount: str = Field(default="NA")
    total_invoice_value: str = Field(default="NA")
    reverse_charge: str = Field(default="NA")

class VoucherExtractionSchema(BaseModel):
    voucher_type: str = Field(description='The type of voucher being created Sales/Purchase/Payment/Receipt/Journal.')
    date: str = Field(description='The date the mentioned in the invoice.')
    voucher_no: str = Field(description='Create a new voucher number according to the format \"VCH-yyyymmdd-hhnnss\" where \"y\" is for year, \"m\" is for month and \"d\" is for day, \"hhnnss\" is the time stamp in 24hr format.')
    party: str = Field(description='The name of the party (person or entity) recieving the payment.')
    seller_name: Optional[str] = Field(default="NA", description='The name of the seller / supplier / vendor (e.g. "Sold By", "From", "Supplier") on the invoice or voucher, or "NA" if not found.')
    buyer_name: Optional[str] = Field(default="NA", description='The name of the buyer / customer / recipient (e.g. "Bill To", "Billed To", "Buyer") on the invoice or voucher, or "NA" if not found.')
    items: List[ItemSchema]
    amount: float = Field(description='The net amount shown on the bill exclusive of GST.')
    gst_amount: float = Field(description='The net GST amount shown on the bill inclusive of all types of GST.')
    discount: float = Field(description='Discount percentage if any mentioned in the invoice else 0.')
    status: str = Field(description='Status of the bill will always be \"Pending\" by default.')
    meta_type: Optional[str] = Field(None, description='Type tag for type-specific fields if any, e.g. "Sales", "Purchase", etc.')
    meta: Optional[Dict[str, Any]] = Field(None, description='Arbitrary type-specific fields stored as a dictionary.')

class VoucherReportList(BaseModel):
    reports: List[VoucherExtractionSchema]

class VoucherSchema(BaseModel):
    voucher_type: str
    date: str
    voucher_no: str
    party: str
    items: List[Dict[str, Any]]
    amount: float
    gst_amount: float
    discount: float
    status: str
    file_key: Optional[str] = None
    # NEW: type tag + arbitrary type-specific fields stored as JSONB
    meta_type: Optional[str] = None
    meta: Optional[Dict[str, Any]] = None

class BulkVoucherIdsSchema(BaseModel):
    voucher_ids: List[int]

class BulkVoucherStatusSchema(BaseModel):
    voucher_ids: List[int]
    status: str

class BulkBankStatementIdsSchema(BaseModel):
    statement_ids: List[int]

class BulkBankStatementStatusSchema(BaseModel):
    statement_ids: List[int]
    status: str

class BankStatementSchema(BaseModel):
    bank_name: str = Field(description='Name of the bank mentioned in the transaction.')
    account_number: str = Field(description='Account number from/to which the transaction was made in the format \"xxxxxxxx####\" and replace only the # with the last 4 digits of the account number.')
    referrence_no: str = Field(description='The transaction id/ UPI transaction id/ cheque number/ transaction id/ referrence number etc mentioned in the transaction.')
    transaction_date: str = Field(description='The date of transaction mentioned in the transaction.')
    description: str = Field(description='A small note about any of the details of the transaction.')
    transaction_type: str = Field(description='The type of transaction, wether Credit or Debit.')
    amount: float = Field(description='The amount of money in the transaction.')

class BankStatementReportList(BaseModel):
    reports: List[BankStatementSchema]

class BankStatementInputSchema(BaseModel):
    bank_name: str
    account_number: str
    referrence_no: str
    transaction_date: str
    description: str
    transaction_type: str
    amount: float
    category: Optional[str] = 'Miscellaneous'
    reconciliation_status: Optional[str] = 'pending'
    party_name: Optional[str] = None
    voucher_ref: Optional[str] = None

class BRSItemSchema(BaseModel):
    bank_statement_id: int
    voucher_id: int

class BRSBulkCreateSchema(BaseModel):
    matches: List[BRSItemSchema]

class BRSInputSchema(BaseModel):
    bank_statement_id: Optional[int] = None
    voucher_id: Optional[int] = None
    # Optional legacy fields for backward compatibility
    transaction_id: Optional[int] = None
    voucher_no: Optional[str] = None
    description: Optional[str] = None
    amount: Optional[float] = None
    gst_amount: Optional[float] = None

class GodownSchema(BaseModel):
    godown_name: str
    location: str
    items: Optional[List[Dict[str, Any]]] = None

class UnitSchema(BaseModel):
    symbol: str
    name: str
    conversion: Dict[str, Any]
    decimals: int
    type: str
    used: int

class StockSchema(BaseModel):
    item: str
    quantity: float
    unit: str
    rate: float
    godowns: Dict[str, Any]
    gst_rate: float
    hsn_code: int
    cp: Optional[float] = None
    sp: Optional[float] = None

class NotificationLogSchema(BaseModel):
    detail: str

class IssuedToSchema(BaseModel):
    name: Optional[str] = "Customer"
    address: Optional[List[str]] = None
    phone: Optional[str] = ""
    email: Optional[str] = ""

class InvoiceItemSchema(BaseModel):
    desc: Optional[str] = "Item"
    qty: Optional[float] = 1
    price: Optional[float] = 0

class PaymentDetailsSchema(BaseModel):
    bank: Optional[str] = ""
    account_no: Optional[str] = ""
    account_name: Optional[str] = ""

class InvoiceGenerationSchema(BaseModel):
    # NEW: voucher type for routing to the correct PDF generator
    voucher_type: Optional[str] = "Sales"
    # NEW: all type-specific extra fields (GST, TDS, IRN, ledger entries, etc.)
    meta: Optional[Dict[str, Any]] = None

    # Existing Sales invoice fields — all made Optional so non-Sales types don't fail validation
    invoice_no: Optional[str] = None
    company_name: Optional[str] = None
    issued_to: Optional[IssuedToSchema] = None
    issued_date: Optional[str] = None
    due_date: Optional[str] = None
    items: Optional[List[InvoiceItemSchema]] = None
    tax_rate: Optional[float] = 0.18
    payment_details: Optional[PaymentDetailsSchema] = None
    template_key: Optional[str] = None

class InvoiceSyncItemSchema(BaseModel):
    item_name: str
    qty: float
    godown: Optional[str] = None
    unit: Optional[str] = None
    gst_rate: Optional[float] = None
    hsn_code: Optional[Any] = None

class InvoiceSyncSchema(BaseModel):
    items: List[InvoiceSyncItemSchema]
    revert: bool = False

class PendingVoucherInputSchema(BaseModel):
    voucher_type: Optional[str] = None
    date: Optional[str] = None
    voucher_no: Optional[str] = None
    party: Optional[str] = None
    items: Optional[List[Dict[str, Any]]] = None
    amount: Optional[float] = 0.0
    gst_amount: Optional[float] = 0.0
    discount: Optional[float] = 0.0
    file_key: Optional[str] = None

class WhatsAppResetSessionSchema(BaseModel):
    wa_id: str

class WhatsAppIngestInvoiceSchema(BaseModel):
    user_id: Optional[int] = None
    business_id: Optional[int] = None
    file_key: Optional[str] = None
    file_name: Optional[str] = None
    source: str = "whatsapp"

class ReportGenerateSchema(BaseModel):
    user_id: Optional[int] = None
    business_id: Optional[int] = None
    report_type: str  # Inventory, Reconciliation, Summary
    period: str       # Daily, Monthly, Quarterly, Half-Yearly, Yearly

class WhatsAppLinkSchema(BaseModel):
    wa_id: str
    user_id: int
    mobile: Optional[str] = None


class UpdatePersonalInfoSchema(BaseModel):
    full_name: Optional[str] = None
    mobile: Optional[str] = None
    designation: Optional[str] = None
    department: Optional[str] = None
    recovery_email: Optional[str] = None
    recovery_phone: Optional[str] = None
    marketing_consent: Optional[bool] = None

class UpdateBusinessInfoSchema(BaseModel):
    # Basic business info
    legal_name: Optional[str] = None
    trade_name: Optional[str] = None
    display_name: Optional[str] = None
    entity_type: Optional[str] = None
    business_constitution: Optional[str] = None
    nature_business: Optional[str] = None
    business_description: Optional[str] = None
    industry_sector: Optional[str] = None
    website: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    employee_count: Optional[int] = None
    annual_turnover: Optional[str] = None
    expected_turnover: Optional[str] = None
    financial_year: Optional[str] = None
    accounting_start: Optional[str] = None
    currency: Optional[str] = None
    timezone: Optional[str] = None
    books_from_date: Optional[str] = None
    previous_software: Optional[str] = None
    # Tax info
    pan: Optional[str] = None
    pan_holder_name: Optional[str] = None
    pan_type: Optional[str] = None
    tan: Optional[str] = None
    tan_holder_name: Optional[str] = None
    tax_jurisdiction: Optional[str] = None
    assessing_officer: Optional[str] = None
    itr_filing_status: Optional[str] = None
    tax_audit_applicable: Optional[bool] = None
    tax_regime: Optional[str] = None
    tds_applicable: Optional[bool] = None
    tcs_applicable: Optional[bool] = None
    # GST
    gstin: Optional[str] = None
    gst_status: Optional[str] = None
    gst_reg_date: Optional[str] = None
    gst_effective_date: Optional[str] = None

class ChangePasswordSchema(BaseModel):
    current_password: str
    new_password: str

class UpdateCommunicationPrefsSchema(BaseModel):
    email: Optional[bool] = None
    sms: Optional[bool] = None
    whatsapp: Optional[bool] = None

# ── Team & Access Management Schemas ──────────────────────────────────────────

class InviteMemberSchema(BaseModel):
    name: str
    email: str
    role_id: Optional[int] = None
    role_name: Optional[str] = None
    custom_permissions: Optional[List[str]] = None
    save_role: Optional[bool] = False

class ResendInviteSchema(BaseModel):
    invitation_id: int

class UpdateMemberRoleSchema(BaseModel):
    role_id: Optional[int] = None
    role_name: Optional[str] = None           # Used when save_role=True or for custom label
    custom_permissions: Optional[List[str]] = None  # Ad-hoc permission keys
    save_role: Optional[bool] = False         # If True, persist as reusable role in DB

class SuspendMemberSchema(BaseModel):
    reason: Optional[str] = None

class VerifyTokenSchema(BaseModel):
    token: str

class AcceptInviteSchema(BaseModel):
    token: str
    full_name: Optional[str] = None
    password: Optional[str] = None

class CustomRoleCreateSchema(BaseModel):
    name: str
    description: Optional[str] = None
    permission_keys: List[str]


