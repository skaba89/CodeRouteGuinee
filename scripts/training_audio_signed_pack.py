"""Build and verify detached Ed25519 signatures for offline training audio packs.

Relies on existing local qualification/build pipeline. No publishing, no key
generation, no remote services; existing frontend schema and pack.json untouched.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import tempfile

from training_audio_pack import (
    LOCALES, MAX_BYTES, MAX_ITEMS, MIME, PACK_ID, PackError, build,
)

HASH = re.compile(r"[a-f0-9]{64}")
ED25519_SPKI_PREFIX = bytes.fromhex("302a300506032b6570032100")
MAX_MANIFEST_BYTES = 2 * 1024 * 1024


def _regular(path: Path) -> None:
    if path.is_symlink() or not path.is_file():
        raise PackError("unsafe_or_missing_file")


def _openssl(openssl: str, args: list[str]) -> bytes:
    try:
        return subprocess.run([openssl, *args], stdin=subprocess.DEVNULL, capture_output=True,
                              check=True, timeout=30).stdout
    except (OSError, subprocess.SubprocessError) as exc:
        raise PackError("signature_operation_failed") from exc


def _public_key(openssl: str, public: Path) -> None:
    _regular(public)
    der = _openssl(openssl, ["pkey", "-pubin", "-in", str(public), "-outform", "DER"])
    if len(der) != 44 or not der.startswith(ED25519_SPKI_PREFIX):
        raise PackError("ed25519_public_key_required")


def _unique(pairs: list[tuple]) -> dict:
    result = {}
    for key, val in pairs:
        if key in result:
            raise PackError("duplicate_json_key")
        result[key] = val
    return result


def _fields(value, exact: set[str]) -> None:
    if not isinstance(value, dict) or set(value) != exact:
        raise PackError("invalid_manifest_fields")


def _hash(value) -> bool:
    return isinstance(value, str) and HASH.fullmatch(value) is not None


def _manifest(pack_dir: Path, raw: bytes, min_version: int, locale: str | None) -> dict:
    if pack_dir.is_symlink() or not pack_dir.is_dir():
        raise PackError("invalid_pack_directory")
    doc = json.loads(raw.decode("utf-8"), object_pairs_hook=_unique)
    _fields(doc, {"schema_version", "scope", "pack_id", "version", "locale", "synthetic", "total_bytes", "items"})
    if (type(doc["schema_version"]) is not int or doc["schema_version"] != 1
            or doc["scope"] != "training_only" or type(doc["version"]) is not int
            or doc["version"] < min_version or type(doc["synthetic"]) is not bool
            or not isinstance(doc["pack_id"], str) or not PACK_ID.fullmatch(doc["pack_id"])
            or doc["locale"] not in LOCALES.values() or (locale is not None and doc["locale"] != locale)):
        raise PackError("invalid_pack_identity")
    if not isinstance(doc["items"], list) or not 1 <= len(doc["items"]) <= MAX_ITEMS:
        raise PackError("invalid_items")
    files = {}
    seen = set()
    for item in doc["items"]:
        _fields(item, {"text_sha256", "clips"})
        key = item["text_sha256"]
        if not _hash(key) or key in seen:
            raise PackError("invalid_or_duplicate_item")
        seen.add(key)
        clips = item["clips"]
        if not isinstance(clips, list) or not 3 <= len(clips) <= 7:
            raise PackError("invalid_clips")
        for role, clip in zip(["question", *"ABCDEF"], clips):
            _fields(clip, {"role", "path", "sha256", "bytes", "mime"})
            digest, name = clip["sha256"], clip["path"]
            if not _hash(digest) or not isinstance(name, str) or clip["role"] != role:
                raise PackError("invalid_clip_identity")
            suffix = Path(name).suffix
            if (name != digest + suffix or suffix not in MIME or MIME[suffix] != clip["mime"]
                    or type(clip["bytes"]) is not int or not 0 < clip["bytes"] <= MAX_BYTES):
                raise PackError("invalid_clip")
            if name in files and files[name] != clip["bytes"]:
                raise PackError("conflicting_clip_size")
            files[name] = clip["bytes"]
    total = sum(files.values())
    if type(doc["total_bytes"]) is not int or doc["total_bytes"] != total or total > MAX_BYTES:
        raise PackError("invalid_total_size")
    expected = set(files) | {"pack.json", "pack.sig"}
    if {p.name for p in pack_dir.iterdir()} != expected:
        raise PackError("unexpected_pack_content")
    for name, size in files.items():
        path = pack_dir / name
        _regular(path)
        if path.stat().st_size != size:
            raise PackError("clip_size_mismatch")
        with path.open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != name.split(".")[0]:
                raise PackError("clip_hash_mismatch")
    return doc


def verify(pack_dir: Path, public: Path, openssl: str, *, min_version: int,
           locale: str) -> dict:
    """Validate external trusted key, signature of exact manifest bytes, and all clip hashes."""
    if type(min_version) is not int or min_version < 1 or locale not in LOCALES.values():
        raise PackError("invalid_expected_pack_identity")
    if pack_dir.is_symlink() or not pack_dir.is_dir():
        raise PackError("invalid_pack_directory")
    if public.resolve().is_relative_to(pack_dir.resolve()):
        raise PackError("trusted_key_must_be_external")
    _public_key(openssl, public)
    manifest, sig = pack_dir / "pack.json", pack_dir / "pack.sig"
    _regular(manifest)
    _regular(sig)
    if manifest.stat().st_size > MAX_MANIFEST_BYTES or sig.stat().st_size != 64:
        raise PackError("invalid_signature_input")
    with manifest.open("rb") as stream:
        raw = stream.read(MAX_MANIFEST_BYTES + 1)
    with sig.open("rb") as stream:
        signature = stream.read(65)
    if len(raw) > MAX_MANIFEST_BYTES or len(signature) != 64:
        raise PackError("invalid_signature_input")
    # OpenSSL signs/verifies a seekable file. Verify a private snapshot, then
    # parse exactly those same bytes rather than reopening untrusted manifest.
    with tempfile.TemporaryDirectory(prefix="pack-verification-") as temp:
        snapshot = Path(temp) / "pack.json"
        signature_file = Path(temp) / "pack.sig"
        snapshot.write_bytes(raw)
        signature_file.write_bytes(signature)
        _openssl(openssl, ["pkeyutl", "-verify", "-pubin", "-rawin", "-inkey", str(public),
                           "-in", str(snapshot), "-sigfile", str(signature_file)])
    return _manifest(pack_dir, raw, min_version, locale)


def build_signed(document, plan, root: Path, output: Path, private: Path, public: Path,
                 openssl: str, ffprobe: str, ffmpeg: str, *, min_version: int) -> dict:
    """Build, sign, verify, atomically expose a new directory; never overwrite an old pack."""
    if output.exists() or output.is_symlink():
        raise PackError("output_exists")
    if type(min_version) is not int or min_version < 1:
        raise PackError("invalid_expected_pack_identity")
    _regular(private)
    if os.name == "posix" and stat.S_IMODE(private.stat().st_mode) & 0o077:
        raise PackError("private_key_permissions")
    for key in (private, public):
        if key.resolve().is_relative_to(root.resolve()) or key.resolve().is_relative_to(output.resolve()):
            raise PackError("key_must_be_external")
    _public_key(openssl, public)
    output.parent.mkdir(parents=True, exist_ok=True)
    # A private staging parent remains local and contains no key material.
    with tempfile.TemporaryDirectory(prefix=".signed-pack-", dir=output.parent) as temp:
        staged = Path(temp) / "pack"
        packed = build(document, plan, root, staged, ffprobe, ffmpeg)
        if packed["version"] < min_version:
            raise PackError("older_version")
        # Empty passphrase is intentional: no interactive prompt and no secret on argv.
        _openssl(openssl, ["pkeyutl", "-sign", "-rawin", "-inkey", str(private), "-passin", "pass:",
                           "-in", str(staged / "pack.json"), "-out", str(staged / "pack.sig")])
        checked = verify(staged, public, openssl, min_version=min_version, locale=packed["locale"])
        if output.exists() or output.is_symlink():
            raise PackError("output_exists")
        os.rename(staged, output)
    return checked


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    create = sub.add_parser("build")
    for name in ("manifest", "plan", "media", "output", "private", "public"):
        create.add_argument(name, type=Path)
    check = sub.add_parser("verify")
    for name in ("pack", "public"):
        check.add_argument(name, type=Path)
    check.add_argument("--locale", required=True, choices=LOCALES.values())
    for command in (create, check):
        command.add_argument("--min-version", type=int, required=True)
        command.add_argument("--training-only", action="store_true", required=True)
    args = parser.parse_args()
    openssl = shutil.which("openssl")
    ffprobe, ffmpeg = shutil.which("ffprobe"), shutil.which("ffmpeg")
    if not openssl or (args.action == "build" and not (ffprobe and ffmpeg)):
        parser.error("OpenSSL requis, FFmpeg et FFprobe requis pour build")
    try:
        if args.action == "build":
            doc = build_signed(json.loads(args.manifest.read_text(encoding="utf-8"), object_pairs_hook=_unique),
                               json.loads(args.plan.read_text(encoding="utf-8"), object_pairs_hook=_unique),
                               args.media, args.output, args.private, args.public, openssl, ffprobe, ffmpeg,
                               min_version=args.min_version)
        else:
            doc = verify(args.pack, args.public, openssl, min_version=args.min_version, locale=args.locale)
    except (OSError, ValueError, KeyError, TypeError, RecursionError) as exc:
        print(json.dumps({"status": "FAIL", "error": str(exc) if isinstance(exc, PackError) else type(exc).__name__}))
        return 1
    print(json.dumps({"status": "PASS", "published": False, "locale": doc["locale"], "version": doc["version"],
                      "items": len(doc["items"]), "total_bytes": doc["total_bytes"]}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
