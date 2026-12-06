"""Qualification combinée des médias pédagogiques, sans publication."""
import argparse
import json
from pathlib import Path
import shutil
import sys
from media_quality_audit import audit
from training_media_release import validate
from training_voice_quality import assess

def qualify(document, root, ffprobe, ffmpeg):
    errors = validate(document, root)
    if errors:
        return {"status": "FAIL", "stage": "manifest", "errors": errors}
    report = audit(root, ffprobe, ffmpeg)
    decoded = {entry["path"]: entry for entry in report["entries"]}
    voices = []
    errors = []
    declared = {Path(asset["path"]).as_posix() for asset in document["assets"]}
    for path in sorted(set(decoded) - declared):
        errors.append(f"undeclared_media:{path}")
    for asset in document["assets"]:
        path = Path(asset["path"]).as_posix()
        entry = decoded.get(path)
        if not entry or entry["status"] != "PASS" or entry.get("sha256") != asset["sha256"]:
            errors.append(f"{asset['id']}:decode_or_hash_failure")
            continue
        expected = "audio" if asset["kind"] == "audio" else "video"
        if not any(s.get("codec_type") == expected for s in entry.get("streams", [])):
            errors.append(f"{asset['id']}:stream_type_mismatch")
            continue
        if asset["kind"] == "audio":
            voice = assess(root / path, ffmpeg)
            voices.append({"id": asset["id"], "version": asset["version"], **voice})
            if voice["status"] != "PASS":
                errors.append(f"{asset['id']}:voice_quality_failure")
    if report["status"] != "PASS":
        errors.append("directory_audit_failed")
    return {"status": "FAIL" if errors else "PASS", "scope": "training_only",
            "technical_only": True, "assets": len(document["assets"]),
            "errors": errors, "voice_metrics": voices, "directory_audit": report}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("root", type=Path)
    parser.add_argument("--training-only", action="store_true", required=True)
    args = parser.parse_args()
    ffmpeg, ffprobe = shutil.which("ffmpeg"), shutil.which("ffprobe")
    if not ffmpeg or not ffprobe:
        parser.error("ffmpeg et ffprobe requis")
    try:
        report = qualify(json.loads(args.manifest.read_text(encoding="utf-8")), args.root, ffprobe, ffmpeg)
    except (OSError, ValueError, RuntimeError) as exc:
        report = {"status": "FAIL", "error": type(exc).__name__}
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return int(report["status"] != "PASS")

if __name__ == "__main__":
    sys.exit(main())
