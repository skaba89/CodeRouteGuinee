from datetime import UTC, datetime, timedelta

import jwt
from jwt import PyJWTError
from passlib.context import CryptContext

from app.core.config import get_settings

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
settings = get_settings()


def _get_refresh_expire_days() -> int:
    from app.core.config import get_settings
    return get_settings().refresh_token_expire_days


def verify_password(plain_password: str, password_hash: str) -> bool:
    return pwd_context.verify(plain_password, password_hash)


def get_password_hash(password: str) -> str:
    return pwd_context.hash(password)


def create_access_token(subject: str, role: str, expires_minutes: int | None = None) -> str:
    expire = datetime.now(UTC) + timedelta(minutes=expires_minutes or settings.access_token_expire_minutes)
    payload = {"sub": subject, "role": role, "exp": expire, "type": "access"}
    return jwt.encode(payload, settings.secret_key, algorithm=settings.algorithm)


def create_2fa_challenge_token(subject: str, role: str, expires_minutes: int = 5) -> str:
    """Jeton court uniquement destiné à terminer le challenge 2FA.

    Sa valeur `type=2fa_challenge` est volontairement refusée par
    `decode_access_token`, de sorte qu'un utilisateur n'ayant pas encore fourni
    son TOTP ne puisse appeler aucun endpoint authentifié.
    """
    expire = datetime.now(UTC) + timedelta(minutes=expires_minutes)
    payload = {"sub": subject, "role": role, "exp": expire, "type": "2fa_challenge"}
    return jwt.encode(payload, settings.secret_key, algorithm=settings.algorithm)


def create_refresh_token(subject: str) -> str:
    expire = datetime.now(UTC) + timedelta(days=_get_refresh_expire_days())
    payload = {"sub": subject, "exp": expire, "type": "refresh"}
    return jwt.encode(payload, settings.secret_key, algorithm=settings.algorithm)


def decode_access_token(token: str) -> dict | None:
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=[settings.algorithm])
        # Les anciens JWT sans type restent tolérés pendant la fenêtre de
        # migration. Les challenges 2FA et refresh sont toujours refusés.
        if payload.get("type") not in ("access", None):
            return None
        return payload
    except PyJWTError:
        return None


def decode_2fa_challenge_token(token: str) -> dict | None:
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=[settings.algorithm])
        if payload.get("type") != "2fa_challenge" or not payload.get("sub"):
            return None
        return payload
    except PyJWTError:
        return None


def decode_refresh_token(token: str) -> dict | None:
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=[settings.algorithm])
        if payload.get("type") != "refresh":
            return None
        return payload
    except PyJWTError:
        return None
