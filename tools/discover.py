"""Queue new a16z YouTube candidates without downloading captions."""
import argparse
import fcntl
import gzip
import json
import os
import re
from itertools import chain
from pathlib import Path
import subprocess
from urllib.request import urlopen
from xml.etree import ElementTree

from tools.library import SITE, parse_js, read_js, require

CHANNEL_IDS = (
    "UC9cn0TuPq4dnbTY-CBsm8XA",  # a16z
    "UCTHq3W46BiAYjKUYZq2qm-Q",  # a16z Frontier
    "UCQ1VQj-37kl2yS_VUhfQHsw",  # a16z Deep Dives
    "UCPdgWSq2K1lTEVOg2v98NMA",  # a16z Bio & Health
    "UCp-aroxb6hOKPQGyGp0c3Dw",  # speedrun
)
PENDING = SITE.parent / "local" / "pending-candidates.json"
EXTERNAL_REF = "refs/remotes/origin/feature/external-interviews"
FEED = "https://www.youtube.com/feeds/videos.xml?channel_id="
NS = {"atom": "http://www.w3.org/2005/Atom", "yt": "http://www.youtube.com/xml/schemas/2015"}
VIDEO_ID = r"[a-zA-Z0-9_-]{11}"


def person_roster(site):
    directory = read_js(site / "directory.js", "coverage")
    return {name: role for name, role, *_ in directory["people"]
            if role in ("Founder", "General partner")}


def index_ids(read_file, source):
    archive = parse_js(read_file("archive.js").decode("utf-8"), "archive", f"{source}/archive.js")
    core = json.loads(gzip.decompress(read_file("library.bin")))
    supplement = read_file("northwood.js").decode("utf-8")
    extra = re.findall(rf"(?:^|;)\s*db\.({VIDEO_ID})\s*=", supplement)
    require(extra, f"No supplemental video IDs found in {source}/northwood.js")
    return {doc[0] for part in archive["parts"] for doc in part["docs"]} | core.keys() | set(extra)


def git_output(repo, *args, missing_ok=False):
    result = subprocess.run(["git", "-C", str(repo), *args], capture_output=True)
    if missing_ok and result.returncode == 1:
        return None
    require(result.returncode == 0, f"git {' '.join(args)}: {result.stderr.decode().strip()}")
    return result.stdout


def indexed_ids(site, known_refs=()):
    seen = index_ids(lambda name: (site / name).read_bytes(), site)
    refs = [(EXTERNAL_REF, True)] + [(ref, False) for ref in known_refs]
    commits = set()
    for ref, optional in refs:
        resolved = git_output(site.parent, "rev-parse", "--verify", "--quiet", "--end-of-options",
                              ref + "^{commit}", missing_ok=optional)
        if resolved is None:
            continue
        commit = resolved.decode().strip()
        if commit not in commits:
            prefix = f"{commit}:{site.name}/"
            seen.update(index_ids(lambda name: git_output(site.parent, "show", "--no-textconv", prefix + name),
                                  f"{ref}:{site.name}"))
            commits.add(commit)
    return seen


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


def pending_queue_path(explicit=None):
    if explicit is not None:
        return explicit
    return Path(os.environ.get("SOUNDBITES_PENDING") or PENDING).expanduser()


def discover(site=SITE, pending_path=None, channel_ids=CHANNEL_IDS, *, known_refs=(), treg_candidates=None):
    """Queue unseen candidates. Optional provider: callable(roster, channel_ids) -> candidate records."""
    roster = person_roster(site)
    seen = indexed_ids(site, known_refs)
    pending_path = pending_queue_path(pending_path)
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
    parser.add_argument("--pending", type=Path, help="Candidate queue path (overrides SOUNDBITES_PENDING)")
    parser.add_argument("--channel-id", action="append", help="Use these YouTube channels instead of defaults")
    parser.add_argument("--known-ref", action="append", default=[], help="Also dedupe against this local Git ref")
    args = parser.parse_args()
    if args.channel_id and any(not re.fullmatch(r"UC[a-zA-Z0-9_-]{22}", cid) for cid in args.channel_id):
        parser.error("Use YouTube channel IDs starting with UC")
    try:
        pending_path = pending_queue_path(args.pending)
        new = discover(pending_path=pending_path, channel_ids=args.channel_id or CHANNEL_IDS,
                       known_refs=args.known_ref)
    except (OSError, ValueError, KeyError, TypeError, ElementTree.ParseError) as exc:
        parser.error(str(exc))
    print(f"Queued {len(new)} new candidate(s) in {pending_path}")
    for candidate in new:
        print(candidate["id"])


if __name__ == "__main__":
    main()
