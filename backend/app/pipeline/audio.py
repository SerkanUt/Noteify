import numpy as np


def load_audio(path: str, sr: int | None, mono: bool = True) -> tuple[np.ndarray, int]:
    import librosa

    y, sr_out = librosa.load(path, sr=sr, mono=mono)
    if not mono and y.ndim == 2:
        y = y.T
    return y.astype(np.float32), int(sr_out)


def to_wav(path: str, out_path: str, sr: int = 44100) -> str:
    import soundfile as sf

    y, sr = load_audio(path, sr=sr, mono=False)
    sf.write(out_path, y, sr, subtype="PCM_16")
    return out_path
