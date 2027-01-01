"""Contrat des jetons de connexion, indépendant de la bibliothèque JWT.

Les jetons sont fabriqués ici avec la seule bibliothèque standard, au format
qu'émettait python-jose : les sessions ouvertes avant le passage à PyJWT
doivent rester valides, et tout jeton falsifié doit être refusé.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time

import pytest

from app import security

DECODERS = {
    "access": security.decode_access_token,
    "refresh": security.decode_refresh_token,
    "2fa_challenge": security.decode_2fa_challenge_token,
}


def _b64(raw: bytes) -> bytes:
    return base64.urlsafe_b64encode(raw).rstrip(b"=")


def _json(value: object) -> bytes:
    return json.dumps(value, separators=(",", ":")).encode()


def _token(payload: object, *, header: dict | None = None, key: str | None = None, digest=hashlib.sha256) -> str:
    signed = _b64(_json(header or {"alg": "HS256", "typ": "JWT"})) + b"." + _b64(_json(payload))
    secret = (key or security.settings.secret_key).encode()
    return (signed + b"." + _b64(hmac.new(secret, signed, digest).digest())).decode()


def _payload(kind: str = "access", **changes: object) -> dict:
    return {"sub": "user-1", "role": "admin", "exp": int(time.time()) + 300, "type": kind, **changes}


@pytest.mark.parametrize("kind", DECODERS)
def test_tokens_issued_before_the_change_stay_valid(kind: str) -> None:
    payload = _payload(kind)
    assert DECODERS[kind](_token(payload)) == payload


def test_legacy_access_token_without_type_stays_valid() -> None:
    payload = _payload()
    del payload["type"]
    assert security.decode_access_token(_token(payload)) == payload


def test_issued_tokens_are_accepted_only_by_their_own_decoder() -> None:
    issued = {
        "access": security.create_access_token("user-1", "admin"),
        "refresh": security.create_refresh_token("user-1"),
        "2fa_challenge": security.create_2fa_challenge_token("user-1", "admin"),
    }
    for issued_kind, token in issued.items():
        assert isinstance(token, str)
        for decoder_kind, decode in DECODERS.items():
            result = decode(token)
            if decoder_kind == issued_kind:
                assert result is not None and result["sub"] == "user-1"
            else:
                assert result is None


@pytest.mark.parametrize("kind", DECODERS)
def test_forged_or_expired_tokens_are_refused(kind: str) -> None:
    valid = _token(_payload(kind))
    head, body, signature = valid.split(".")
    other_body = _b64(_json(_payload(kind, sub="user-2"))).decode()
    refused = {
        "expiré": _token(_payload(kind, exp=int(time.time()) - 10)),
        "autre clé": _token(_payload(kind), key="x" * 48),
        "contenu modifié": f"{head}.{other_body}.{signature}",
        "sans signature": f"{_b64(_json({'alg': 'none'})).decode()}.{body}.",
        "signature vide": f"{head}.{body}.",
        "autre algorithme": _token(_payload(kind), header={"alg": "HS512", "typ": "JWT"}, digest=hashlib.sha512),
        "sujet non textuel": _token(_payload(kind, sub=5)),
        "contenu non objet": _token([1]),
        "vide": "",
        "illisible": "a.b.c",
        "non ASCII": "é.é.é",
    }
    for label, token in refused.items():
        assert DECODERS[kind](token) is None, label
