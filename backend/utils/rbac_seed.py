"""
Seeds the official permission catalogue and standard system roles for VyomPlus.
Roles:
1. Business Owner (Full access)
2. CA / Tax Professional
3. Accountant
4. Billing Person / Cashier
5. Inventory Manager
6. Read-only Auditor
"""

from sqlalchemy.orm import Session
from database import Permissions, Roles, RolePermissions, BusinessProfile, OrganizationMembers

# Granular Permission Catalogue as per specification
PERMISSIONS_CATALOGUE = [
    # Dashboard
    ("dashboard.view", "Dashboard", "view", "View real-time financial dashboard and metrics"),
    
    # Customers / Suppliers
    ("customers.view", "Customers", "view", "View customer master list and details"),
    ("customers.create", "Customers", "create", "Add new customer accounts"),
    ("customers.edit", "Customers", "edit", "Modify customer details"),
    ("suppliers.view", "Suppliers", "view", "View supplier list and records"),
    
    # Sales Invoices / Notes
    ("invoices.view", "Sales Invoices", "view", "View sales invoices and credit/debit notes"),
    ("invoices.create", "Sales Invoices", "create", "Create and generate sales bills"),
    ("invoices.edit", "Sales Invoices", "edit", "Modify existing invoice records"),
    ("invoices.delete", "Sales Invoices", "delete", "Delete invoices (destructive)"),
    ("credit_notes.create", "Sales Invoices", "create", "Issue credit notes"),
    ("debit_notes.create", "Sales Invoices", "create", "Issue debit notes"),
    
    # Purchases / Expenses / Vouchers
    ("purchases.view", "Purchases", "view", "View purchase vouchers and receipts"),
    ("purchases.create", "Purchases", "create", "Create purchase vouchers"),
    ("expenses.create", "Expenses", "create", "Record business expenses"),
    ("vouchers.create", "Vouchers", "create", "Create payment/receipt/journal vouchers"),
    ("vouchers.edit", "Vouchers", "edit", "Modify financial vouchers"),
    ("vouchers.delete", "Vouchers", "delete", "Delete vouchers (destructive)"),
    ("review_queue.manage", "Review Queue", "manage", "Accept or reject AI-extracted invoices"),
    
    # Accounting & BRS
    ("ledger.view", "Accounting", "view", "Access general ledger and transaction history"),
    ("journals.create", "Accounting", "create", "Record journal adjustments"),
    ("journals.edit", "Accounting", "edit", "Edit journal adjustments"),
    ("bank_reconciliation.view", "Accounting", "view", "View bank statements and BRS status"),
    ("bank_reconciliation.reconcile", "Accounting", "reconcile", "Match and reconcile bank transactions"),
    
    # Inventory & Godowns
    ("inventory.view", "Inventory", "view", "View stock levels, godown quantities and units"),
    ("inventory.items.edit", "Inventory", "edit", "Add, edit, or remove inventory items and units"),
    ("inventory.stock_adjust", "Inventory", "adjust", "Perform stock valuation adjustments and transfers"),
    
    # GST / ITC / Reports
    ("gst_reports.view", "Reports", "view", "View GST summaries, ITC balances, and tax reports"),
    ("itc_reconciliation.view", "Reports", "view", "View Input Tax Credit reconciliation"),
    ("reports.export", "Reports", "export", "Download and export PDF reports and financial digests"),
    ("gst_returns.prepare", "GST Returns", "prepare", "Prepare draft GST returns and reconciliation"),
    ("gst_returns.approve", "GST Returns", "approve", "Approve prepared GST returns"),
    ("gst_returns.submit", "GST Returns", "submit", "Submit or file official GST returns"),
    
    # Business Settings
    ("business_settings.view", "Business Settings", "view", "View business profile and tax numbers"),
    ("business_settings.edit", "Business Settings", "edit", "Update PAN, TAN, GSTIN, and company preferences"),
    ("integrations.manage", "Business Settings", "manage", "Configure WhatsApp and cloud integrations"),
    
    # Team & Roles
    ("team.view", "Team Management", "view", "View organization members and roles"),
    ("team.invite", "Team Management", "invite", "Invite new employees or advisors"),
    ("team.membership.edit", "Team Management", "edit", "Change member roles or suspend/reactivate access"),
    ("team.membership.revoke", "Team Management", "revoke", "Remove members from the organization"),
    ("roles.manage", "Team Management", "manage", "Create and configure custom roles"),
    
    # Audit
    ("audit_log.view", "Audit", "view", "View security and transaction audit logs"),
]

# Role Presets as defined in specification (Appendix A)
ROLE_PRESETS = {
    "Business Owner": {
        "description": "Full access to all business modules, team management, business settings, and finance.",
        "permissions": "ALL"
    },
    "CA / Tax Professional": {
        "description": "GST data, tax reports, BRS reconciliation, return preparation, and invoice review.",
        "permissions": [
            "dashboard.view", "customers.view", "suppliers.view", "invoices.view",
            "purchases.view", "ledger.view", "bank_reconciliation.view", "bank_reconciliation.reconcile",
            "gst_reports.view", "itc_reconciliation.view", "reports.export", "gst_returns.prepare",
            "business_settings.view", "review_queue.manage"
        ]
    },
    "Accountant": {
        "description": "Vouchers, expenses, ledger, accounting reports, bank reconciliation, and invoice entry.",
        "permissions": [
            "dashboard.view", "customers.view", "customers.create", "customers.edit", "suppliers.view",
            "invoices.view", "invoices.create", "invoices.edit", "credit_notes.create", "debit_notes.create",
            "purchases.view", "purchases.create", "expenses.create", "vouchers.create", "vouchers.edit",
            "review_queue.manage", "ledger.view", "journals.create", "journals.edit",
            "bank_reconciliation.view", "bank_reconciliation.reconcile", "inventory.view", "reports.export"
        ]
    },
    "Billing Person / Cashier": {
        "description": "Create invoices, manage customer contacts for billing, record payments, and view billing history.",
        "permissions": [
            "dashboard.view", "customers.view", "customers.create", "invoices.view", "invoices.create",
            "inventory.view"
        ]
    },
    "Inventory Manager": {
        "description": "Stock tracking, godown management, item creation, and purchase records.",
        "permissions": [
            "dashboard.view", "inventory.view", "inventory.items.edit", "inventory.stock_adjust",
            "purchases.view", "purchases.create", "reports.export"
        ]
    },
    "Read-only Auditor": {
        "description": "View-only access to financial ledgers, vouchers, tax summaries, and audit logs.",
        "permissions": [
            "dashboard.view", "customers.view", "suppliers.view", "invoices.view", "purchases.view",
            "ledger.view", "bank_reconciliation.view", "inventory.view", "gst_reports.view",
            "itc_reconciliation.view", "business_settings.view", "audit_log.view"
        ]
    }
}

def seed_rbac_data(db: Session):
    """Initializes catalogue permissions and system roles if they don't already exist."""
    # 1. Seed Permissions
    existing_perms = {p.permission_key: p for p in db.query(Permissions).all()}
    created_perms = {}
    for key, module, action, desc in PERMISSIONS_CATALOGUE:
        if key not in existing_perms:
            p = Permissions(permission_key=key, module=module, action=action, description=desc)
            db.add(p)
            db.flush()
            created_perms[key] = p
        else:
            created_perms[key] = existing_perms[key]
    db.commit()

    # Re-fetch all perms
    all_perms = {p.permission_key: p.id for p in db.query(Permissions).all()}

    # 2. Seed System Roles
    for role_name, config in ROLE_PRESETS.items():
        role = db.query(Roles).filter(Roles.name == role_name, Roles.is_system == True).first()
        if not role:
            role = Roles(
                name=role_name,
                description=config["description"],
                is_system=True,
                organization_id=None
            )
            db.add(role)
            db.flush()

        # Seed role permissions
        perm_keys = all_perms.keys() if config["permissions"] == "ALL" else config["permissions"]
        existing_rp = {
            rp.permission_id for rp in db.query(RolePermissions).filter(RolePermissions.role_id == role.id).all()
        }
        for k in perm_keys:
            pid = all_perms.get(k)
            if pid and pid not in existing_rp:
                db.add(RolePermissions(role_id=role.id, permission_id=pid))
    db.commit()

    # 3. Auto-register existing Business Owners as active members of their organization
    owner_role = db.query(Roles).filter(Roles.name == "Business Owner", Roles.is_system == True).first()
    if owner_role:
        profiles = db.query(BusinessProfile).all()
        for prof in profiles:
            if prof.user_id:
                existing_member = db.query(OrganizationMembers).filter(
                    OrganizationMembers.organization_id == prof.id,
                    OrganizationMembers.user_id == prof.user_id
                ).first()
                if not existing_member:
                    db.add(OrganizationMembers(
                        organization_id=prof.id,
                        user_id=prof.user_id,
                        role_id=owner_role.id,
                        status="active"
                    ))
        db.commit()
