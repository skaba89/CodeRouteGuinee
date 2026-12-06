"""Audit local en lecture seule des médias d'entraînement explicitement sélectionnés."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys

EXTENSIONS = {".webp", ".png", ".jpg", ".jpeg", ".mp4", ".webm", ".mp3", ".wav", ".ogg", ".opus", ".m4a"}

def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()

def inspect(path, root, probe, decoder, timeout):
    entry = {"path": path.relative_to(root).as_posix(), "status": "FAIL"}
    try:
        entry.update(size_bytes=path.stat().st_size, sha256=digest(path))
        if not entry["size_bytes"]:
            entry["error"] = "empty_file"
            return entry
        # Protocoles locaux uniquement ; aucune ressource distante.
        result = subprocess.run(
            [probe, "-v", "error", "-protocol_whitelist", "file,pipe",
             "-show_streams", "-show_format", "-of", "json", str(path)],
            capture_output=True, text=True, timeout=timeout, check=True,
        )
        metadata = json.loads(result.stdout)
        streams = [s for s in metadata.get("streams", []) if s.get("codec_type") in {"video", "audio"}]
        if not streams:
            entry["error"] = "no_av_stream"
            return entry
        expected = "audio" if path.suffix.lower() in {".mp3", ".wav", ".ogg", ".opus", ".m4a"} else "video"
        if not any(s.get("codec_type") == expected for s in streams):
            entry["error"] = "unexpected_stream_type"
            return entry
        entry["streams"] = [{k: s[k] for k in ("codec_type", "codec_name", "width", "height", "sample_rate", "channels") if k in s} for s in streams]
        entry["duration_seconds"] = metadata.get("format", {}).get("duration")
        subprocess.run(
            [decoder, "-nostdin", "-v", "error", "-xerror", "-protocol_whitelist", "file,pipe",
             "-i", str(path), "-map", "0:v?", "-map", "0:a?", "-f", "null", "-"],
            capture_output=True, timeout=timeout, check=True,
        )
        entry["status"] = "PASS"
    except (OSError, ValueError, subprocess.SubprocessError) as exc:
        entry["error"] = type(exc).__name__
    return entry

def audit(root, probe, decoder, timeout=120):
    root = root.resolve(strict=True)
    if not root.is_dir():
        raise ValueError("directory required")
    entries = []
    hashes = {}
    for path in sorted(root.rglob("*")):
        if path.suffix.lower() not in EXTENSIONS:
            continue
        if path.is_symlink() or not path.is_file() or not path.resolve().is_relative_to(root):
            entries.append({"path": path.relative_to(root).as_posix(), "status": "FAIL", "error": "unsafe_path"})
            continue
        entry = inspect(path, root, probe, decoder, timeout)
        entries.append(entry)
        if entry.get("sha256"):
            hashes.setdefault(entry["sha256"], []).append(entry["path"])
    failures = sum(e["status"] != "PASS" for e in entries)
    return {"scope": "training_demo_only", "technical_only": True, "count": len(entries),
            "failures": failures, "duplicates": [v for v in hashes.values() if len(v) > 1],
            "status": "PASS" if entries and not failures else "FAIL", "entries": entries}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="Dossier local dédié aux médias de démonstration/entraînement")
    parser.add_argument("--training-only", action="store_true", required=True, help="Confirme l’absence de banque officielle")
    parser.add_argument("--timeout", type=int, default=120)
    args = parser.parse_args()
    probe, decoder = shutil.which("ffprobe"), shutil.which("ffmpeg")
    if not probe or not decoder or args.timeout < 1:
        parser.error("ffprobe et ffmpeg requis ; timeout positif")
    try:
        report = audit(args.directory, probe, decoder, args.timeout)
    except (OSError, ValueError) as exc:
        print(json.dumps({"status": "FAIL", "error": type(exc).__name__}))
        return 2
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if report["status"] == "PASS" else 1

if __name__ == "__main__":
    sys.exit(main())
