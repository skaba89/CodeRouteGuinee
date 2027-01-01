"""Real Ed25519 and FFmpeg fixtures; never language validation or production material."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest import mock

import training_audio_pack as base
import training_audio_signed_pack as signed

OPENSSL, FFMPEG, FFPROBE = [shutil.which(tool) for tool in ("openssl", "ffmpeg", "ffprobe")]
REVIEWS = {k: {"status": "approved", "evidence": "synthetic fixture, not a real review"}
           for k in ("technical", "pedagogical", "rights", "linguistic")}


@unittest.skipUnless(OPENSSL and FFMPEG and FFPROBE, "Local OpenSSL and FFmpeg/FFprobe required")
class SignedPackTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.temporary.cleanup)
        cls.source = Path(cls.temporary.name)
        cls.media = cls.source / "media"
        cls.media.mkdir()
        assets = []
        for index, name in enumerate(("q", "a", "b")):
            path = cls.media / f"{name}.wav"
            subprocess.run([FFMPEG, "-nostdin", "-v", "error", "-f", "lavfi", "-i",
                            f"sine=frequency={440 + 110 * index}:sample_rate=48000:duration=5",
                            "-af", "loudnorm=I=-19:TP=-1:LRA=7", str(path)], check=True)
            assets.append({"id": name, "version": 1, "kind": "audio", "language": "sus", "topic": "fixture",
                           "path": path.name, "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                           "source": "test tone", "origin": "synthetic", "rights_reference": "fixture",
                           "voice_rights_reference": "tone", "official_exam_allowed": False, "reviews": REVIEWS})
        cls.document = {"schema_version": 1, "scope": "training_only", "assets": assets}
        cls.plan = {"pack_id": "test-fixture", "version": 2, "language": "sus", "items": [
            {"text": "Question fictive ?", "options": ["Oui", "Non"], "clips": {"question": "q", "A": "a", "B": "b"}}]}
        for name in ("correct", "wrong"):
            private = cls.source / f"{name}.key"
            public = cls.source / f"{name}.pub"
            subprocess.run([OPENSSL, "genpkey", "-algorithm", "Ed25519", "-out", str(private)], check=True)
            private.chmod(0o600)
            subprocess.run([OPENSSL, "pkey", "-in", str(private), "-pubout", "-out", str(public)], check=True)
        cls.private, cls.public = cls.source / "correct.key", cls.source / "correct.pub"
        cls.verified = cls.source / "verified"
        signed.build_signed(cls.document, cls.plan, cls.media, cls.verified, cls.private, cls.public,
                            OPENSSL, FFPROBE, FFMPEG, min_version=2)

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.output = Path(self.tmp.name) / "pack"
        shutil.copytree(self.verified, self.output)

    def verify(self, **kwargs):
        return signed.verify(self.output, kwargs.get("key", self.public), OPENSSL,
                             min_version=kwargs.get("min_version", 2), locale=kwargs.get("locale", "sus-Latn"))

    def test_real_build_and_verification(self):
        result = self.verify()
        self.assertEqual(result["version"], 2)
        self.assertTrue(result["synthetic"])
        self.assertEqual((self.output / "pack.sig").stat().st_size, 64)
        self.assertEqual(json.loads((self.output / "pack.json").read_text()), result)
        self.assertFalse(any(p.suffix == ".key" for p in self.output.iterdir()))

    def test_changed_manifest_invalidates_signature(self):
        path = self.output / "pack.json"
        path.write_bytes(path.read_bytes() + b" ")
        with self.assertRaisesRegex(base.PackError, "signature_operation_failed"):
            self.verify()

    def test_changed_media_invalidates_verified_pack(self):
        clip = next(self.output.glob("*.wav"))
        with clip.open("r+b") as stream:
            stream.write(b"BAD!")
        with self.assertRaisesRegex(base.PackError, "clip_hash_mismatch"):
            self.verify()

    def test_wrong_key_is_refused(self):
        with self.assertRaisesRegex(base.PackError, "signature_operation_failed"):
            self.verify(key=self.source / "wrong.pub")

    def test_older_or_other_locale_refused(self):
        for kwargs in ({"min_version": 3}, {"locale": "fuf-Latn"}):
            with self.assertRaisesRegex(base.PackError, "invalid_pack_identity"):
                self.verify(**kwargs)

    def test_unexpected_file_refused(self):
        (self.output / "stray.txt").write_text("extra")
        with self.assertRaisesRegex(base.PackError, "unexpected_pack_content"):
            self.verify()

    def test_no_overwrite(self):
        with self.assertRaisesRegex(base.PackError, "output_exists"):
            signed.build_signed(self.document, self.plan, self.media, self.output, self.private, self.public,
                                OPENSSL, FFPROBE, FFMPEG, min_version=2)

    def test_signature_failure_no_output(self):
        target = self.output.parent / "new"
        # Existing fixture builder remains qualified; fail only at actual signature verification.
        with mock.patch.object(signed, "build", return_value={"version": 2, "locale": "sus-Latn"}) as builder:
            def fake_build(*args):
                shutil.copytree(self.verified, args[3])
                return builder.return_value
            builder.side_effect = fake_build
            with self.assertRaisesRegex(base.PackError, "signature_operation_failed"):
                signed.build_signed(self.document, self.plan, self.media, target, self.private,
                                    self.source / "wrong.pub", OPENSSL, FFPROBE, FFMPEG, min_version=2)
        self.assertFalse(target.exists())
        self.assertFalse(list(target.parent.glob(".signed-pack-*")))

    def test_unqualified_input_refused_without_signature(self):
        target = self.output.parent / "bad"
        bad = copy.deepcopy(self.document)
        bad["assets"][0]["reviews"]["rights"]["status"] = "pending"
        with self.assertRaisesRegex(base.PackError, "release_not_qualified"):
            signed.build_signed(bad, self.plan, self.media, target, self.private, self.public,
                                OPENSSL, FFPROBE, FFMPEG, min_version=2)
        self.assertFalse(target.exists())


if __name__ == "__main__":
    unittest.main()
