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
