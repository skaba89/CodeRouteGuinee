"""Fabrique un pack audio d'entraînement hors ligne à partir d'un lot déjà qualifié.

Réutilise training_media_batch (manifeste, droits, revues, décodage FFmpeg, inventaire
strict) : un lot refusé ne produit aucun pack. Rien n'est publié ni envoyé.

Le pack ne connaît ni bonne réponse, ni explication, ni identifiant de question : il
associe l'empreinte du texte français affiché à des fichiers nommés par leur contenu.
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import sys
import tempfile
from pathlib import Path

from training_media_batch import qualify

# Code CodeRoute -> variante exacte visée (à confirmer par un linguiste).
LOCALES = {"fr": "fra-Latn", "ff": "fuf-Latn", "man": "emk-Latn", "sus": "sus-Latn",
           "kss": "kqs-Latn", "gkp": "gkp-Latn", "lom": "tod-Latn"}
MIME = {".wav": "audio/wav", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".ogg": "audio/ogg", ".opus": "audio/ogg"}
PACK_ID = re.compile(r"[a-z0-9][a-z0-9-]{2,40}")
LETTERS = "ABCDEF"
MAX_BYTES = 60 * 1024 * 1024
MAX_ITEMS = 500


class PackError(ValueError):
    """Refus, avec un code stable."""


def text_key(text, options):
    """Empreinte du texte affiché. Même calcul dans frontend/src/trainingAudioPack.ts."""
    canonical = json.dumps([text, *options], ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _plan(plan):
    # Champs fermés : une clé « correct_answer » ou « explanation » fait échouer le lot.
    if not isinstance(plan, dict) or set(plan) != {"pack_id", "version", "language", "items"}:
        raise PackError("invalid_plan")
    if not isinstance(plan["pack_id"], str) or not PACK_ID.fullmatch(plan["pack_id"]):
        raise PackError("invalid_pack_id")
    if type(plan["version"]) is not int or plan["version"] < 1:
        raise PackError("invalid_version")
    if not isinstance(plan["language"], str) or plan["language"] not in LOCALES:
        raise PackError("invalid_language")
    items = plan["items"]
    if not isinstance(items, list) or not 1 <= len(items) <= MAX_ITEMS:
        raise PackError("invalid_items")
    for item in items:
        if not isinstance(item, dict) or set(item) != {"text", "options", "clips"}:
            raise PackError("invalid_item")
        options = item["options"]
        if not isinstance(options, list) or not 2 <= len(options) <= len(LETTERS):
            raise PackError("invalid_options")
        if any(not isinstance(v, str) or not v.strip() for v in [item["text"], *options]):
            raise PackError("invalid_text")
        # Toutes les options ou rien : une option muette pourrait orienter la réponse.
        expected = {"question", *LETTERS[:len(options)]}
        if not isinstance(item["clips"], dict) or set(item["clips"]) != expected:
            raise PackError("incomplete_clips")
    return items


def build(document, plan, root, output, ffprobe, ffmpeg):
    items = _plan(plan)
    if output.exists():
        raise PackError("output_exists")
    report = qualify(document, root, ffprobe, ffmpeg)
    if report["status"] != "PASS":
        raise PackError("release_not_qualified")
    assets = {asset["id"]: asset for asset in document["assets"]}
    if len(assets) != len(document["assets"]):
        raise PackError("ambiguous_asset_version")
    synthetic, total, used, files, packed = False, 0, set(), {}, {}
    output.parent.mkdir(parents=True, exist_ok=True)
    staging = Path(tempfile.mkdtemp(prefix=".pack-", dir=output.parent))
    try:
        for item in items:
            key = text_key(item["text"], item["options"])
            if key in packed:
                raise PackError("duplicate_item")
            clips = []
            for role in ["question", *LETTERS[:len(item["options"])]]:
                asset = assets.get(item["clips"][role])
                if asset is None or asset["kind"] != "audio" or asset["language"] != plan["language"]:
                    raise PackError("clip_language_or_kind_mismatch")
                if asset["id"] in used:
                    raise PackError("clip_used_twice")
                used.add(asset["id"])
                synthetic = synthetic or asset["origin"] == "synthetic"
                source = root / asset["path"]
                suffix = source.suffix.lower()
                if suffix not in MIME:
                    raise PackError("unsupported_codec")
                name = f"{asset['sha256']}{suffix}"
                if name not in files:
                    target = staging / name
                    shutil.copyfile(source, target)
                    # Relire la copie : le fichier a pu changer depuis la qualification.
                    with target.open("rb") as stream:
                        if hashlib.file_digest(stream, "sha256").hexdigest() != asset["sha256"]:
                            raise PackError("copy_mismatch")
                    files[name] = target.stat().st_size
                    total += files[name]
                clips.append({"role": role, "path": name, "sha256": asset["sha256"],
                              "bytes": files[name], "mime": MIME[suffix]})
            packed[key] = {"text_sha256": key, "clips": clips}
        if total > MAX_BYTES:
            raise PackError("pack_too_large")
        pack = {"schema_version": 1, "scope": "training_only", "pack_id": plan["pack_id"],
                "version": plan["version"], "locale": LOCALES[plan["language"]], "synthetic": synthetic,
                "total_bytes": total,
                # Trié par empreinte : l'ordre du lot source n'apparaît pas.
                "items": [packed[key] for key in sorted(packed)]}
        (staging / "pack.json").write_text(
            json.dumps(pack, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        staging.chmod(0o755)
        os.rename(staging, output)
    except BaseException:
        shutil.rmtree(staging, ignore_errors=True)
        raise
    return pack


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path, help="manifeste du lot (training_media_release)")
    parser.add_argument("plan", type=Path, help="textes affichés et clips associés")
    parser.add_argument("root", type=Path, help="dossier des médias du lot")
    parser.add_argument("output", type=Path, help="dossier du pack, qui ne doit pas exister")
    parser.add_argument("--training-only", action="store_true", required=True)
    args = parser.parse_args()
    ffmpeg, ffprobe = shutil.which("ffmpeg"), shutil.which("ffprobe")
    if not ffmpeg or not ffprobe:
        parser.error("ffmpeg et ffprobe requis")
    try:
        pack = build(json.loads(args.manifest.read_text(encoding="utf-8")),
                     json.loads(args.plan.read_text(encoding="utf-8")), args.root, args.output, ffprobe, ffmpeg)
    except (OSError, ValueError, KeyError, RecursionError) as exc:
        print(json.dumps({"status": "FAIL", "error": str(exc) if isinstance(exc, PackError) else type(exc).__name__}))
        return 1
    print(json.dumps({"status": "PASS", "published": False, "locale": pack["locale"],
                      "items": len(pack["items"]), "total_bytes": pack["total_bytes"]}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
