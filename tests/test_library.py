"""Exercise the importer against a temporary copy, including the browser's own decoder."""
from base64 import b64decode
import gzip
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

from tools.library import SITE, plan, read_js

SAMPLE = {
    "id": "demo_000001",
    "title": "A sample interview",
    "channel": "Test recording",
    "people": ["Bridgit Mendler"],
    "companies": ["Northwood Space"],
    "segments": [
        {"start_s": 0, "duration_s": 2, "text": "Who is with us?"},
        {"start_s": 2, "duration_s": 3, "text": "My name is Sample Guest.",
         "speaker": "Sample Guest", "basis": "S"},
        {"start_s": 5, "duration_s": 1.5, "text": "Hello, everyone!",
         "speaker": "Sample Guest", "basis": "S"},
        {"start_s": 7, "duration_s": 1.5, "text": "Thanks for coming."}
    ]
}


class LibraryTest(unittest.TestCase):
    def test_invalid_records(self):
        for edits in [
            {"id": "bad"},
            {"id": "jHECsr9GCs8"},
            {"id": "f_QrAbqCEKQ"},
            {"id": "aONcyzqAUNw"},
            {"people": ["Unknown directory entry"]},
            {"segments": [dict(SAMPLE["segments"][0], speaker="Missing Evidence")]},
            {"segments": [dict(SAMPLE["segments"][0], duration_s=-1)]},
            {"segments": SAMPLE["segments"][::-1]},
        ]:
            with self.subTest(edits=edits), self.assertRaises(ValueError):
                plan({**SAMPLE, **edits})

    def test_roundtrip(self):
        with tempfile.TemporaryDirectory() as tmp:
            site = Path(tmp)
            (site / "transcripts").mkdir()
            for name in ("archive.js", "directory.js", "speaker-data.js", "library.bin", "speaker-map.bin"):
                shutil.copyfile(SITE / name, site / name)
            total = read_js(site / "archive.js", "archive")["stats"]["total"]
            updates = plan(SAMPLE, site)
            self.assertFalse(list((site / "transcripts").iterdir()))
            for path, data in updates.items():
                path.write_bytes(data)
            new = read_js(site / "archive.js", "archive")
            self.assertEqual(new["stats"]["total"], total + 1)
            self.assertIn(SAMPLE["id"], dict(new["firms"])["Northwood Space"])
            labels = json.loads(gzip.decompress((site / "speaker-map.bin").read_bytes()))
            [(a, b, key, why)] = labels["clips"][SAMPLE["id"]]
            names = read_js(site / "speaker-data.js", "speakerPilot")["names"]
            self.assertEqual((a, b, names[key], why), (4, 10, "Sample Guest", "S"))
            part = new["parts"][-1]
            delta = gzip.decompress(b64decode(part["search"]))
            header_end = 4 + int.from_bytes(delta[:4], "little")
            self.assertIn(["sample", 1], json.loads(delta[4:header_end]))
            raw = (site / "transcripts" / (part["file"] + ".bin")).read_bytes()
            node = """
              const fs=require('node:fs'), vm=require('node:vm');
              const read=vm.runInNewContext(fs.readFileSync(process.argv[1],'utf8')+'\\nreadPart',
                {TextDecoder,window:{}});
              const r=read(require('node:zlib').gunzipSync(fs.readFileSync(0)),JSON.parse(process.argv[2]));
              const doc=r.items[0];
              console.log(JSON.stringify([Array.from(doc.cues),Array.from(doc.tokens,k=>r.pool.words[k])]));
            """
            output = subprocess.check_output(["node", "-e", node, str(SITE / "extended.js"),
                                              json.dumps(part)], input=raw)
            cues, words = json.loads(output)
            self.assertEqual(cues, [0, 2000, 0, 2000, 3000, 4, 5000, 1500, 9, 7000, 1500, 11])
            self.assertEqual(" ".join(words[a:b+1]), "My name is Sample Guest. Hello, everyone!")
            with self.assertRaisesRegex(ValueError, "Already indexed"):
                plan(SAMPLE, site)


if __name__ == "__main__":
    unittest.main()
