"""Add a time-coded interview to Soundbites using only the Python standard library."""
import argparse
from base64 import b64encode
import gzip
import hashlib
import json
import math
import re
import struct
from pathlib import Path

if __package__:
    from .search_index import index_delta
else:
    from search_index import index_delta

SITE = Path(__file__).resolve().parents[1] / "site"
BASIS = {"L", "P", "S", "M", "Q", "C", "B", "W", "T", "H", "E", "F", "I", "R"}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def read_js(path, name):
    return parse_js(path.read_text(encoding="utf-8"), name, path)


def parse_js(text, name, source):
    text = text.strip()
    prefix = f"const {name}="
    require(text.startswith(prefix) and text.endswith(";"), f"Unexpected format in {source}")
    return json.loads(text[len(prefix):-1])


def js(name, value, newline=""):
    return (f"const {name}=" + compact(value) + ";" + newline).encode()


def uint(n):
    require(0 <= n <= 2**31 - 1, f"Value outside caption format: {n}")
    data = bytearray()
    while n > 127:
        data.append((n & 127) | 128)
        n >>= 7
    data.append(n)
    return data


def text(value, field):
    require(isinstance(value, str) and value.strip(), f"Missing {field}")
    return " ".join(value.split())


def tokens(line):
    # Keep one-word punctuation intact. Multiword tokens follow trackWords in workspace.js.
    for surface in line.split():
        keys = re.findall("[a-z0-9]+", re.sub("[’']", "", surface.lower()))
        if len(keys) == 1:
            yield surface
        elif keys:
            for word in re.split("[^a-zA-Z0-9’']+", surface):
                if re.search("[a-zA-Z0-9]", word):
                    yield word


def milliseconds(value, field):
    require(type(value) in (float, int) and math.isfinite(value) and 0 <= value < 2**31 / 1000,
            f"Invalid {field}")
    return round(value * 1000)


def build_pack(record, names):
    vid = text(record.get("id"), "id")
    require(re.fullmatch(r"[a-zA-Z0-9_-]{11}", vid), "Use an 11-character YouTube ID")
    title = text(record.get("title"), "title")
    channel = text(record.get("channel"), "channel")
    segments = record.get("segments")
    require(isinstance(segments, list) and segments, "Provide timed segments")
    vocab = {}
    cues, stream = bytearray(), bytearray()
    last = count = 0
    ranges = []
    for i, row in enumerate(segments):
        require(isinstance(row, dict), f"Invalid segment {i}")
        start = milliseconds(row.get("start_s"), f"start_s at {i}")
        duration = milliseconds(row.get("duration_s"), f"duration_s at {i}")
        require(start >= last and duration > 0, f"Check timing in segment {i}")
        words = list(tokens(text(row.get("text"), f"text at {i}")))
        require(words, f"Segment {i} has no searchable English tokens")
        cues.extend(uint(start - last) + uint(duration) + uint(len(words)))
        last = start
        for word in words:
            stream.extend(uint(vocab.setdefault(word, len(vocab))))
        if "speaker" in row or "basis" in row:
            speaker = text(row.get("speaker"), f"speaker at {i}")
            basis = row.get("basis")
            require(basis in BASIS, f"Missing or invalid attribution basis at {i}")
            if speaker not in names:
                names.append(speaker)
            idx = names.index(speaker)
            if ranges and ranges[-1][1] == count - 1 and ranges[-1][2:] == [idx, basis]:
                ranges[-1][1] += len(words)
            else:
                ranges.append([count, count + len(words) - 1, idx, basis])
        count += len(words)
    raw = compact(list(vocab)).encode()
    data = gzip.compress(struct.pack("<I", len(raw)) + raw + cues + stream, 6, mtime=0)
    key = hashlib.sha256(data).hexdigest()[:16]
    part = dict(file=key, docs=[[vid, title, channel, len(segments), count]],
                bytes=len(data), words=count)
    return part, data, ranges


def plan(record, site=SITE):
    require(isinstance(record, dict), "Expected one video object")
    archive = read_js(site / "archive.js", "archive")
    directory = read_js(site / "directory.js", "coverage")
    voices = read_js(site / "speaker-data.js", "speakerPilot")
    part, blob, ranges = build_pack(record, voices["names"])
    part["search"] = b64encode(index_delta(part, blob)).decode("ascii")
    vid = part["docs"][0][0]
    known = {doc[0] for p in archive["parts"] for doc in p["docs"]}
    known.update(json.loads(gzip.decompress((site / "library.bin").read_bytes())))
    known.add("aONcyzqAUNw")  # Supplemental primary track loaded by northwood.js
    require(vid not in known, f"Already indexed: {vid}")
    target = site / "transcripts" / (part["file"] + ".bin")
    require(not target.exists(), "An identical caption pack already exists")
    people = {name: ids for name, _, ids in archive["people"]}
    companies = dict(archive["firms"])
    valid_companies = {row[0] for row in directory["companies"]}
    for field in ("people", "companies"):
        group = record.get(field, [])
        require(isinstance(group, list) and all(isinstance(n, str) for n in group),
                f"Use an array of names for {field}")
        require(len(set(group)) == len(group), f"Duplicate entry in {field}")
        for name in group:
            if field == "people":
                require(name in people, f"Unknown directory person: {name}")
                people[name].append(vid)
            else:
                require(name in valid_companies, f"Unknown directory company: {name}")
                if name not in companies:
                    companies[name] = []
                    archive["firms"].append([name, companies[name]])
                companies[name].append(vid)

    for row in directory["people"]:
        row[3] = len(people[row[0]])
    for row in directory["companies"]:
        row[1] = len(companies.get(row[0], []))
    archive["parts"].append(part)
    stats = archive["stats"]
    for key, delta in (("total", 1), ("extra", 1), ("extraRows", len(record["segments"])),
                       ("extraWords", part["words"]), ("bytes", part["bytes"])):
        stats[key] += delta
    stats["companyHits"] = len(companies)
    for key, role in (("founderHits", "Founder"), ("gpHits", "General partner"),
                      ("teamHits", "Investment team")):
        stats[key] = sum(row[1] == role and row[3] > 0 for row in directory["people"])
    directory["stats"] = stats
    files = {target: blob}
    if ranges:
        path = site / "speaker-map.bin"
        labels = json.loads(gzip.decompress(path.read_bytes()))
        labels["clips"][vid] = ranges
        voices["counts"].extend([0] * (len(voices["names"]) - len(voices["counts"])))
        for _, _, idx, _ in ranges:
            voices["counts"][idx] += 1
        voices["videoCount"] += 1
        files[path] = gzip.compress(compact(labels).encode(), 9, mtime=0)
        files[site / "speaker-data.js"] = js("speakerPilot", voices, "\n")
    files[site / "directory.js"] = js("coverage", directory)
    files[site / "archive.js"] = js("archive", archive)
    return files


def main(review=lambda record: record, description=__doc__):
    parser = argparse.ArgumentParser(description=description)
    parser.add_argument("file", type=Path, help="One JSON interview with timed segments")
    parser.add_argument("--write", action="store_true", help="Apply the validated import")
    args = parser.parse_args()
    try:
        data = review(json.loads(args.file.read_text(encoding="utf-8")))
        files = plan(data)
        for path, payload in files.items():
            print(f"{path.relative_to(SITE)}  {len(payload):,} bytes")
        if args.write:
            # Publish the manifest last so it never points to a missing pack.
            for path, payload in files.items():
                temp = path.with_name(path.name + ".tmp")
                temp.write_bytes(payload)
                temp.replace(path)
            print("Added", data["id"])
        else:
            print("Dry run complete. Use --write to apply.")
    except (OSError, ValueError, TypeError, KeyError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
