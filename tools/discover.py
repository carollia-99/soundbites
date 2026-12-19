"""Queue new a16z YouTube candidates without downloading captions."""
import argparse
import fcntl
import gzip
import json
import re
from itertools import chain
from pathlib import Path
from urllib.request import urlopen
from xml.etree import ElementTree

from tools.library import SITE, read_js, require

CHANNEL_IDS = (
    "UC9cn0TuPq4dnbTY-CBsm8XA",  # a16z
    "UCTHq3W46BiAYjKUYZq2qm-Q",  # a16z Frontier
    "UCQ1VQj-37kl2yS_VUhfQHsw",  # a16z Deep Dives
    "UCPdgWSq2K1lTEVOg2v98NMA",  # a16z Bio & Health
    "UCp-aroxb6hOKPQGyGp0c3Dw",  # speedrun
)
PENDING = SITE.parent / "local" / "pending-candidates.json"
FEED = "https://www.youtube.com/feeds/videos.xml?channel_id="
NS = {"atom": "http://www.w3.org/2005/Atom", "yt": "http://www.youtube.com/xml/schemas/2015"}
VIDEO_ID = r"[a-zA-Z0-9_-]{11}"


def person_roster(site):
    directory = read_js(site / "directory.js", "coverage")
    return {name: role for name, role, *_ in directory["people"]
            if role in ("Founder", "General partner")}


def indexed_ids(site):
    archive = read_js(site / "archive.js", "archive")
    core = json.loads(gzip.decompress((site / "library.bin").read_bytes()))
    supplement = (site / "northwood.js").read_text(encoding="utf-8")
    extra = re.findall(rf"(?:^|;)\s*db\.({VIDEO_ID})\s*=", supplement)
    require(extra, "No supplemental video IDs found in northwood.js")
    return {doc[0] for part in archive["parts"] for doc in part["docs"]} | core.keys() | set(extra)


def feed_candidates(channel_id):
    with urlopen(FEED + channel_id, timeout=20) as response:
        root = ElementTree.parse(response).getroot()
    require(root.tag == f"{{{NS['atom']}}}feed", f"Expected an Atom feed for {channel_id}")
    channel = root.findtext("atom:title", namespaces=NS)
    for entry in root.findall("atom:entry", NS):
        yield {
            "id": entry.findtext("yt:videoId", namespaces=NS),
            "title": entry.findtext("atom:title", namespaces=NS),
            "channel": channel,
        }


def candidate_id(candidate):
    vid = candidate["id"]
    require(isinstance(vid, str) and re.fullmatch(VIDEO_ID, vid), f"Invalid YouTube ID: {vid!r}")
    return vid


def discover(site=SITE, pending_path=PENDING, channel_ids=CHANNEL_IDS, *, treg_candidates=None):
    """Queue unseen candidates. Optional provider: callable(roster, channel_ids) -> candidate records."""
    roster = person_roster(site)
    seen = indexed_ids(site)
    pending_path.parent.mkdir(parents=True, exist_ok=True)
    lock_path = pending_path.with_name(pending_path.name + ".lock")
    with lock_path.open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        try:
            pending = json.loads(pending_path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            pending = []
        require(isinstance(pending, list), "Expected a list of pending candidates")
        seen.update(candidate_id(candidate) for candidate in pending)
        channel_ids = tuple(channel_ids)
        feeds = chain.from_iterable(feed_candidates(channel_id) for channel_id in channel_ids)
        provider = treg_candidates(roster, channel_ids) if treg_candidates is not None else ()
        new = []
        for candidate in chain(feeds, provider):
            vid = candidate_id(candidate)
            if vid not in seen:
                seen.add(vid)
                new.append(candidate)

        if new:
            temp = pending_path.with_name(pending_path.name + ".tmp")
            temp.write_text(json.dumps(pending + new, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            temp.replace(pending_path)
    return new


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pending", type=Path, default=PENDING, help="Local candidate queue path")
    parser.add_argument("--channel-id", action="append", help="Use these YouTube channels instead of defaults")
    args = parser.parse_args()
    if args.channel_id and any(not re.fullmatch(r"UC[a-zA-Z0-9_-]{22}", cid) for cid in args.channel_id):
        parser.error("Use YouTube channel IDs starting with UC")
    try:
        new = discover(pending_path=args.pending, channel_ids=args.channel_id or CHANNEL_IDS)
    except (OSError, ValueError, KeyError, TypeError, ElementTree.ParseError) as exc:
        parser.error(str(exc))
    print(f"Queued {len(new)} new candidate(s) in {args.pending}")
    for candidate in new:
        print(candidate["id"])


if __name__ == "__main__":
    main()
