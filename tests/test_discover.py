"""Exercise candidate discovery using a small local library and fixture feeds."""
from concurrent.futures import ThreadPoolExecutor
import fcntl
import gzip
from io import BytesIO
import json
import os
from pathlib import Path
import subprocess
import tempfile
from threading import Event
import unittest
from unittest.mock import Mock, patch

from tools.discover import CHANNEL_IDS, EXTERNAL_REF, FEED, discover, main, pending_queue_path, person_roster
from tools.library import js

ARCHIVED = "archive_001"
CORE = "core_000001"
SUPPLEMENT = "north_00001"
PENDING = "pending_001"
NEW = "latest_0001"
LATER = "later_00001"
PROVIDER = "treg_000001"


def atom(*ids):
    entries = "".join(f"<entry><yt:videoId>{vid}</yt:videoId>"
                      "<title>A &amp; B</title></entry>" for vid in ids)
    return BytesIO(('<feed xmlns="http://www.w3.org/2005/Atom" '
                    'xmlns:yt="http://www.youtube.com/xml/schemas/2015">'
                    f"<title>Test channel</title>{entries}</feed>").encode())


class DiscoveryTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.site = Path(tmp.name) / "site"
        self.site.mkdir()
        self.git("init", "--quiet")
        self.pending = Path(tmp.name) / "local" / "pending-candidates.json"
        (self.site / "directory.js").write_bytes(js("coverage", {"people": [
            ["A Founder", "Founder", ["Company"], 0],
            ["A Partner", "General partner", ["a16z"], 1],
            ["Another Investor", "Investment team", ["a16z"], 3],
        ]}))
        (self.site / "archive.js").write_bytes(js("archive", {"parts": [{"docs": [[ARCHIVED]]}]}))
        (self.site / "library.bin").write_bytes(gzip.compress(json.dumps({CORE: {}}).encode()))
        (self.site / "northwood.js").write_text(f"db.{SUPPLEMENT}={{}};tracks.{SUPPLEMENT}=[];", encoding="utf-8")

    def git(self, *args):
        env = dict(os.environ, GIT_AUTHOR_NAME="Test", GIT_AUTHOR_EMAIL="test@example.com",
                   GIT_COMMITTER_NAME="Test", GIT_COMMITTER_EMAIL="test@example.com")
        subprocess.run(["git", *args], cwd=self.site.parent, env=env, check=True, capture_output=True)

    def test_roster_contains_founders_and_general_partners(self):
        self.assertEqual(person_roster(self.site), {"A Founder": "Founder", "A Partner": "General partner"})

    def test_dedupes_across_feeds_library_and_pending_on_each_run(self):
        channels = CHANNEL_IDS[:2]
        items = {channels[0]: (ARCHIVED, CORE, SUPPLEMENT, PENDING, NEW), channels[1]: (NEW,)}
        self.pending.parent.mkdir()
        existing = {"id": PENDING, "title": "Awaiting review", "channel": "Other channel"}
        self.pending.write_text(json.dumps([existing]), encoding="utf-8")

        with patch("tools.discover.urlopen", side_effect=lambda url, **_: atom(*items[url[len(FEED):]])):
            candidate = {"id": NEW, "title": "A & B", "channel": "Test channel"}
            self.assertEqual(discover(self.site, self.pending, channels), [candidate])
            self.assertEqual(json.loads(self.pending.read_text()), [existing, candidate])
            before = self.pending.stat().st_mtime_ns
            self.assertEqual(discover(self.site, self.pending, channels), [])
            self.assertEqual(self.pending.stat().st_mtime_ns, before)
            items[channels[1]] = (LATER, NEW)
            self.assertEqual([r["id"] for r in discover(self.site, self.pending, channels)], [LATER])

    def test_provider_hook_is_opt_in_and_shares_dedupe(self):
        channels = CHANNEL_IDS[:1]
        provider = Mock(return_value=[
            {"id": NEW, "title": "Duplicate", "channel": "Test channel"},
            {"id": PROVIDER, "title": "Partner interview", "channel": "Other channel"},
        ])
        with patch("tools.discover.urlopen", return_value=atom(NEW)) as fetch:
            new = discover(self.site, self.pending, channels, treg_candidates=provider)
        fetch.assert_called_once_with(FEED + channels[0], timeout=20)
        provider.assert_called_once_with({"A Founder": "Founder", "A Partner": "General partner"}, channels)
        self.assertEqual([(r["id"], r["title"]) for r in new], [(NEW, "A & B"), (PROVIDER, "Partner interview")])
        self.assertEqual(json.loads(self.pending.read_text()), new)

    def test_overlapping_runs_preserve_both_batches(self):
        first_feed = Event()
        release_feed = Event()
        first, second = CHANNEL_IDS[:2]

        def fetch(url, **_):
            if url == FEED + first:
                first_feed.set()
                self.assertTrue(release_feed.wait(5))
                return atom(NEW)
            return atom(NEW, LATER)

        with patch("tools.discover.urlopen", side_effect=fetch), ThreadPoolExecutor(2) as pool:
            first_run = pool.submit(discover, self.site, self.pending, [first])
            try:
                self.assertTrue(first_feed.wait(5))
                second_run = pool.submit(discover, self.site, self.pending, [second])
                lock_path = self.pending.with_name(self.pending.name + ".lock")
                with lock_path.open("a") as lock, self.assertRaises(BlockingIOError):
                    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            finally:
                release_feed.set()
            self.assertEqual([r["id"] for r in first_run.result(timeout=5)], [NEW])
            self.assertEqual([r["id"] for r in second_run.result(timeout=5)], [LATER])
        self.assertEqual([r["id"] for r in json.loads(self.pending.read_text())], [NEW, LATER])

    def test_dedupes_against_explicit_and_default_git_refs(self):
        paths = {p.name: p.read_bytes() for p in self.site.iterdir()}
        (self.site / "archive.js").write_bytes(js("archive", {"parts": [{"docs": [[NEW]]}]}))
        (self.site / "library.bin").write_bytes(gzip.compress(json.dumps({LATER: {}}).encode()))
        (self.site / "northwood.js").write_text(f"db.{PROVIDER}={{}};", encoding="utf-8")
        self.git("add", "site")
        self.git("commit", "--quiet", "-m", "External interview fixtures")
        for name, data in paths.items():
            (self.site / name).write_bytes(data)

        with patch("tools.discover.urlopen", return_value=atom(NEW, LATER, PROVIDER)):
            self.assertEqual(discover(self.site, self.pending, CHANNEL_IDS[:1], known_refs=["HEAD"]), [])
        self.git("update-ref", EXTERNAL_REF, "HEAD")
        with patch("tools.discover.urlopen", return_value=atom(NEW, LATER, PROVIDER, PENDING)):
            new = discover(self.site, self.pending, CHANNEL_IDS[:1])
        self.assertEqual([r["id"] for r in new], [PENDING])

    def test_shared_queue_from_env_is_read_written_and_locked(self):
        shared = self.site.parent / "memory" / "files" / "soundbites" / "pending-candidates.json"
        shared.parent.mkdir(parents=True)
        shared.write_text(json.dumps([{"id": PENDING}]), encoding="utf-8")
        with patch.dict(os.environ, SOUNDBITES_PENDING=str(shared)), patch(
            "tools.discover.urlopen", return_value=atom(PENDING, NEW)
        ):
            queued = discover(self.site, channel_ids=CHANNEL_IDS[:1])
        self.assertEqual([r["id"] for r in queued], [NEW])
        self.assertEqual([r["id"] for r in json.loads(shared.read_text())], [PENDING, NEW])
        self.assertTrue(shared.with_suffix(".json.lock").is_file())
        self.assertFalse(self.pending.exists())

    def test_cli_pending_overrides_env_and_unset_env_uses_local_path(self):
        with patch.dict(os.environ, SOUNDBITES_PENDING=""), patch("tools.discover.PENDING", self.pending):
            self.assertEqual(pending_queue_path(), self.pending)
        explicit = self.site.parent / "override.json"
        with patch.dict(os.environ, SOUNDBITES_PENDING=str(self.pending)), patch(
            "sys.argv", ["discover", "--pending", str(explicit)]
        ), patch("tools.discover.discover", return_value=[]) as run, patch("builtins.print"):
            main()
        run.assert_called_once_with(pending_path=explicit, channel_ids=CHANNEL_IDS, known_refs=[])

    def test_bad_feed_does_not_overwrite_pending(self):
        self.pending.parent.mkdir()
        self.pending.write_text("[]", encoding="utf-8")
        with patch("tools.discover.urlopen", side_effect=[atom(NEW), atom("too-short")]):
            with self.assertRaisesRegex(ValueError, "Invalid YouTube ID"):
                discover(self.site, self.pending, CHANNEL_IDS[:2])
        self.assertEqual(self.pending.read_text(), "[]")
