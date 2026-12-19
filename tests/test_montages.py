import json
import unittest
from itertools import groupby
from pathlib import Path


SITE = Path(__file__).resolve().parents[1] / "site"
MONTAGES = SITE / "montages"


class MontageTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.catalog = json.loads((MONTAGES / "catalog.json").read_text())

    def test_line_sources(self):
        for key, line in self.catalog["lines"].items():
            with self.subTest(line=key):
                self.assertRegex(line["videoId"], r"^[a-zA-Z0-9_-]{11}$")
                self.assertLess(line["in"], line["out"])
                if "file" in line:
                    self.assertTrue((SITE / line["file"]).is_file())
                    self.assertGreaterEqual(line["start"], 0)
                    self.assertAlmostEqual(
                        line["out"] - line["in"], line["end"] - line["start"], places=3
                    )

    def test_films_and_scripts_share_a_timeline(self):
        for film in self.catalog["cuts"]:
            with self.subTest(film=film["id"]):
                base = MONTAGES / film["id"]
                for suffix in (".mp4", ".jpg", ".txt"):
                    self.assertTrue(base.with_suffix(suffix).is_file())
                script = base.with_suffix(".txt").read_text()
                position = 0
                beats = []
                for beat, cues in groupby(film["cues"], key=lambda cue: cue["beat"]):
                    beats.append(beat)
                    voiced = False
                    for cue in cues:
                        line = self.catalog["lines"][cue["line"]]
                        self.assertIn(line["text"], script)
                        self.assertEqual(position, cue["frame"])
                        self.assertGreater(cue["frames"], 0)
                        position += cue["frames"]
                        voiced |= "file" in line
                    self.assertTrue(voiced, beat)
                self.assertEqual(beats, self.catalog["beats"])
                self.assertEqual(position + 36, film["frames"])  # 1.5 s end card at 24 fps
