"""Build the query-addressable positional index from published caption packs."""
from array import array
from collections import defaultdict
import gzip
import json
from pathlib import Path
import re
import struct


def normalize(word):
    return re.sub("[^a-z0-9]+", " ", word.lower().replace("'", "").replace("’", "")).strip()


def pack_uints(values):
    out = bytearray()
    for value in values:
        while value >= 128:
            out.append((value & 127) | 128)
            value >>= 7
        out.append(value)
    return out


def positions(parts, read):
    posts = defaultdict(lambda: array("I"))
    offset = 0
    for part in parts:
        data = gzip.decompress(read(part["file"]))
        vocab_end = 4 + struct.unpack_from("<I", data)[0]
        vocab = [posts[normalize(word)] for word in json.loads(data[4:vocab_end])]
        cursor = vocab_end

        def next_uint():
            nonlocal cursor
            value = data[cursor]
            cursor += 1
            if value < 128:
                return value
            value &= 127
            shift = 7
            while True:
                byte = data[cursor]
                cursor += 1
                value |= (byte & 127) << shift
                if byte < 128:
                    return value
                shift += 7

        for _, _, _, rows, words in part["docs"]:
            for _ in range(rows * 3):
                next_uint()
            for start in range(offset, offset + words):
                vocab[next_uint()].append(start)
            offset += words + 1
        if cursor != len(data):
            raise ValueError(f"Invalid caption pack {part['file']}")
    return posts


def gaps(positions):
    previous = 0
    for position in positions:
        yield position - previous
        previous = position


def index_delta(part, blob):
    """A weekly import adds one self-contained segment without rebuilding the base."""
    posts = positions([part], lambda _: blob)
    entries = [(word, len(pos)) for word, pos in posts.items() if pos]
    header = json.dumps(entries, separators=(",", ":")).encode()
    body = b"".join(pack_uints(gaps(posts[word])) for word, _ in entries)
    return gzip.compress(struct.pack("<I", len(header)) + header + body, 6, mtime=0)


def build_base(parts, read, output):
    from hashlib import sha256

    catalog_path = output / "catalog.bin"
    previous = json.loads(gzip.decompress(catalog_path.read_bytes()))["shards"] if catalog_path.exists() else []
    posts = positions(parts, read)
    terms, shards = [], []
    body = bytearray()
    capacity = 256 * 1024

    def flush():
        data = gzip.compress(body, 6, mtime=0)
        name = sha256(data).hexdigest()[:16]
        (output / (name + ".bin")).write_bytes(data)
        shards.append(name)
        body.clear()

    for word, pos in sorted(posts.items()):
        if not pos:
            continue
        encoded = pack_uints(gaps(pos))
        if body and len(body) + len(encoded) > capacity:
            flush()
        terms.append((word, len(pos), len(shards), len(body), len(encoded)))
        body.extend(encoded)
    if body:
        flush()
    catalog = {"parts": [part["file"] for part in parts], "shards": shards, "terms": terms}
    catalog_path.write_bytes(
        gzip.compress(json.dumps(catalog, separators=(",", ":")).encode(), 6, mtime=0)
    )
    for name in set(previous) - set(shards):
        if re.fullmatch("[0-9a-f]{16}", name):
            (output / (name + ".bin")).unlink(missing_ok=True)


if __name__ == "__main__":
    site = Path(__file__).resolve().parents[1] / "site"
    manifest = site / "archive.js"
    prefix = "const archive="
    source = manifest.read_text(encoding="utf-8").strip()
    if not source.startswith(prefix) or not source.endswith(";"):
        raise ValueError(f"Unexpected format in {manifest}")
    archive = json.loads(source[len(prefix):-1])
    parts = archive["parts"]
    output = site / "search"
    output.mkdir(exist_ok=True)
    build_base(parts, lambda key: (site / "transcripts" / (key + ".bin")).read_bytes(), output)
    if any("search" in part for part in parts):
        for part in parts:
            part.pop("search", None)
        manifest.write_text(prefix + json.dumps(archive, ensure_ascii=False, separators=(",", ":")) + ";",
                            encoding="utf-8")
