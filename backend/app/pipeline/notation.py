import os
import shutil
import subprocess
from fractions import Fraction

import numpy as np

from app.pipeline.paths import BACKEND_DIR, MODELS_DIR


def m2st_available() -> bool:
    return os.path.exists(os.path.join(BACKEND_DIR, ".venv-m2st", "bin", "python")) and os.path.exists(
        os.path.join(MODELS_DIR, "MIDI2ScoreTF.ckpt")
    )


def m2st(midi_path: str, xml_out: str, ctx: dict) -> None:
    if not m2st_available():
        raise RuntimeError("MIDI2ScoreTransformer is not installed. Run: bash scripts/setup_models.sh")
    py = os.path.join(BACKEND_DIR, ".venv-m2st", "bin", "python")
    script = os.path.join(BACKEND_DIR, "scripts", "m2st_infer.py")
    device = "cuda" if ctx.get("device") == "cuda" else "cpu"
    proc = subprocess.run([py, script, midi_path, xml_out, "--device", device], capture_output=True, text=True)
    if proc.returncode != 0 or not os.path.exists(xml_out):
        raise RuntimeError(f"MIDI2ScoreTransformer failed: {proc.stderr[-2000:]}")


def rubato_available() -> bool:
    try:
        import rubato  # noqa: F401
    except ImportError:
        return False
    return os.path.exists(os.path.join(MODELS_DIR, "rubato.ckpt"))


def rubato(audio_path: str, xml_out: str, ctx: dict) -> None:
    if not rubato_available():
        raise RuntimeError("Rubato is not installed. Run: bash scripts/setup_models.sh --rubato")
    import tempfile

    from app.pipeline.audio import to_wav

    with tempfile.TemporaryDirectory() as tmp:
        wav = to_wav(audio_path, os.path.join(tmp, "in.wav"))
        bin_dir = os.path.dirname(shutil.which("python") or "")
        rubato_exe = shutil.which("rubato") or os.path.join(bin_dir, "rubato")
        intermo_exe = shutil.which("intermo-lite") or os.path.join(bin_dir, "intermo-lite")
        device = "cuda" if ctx.get("device") == "cuda" else "cpu"
        subprocess.run(
            [rubato_exe, os.path.join(MODELS_DIR, "rubato.ckpt"), wav, "--mode", "score", "--device", device,
             "--out-dir", tmp],
            check=True,
        )
        subprocess.run([intermo_exe, "score", os.path.join(tmp, "in.score.txt"), xml_out], check=True)


def beatgrid(midi_path: str, xml_out: str, ctx: dict) -> None:
    import music21 as m21
    import pretty_midi

    pm = pretty_midi.PrettyMIDI(midi_path)
    notes = sorted((n for inst in pm.instruments if not inst.is_drum for n in inst.notes), key=lambda n: n.start)
    if not notes:
        raise RuntimeError("No notes found")

    beats = np.asarray(ctx.get("beats") if ctx.get("beats") is not None else pm.get_beats(), float)
    downbeats = np.asarray(ctx.get("downbeats") if ctx.get("downbeats") is not None else pm.get_downbeats(), float)
    beats = _extend_grid(beats, notes[0].start, max(n.end for n in notes))
    beat_idx = np.arange(len(beats), dtype=float)

    def to_beats(t):
        return np.interp(t, beats, beat_idx)

    db_pos = np.round(to_beats(downbeats)).astype(int) if len(downbeats) else np.array([0])
    per_bar = int(np.median(np.diff(db_pos))) if len(db_pos) > 2 else 4
    per_bar = per_bar if per_bar in (2, 3, 4, 5, 6, 7) else 4
    first_db = db_pos[0] if len(db_pos) else 0
    shift = -first_db + per_bar * int(np.ceil(first_db / per_bar))

    def quant(b):
        grids = [(Fraction(1, 4), 0.0), (Fraction(1, 3), 0.03)]
        best = min(grids, key=lambda g: abs(b - round(b / g[0]) * g[0]) + g[1])[0]
        return Fraction(round(b / best)) * best

    hands = {"right": [], "left": []}
    for n in notes:
        on = quant(float(to_beats(n.start)) + shift)
        off = quant(float(to_beats(n.end)) + shift)
        dur = max(off - on, Fraction(1, 4))
        hands["right" if n.pitch >= 60 else "left"].append((on, dur, n.pitch))

    score = m21.stream.Score()
    for hand, clef in (("right", m21.clef.TrebleClef()), ("left", m21.clef.BassClef())):
        part = m21.stream.PartStaff()
        part.insert(0, m21.instrument.Piano())
        part.insert(0, clef)
        part.insert(0, m21.meter.TimeSignature(f"{per_bar}/4"))
        events: dict[Fraction, list] = {}
        for on, dur, pitch in hands[hand]:
            events.setdefault(on, []).append((dur, pitch))
        onsets = sorted(events)
        for i, on in enumerate(onsets):
            group = events[on]
            dur = max(d for d, _ in group)
            if i + 1 < len(onsets):
                gap = onsets[i + 1] - on
                dur = gap if gap - dur <= 1 else min(dur, gap)
            else:
                dur = max(dur, Fraction(1))
            pitches = sorted({p for _, p in group})
            el = m21.note.Note(pitches[0]) if len(pitches) == 1 else m21.chord.Chord(pitches)
            el.quarterLength = dur
            part.insert(float(on) if on.denominator == 1 else on, el)
        score.insert(0, part)

    try:
        k = score.analyze("key")
    except Exception:
        k = m21.key.Key("C")
    for part in score.parts:
        part.insert(0, m21.key.KeySignature(k.sharps))
    _spell_in_key(score, k)
    score.insert(0, m21.layout.StaffGroup(list(score.parts), symbol="brace", barTogether=True))
    score.makeNotation(inPlace=True)
    score.write("musicxml", fp=xml_out)


def _spell_in_key(score, k) -> None:
    by_pc = {p.pitchClass: p.name for p in k.getScale("major" if k.mode == "major" else "minor").getPitches("C4", "B4")}
    prefer_flats = k.sharps < 0
    for el in score.recurse().notes:
        for p in el.pitches:
            midi = p.midi
            name = by_pc.get(p.pitchClass)
            if name is None:
                p.simplifyEnharmonic(inPlace=True, mostCommon=True)
                if prefer_flats and p.accidental is not None and p.accidental.alter > 0:
                    p.getEnharmonic(inPlace=True)
                elif not prefer_flats and p.accidental is not None and p.accidental.alter < 0:
                    p.getEnharmonic(inPlace=True)
            else:
                p.name = name
                if p.octave is not None and p.midi != midi:
                    p.octave += round((midi - p.midi) / 12)
            if p.accidental is not None and p.accidental.alter == 0:
                p.accidental = None


def _extend_grid(beats: np.ndarray, t_min: float, t_max: float) -> np.ndarray:
    if len(beats) < 2:
        beats = np.arange(0.0, t_max + 1.0, 0.5)
    step = float(np.median(np.diff(beats)))
    pre = np.arange(beats[0] - step, min(t_min, 0.0) - step, -step)[::-1]
    post = np.arange(beats[-1] + step, t_max + 2 * step, step)
    return np.concatenate([pre, beats, post])


MUSESCORE_CANDIDATES = [
    "mscore",
    "mscore4",
    "/Applications/MuseScore 4.app/Contents/MacOS/mscore",
    "/Applications/MuseScore Studio 4.app/Contents/MacOS/mscore",
]


def _musescore_exe() -> str | None:
    for c in MUSESCORE_CANDIDATES:
        path = shutil.which(c) or (c if os.path.exists(c) else None)
        if path:
            return path
    return None


def musescore(midi_path: str, xml_out: str, ctx: dict) -> None:
    exe = _musescore_exe()
    if not exe:
        raise RuntimeError("MuseScore 4 is not installed")
    subprocess.run([exe, "-o", xml_out, midi_path], check=True, capture_output=True)


def normalize_musicxml(xml_path: str) -> None:
    import re

    with open(xml_path, encoding="utf-8") as f:
        xml = f.read()
    fixed = re.sub(r'(<note\b[^>]*?)\s+print-object="no"([^>]*>\s*<rest\b)', r"\1\2", xml)
    fixed = fixed.replace("<movement-title>Music21 Fragment</movement-title>", "<movement-title></movement-title>")
    fixed = fixed.replace("<work-title>Music21 Fragment</work-title>", "<work-title></work-title>")
    if fixed != xml:
        with open(xml_path, "w", encoding="utf-8") as f:
            f.write(fixed)


MIDI_ENGINES = {"m2st": m2st, "beatgrid": beatgrid, "musescore": musescore}
AUDIO_ENGINES = {"rubato": rubato}
FALLBACK = "beatgrid"
