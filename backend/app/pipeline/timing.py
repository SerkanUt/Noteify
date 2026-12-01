import numpy as np


def score_onsets(xml_path: str) -> list[tuple[float, set[int]]]:
    import music21 as m21

    score = m21.converter.parse(xml_path)
    groups: dict[float, set[int]] = {}
    for el in score.flatten().notes:
        if el.duration.isGrace:
            continue
        q = round(float(el.getOffsetInHierarchy(score)), 4)
        for n in el.notes if el.isChord else [el]:
            if n.tie is not None and n.tie.type in ("stop", "continue"):
                continue
            groups.setdefault(q, set()).add(n.pitch.midi)
    return sorted((q, p) for q, p in groups.items() if p)


def performance_onsets(midi_path: str, window: float = 0.05) -> tuple[list[tuple[float, set[int]]], float]:
    import pretty_midi

    pm = pretty_midi.PrettyMIDI(midi_path)
    notes = sorted((n.start, n.pitch) for inst in pm.instruments if not inst.is_drum for n in inst.notes)
    groups: list[tuple[float, set[int]]] = []
    for t, p in notes:
        if groups and t - groups[-1][0] <= window:
            groups[-1][1].add(p)
        else:
            groups.append((t, {p}))
    return groups, float(pm.get_end_time())


def _pitch_matrix(groups) -> np.ndarray:
    m = np.zeros((len(groups), 128), dtype=np.float32)
    for i, (_, ps) in enumerate(groups):
        m[i, list(ps)] = 1.0
    return m


def build_timing(xml_path: str, midi_path: str) -> dict:
    import librosa

    s_groups = score_onsets(xml_path)
    p_groups, duration = performance_onsets(midi_path)
    if not s_groups or not p_groups:
        return {"anchors": [], "duration": duration}

    S, P = _pitch_matrix(s_groups), _pitch_matrix(p_groups)
    inter = S @ P.T
    union = S.sum(1)[:, None] + P.sum(1)[None, :] - inter
    cost = 1.0 - inter / np.maximum(union, 1.0)
    _, path = librosa.sequence.dtw(C=cost, backtrack=True)
    path = path[::-1]

    anchors: list[list[float]] = []
    seen: set[int] = set()
    for i, j in path:
        if i in seen or cost[i, j] > 0.5:
            continue
        seen.add(i)
        q, t = float(s_groups[i][0]), float(p_groups[j][0])
        if anchors and (q <= anchors[-1][0] or t <= anchors[-1][1] + 0.01):
            continue
        anchors.append([q, t])

    if len(anchors) < 2:
        anchors = [[float(s_groups[0][0]), float(p_groups[0][0])], [float(s_groups[-1][0]), float(p_groups[-1][0])]]
    return {"anchors": [[q, round(t, 4)] for q, t in anchors], "duration": round(duration, 4)}


def tempo_inconsistency(anchors: list[list[float]], factor: float = 1.8) -> float:
    if len(anchors) < 6:
        return 0.0
    a = np.asarray(anchors, float)
    dq = a[3:, 0] - a[:-3, 0]
    dt = a[3:, 1] - a[:-3, 1]
    bpm = 60.0 * dq / np.maximum(dt, 1e-3)
    med = np.median(bpm)
    bad = (bpm > med * factor) | (bpm < med / factor)
    return float((dt * bad).sum() / max(dt.sum(), 1e-6))
