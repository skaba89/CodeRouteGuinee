"""Qualification technique locale des voix d'entraînement, sans envoi réseau."""
import argparse
import json
import math
from pathlib import Path
import re
import shutil
import subprocess
import sys

AUDIO = {".wav", ".mp3", ".m4a", ".aac", ".opus", ".ogg", ".flac"}
def assess(path, ffmpeg, timeout=120):
    result = {"file": path.name, "status": "FAIL"}
    try:
        if path.is_symlink() or not path.is_file() or path.suffix.lower() not in AUDIO:
            raise ValueError("invalid_audio_file")
        run = subprocess.run([ffmpeg, "-nostdin", "-hide_banner", "-v", "info",
            "-protocol_whitelist", "file,pipe", "-xerror", "-i", str(path.resolve()),
            "-map", "0:a:0", "-vn", "-af", "loudnorm=I=-19:TP=-1:LRA=7:print_format=json",
            "-f", "null", "-"], capture_output=True, text=True, timeout=timeout, check=True)
        blocks = re.findall(r"\{[^{}]*\}", run.stderr, re.S)
        data = next((json.loads(block) for block in reversed(blocks) if '"input_i"' in block), None)
        if data is None:
            raise ValueError("missing_loudness_metrics")
        loudness, peak = float(data["input_i"]), float(data["input_tp"])
        if not math.isfinite(loudness) or not math.isfinite(peak):
            raise ValueError("nonfinite_loudness")
        result.update(lufs=loudness, true_peak_dbtp=peak)
        result["status"] = "PASS" if -21 <= loudness <= -17 and peak <= -1 else "FAIL"
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as exc:
        result["error"] = type(exc).__name__
    return result

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path)
    parser.add_argument("--training-only", action="store_true", required=True)
    args = parser.parse_args()
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        parser.error("ffmpeg requis")
    result = assess(args.file, ffmpeg)
    print(json.dumps(result, ensure_ascii=False))
    return int(result["status"] != "PASS")

if __name__ == "__main__":
    sys.exit(main())
