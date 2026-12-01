import functools
import glob
import os
import subprocess
import tempfile

from app.pipeline.audio import load_audio
from app.pipeline.paths import BACKEND_DIR, MODELS_DIR


@functools.lru_cache(maxsize=2)
def _transkun_model(device: str):
    import importlib.resources

    import moduleconf
    import torch

    pretrained = importlib.resources.files("transkun") / "pretrained"
    conf_manager = moduleconf.parseFromFile(str(pretrained / "2.0.conf"))
    TransKun = conf_manager["Model"].module.TransKun
    model = TransKun(conf=conf_manager["Model"].config).to(device)
    checkpoint = torch.load(str(pretrained / "2.0.pt"), map_location=device)
    state = checkpoint.get("best_state_dict", checkpoint.get("state_dict"))
    model.load_state_dict(state, strict=False)
    model.eval()
    return model


def transkun(audio_path: str, midi_out: str, device: str) -> None:
    import torch
    from transkun.Data import writeMidi

    model = _transkun_model(device)
    audio, _ = load_audio(audio_path, sr=model.fs, mono=False)
    if audio.ndim == 1:
        audio = audio[:, None]
    with torch.no_grad():
        notes = model.transcribe(torch.from_numpy(audio).to(device), discardSecondHalf=False)
    writeMidi(notes).write(midi_out)


def bytedance(audio_path: str, midi_out: str, device: str) -> None:
    from piano_transcription_inference import PianoTranscription, sample_rate

    audio, _ = load_audio(audio_path, sr=sample_rate, mono=True)
    PianoTranscription(device=device).transcribe(audio, midi_out)


def aria_amt(audio_path: str, midi_out: str, device: str) -> None:
    exe = os.path.join(BACKEND_DIR, ".venv-aria", "bin", "aria-amt")
    ckpt = os.path.join(MODELS_DIR, "aria-amt-piano-medium-double-1.0.safetensors")
    if not (os.path.exists(exe) and os.path.exists(ckpt)):
        raise RuntimeError("aria-amt is not installed. Run: bash scripts/setup_models.sh --gpu")
    with tempfile.TemporaryDirectory() as out_dir:
        cmd = [exe, "transcribe", "medium-double", ckpt, "-load_path", audio_path, "-save_dir", out_dir, "-bs", "1"]
        if device == "cuda":
            cmd.append("-compile")
        subprocess.run(cmd, check=True)
        mids = glob.glob(os.path.join(out_dir, "**", "*.mid"), recursive=True)
        if not mids:
            raise RuntimeError("aria-amt produced no MIDI output")
        os.replace(mids[0], midi_out)


TRANSCRIBERS = {
    "transkun": transkun,
    "bytedance": bytedance,
    "aria_amt": aria_amt,
}
GPU_ONLY = {"aria_amt"}
