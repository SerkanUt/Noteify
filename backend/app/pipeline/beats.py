import functools

import numpy as np

from app.pipeline.audio import load_audio


@functools.lru_cache(maxsize=2)
def _beat_this(device: str):
    from beat_this.inference import Audio2Beats

    return Audio2Beats(checkpoint_path="final0", device=device, dbn=False)


def beats_from_audio(audio_path: str, device: str) -> tuple[np.ndarray, np.ndarray]:
    audio, sr = load_audio(audio_path, sr=22050, mono=True)
    beats, downbeats = _beat_this(device)(audio, sr)
    return np.asarray(beats, float), np.asarray(downbeats, float)


def beats_from_midi(midi_path: str) -> tuple[np.ndarray, np.ndarray]:
    import pretty_midi

    pm = pretty_midi.PrettyMIDI(midi_path)
    return np.asarray(pm.get_beats(), float), np.asarray(pm.get_downbeats(), float)
