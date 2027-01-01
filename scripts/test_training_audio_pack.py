"""Pack audio d'entraînement : textes et sons fictifs, jamais officiels."""
import hashlib
import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import training_audio_pack as packer

REVIEWS = {k: {"status": "approved", "evidence": "fixture"}
           for k in ("technical", "pedagogical", "rights", "linguistic")}


class PackTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.base = Path(temporary.name)
        self.root = self.base / "medias"
        self.root.mkdir()
        self.output = self.base / "sortie" / "pack"
        self.assets = [self.asset(name) for name in ("q", "a", "b")]
        self.document = {"schema_version": 1, "scope": "training_only", "assets": self.assets}
        self.plan = {"pack_id": "essai-fictif", "version": 1, "language": "sus", "items": [
            {"text": "Question fictive ?", "options": ["Oui", "Non"],
             "clips": {"question": "q", "A": "a", "B": "b"}}]}
        patcher = mock.patch.object(packer, "qualify", return_value={"status": "PASS"})
        self.qualify = patcher.start()
        self.addCleanup(patcher.stop)

    def asset(self, name):
        path = self.root / f"{name}.wav"
        path.write_bytes(name.encode() * 50)
        return {"id": name, "version": 1, "kind": "audio", "language": "sus", "topic": "t", "path": path.name,
                "sha256": hashlib.sha256(path.read_bytes()).hexdigest(), "source": "fixture",
                "origin": "synthetic", "rights_reference": "fixture", "voice_rights_reference": "fixture",
                "official_exam_allowed": False, "reviews": REVIEWS}

    def build(self):
        return packer.build(self.document, self.plan, self.root, self.output, "ffprobe", "ffmpeg")

    def refused(self, code):
        with self.assertRaises(packer.PackError) as caught:
            self.build()
        self.assertEqual(str(caught.exception), code)
        self.assertFalse(self.output.exists())
        parent = self.output.parent
        self.assertEqual(list(parent.iterdir()) if parent.exists() else [], [])

    def test_pack_is_complete_exact_and_opaque(self):
        pack = self.build()
        self.assertEqual(pack["locale"], "sus-Latn")
        self.assertTrue(pack["synthetic"])
        raw = (self.output / "pack.json").read_text(encoding="utf-8")
        self.assertEqual(json.loads(raw), pack)
        for leak in ("Question", "Oui", "Non", "correct", "explanation", "fixture", ".wav.", "topic"):
            self.assertNotIn(leak, raw)
        names = {c["path"] for c in pack["items"][0]["clips"]}
        self.assertEqual({p.name for p in self.output.iterdir()}, names | {"pack.json"})
        for clip in pack["items"][0]["clips"]:
            data = (self.output / clip["path"]).read_bytes()
            self.assertEqual((hashlib.sha256(data).hexdigest(), len(data)), (clip["sha256"], clip["bytes"]))

    def test_text_key_matches_the_browser_value(self):
        # Même constante dans frontend/tests/e2e-offline/training-audio-pack.spec.ts.
        self.assertEqual(packer.text_key("Priorité à droite ?", ["Oui", "Non"]),
                         "e8eacd03d1059d3133a49bbddbe8b2af090c2c885d114f219271672b441b8eb8")

    def test_answer_key_or_extra_field_is_refused(self):
        for target in (self.plan, self.plan["items"][0]):
            for field in ("correct_answer", "explanation", "category"):
                target[field] = "A"
                self.refused("invalid_plan" if target is self.plan else "invalid_item")
                del target[field]

    def test_missing_option_audio_is_refused(self):
        del self.plan["items"][0]["clips"]["B"]
        self.refused("incomplete_clips")

    def test_wrong_language_kind_or_unknown_clip_is_refused(self):
        for field, value in (("language", "ff"), ("kind", "video"), ("id", "autre")):
            before = self.assets[1][field]
            self.assets[1][field] = value
            self.refused("clip_language_or_kind_mismatch")
            self.assets[1][field] = before

    def test_same_clip_for_two_options_is_refused(self):
        self.plan["items"][0]["clips"]["B"] = "a"
        self.refused("clip_used_twice")

    def test_unqualified_release_is_refused(self):
        self.qualify.return_value = {"status": "FAIL"}
        self.refused("release_not_qualified")

    def test_file_changed_after_qualification_is_refused(self):
        (self.root / "b.wav").write_bytes(b"autre")
        self.refused("copy_mismatch")

    def test_duplicates_limits_and_values_are_refused(self):
        self.plan["items"] *= 2
        self.refused("duplicate_item")
        self.plan["items"] = self.plan["items"][:1]
        with mock.patch.object(packer, "MAX_BYTES", 10):
            self.refused("pack_too_large")
        for field, value, code in (("version", 0, "invalid_version"), ("version", True, "invalid_version"),
                                   ("pack_id", "../x", "invalid_pack_id"), ("language", "ful", "invalid_language"),
                                   ("language", [], "invalid_language"), ("items", [], "invalid_items")):
            before = self.plan[field]
            self.plan[field] = value
            self.refused(code)
            self.plan[field] = before

    def test_existing_pack_is_never_overwritten(self):
        self.build()
        before = (self.output / "pack.json").read_bytes()
        with self.assertRaisesRegex(packer.PackError, "output_exists"):
            self.build()
        self.assertEqual((self.output / "pack.json").read_bytes(), before)


@unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg/FFprobe requis")
class RealFfmpegPackTests(unittest.TestCase):
    def test_from_tone_to_pack(self):
        with tempfile.TemporaryDirectory() as name:
            base = Path(name)
            root = base / "medias"
            root.mkdir()
            assets = []
            for index, clip in enumerate(("q", "a", "b")):
                path = root / f"{clip}.wav"
                subprocess.run([shutil.which("ffmpeg"), "-nostdin", "-v", "error", "-f", "lavfi", "-i",
                                f"sine=frequency={440 + 110 * index}:sample_rate=48000:duration=5", "-af",
                                "loudnorm=I=-19:TP=-1:LRA=7", "-y", str(path)], check=True)
                assets.append({
                    "id": clip, "version": 1, "kind": "audio", "language": "sus", "topic": "fixture",
                    "path": path.name, "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                    "source": "test tone", "origin": "synthetic", "rights_reference": "fixture",
                    "voice_rights_reference": "tone", "official_exam_allowed": False, "reviews": REVIEWS})
            document = {"schema_version": 1, "scope": "training_only", "assets": assets}
            plan = {"pack_id": "essai-fictif", "version": 1, "language": "sus", "items": [
                {"text": "Question fictive ?", "options": ["Oui", "Non"],
                 "clips": {"question": "q", "A": "a", "B": "b"}}]}
            tools = shutil.which("ffprobe"), shutil.which("ffmpeg")
            self.assertEqual(len(packer.build(document, plan, root, base / "pack", *tools)["items"]), 1)
            (root / "intrus.wav").write_bytes((root / "q.wav").read_bytes())
            with self.assertRaisesRegex(packer.PackError, "release_not_qualified"):
                packer.build(document, plan, root, base / "pack2", *tools)


if __name__ == "__main__":
    unittest.main()
