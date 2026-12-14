"""Password hashing (PBKDF2-HMAC-SHA256, stdlib) and JWT issue/verify."""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
from datetime import UTC, datetime, timedelta

import jwt

if __package__ in (None, ""):
    from config import settings
else:
    from .config import settings

_PBKDF2_ITERATIONS = 600_000
_ALGORITHM_LABEL = "pbkdf2_sha256"


def get_password_hash(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), _PBKDF2_ITERATIONS)
    return f"{_ALGORITHM_LABEL}${_PBKDF2_ITERATIONS}${salt}${base64.b64encode(digest).decode()}"


def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        label, iterations, salt, expected_b64 = hashed_password.split("$", 3)
        if label != _ALGORITHM_LABEL:
            return False
        digest = hashlib.pbkdf2_hmac(
            "sha256", plain_password.encode("utf-8"), salt.encode("utf-8"), int(iterations)
        )
        return hmac.compare_digest(base64.b64encode(digest).decode(), expected_b64)
    except Exception:
        return False


def create_access_token(subject: str | int, role: str | None = None, email: str | None = None,
                        expires_delta: timedelta | None = None) -> str:
    now = datetime.now(UTC)
    expire = now + (expires_delta or timedelta(minutes=settings.access_token_expire_minutes))
    payload: dict = {"sub": str(subject), "iat": now, "exp": expire}
    if role:
        payload["role"] = role
    if email:
        payload["email"] = email
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def decode_access_token(token: str) -> dict:
    """Raises jwt.PyJWTError on invalid/expired tokens."""
    return jwt.decode(token, settings.jwt_secret_key, algorithms=[settings.jwt_algorithm])


def authenticate_user_record(user, plain_password: str) -> bool:
    return bool(user and getattr(user, "is_active", True) and verify_password(plain_password, user.hashed_password))
