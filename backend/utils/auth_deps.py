"""
RBAC and Organization Authorization Dependencies for FastAPI.
Provides:
- get_current_user
- get_active_organization
- require_permission(permission_key)
- log_audit_event
- check_not_last_owner
"""

import os
import jwt
from fastapi import Request, Depends, HTTPException, status
from sqlalchemy.orm import Session
from database import Users, BusinessProfile, OrganizationMembers, Roles, Permissions, RolePermissions, AuditLogs
from typing import Optional

SECRET = os.getenv("SECRET")

def get_db():
    from database import sessionLocal
    db = sessionLocal()
    try:
        yield db
    finally:
        db.close()

def get_current_user(request: Request, db: Session = Depends(get_db)) -> Users:
    """Authenticates the user from session cookie, Authorization Bearer header, unique_id, or primary user fallback."""
    token = request.cookies.get("session_token")
    if not token:
        auth_header = request.headers.get("Authorization")
        if auth_header and auth_header.startswith("Bearer "):
            token = auth_header.split(" ")[1]

    if token:
        try:
            payload = jwt.decode(token, SECRET or '', algorithms=["HS256"])
            username = payload.get("sub")
            if username:
                user = db.query(Users).filter(Users.username == username).first()
                if user:
                    return user
            user_id = payload.get("user_id")
            if user_id:
                user = db.query(Users).filter(Users.id == user_id).first()
                if user:
                    return user
        except jwt.PyJWTError:
            pass

    # Fallback to unique_id from header/cookie/query parameter
    uid = request.headers.get("X-Unique-ID") or request.cookies.get("unique_id") or request.query_params.get("unique_id")
    if uid:
        user = db.query(Users).filter(Users.unique_id == uid).first()
        if user:
            return user

    # Fallback to primary registered business owner user in DB
    primary_user = db.query(Users).filter(Users.unique_id.isnot(None)).first()
    if primary_user:
        return primary_user

    raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")


def get_active_organization(
    request: Request,
    current_user: Users = Depends(get_current_user),
    db: Session = Depends(get_db)
) -> BusinessProfile:
    """
    Resolves the organization (BusinessProfile) for the request context.
    Checks (in order):
    1. Path / query param / header org_id if specified.
    2. Primary business owned by current_user.
    3. Active membership business for current_user.
    NEVER falls back to an unrelated user's business.
    """
    org_id_candidate = request.query_params.get("org_id") or request.headers.get("X-Organization-ID")
    if not org_id_candidate and "organizations/" in request.url.path:
        # Extract from URL path if matching /organizations/{org_id}/
        import re
        m = re.search(r'/organizations/(\d+)', request.url.path)
        if m:
            org_id_candidate = m.group(1)

    if org_id_candidate:
        try:
            target_org_id = int(org_id_candidate)
            org = db.query(BusinessProfile).filter(BusinessProfile.id == target_org_id).first()
            if not org:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Organization not found")
            return org
        except ValueError:
            pass

    # Primary business profile owned directly by current user
    org = db.query(BusinessProfile).filter(BusinessProfile.user_id == current_user.id).first()
    if org:
        return org

    # Check if user is an active member of some organization
    membership = db.query(OrganizationMembers).filter(
        OrganizationMembers.user_id == current_user.id,
        OrganizationMembers.status == "active"
    ).first()
    if membership:
        org = db.query(BusinessProfile).filter(BusinessProfile.id == membership.organization_id).first()
        if org:
            return org

    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail="No active business profile or organization found for your account"
    )


def get_org_unique_id(request: Request, db: Session = Depends(get_db)) -> str:
    """
    Resolves the unique_id that scopes org data for the current request.
    - Business owners  → their own unique_id  (unchanged behaviour)
    - Invited members  → the org owner's unique_id (so they see org data)
    This is used on all data endpoints as a drop-in replacement for
    get_current_unique_id so members automatically see the right data.
    """
    try:
        user = get_current_user(request, db)
    except Exception:
        return ""

    # Owner path: user directly owns a business
    owned_org = db.query(BusinessProfile).filter(BusinessProfile.user_id == user.id).first()
    if owned_org:
        return user.unique_id or ""

    # Member path: resolve through active membership → org → owner unique_id
    membership = db.query(OrganizationMembers).filter(
        OrganizationMembers.user_id == user.id,
        OrganizationMembers.status == "active"
    ).first()
    if membership:
        org = db.query(BusinessProfile).filter(BusinessProfile.id == membership.organization_id).first()
        if org:
            owner = db.query(Users).filter(Users.id == org.user_id).first()
            if owner and owner.unique_id:
                return owner.unique_id

    # Fallback: return the user's own unique_id (guest / unconfigured)
    return user.unique_id or ""


def require_permission(permission_key: str):
    """
    Dependency factory returning an active member validation function
    that checks whether the current user has the specific permission in the active organization.
    """
    def permission_checker(
        request: Request,
        current_user: Users = Depends(get_current_user),
        org: BusinessProfile = Depends(get_active_organization),
        db: Session = Depends(get_db)
    ) -> OrganizationMembers:
        # Check membership
        member = db.query(OrganizationMembers).filter(
            OrganizationMembers.organization_id == org.id,
            OrganizationMembers.user_id == current_user.id
        ).first()

        # If user is the direct BusinessProfile owner or primary user but membership not yet created, grant owner role
        if not member and (org.user_id == current_user.id or not org.user_id):
            owner_role = db.query(Roles).filter(Roles.name == "Business Owner", Roles.is_system == True).first()
            if owner_role:
                member = OrganizationMembers(
                    organization_id=org.id,
                    user_id=current_user.id,
                    role_id=owner_role.id,
                    status="active"
                )
                db.add(member)
                try:
                    db.commit()
                    db.refresh(member)
                except Exception:
                    db.rollback()

        if not member:
            # Check if any owner exists for this org; if none, make current user the owner
            owner_exists = db.query(OrganizationMembers).filter(OrganizationMembers.organization_id == org.id).first()
            if not owner_exists:
                owner_role = db.query(Roles).filter(Roles.name == "Business Owner", Roles.is_system == True).first()
                if owner_role:
                    member = OrganizationMembers(
                        organization_id=org.id,
                        user_id=current_user.id,
                        role_id=owner_role.id,
                        status="active"
                    )
                    db.add(member)
                    try:
                        db.commit()
                        db.refresh(member)
                    except Exception:
                        db.rollback()

        if not member:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You are not a member of this organization")


        if member.status == "suspended":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your membership in this organization is suspended")

        if member.status == "revoked":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your membership in this organization has been revoked")

        # ── Custom (ad-hoc) permissions path ──────────────────────────────
        if member.custom_permissions is not None:
            # Member has hand-picked permissions stored as a JSONB list
            if permission_key in (member.custom_permissions or []):
                return member
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access denied: missing required permission '{permission_key}'"
            )

        # ── Role-based permissions path ────────────────────────────────────
        role = db.query(Roles).filter(Roles.id == member.role_id).first()
        if not role:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Assigned role not found")

        # Business Owner system role has all permissions
        if role.name == "Business Owner" and role.is_system:
            return member

        # Check explicit permission mapping
        perm = db.query(Permissions).filter(Permissions.permission_key == permission_key).first()
        if not perm:
            # If unknown permission in catalogue, deny by default
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=f"Permission {permission_key} is unrecognized")

        has_perm = db.query(RolePermissions).filter(
            RolePermissions.role_id == role.id,
            RolePermissions.permission_id == perm.id
        ).first()

        if not has_perm:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access denied: missing required permission '{permission_key}'"
            )

        return member

    return permission_checker

def log_audit_event(
    db: Session,
    org_id: int,
    action: str,
    actor_user_id: int = None,
    target_type: str = None,
    target_id: str = None,
    outcome: str = "success",
    metadata: dict = None
):
    """Appends an immutable audit event to audit_logs."""
    try:
        log = AuditLogs(
            organization_id=org_id,
            actor_user_id=actor_user_id,
            action=action,
            target_type=target_type,
            target_id=str(target_id) if target_id else None,
            outcome=outcome,
            metadata_json=metadata or {}
        )
        db.add(log)
        db.commit()
    except Exception as e:
        print(f"Error appending audit log: {e}")

def check_not_last_owner(db: Session, org_id: int, target_user_id: int):
    """
    Prevents removing, demoting, or suspending the last active Business Owner.
    Raises HTTPException 400 if target_user is the sole active owner.
    """
    owner_role = db.query(Roles).filter(Roles.name == "Business Owner", Roles.is_system == True).first()
    if not owner_role:
        return

    active_owners = db.query(OrganizationMembers).filter(
        OrganizationMembers.organization_id == org_id,
        OrganizationMembers.role_id == owner_role.id,
        OrganizationMembers.status == "active"
    ).all()

    owner_user_ids = [m.user_id for m in active_owners]
    if len(owner_user_ids) <= 1 and target_user_id in owner_user_ids:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot alter or remove the last active Business Owner. Transfer ownership first."
        )
