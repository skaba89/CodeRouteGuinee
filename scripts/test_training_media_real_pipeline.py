"""Qualification de bout en bout sur médias synthétiques de test, jamais officiels."""
import hashlib
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

from training_media_batch import qualify

@unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg/FFprobe requis")
class RealTrainingPipelineTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.ffmpeg = shutil.which("ffmpeg")
        self.ffprobe = shutil.which("ffprobe")
        self.audio = self.root / "voice.wav"
        subprocess.run([self.ffmpeg, "-nostdin", "-v", "error", "-f", "lavfi",
            "-i", "sine=frequency=440:sample_rate=48000:duration=5",
            "-af", "loudnorm=I=-19:TP=-1:LRA=7", "-y", str(self.audio)], check=True)
        self.asset = {
            "id": "fixture-voice", "version": 1, "kind": "audio", "language": "fr",
            "topic": "fixture", "path": self.audio.name, "source": "synthetic test tone",
            "origin": "synthetic", "rights_reference": "test fixture only",
            "voice_rights_reference": "synthetic tone; no person's voice",
            "official_exam_allowed": False,
            "reviews": {key: {"status": "approved", "evidence": "test fixture only"}
                        for key in ("technical", "pedagogical", "rights", "linguistic")},
        }
        self.rehash()
        self.doc = {"schema_version": 1, "scope": "training_only", "assets": [self.asset]}

    def rehash(self):
        self.asset["sha256"] = hashlib.sha256(self.audio.read_bytes()).hexdigest()

    def run_pipeline(self):
        return qualify(self.doc, self.root, self.ffprobe, self.ffmpeg)

    def test_normalized_audio(self):
        report = self.run_pipeline()
        self.assertEqual(report["status"], "PASS", report)
        self.assertEqual(report["voice_metrics"][0]["status"], "PASS")

    def test_tampering(self):
        self.audio.write_bytes(b"tampered")
        self.assertEqual(self.run_pipeline()["stage"], "manifest")

    def test_corrupt_file_with_matching_hash(self):
        self.audio.write_bytes(b"invalid audio")
        self.rehash()
        report = self.run_pipeline()
        self.assertEqual(report["status"], "FAIL")
        self.assertIn("fixture-voice:decode_or_hash_failure", report["errors"])

    def test_silence_with_matching_hash(self):
        subprocess.run([self.ffmpeg, "-nostdin", "-v", "error", "-f", "lavfi",
            "-i", "anullsrc=r=48000:cl=mono", "-t", "5", "-y", str(self.audio)], check=True)
        self.rehash()
        report = self.run_pipeline()
        self.assertEqual(report["status"], "FAIL")
        self.assertIn("fixture-voice:voice_quality_failure", report["errors"])

    def test_missing_linguistic_review(self):
        del self.asset["reviews"]["linguistic"]
        self.assertEqual(self.run_pipeline()["stage"], "manifest")
