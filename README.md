# Soundbites

Search interviews by phrase, speaker or company. Open any match in the full transcript, adjust its boundaries, and save or export the clip selection.

**Working with an agent?** [Run the existing library](#run-locally) without a Treg account. For new web research or YouTube captions, start with [Treg setup and billing](#treg-setup-and-billing).

## Run locally

From the repository root, serve the site over HTTP.

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory site
```

Open [Soundbites on localhost](http://127.0.0.1:8080/). The browser downloads the caption packs and builds a search index. Wait for the video count to appear before comparing results. The site runs without a build step, account, API key or paid service.

Try [Martin Casado on science fiction](http://127.0.0.1:8080/?speaker=Martin%20Casado&q=science%20fiction%20dream) or [browse direct speaker labels](http://127.0.0.1:8080/?speaker=direct&q=).

## Deploy to GitHub Pages

In the repository's **Settings → Pages**, set **Build and deployment → Source** to **GitHub Actions**. Once enabled and the workflow is on `main`, every push to `main` runs both validation suites and publishes `site/` only if they pass. You can also run **Deploy Soundbites to GitHub Pages** manually from the **Actions** tab on `main`.

The default public URL for this repository is [carollia-99.github.io/soundbites/](https://carollia-99.github.io/soundbites/).

## What is included

The initial snapshot contains 9,917 searchable videos, their timed captions, speaker data, and 91 MP4 files including excerpts and reference cuts. Full-length videos generally play from YouTube. Locally available excerpts have a download link. Saved picks and cut edits live in each browser. Moving to another domain starts a separate set of local saves.

**Spoken by** filters attributed passages. **Full interviews with** includes the other voices in those recordings. A **Likely** label is an inference. Check the recording before crediting a quote.

## How the library works

| Stage | Implementation | Account or network access |
| --- | --- | --- |
| Find sources | The original collection used public a16z portfolio pages, team bios and announcements. Treg supplied structured web results, YouTube search, channel listings and timed captions. | Use your own Treg account for Treg requests. Public pages can often be read directly. |
| Import a recording | [The Python importer](tools/library.py) converts timed JSON into a compressed caption pack and updates the directory, search and speaker manifests. | Local files only. The original bulk collection jobs and account settings are outside this repository. |
| Search | [The loader](site/core.js) reads the original tracks. [The archive reader](site/extended.js) decodes the additional packs. [The search engine](site/quote-index.js) indexes word positions in memory for exact and fuzzy matching. | The browser searches the bundled data locally, including batch queries. No per-search charges. |
| Review and export | [Speaker ranges](site/speakers.js) identify individual passages. [The reader](site/reader.js) shows the surrounding transcript. [Batch search](site/batch.js) stores picks in IndexedDB and exports CSV. | Bundled MP4s play locally. Opening or embedding a full YouTube video needs an internet connection. |

## Treg setup and billing

GitHub access covers the code and checked-in library. **Each contributor should sign in to [Treg](https://treg.to/) with their own identity and use their own billing team** unless a shared team has explicitly authorized the work. A separate login can still spend a shared team's credits. Check the active team before collecting data.

**Instructions for agents.** First search the local library and check for an existing transcript. If a live lookup is needed and no authorized Treg connection is available, pause that lookup and ask the contributor directly.

> I need Treg to fetch new data. Please create or sign in to your own Treg account, select the team that should pay, and tell me the spending limit for this task. Complete sign-in in your browser. Keep passwords, login codes and tokens out of chat.

Use either connection below. One is enough.

- **Agent connector (MCP)** — Add `https://treg.to/mcp/` in the agent's MCP settings and complete sign-in. Use `balance`, `catalog_search` and `catalog_get` to review the connection and prices. Use `call` with `max_cost_usd` for a per-request cap.
- **Terminal** — Follow [Treg's setup guide](https://treg.to/llms.txt) if the CLI is missing. Run `treg login` for browser sign-in, then `treg whoami`, `treg org ls` and `treg balance`. To switch teams, run `treg org use TEAM_SLUG` and recheck `treg whoami`.

Treg provides credentials for many catalog tools, so a contributor usually needs just one Treg account. If a particular source requires its own account, subscription or OAuth consent, explain which service is needed and have the contributor connect their own authorized account. Never copy another contributor's credentials or browser session. Keep raw responses in the Git-ignored `local/` folder, outside the web root. Never store secrets in `site/`, git history, logs or pull requests.

### Choose a tool

Check the current input schema and price with `treg catalog get TOOL_ID` or MCP `catalog_get`. If an ID changes, search by task with `treg catalog search "YouTube timed captions"`.

| Task | Treg tool | Input to inspect |
| --- | --- | --- |
| Find a public page | `treg.web.search` | `q` |
| Extract a permitted web page | `treg.web.extract` | `url` |
| Find interviews on YouTube | `crawl4ai.youtube.search.videos` | `query` |
| List a channel's videos | `tikhub.youtube.channel.videos` | `channel_id`, `language_code=en-US`, then `continuation_token` for later pages |
| Fetch timed English captions | `crawl4ai.youtube.video.captions` | `video`, `language` |

For paid work, confirm the budget with the contributor. Test one result before expanding a batch. A request cap applies to one call. Track cumulative charges, including retries and pagination. Reuse saved responses and check pending calls before retrying. See [Treg's team and pricing guide](https://treg.to/tutorial.md).

### From Treg captions to an import

Skip this section if you already have [import-ready JSON](#add-an-interview). For a new recording, check its ID against the library first. Set `VIDEO_ID` to the 11-character YouTube ID in your shell. This example uses a one-cent ceiling for one authorized request. Adjust it to the agreed limit and current catalog price.

```sh
mkdir -p local
treg catalog get crawl4ai.youtube.video.captions
```

The next command can spend credits. It reuses a saved response when one exists. If the request fails or returns a pending status, inspect the saved response and check the call status before trying again.

```sh
raw="local/${VIDEO_ID:?Set VIDEO_ID first}.treg.json"
if ! printf '%s\n' "$VIDEO_ID" | grep -Eq '^[A-Za-z0-9_-]{11}$'; then
  echo "Expected an 11-character YouTube ID."
elif [ ! -e "$raw" ]; then
  treg --json call crawl4ai.youtube.video.captions --method POST \
    -H 'X-Treg-Route-Max-Cost: 0.01' \
    --data "{\"video\":\"$VIDEO_ID\",\"language\":\"en\"}" > "$raw"
fi
```

Check that the result is complete and matches the recording. The CLI's JSON wrapper contains the provider response in `result`. A saved provider response may instead expose `rows` directly. Preserve the timed `segments` array. The combined `text` field loses the timing needed for clipping.

```sh
python3 - "$VIDEO_ID" <<'PY'
import json, sys
from pathlib import Path

video = sys.argv[1]
if len(video) != 11 or not all(c.isascii() and (c.isalnum() or c in "_-") for c in video):
    raise SystemExit("Invalid YouTube ID.")
raw = json.loads(Path(f"local/{video}.treg.json").read_text(encoding="utf-8"))
rows = (raw.get("result", raw) or {}).get("rows", [])
row = next((r for r in rows if r.get("video_id") == video
            and r.get("language", "").lower().startswith("en")), None)
if not row or not row.get("segments"):
    raise SystemExit("No matching timed English captions. Review the saved response.")
record = {"id": video, "title": row["title"], "channel": row["channel"],
          "segments": [{k: s[k] for k in ("start_s", "duration_s", "text")}
                       for s in row["segments"]]}
with Path(f"local/{video}.json").open("x", encoding="utf-8") as out:
    json.dump(record, out, ensure_ascii=False, indent=2)
PY
python3 tools/library.py "local/$VIDEO_ID.json"
```

That last command is a dry run. Inspect the title, language, timing and a few lines against the source. If the file already exists, review it before replacing local edits. Add speaker evidence only where supported. Follow [Add an interview](#add-an-interview) with your new file path to write and test the import.

## Contributing

Clone the private repository with your own authorized GitHub account. Create a branch for each change and open a pull request against `main`. Keep the worktree free of account credentials, private production notes and unlicensed new media.

The `site/` directory is the deployable application. Point a static host at that directory only. A push here does not publish to the current live site. Keep previews private while reviewing source permissions, music and footage.

## Agent quick start

Give your coding agent access to this private repository, then paste the following request with your own change.

> Read AGENTS.md. Create a branch from the latest main. Make the requested change, run both checks, and open a pull request with the results and an example search I can use to review it. Leave production hosting untouched.

Run both checks from the root with Node.js 20+ and Python 3.10+. They use only standard libraries.

```sh
node tools/check.mjs
python3 -m unittest discover -s tests -v
```

The first check decodes every caption pack with the site's reader, verifies content hashes and speaker boundaries, and exercises exact and typo-tolerant search. The second runs a synthetic import in a temporary directory.

## Discover new videos

Run `python3 -m tools.discover` from the repository root to check the public YouTube feeds for a16z, a16z Frontier, a16z Deep Dives, a16z Bio & Health, and speedrun. The command prints only newly queued IDs. Repeat `--channel-id UC…` to check a different set of channels.

Keep `local/pending-candidates.json` between runs. Each run skips IDs already in the library, in that queue, or seen earlier in the run. The queue contains video IDs, titles, and channel names for review, not verified appearances or captions. These feeds cover recent uploads only; they cannot backfill a full channel or find interviews on other channels.

For scheduled runs on fresh machines, set `SOUNDBITES_PENDING` to the path of `files/soundbites/pending-candidates.json` in your mounted shared memory folder and sync the folder after discovery. The lock file is placed beside the queue. An explicit `--pending PATH` overrides this environment variable; with neither set, discovery uses the local queue.

While the external-interviews branch is unmerged, run `git fetch origin` before discovery. If `origin/feature/external-interviews` is present locally, discovery also skips videos indexed there without checking out the branch. Repeat `--known-ref REF` to include other fetched refs.

The script reads portfolio founders and general partners from `site/directory.js`. A future authorized provider can pass a `treg_candidates(roster, channel_ids)` callable to `tools.discover.discover()` and yield candidate dictionaries with `id`, `title`, and `channel`. The default command does not use Treg.

For discovered candidates with captions, run `python3 -m tools.backfill local/interview.json` (add `--write` to apply). Use the interview format below plus an `appearance_reviews` object keyed by exact directory name; each value has an `appears` boolean and a short `evidence` string. The importer derives person links from positive reviews, not search metadata, and links the verified people’s affiliations listed as companies in the directory. Review the actual recording or transcript for timestamped evidence of the person speaking on camera. Press conferences and excerpts within third-party coverage count when they include the person’s actual speech; a mention, someone else reading a quote, or an AI avatar does not count. Leave uncertain candidates pending with the reason.

## Add an interview

Save a timed English transcript as `local/interview.json`. The local folder is ignored by Git. This example illustrates the format with fictional data. Use the real 11-character YouTube ID, title and channel for an actual import.

```json
{
  "id": "demo_000001",
  "title": "A sample interview",
  "channel": "Test recording",
  "segments": [
    {"start_s": 0, "duration_s": 2, "text": "Who is with us?"},
    {"start_s": 2, "duration_s": 3, "text": "My name is Sample Guest.", "speaker": "Sample Guest", "basis": "S"}
  ]
}
```

```sh
python3 tools/library.py local/interview.json
python3 tools/library.py local/interview.json --write
node tools/check.mjs
```

The first command previews the affected files. The second adds one content-addressed caption pack and updates the manifests, including a matching incremental search segment in `archive.js`. Run the checks, then search a distinctive phrase at `http://127.0.0.1:8080/?v=VIDEO_ID&q=PHRASE`. Commit the new pack and all changed manifests together. The importer leaves existing caption packs untouched and rejects duplicate video IDs.

If existing packs are replaced, removed, or reordered, rebuild the base search index with `python3 -m tools.search_index` and commit the updated `site/search/` files with the caption changes.

- Optional top-level `people` and `companies` arrays link an interview to exact directory names. Supply each independently. These links do not assign a speaker.
- For an unknown voice, omit both `speaker` and `basis`. Split any cue that contains multiple speakers before labeling it. Times are in seconds from the source video.
- Use `S` for a self-introduction, `L` for a printed speaker name, or `P` for a word-for-word match to a named publisher transcript. Use `M` for a likely attribution supported by interview notes and surrounding dialogue. The complete evidence key is in `site/speakers.js`.
- The importer accepts caption data you already have. It makes no network calls, retrieves no footage, and includes no paid transcript credentials. A new caption track enables search and YouTube playback where embedding is allowed. Downloadable excerpts need separate video files and timing metadata.
- When two branches add interviews, rerun the import on the latest main if generated indexes conflict. Keep the local source until the pull request is merged.
