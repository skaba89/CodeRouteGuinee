"""nginx de production : le son doit pouvoir être lu et le service worker fonctionner.

Régressions : la CSP du frontend contenait `media-src 'none'`, et `sw.js`
tombait dans la règle des assets (cache d'un an, CSP `default-src 'none'`).
"""
from __future__ import annotations

import re
from pathlib import Path

CONF = (Path(__file__).resolve().parents[2] / "nginx" / "nginx.prod.conf").read_text(encoding="utf-8")
FRONTEND = CONF[CONF.index("server_name coderoute.gov.gn admin.coderoute.gov.gn;"):]


def _location_for(path: str) -> str:
    """Première regex correspondante, comme nginx ; sinon le repli `/`."""
    for match in re.finditer(r"location ~\* (\S+) \{(.*?)\n        \}", FRONTEND, re.DOTALL):
        if re.search(match.group(1), path, re.IGNORECASE):
            return match.group(2)
    return ""


def test_frontend_policy_allows_only_local_media() -> None:
    policy = re.search(r"\"(default-src 'self';[^\"]*)\"", FRONTEND)
    assert policy is not None
    directives = [item.strip() for item in policy.group(1).split(";")]
    assert "media-src 'self' blob:" in directives
    assert "default-src 'self'" in directives
    assert "object-src 'none'" in directives


def test_service_worker_is_neither_cached_nor_blocked() -> None:
    block = _location_for("/sw.js")
    assert "no-store" in block
    assert "Content-Security-Policy" not in block
    assert "immutable" not in block


def test_hashed_assets_keep_long_cache() -> None:
    assert "immutable" in _location_for("/assets/index-abc123.js")
