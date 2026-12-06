"""Tests autonomes : python -m unittest discover -s scripts -p 'test_media_quality_audit.py'."""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import subprocess

from media_quality_audit import audit

class MediaAuditTests(unittest.TestCase):
    def test_empty_directory_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(audit(Path(tmp), "probe", "decode")["status"], "FAIL")

    def test_empty_file_fails_without_decoder(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "empty.mp4").touch()
            with patch("media_quality_audit.subprocess.run") as run:
                report = audit(root, "probe", "decode")
                run.assert_not_called()
            self.assertEqual(report["failures"], 1)

    def test_duplicate_and_success(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for name in ("a.webp", "b.webp"):
                (root / name).write_bytes(b"fixture")
            probe = subprocess.CompletedProcess([], 0, stdout='{"streams":[{"codec_type":"video","codec_name":"webp"}]}')
            decode = subprocess.CompletedProcess([], 0)
            with patch("media_quality_audit.subprocess.run", side_effect=[probe, decode, probe, decode]):
                report = audit(root, "probe", "decode")
            self.assertEqual(report["status"], "PASS")
            self.assertEqual(report["duplicates"], [["a.webp", "b.webp"]])

    def test_decode_failure(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "broken.mp4").write_bytes(b"fixture")
            probe = subprocess.CompletedProcess([], 0, stdout='{"streams":[{"codec_type":"video"}]}')
            with patch("media_quality_audit.subprocess.run", side_effect=[probe, subprocess.CalledProcessError(1, ["decode"])]):
                report = audit(root, "probe", "decode")
            self.assertEqual(report["status"], "FAIL")

    def test_symlink_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "target.txt").write_bytes(b"fixture")
            (root / "link.mp4").symlink_to(root / "target.txt")
            with patch("media_quality_audit.subprocess.run") as run:
                report = audit(root, "probe", "decode")
                run.assert_not_called()
            self.assertEqual(report["entries"][0]["error"], "unsafe_path")
