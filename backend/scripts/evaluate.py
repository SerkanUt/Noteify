import argparse
import glob
import json
import os
import platform
import sys
import time

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import numpy as np  # noqa: E402

AUDIO_EXTS = (".mp3", ".wav", ".flac", ".m4a", ".ogg")


def load_notes(midi_path):
    import pretty_midi

    pm = pretty_midi.PrettyMIDI(midi_path)
    notes = [n for inst in pm.instruments if not inst.is_drum for n in inst.notes]
    if not notes:
        return np.zeros((0, 2)), np.zeros(0)
    intervals = np.array([[n.start, max(n.end, n.start + 0.01)] for n in notes])
    pitches = np.array([pretty_midi.note_number_to_hz(n.pitch) for n in notes])
    return intervals, pitches


def note_f1(ref_mid, est_mid):
    import mir_eval

    ri, rp = load_notes(ref_mid)
    ei, ep = load_notes(est_mid)
    if len(ei) == 0:
        return {"onset_f1": 0.0, "onset_offset_f1": 0.0, "precision": 0.0, "recall": 0.0}
    p, r, f, _ = mir_eval.transcription.precision_recall_f1_overlap(ri, rp, ei, ep, offset_ratio=None)
    _, _, f_off, _ = mir_eval.transcription.precision_recall_f1_overlap(ri, rp, ei, ep)
    return {"onset_f1": f, "onset_offset_f1": f_off, "precision": p, "recall": r}


def find_pairs(data_dir):
    pairs = []
    for audio in sorted(glob.glob(os.path.join(data_dir, "*"))):
        stem, ext = os.path.splitext(audio)
        if ext.lower() not in AUDIO_EXTS:
            continue
        ref = next((stem + e for e in (".mid", ".midi", ".MID") if os.path.exists(stem + e)), None)
        if ref:
            pairs.append((audio, ref))
    return pairs


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("data_dir")
    ap.add_argument("--engines", default="transkun", help="comma-separated transcribers")
    ap.add_argument("--notation", default="", help="optional comma-separated notation engines to also run")
    ap.add_argument("--out", default="eval_out")
    args = ap.parse_args()

    from app.pipeline import notation as notation_mod
    from app.pipeline.beats import beats_from_audio
    from app.pipeline.device import pick_device
    from app.pipeline.run import implied_bpm
    from app.pipeline.timing import build_timing, tempo_inconsistency
    from app.pipeline.transcribers import TRANSCRIBERS

    pairs = find_pairs(args.data_dir)
    if not pairs:
        sys.exit(f"No audio+MIDI pairs found in {args.data_dir}")
    device = pick_device()
    engines = [e for e in args.engines.split(",") if e]
    notations = [n for n in args.notation.split(",") if n]
    rows = []

    for engine in engines:
        out_dir = os.path.join(args.out, engine)
        os.makedirs(out_dir, exist_ok=True)
        for audio, ref in pairs:
            name = os.path.splitext(os.path.basename(audio))[0]
            est = os.path.join(out_dir, name + ".mid")
            import librosa

            dur = librosa.get_duration(path=audio)
            t0 = time.time()
            try:
                TRANSCRIBERS[engine](audio, est, device)
            except Exception as e:
                print(f"[{engine}] {name}: FAILED {e}")
                continue
            secs = time.time() - t0
            m = note_f1(ref, est)
            row = {"engine": engine, "piece": name, "audio_s": round(dur, 1), "run_s": round(secs, 1),
                   "x_realtime": round(dur / secs, 2), **{k: round(v, 4) for k, v in m.items()}}

            if notations:
                ctx = {"device": device}
                ctx["beats"], ctx["downbeats"] = beats_from_audio(audio, device)
                for n in notations:
                    xml = os.path.join(out_dir, f"{name}.{n}.musicxml")
                    try:
                        if n in notation_mod.AUDIO_ENGINES:
                            notation_mod.AUDIO_ENGINES[n](audio, xml, ctx)
                        else:
                            notation_mod.MIDI_ENGINES[n](est, xml, ctx)
                        anchors = build_timing(xml, est)["anchors"]
                        bpm = implied_bpm(anchors)
                        row[f"{n}_bpm"] = round(bpm, 1) if bpm else None
                        row[f"{n}_rhythm_drift"] = round(tempo_inconsistency(anchors), 3)
                    except Exception as e:
                        row[f"{n}_bpm"] = f"failed: {str(e)[:60]}"
            rows.append(row)
            print(json.dumps(row))

    lines = [f"# Transcription eval — {platform.node()} ({device}), {len(pairs)} pieces", ""]
    lines += ["| engine | onset F1 | onset+offset F1 | precision | recall | × realtime |", "|---|---|---|---|---|---|"]
    for engine in engines:
        rs = [r for r in rows if r["engine"] == engine]
        if not rs:
            continue
        mean = lambda k: np.mean([r[k] for r in rs])  # noqa: E731
        lines.append(
            f"| {engine} | {mean('onset_f1'):.3f} | {mean('onset_offset_f1'):.3f} | {mean('precision'):.3f} "
            f"| {mean('recall'):.3f} | {mean('x_realtime'):.2f} |"
        )
    lines += ["", "## Per piece", "", "```", *[json.dumps(r) for r in rows], "```"]
    os.makedirs(args.out, exist_ok=True)
    with open(os.path.join(args.out, "results.md"), "w") as f:
        f.write("\n".join(lines) + "\n")
    print("\n".join(lines[:4 + len(engines)]))
    print(f"\nSaved {os.path.join(args.out, 'results.md')}")


if __name__ == "__main__":
    main()
