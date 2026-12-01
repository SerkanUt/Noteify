import json
import logging
import os
import shutil
import time
from typing import Callable

from app.pipeline import notation as notation_mod
from app.pipeline.beats import beats_from_audio, beats_from_midi
from app.pipeline.device import pick_device
from app.pipeline.timing import build_timing, tempo_inconsistency
from app.pipeline.transcribers import TRANSCRIBERS

log = logging.getLogger(__name__)
MIDI_EXTS = (".mid", ".midi")

DEFAULT_TRANSCRIBER = os.environ.get("TRANSCRIBER", "transkun")
DEFAULT_NOTATION = os.environ.get("NOTATION", "m2st")


def is_midi(path: str) -> bool:
    return path.lower().endswith(MIDI_EXTS)


def is_quantized_midi(path: str, tolerance: float = 0.9) -> bool:
    import pretty_midi

    pm = pretty_midi.PrettyMIDI(path)
    ticks = [pm.time_to_tick(n.start) for inst in pm.instruments for n in inst.notes]
    if not ticks:
        return False
    res = pm.resolution
    on_grid = sum(1 for t in ticks if t % max(res // 4, 1) <= 1 or t % max(res // 3, 1) <= 1)
    return on_grid / len(ticks) >= tolerance


def implied_bpm(anchors: list[list[float]]) -> float | None:
    import numpy as np

    if len(anchors) < 4:
        return None
    a = np.asarray(anchors)
    dq, dt = np.diff(a[:, 0]), np.diff(a[:, 1])
    ok = dt > 0.02
    return float(np.median(60.0 * dq[ok] / dt[ok])) if ok.any() else None


def run_pipeline(
    input_path: str,
    out_dir: str,
    transcriber: str | None = None,
    notation: str | None = None,
    progress: Callable[[str, int], None] = lambda step, pct: None,
) -> dict:
    os.makedirs(out_dir, exist_ok=True)
    device = pick_device()
    perf_mid = os.path.join(out_dir, "performance.mid")
    xml = os.path.join(out_dir, "score.musicxml")
    meta: dict = {"device": device, "warnings": [], "seconds": {}}

    def timed(name, fn, *args):
        t0 = time.time()
        result = fn(*args)
        meta["seconds"][name] = round(time.time() - t0, 2)
        return result

    ctx: dict = {"device": device}
    audio_input = not is_midi(input_path)

    if audio_input:
        transcriber = transcriber or DEFAULT_TRANSCRIBER
        progress(f"Transcribing piano ({transcriber})…", 15)
        timed("transcribe", TRANSCRIBERS[transcriber], input_path, perf_mid, device)
        meta["transcriber"] = transcriber
        progress("Detecting beats…", 55)
        ctx["beats"], ctx["downbeats"] = timed("beats", beats_from_audio, input_path, device)
    else:
        shutil.copyfile(input_path, perf_mid)
        meta["quantized_midi"] = is_quantized_midi(perf_mid)
        ctx["beats"], ctx["downbeats"] = beats_from_midi(perf_mid)
        notation = notation or ("beatgrid" if meta["quantized_midi"] else DEFAULT_NOTATION)

    notation = notation or DEFAULT_NOTATION
    chain = [notation] + [e for e in ("m2st", notation_mod.FALLBACK) if e != notation]
    timing = None
    for engine in chain:
        if engine in notation_mod.AUDIO_ENGINES and not audio_input:
            continue
        progress(f"Engraving score ({engine})…", 65)
        try:
            if engine in notation_mod.AUDIO_ENGINES:
                timed("notation", notation_mod.AUDIO_ENGINES[engine], input_path, xml, ctx)
            else:
                timed("notation", notation_mod.MIDI_ENGINES[engine], perf_mid, xml, ctx)
            notation_mod.normalize_musicxml(xml)
            progress("Syncing score to audio…", 85)
            timing = timed("timing", build_timing, xml, perf_mid)
        except Exception as e:
            log.exception("notation engine %s failed", engine)
            meta["warnings"].append(f"{engine} failed: {str(e)[:300]}")
            continue
        bpm = implied_bpm(timing["anchors"])
        drift = tempo_inconsistency(timing["anchors"])
        if engine != chain[-1]:
            if bpm is not None and not (30 <= bpm <= 240):
                meta["warnings"].append(f"{engine}: implausible tempo ({bpm:.0f} BPM), tried next engine")
                continue
            if drift > 0.2:
                meta["warnings"].append(f"{engine}: inconsistent rhythm ({drift:.0%} of the piece), tried next engine")
                continue
        meta["notation"] = engine
        meta["bpm"] = round(bpm, 1) if bpm else None
        meta["tempo_inconsistency"] = round(drift, 3)
        break
    if timing is None:
        raise RuntimeError("All notation engines failed: " + "; ".join(meta["warnings"]))

    with open(os.path.join(out_dir, "timing.json"), "w") as f:
        json.dump(timing, f)
    meta["anchors"] = len(timing["anchors"])
    with open(os.path.join(out_dir, "meta.json"), "w") as f:
        json.dump(meta, f, indent=2)
    return meta
