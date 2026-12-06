import unittest
from pathlib import Path
from unittest.mock import patch
from training_media_batch import qualify

class BatchTests(unittest.TestCase):
    def setUp(self):
        self.asset = {"id":"voice", "version":1, "path":"voice.wav", "sha256":"a"*64, "kind":"audio"}
        self.doc = {"assets":[self.asset]}
        self.report = {"status":"PASS", "entries":[{"path":"voice.wav","status":"PASS","sha256":"a"*64,"streams":[{"codec_type":"audio"}]}]}

    @patch("training_media_batch.validate", return_value=["invalid_scope"])
    @patch("training_media_batch.audit")
    def test_manifest_failure_stops_decode(self, audit, validate):
        self.assertEqual(qualify({}, Path("."), "probe", "decode")["status"], "FAIL")
        audit.assert_not_called()

    @patch("training_media_batch.validate", return_value=[])
    def test_voice_failure(self, validate):
        with patch("training_media_batch.audit", return_value=self.report), patch("training_media_batch.assess", return_value={"status":"FAIL"}):
            self.assertEqual(qualify(self.doc, Path("."), "probe", "decode")["status"], "FAIL")

    @patch("training_media_batch.validate", return_value=[])
    def test_hash_mismatch(self, validate):
        self.report["entries"][0]["sha256"] = "b"*64
        with patch("training_media_batch.audit", return_value=self.report), patch("training_media_batch.assess") as assess:
            self.assertEqual(qualify(self.doc, Path("."), "probe", "decode")["status"], "FAIL")
            assess.assert_not_called()

    @patch("training_media_batch.validate", return_value=[])
    def test_success(self, validate):
        with patch("training_media_batch.audit", return_value=self.report), patch("training_media_batch.assess", return_value={"status":"PASS","lufs":-19}):
            self.assertEqual(qualify(self.doc, Path("."), "probe", "decode")["status"], "PASS")

    @patch("training_media_batch.validate", return_value=[])
    def test_undeclared_media_fails(self, validate):
        self.report["entries"].append({"path":"undeclared.mp4","status":"PASS","sha256":"b"*64,"streams":[{"codec_type":"video"}]})
        with patch("training_media_batch.audit", return_value=self.report), patch("training_media_batch.assess", return_value={"status":"PASS"}):
            report = qualify(self.doc, Path("."), "probe", "decode")
            self.assertEqual(report["status"], "FAIL")
            self.assertIn("undeclared_media:undeclared.mp4", report["errors"])
