from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from training_voice_quality import assess

@unittest.skipUnless(shutil.which("ffmpeg"), "ffmpeg unavailable")
class VoiceQualityIntegration(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.ffmpeg = shutil.which("ffmpeg")

    def tone(self, name, filter_value):
        path = self.root / name
        subprocess.run([self.ffmpeg, "-nostdin", "-v", "error", "-f", "lavfi",
            "-i", "sine=frequency=440:sample_rate=48000:duration=5",
            "-af", filter_value, "-y", str(path)], check=True)
        return path

    def test_normalized_fixture(self):
        path = self.tone("normalized.wav", "loudnorm=I=-19:TP=-1:LRA=7")
        self.assertEqual(assess(path, self.ffmpeg)["status"], "PASS")

    def test_silence_rejected(self):
        path = self.tone("silent.wav", "volume=0")
        self.assertEqual(assess(path, self.ffmpeg)["status"], "FAIL")

    def test_corrupt_file_rejected(self):
        path = self.root / "broken.wav"
        path.write_bytes(b"not audio")
        self.assertEqual(assess(path, self.ffmpeg)["status"], "FAIL")

    def test_quiet_tone_rejected(self):
        path = self.tone("quiet.wav", "volume=0.01")
        self.assertEqual(assess(path, self.ffmpeg)["status"], "FAIL")
