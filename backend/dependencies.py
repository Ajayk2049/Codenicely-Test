"""JWT authentication dependency + RBAC guards.

Roles are hierarchical:  VIEWER (1) < RESPONDER (2) < INCIDENT_LEAD (3).
`require_roles("RESPONDER")` therefore admits RESPONDER and INCIDENT_LEAD.
"""

from __future__ import annotations

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

if __package__ in (None, ""):
    from database import get_db
    from models import ROLE_RANK, User
    from security import decode_access_token
else:
    from .database import get_db
    from .models import ROLE_RANK, User
    from .security import decode_access_token

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login", auto_error=False)
oauth2_optional = OAuth2PasswordBearer(tokenUrl="/api/auth/login", auto_error=False)


def _unauthorized(msg: str = "Could not validate credentials") -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=msg,
        headers={"WWW-Authenticate": "Bearer"},
    )


async def get_current_user(
    token: str | None = Depends(oauth2_scheme),
    db: AsyncSession = Depends(get_db),
) -> User:
    if not token:
        raise _unauthorized("Missing bearer token")
    try:
        payload = decode_access_token(token)
    except jwt.PyJWTError:
        raise _unauthorized("Invalid or expired token")
    subject = payload.get("sub") or payload.get("email")
    if subject is None:
        raise _unauthorized("Invalid token subject")
    user = None
    # sub is the user id; fall back to email for robustness.
    try:
        user = (await db.execute(select(User).where(User.id == int(subject)))).scalars().first()
    except (TypeError, ValueError):
        user = None
    if user is None:
        user = (await db.execute(select(User).where(User.email == str(subject)))).scalars().first()
    if user is None or not user.is_active:
        raise _unauthorized("User not found or inactive")
    return user


async def get_current_user_optional(
    token: str | None = Depends(oauth2_optional),
    db: AsyncSession = Depends(get_db),
) -> User | None:
    if not token:
        return None
    try:
        return await get_current_user(token=token, db=db)
    except Exception:
        return None


def require_roles(*allowed_roles: str):
    """Dependency factory enforcing a minimum role rank (RBAC guard).

    Usage:  Depends(require_roles("RESPONDER"))  or just Depends(require_responder)
    """
    if not allowed_roles:
        raise ValueError("require_roles needs at least one role")
    minimum = min(ROLE_RANK[r.upper()] for r in allowed_roles)

    async def _guard(current_user: User = Depends(get_current_user)) -> User:
        if ROLE_RANK.get((current_user.role or "").upper(), 0) < minimum:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"This action requires role {'/'.join(allowed_roles)} or higher",
            )
        return current_user

    return _guard


class RBACGuard:
    """Callable-class form of the guard (alternative spelling)."""

    def __init__(self, *roles: str):
        self._factory = require_roles(*roles)

    async def __call__(self, current_user: User = Depends(get_current_user)) -> User:
        return await self._factory(current_user=current_user)


# Ready-made guards.
require_viewer = require_roles("VIEWER")
require_responder = require_roles("RESPONDER")
require_lead = require_roles("INCIDENT_LEAD")
require_incident_lead = require_lead
get_current_responder = require_responder
get_current_lead = require_lead
