import hashlib
import tempfile
import unittest
from pathlib import Path
from training_media_release import validate

class ReleaseManifestTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        (self.root / "sample.wav").write_bytes(b"synthetic test fixture")
        self.asset = {
            "id": "sample", "version": 1, "kind": "audio", "language": "ff",
            "path": "sample.wav", "sha256": hashlib.sha256(b"synthetic test fixture").hexdigest(),
            "official_exam_allowed": False, "topic": "training", "source": "fixture",
            "origin": "recorded", "rights_reference": "fixture-rights",
            "reviews": {key: {"status": "approved", "evidence": "fixture-only"} for key in ("technical","pedagogical","rights","linguistic")}
        }
        self.doc = {"schema_version": 1, "scope": "training_only", "assets": [self.asset]}

    def test_valid(self):
        self.assertEqual(validate(self.doc, self.root), [])

    def test_tampering(self):
        (self.root / "sample.wav").write_bytes(b"changed")
        self.assertIn("asset[0]:sha256_mismatch", validate(self.doc, self.root))

    def test_no_official(self):
        self.asset["official_exam_allowed"] = True
        self.assertIn("asset[0]:official_use_forbidden", validate(self.doc, self.root))

    def test_missing_linguistic_review(self):
        del self.asset["reviews"]["linguistic"]
        self.assertIn("asset[0]:missing_approval_linguistic", validate(self.doc, self.root))

    def test_synthetic_voice_requires_rights(self):
        self.asset["origin"] = "synthetic"
        self.assertIn("asset[0]:missing_voice_rights", validate(self.doc, self.root))

    def test_path_traversal(self):
        self.asset["path"] = "../sample.wav"
        self.assertIn("asset[0]:unsafe_path", validate(self.doc, self.root))

    def test_duplicate(self):
        self.doc["assets"].append(dict(self.asset))
        self.assertIn("asset[1]:duplicate_version", validate(self.doc, self.root))

    def test_empty_fails(self):
        self.doc["assets"] = []
        self.assertIn("empty_or_invalid_assets", validate(self.doc, self.root))

    def test_malformed_kind(self):
        self.asset["kind"] = []
        self.assertIn("asset[0]:invalid_kind", validate(self.doc, self.root))
