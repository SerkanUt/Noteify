# Noteify

Turn a piano recording or MIDI file into sheet music, then play it back with the current note highlighted on the score.

## How it works

1. **Audio → notes:** [Transkun](https://github.com/Yujia-Yan/Transkun) transcribes the recording to MIDI.
2. **Notes → sheet music:** [MIDI2ScoreTransformer](https://github.com/TimFelixBeyer/MIDI2ScoreTransformer) writes the score. If the rhythm it produces doesn't match the recording, Noteify falls back to quantizing notes onto beats found by [beat_this](https://github.com/CPJKU/beat_this).
3. **Playback:** [Verovio](https://www.verovio.org) renders the score in the browser. Score positions are aligned to the recording, so the cursor follows either the original audio or a synthesized piano.

Exported MIDI from notation software skips the cleanup and is converted directly.

## Setup

You need Python 3.11–3.13, Node 20+, Docker, conda and ffmpeg.

```bash
cd backend
python3.13 -m venv .venv
.venv/bin/pip install -r requirements.txt
bash scripts/setup_models.sh

cd ../frontend
npm install
```

Optionally, create `backend/.env`:

```
S3_BUCKET=...            # leave unset to store files locally
AWS_ACCESS_KEY_ID=...
AWS_SECRET_ACCESS_KEY=...
AWS_REGION=us-east-1
```

## Run

Run each command in its own terminal, starting from the repo root:

```bash
docker compose up -d                                                              # Redis
cd backend && .venv/bin/uvicorn app.main:app --port 8000                          # API
cd backend && .venv/bin/celery -A app.core.celery_app worker -Q cpu --loglevel=info   # worker
cd frontend && npm run dev                                                        # http://localhost:5173
```

## Publishing to noteify.osutoglu.com

The public site is a static build of the frontend: visitors can browse published songs, view and play
them (original recording or piano), and download the MusicXML and MIDI. The models only ever run on
your machine.

1. Transcribe a file locally, then click **Publish to library…** on the result and give it a title.
   This copies the score, MIDI, timing and recording into `frontend/public/library/`.
2. Push it:
   ```bash
   git add frontend/public/library
   git commit -m "Publish <song>"
   git push
   ```
   Netlify rebuilds the site in about a minute. Everything in the library is public once pushed.

Rename or unpublish songs from the **Published library** list on the local home page, then push again.

One-time setup: on Netlify, **Add new site → Import from GitHub** and pick this repo (`netlify.toml`
has the build settings). Under **Domain management**, add `noteify.osutoglu.com`, then add the CNAME
record Netlify shows you at your DNS provider.

## Using a GPU machine

A second computer can run the worker while the API stays on your main machine. Both machines need the same S3 bucket. On the second machine:

1. Clone the repo.
2. Install PyTorch with CUDA.
3. Run `bash scripts/setup_models.sh --gpu`.
4. Copy over `backend/.env` and set `REDIS_URL=redis://<main-machine-ip>:6379/0`.
5. Start the worker: `celery -A app.core.celery_app worker -Q gpu,cpu`.

Then choose **Run on → GPU PC worker** in the app.

## Evaluation

```bash
cd backend
.venv/bin/python scripts/evaluate.py path/to/data --engines transkun,bytedance --notation m2st,beatgrid
```

`path/to/data` should contain pairs of `name.mp3` and `name.mid` (the ground truth). The script writes note accuracy, speed and rhythm stats to `eval_out/results.md`.

## License notes

Most piano transcription models are trained on MAESTRO (CC BY-NC-SA 4.0), so the weights are for non-commercial use. Verovio is LGPL-3.0, and the optional Rubato engine is AGPL-3.0.
