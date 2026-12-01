#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
BACKEND="$PWD"

WITH_GPU=0
WITH_RUBATO=0
for arg in "$@"; do
  case "$arg" in
    --gpu) WITH_GPU=1 ;;
    --rubato) WITH_RUBATO=1 ;;
    *) echo "unknown option: $arg"; exit 1 ;;
  esac
done

CONDA="${CONDA_EXE:-$(command -v conda || echo /opt/miniconda3/bin/conda)}"
PY="$BACKEND/.venv/bin/python"

M2S_REPO="https://github.com/TimFelixBeyer/MIDI2ScoreTransformer.git"
M2S_COMMIT="115432bda16ca16e0fec2e9465788f2ba369971f"
TFG_REPO="https://github.com/quepanquepun/piano-transcription-tfg.git"
TFG_COMMIT="fb79c8949b5185be56a8b6e974766d1940515662"
M2S_CKPT_URL="https://github.com/TimFelixBeyer/MIDI2ScoreTransformer/releases/download/v0.0.1/MIDI2ScoreTF.ckpt"

mkdir -p third_party models

clone_at () {
  if [ ! -d "$2" ]; then
    echo "▶ Cloning $1"
    git clone -q "$1" "$2"
    git -C "$2" checkout -q "$3"
  fi
}

clone_at "$TFG_REPO" third_party/piano-transcription-tfg "$TFG_COMMIT"
if [ ! -d third_party/MIDI2ScoreTransformer ]; then
  clone_at "$M2S_REPO" third_party/MIDI2ScoreTransformer "$M2S_COMMIT"
  echo "▶ Patching MIDI2ScoreTransformer for transformers 5.x / lightning 2.x"
  git -C third_party/MIDI2ScoreTransformer apply "$BACKEND/third_party/piano-transcription-tfg/patches/midi2scoretransformer.patch"
fi

if [ ! -x .venv-m2st/bin/python ]; then
  echo "▶ Creating M2ST environment (.venv-m2st, Python 3.11)"
  "$CONDA" create -y -q -p "$BACKEND/.venv-m2st" python=3.11 pip
  .venv-m2st/bin/python -m pip install -q \
    torch==2.10.0 lightning==2.6.1 transformers==5.2.0 "numpy<2.5" pretty_midi==0.2.11 mido==1.3.3 \
    "git+https://github.com/TimFelixBeyer/music21.git" \
    "git+https://github.com/TimFelixBeyer/ScoreTransformer.git"
fi

if [ ! -f models/MIDI2ScoreTF.ckpt ]; then
  echo "▶ Downloading MIDI2ScoreTransformer checkpoint"
  curl -L --fail -o models/MIDI2ScoreTF.ckpt "$M2S_CKPT_URL"
fi

echo "▶ Pre-fetching beat_this checkpoint"
"$PY" -c "from beat_this.inference import load_model; load_model('final0', 'cpu')"

if [ "$WITH_RUBATO" = 1 ]; then
  echo "▶ Installing Rubato (end-to-end audio → score)"
  "$PY" -m pip install -q "git+https://github.com/nctamer/rubato-transcription.git@v1.0.1" scipy
  [ -f models/rubato.ckpt ] || curl -L --fail -o models/rubato.ckpt \
    https://github.com/nctamer/rubato-transcription/releases/download/v1/rubato.ckpt
fi

if [ "$WITH_GPU" = 1 ]; then
  echo "▶ Installing aria-amt (GPU engine, own env .venv-aria with Python 3.11)"
  clone_at "https://github.com/EleutherAI/aria-amt.git" third_party/aria-amt main
  [ -x .venv-aria/bin/python ] || "$CONDA" create -y -q -p "$BACKEND/.venv-aria" python=3.11 pip
  .venv-aria/bin/python -m pip install -q -e third_party/aria-amt
  [ -f models/aria-amt-piano-medium-double-1.0.safetensors ] || curl -L --fail \
    -o models/aria-amt-piano-medium-double-1.0.safetensors \
    "https://huggingface.co/datasets/loubb/aria-midi/resolve/main/piano-medium-double-1.0.safetensors?download=true"
fi

echo "✔ Models ready"
