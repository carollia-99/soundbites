# Soundbites

Search interviews by phrase, speaker or company. Open any match in the full transcript, adjust its boundaries, and save or export the clip selection.

## Run locally

From the repository root, serve the site over HTTP.

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory site
```

Open [Soundbites on localhost](http://127.0.0.1:8080/). The browser downloads the caption packs and builds a search index. Wait for the video count to appear before comparing results. The site runs without a build step, account, API key or paid service.

Try [Martin Casado on science fiction](http://127.0.0.1:8080/?speaker=Martin%20Casado&q=science%20fiction%20dream) or [browse direct speaker labels](http://127.0.0.1:8080/?speaker=direct&q=).

## What is included

The initial snapshot contains 9,917 searchable videos, their timed captions, speaker data, and 91 MP4 files including excerpts and reference cuts. Full-length videos generally play from YouTube. Locally available excerpts have a download link. Saved picks and cut edits live in each browser. Moving to another domain starts a separate set of local saves.

**Spoken by** filters attributed passages. **Full interviews with** includes the other voices in those recordings. A **Likely** label is an inference. Check the recording before crediting a quote.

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

The first command previews the affected files. The second adds one content-addressed caption pack and updates the index and counts. Run the checks, then search a distinctive phrase at `http://127.0.0.1:8080/?v=VIDEO_ID&q=PHRASE`. Commit the new pack and all changed manifests together. The importer leaves existing caption packs untouched and rejects duplicate video IDs.

- Optional top-level `people` and `companies` arrays link an interview to exact directory names. Supply each independently. These links do not assign a speaker.
- For an unknown voice, omit both `speaker` and `basis`. Split any cue that contains multiple speakers before labeling it. Times are in seconds from the source video.
- Use `S` for a self-introduction, `L` for a printed speaker name, or `P` for a word-for-word match to a named publisher transcript. Use `M` for a likely attribution supported by interview notes and surrounding dialogue. The complete evidence key is in `site/speakers.js`.
- The importer accepts caption data you already have. It makes no network calls, retrieves no footage, and includes no paid transcript credentials. A new caption track enables search and YouTube playback where embedding is allowed. Downloadable excerpts need separate video files and timing metadata.
- When two branches add interviews, rerun the import on the latest main if generated indexes conflict. Keep the local source until the pull request is merged.
