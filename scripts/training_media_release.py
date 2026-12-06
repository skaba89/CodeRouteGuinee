"""Contrôle du catalogue de production audiovisuelle pédagogique, hors banque officielle."""
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import sys

LANGUAGES = {"fr", "ff", "man", "sus", "kss", "gkp", "lom"}
KINDS = {"image", "video", "animation", "audio"}
ID = re.compile(r"[a-z0-9][a-z0-9_-]{0,79}")
HASH = re.compile(r"[0-9a-f]{64}")
REVIEW_FIELDS = ("technical", "pedagogical", "rights")

def validate(document, root):
    errors = []
    if not isinstance(document, dict) or document.get("scope") != "training_only":
        return ["invalid_scope"]
    if document.get("schema_version") != 1:
        errors.append("invalid_schema_version")
    assets = document.get("assets")
    if not isinstance(assets, list) or not assets:
        return errors + ["empty_or_invalid_assets"]
    seen = set()
    root = root.resolve(strict=True)
    for index, asset in enumerate(assets):
        prefix = f"asset[{index}]"
        def fail(reason):
            errors.append(f"{prefix}:{reason}")
        if not isinstance(asset, dict):
            fail("invalid_asset")
            continue
        key = asset.get("id")
        version = asset.get("version")
        if not isinstance(key, str) or not ID.fullmatch(key) or type(version) is not int or version < 1:
            fail("invalid_identity")
        elif (key, version) in seen:
            fail("duplicate_version")
        else:
            seen.add((key, version))
        kind = asset.get("kind")
        if not isinstance(kind, str) or kind not in KINDS:
            fail("invalid_kind")
        if asset.get("official_exam_allowed") is not False:
            fail("official_use_forbidden")
        for field in ("topic", "source", "rights_reference"):
            if not isinstance(asset.get(field), str) or not asset[field].strip():
                fail(f"missing_{field}")
        if asset.get("origin") not in ("recorded", "licensed", "synthetic"):
            fail("invalid_origin")
        reviews = asset.get("reviews")
        if not isinstance(reviews, dict):
            reviews = {}
        fields = REVIEW_FIELDS + (("linguistic",) if kind == "audio" else ())
        for field in fields:
            item = reviews.get(field)
            if not isinstance(item, dict) or item.get("status") != "approved" or not isinstance(item.get("evidence"), str) or not item["evidence"].strip():
                fail(f"missing_approval_{field}")
        if kind == "audio":
            if not isinstance(asset.get("language"), str) or asset["language"] not in LANGUAGES:
                fail("invalid_language")
            if asset.get("origin") == "synthetic" and not asset.get("voice_rights_reference"):
                fail("missing_voice_rights")
        raw = asset.get("path")
        expected = asset.get("sha256")
        if not isinstance(raw, str) or not raw or "\\" in raw or ":" in raw:
            fail("invalid_path")
            continue
        rel = PurePosixPath(raw)
        if rel.is_absolute() or ".." in rel.parts or not rel.parts:
            fail("unsafe_path")
            continue
        if not isinstance(expected, str) or not HASH.fullmatch(expected):
            fail("invalid_sha256")
            continue
        path = root.joinpath(*rel.parts)
        try:
            parents = [root.joinpath(*rel.parts[:n]) for n in range(1, len(rel.parts)+1)]
            if any(p.is_symlink() for p in parents) or not path.resolve(strict=True).is_relative_to(root) or not path.is_file():
                fail("unsafe_or_missing_file")
                continue
            with path.open("rb") as stream:
                actual = hashlib.file_digest(stream, "sha256").hexdigest()
            if actual != expected:
                fail("sha256_mismatch")
        except OSError:
            fail("unreadable_file")
    return errors

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("root", type=Path)
    args = parser.parse_args()
    try:
        document = json.loads(args.manifest.read_text(encoding="utf-8"))
        errors = validate(document, args.root)
    except (OSError, ValueError, RecursionError):
        errors = ["invalid_input"]
    print(json.dumps({"status": "FAIL" if errors else "PASS", "scope": "training_only", "errors": errors}, ensure_ascii=False))
    return int(bool(errors))

if __name__ == "__main__":
    sys.exit(main())
