import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage, fetchArrayBuffer, fetchBlob, fetchJson, fetchText } from "../../lib/files";
import { AudioPlayer, SynthPlayer } from "../../lib/players";
import { createTimeMapper, eventIndexAt, indexTimemap } from "../../lib/timing";
import { defaultName } from "../../lib/notes";
import PianoKeyboard from "./PianoKeyboard";
import "./ScorePlayer.css";

const SCALE = 40;
const SPEEDS = [0.5, 0.75, 1, 1.25];
const DOCK_MARGIN = 200;
const NO_PITCHES = new Set();
const NO_SELECTION = new Map();
const STEPS = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
const ACCIDENTALS = { "-2": "𝄫", "-1": "♭", 0: "", 1: "♯", 2: "𝄪" };

function asObject(value) {
  if (typeof value !== "string") return value ?? null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

let verovioModule = null;
async function createToolkit() {
  if (!verovioModule) {
    verovioModule = (async () => {
      const { default: createVerovioModule } = await import("verovio/wasm");
      return createVerovioModule();
    })();
  }
  const [{ VerovioToolkit }, module] = await Promise.all([import("verovio/esm"), verovioModule]);
  return new VerovioToolkit(module);
}

function formatTime(s) {
  if (!Number.isFinite(s)) return "0:00";
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}

export default function ScorePlayer({ source }) {
  const hasAudio = Boolean(source.audio);
  const wrapRef = useRef(null);
  const scoreRef = useRef(null);
  const cursorRef = useRef(null);

  const tkRef = useRef(null);
  const noteElsRef = useRef(new Map());
  const indexRef = useRef(null);
  const mapperRef = useRef(null);
  const playersRef = useRef({ audio: null, synth: null });
  const litRef = useRef([]);
  const lastEventRef = useRef(-2);
  const followRef = useRef(true);
  const pitchRef = useRef(new Map());
  const selectedIdsRef = useRef([]);

  const [status, setStatus] = useState("loading");
  const [error, setError] = useState(null);
  const [mode, setMode] = useState(hasAudio ? "audio" : "synth");
  const [modeLoading, setModeLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRate] = useState(1);
  const [follow, setFollow] = useState(true);
  const [activePitches, setActivePitches] = useState(NO_PITCHES);
  const [selected, setSelected] = useState(NO_SELECTION);
  followRef.current = follow;

  const player = () => playersRef.current[mode];

  const renderScore = useCallback(() => {
    const tk = tkRef.current;
    const host = scoreRef.current;
    if (!tk || !host) return;
    const width = host.clientWidth || 800;
    tk.setOptions({
      scale: SCALE,
      pageWidth: Math.round((width * 100) / SCALE),
      pageHeight: 60000,
      adjustPageHeight: true,
      breaks: "auto",
      header: "none",
      footer: "none",
      pageMarginLeft: 40,
      pageMarginRight: 40,
      pageMarginTop: 40,
    });
    tk.redoLayout();
    let html = "";
    for (let p = 1; p <= tk.getPageCount(); p++) html += tk.renderToSVG(p);
    host.innerHTML = html;
    const map = new Map();
    host.querySelectorAll("g.note").forEach((el) => map.set(el.id, el));
    noteElsRef.current = map;
    for (const id of selectedIdsRef.current) map.get(id)?.classList.add("is-selected");
    litRef.current = [];
    lastEventRef.current = -2;
  }, []);

  useEffect(() => {
    let cancelled = false;
    const players = playersRef.current;
    (async () => {
      try {
        const [tk, xml, timing] = await Promise.all([createToolkit(), fetchText(source.score), fetchJson(source.timing)]);
        if (cancelled) return;
        tkRef.current = tk;
        if (!tk.loadData(xml)) throw new Error("Verovio could not read the score");
        renderScore();
        const timemap = tk.renderToTimemap({ includeMeasures: false, includeRests: false });
        indexRef.current = indexTimemap(timemap);
        mapperRef.current = createTimeMapper(timing.anchors);
        if (import.meta.env.DEV) window.__scorePlayer = { timemap, timing, index: indexRef.current };
        setDuration(timing.duration);

        const initial = hasAudio ? "audio" : "synth";
        players[initial] = await createPlayer(initial);
        if (cancelled) return players[initial]?.dispose();
        setDuration(players[initial].duration || timing.duration);
        setStatus("ready");
      } catch (e) {
        if (!cancelled) {
          setError(errorMessage(e));
          setStatus("error");
        }
      }
    })();
    return () => {
      cancelled = true;
      players.audio?.dispose();
      players.synth?.dispose();
      playersRef.current = { audio: null, synth: null };
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, hasAudio, renderScore]);

  async function createPlayer(kind) {
    const p =
      kind === "audio" ? new AudioPlayer(await fetchBlob(source.audio)) : new SynthPlayer(await fetchArrayBuffer(source.midi));
    await p.ready();
    p.onEnded = () => setPlaying(false);
    return p;
  }

  useEffect(() => {
    const host = scoreRef.current;
    if (!host) return;
    let last = host.clientWidth;
    let t;
    const ro = new ResizeObserver(() => {
      if (Math.abs(host.clientWidth - last) < 20 || !tkRef.current) return;
      last = host.clientWidth;
      clearTimeout(t);
      t = setTimeout(renderScore, 150);
    });
    ro.observe(host);
    return () => {
      ro.disconnect();
      clearTimeout(t);
    };
  }, [renderScore]);

  const pitchOf = useCallback((id) => {
    const cache = pitchRef.current;
    if (cache.has(id)) return cache.get(id);
    const tk = tkRef.current;
    let info = null;
    if (tk) {
      const midi = asObject(tk.getMIDIValuesForElement(id))?.pitch;
      const attr = asObject(tk.getElementAttr(id)) ?? {};
      const step = STEPS[attr.pname];
      const oct = Number(attr.oct);
      const written = step != null && Number.isFinite(oct) ? 12 * (oct + 1) + step : null;
      const pitch = Number.isFinite(midi) && midi > 0 ? midi : written;
      if (pitch != null) {
        const alter = written != null ? pitch - written : null;
        const name =
          alter != null && alter in ACCIDENTALS
            ? `${attr.pname.toUpperCase()}${ACCIDENTALS[alter]}${oct}`
            : defaultName(pitch);
        info = { pitch, name };
      }
    }
    cache.set(id, info);
    return info;
  }, []);

  const updateCursor = useCallback((t) => {
    const idx = indexRef.current;
    const mapper = mapperRef.current;
    if (!idx || !mapper) return;
    const i = eventIndexAt(idx.events, mapper.secondsToQ(t) + 1e-3);
    if (i === lastEventRef.current) return;
    lastEventRef.current = i;

    for (const el of litRef.current) el.classList.remove("is-playing", "is-onset");
    litRef.current = [];
    const cursor = cursorRef.current;
    if (i < 0) {
      if (cursor) cursor.style.opacity = "0";
      setActivePitches(NO_PITCHES);
      return;
    }
    const ev = idx.events[i];
    const pitches = new Set();
    for (const id of ev.sounding) {
      const info = pitchOf(id);
      if (info) pitches.add(info.pitch);
    }
    setActivePitches(pitches);
    const els = noteElsRef.current;
    for (const id of ev.sounding) {
      const el = els.get(id);
      if (el) {
        el.classList.add("is-playing");
        litRef.current.push(el);
      }
    }
    const anchorEl = els.get(ev.onsets[0]) ?? els.get(ev.sounding[0]);
    if (!anchorEl || !cursor || !wrapRef.current) return;
    for (const id of ev.onsets) els.get(id)?.classList.add("is-onset");
    const wrap = wrapRef.current.getBoundingClientRect();
    const noteBox = anchorEl.getBoundingClientRect();
    const sysBox = (anchorEl.closest("g.system") ?? anchorEl).getBoundingClientRect();
    cursor.style.opacity = "1";
    cursor.style.transform = `translate(${noteBox.left - wrap.left + noteBox.width / 2 - 1}px, ${sysBox.top - wrap.top - 8}px)`;
    cursor.style.height = `${sysBox.height + 16}px`;

    if (followRef.current) {
      const margin = DOCK_MARGIN;
      if (sysBox.top < 80 || sysBox.bottom > window.innerHeight - margin) {
        window.scrollBy({ top: sysBox.top - window.innerHeight * 0.3, behavior: "smooth" });
      }
    }
  }, [pitchOf]);

  useEffect(() => {
    if (status !== "ready") return;
    let raf;
    let shown = -1;
    const loop = () => {
      const p = playersRef.current[mode];
      if (p) {
        const t = p.currentTime;
        updateCursor(t);
        if (Math.abs(t - shown) > 0.1) {
          shown = t;
          setTime(t);
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [status, mode, updateCursor]);

  async function togglePlay() {
    const p = player();
    if (!p) return;
    if (p.playing) {
      p.pause();
      setPlaying(false);
    } else {
      await p.play();
      setPlaying(true);
    }
  }

  function seek(t) {
    const p = player();
    if (!p) return;
    p.seek(t);
    lastEventRef.current = -2;
    updateCursor(t);
    setTime(t);
  }

  async function switchMode(next) {
    if (next === mode || modeLoading) return;
    const current = player();
    const t = current?.currentTime ?? 0;
    const wasPlaying = current?.playing;
    current?.pause();
    setPlaying(false);
    if (!playersRef.current[next]) {
      setModeLoading(true);
      try {
        playersRef.current[next] = await createPlayer(next);
      } catch (e) {
        setError(errorMessage(e));
        setModeLoading(false);
        return;
      }
      setModeLoading(false);
    }
    const p = playersRef.current[next];
    p.setRate(rate);
    p.seek(t);
    setMode(next);
    setDuration(p.duration);
    if (wasPlaying) {
      await p.play();
      setPlaying(true);
    }
  }

  function changeRate(r) {
    setRate(r);
    player()?.setRate(r);
  }

  function onScoreClick(e) {
    const els = noteElsRef.current;
    for (const id of selectedIdsRef.current) els.get(id)?.classList.remove("is-selected");
    const noteEl = e.target.closest?.("g.note");
    const chordEl = noteEl ? null : e.target.closest?.("g.chord");
    const ids = noteEl ? [noteEl.id] : chordEl ? [...chordEl.querySelectorAll("g.note")].map((n) => n.id) : [];
    const next = new Map();
    for (const id of ids) {
      const info = pitchOf(id);
      if (!info) continue;
      els.get(id)?.classList.add("is-selected");
      next.set(info.pitch, info.name);
    }
    selectedIdsRef.current = ids;
    setSelected(next.size ? next : NO_SELECTION);
  }

  const toggleRef = useRef(togglePlay);
  toggleRef.current = togglePlay;
  useEffect(() => {
    const onKey = (e) => {
      if (e.code === "Space" && !["INPUT", "SELECT", "BUTTON", "TEXTAREA"].includes(e.target.tagName)) {
        e.preventDefault();
        toggleRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="score-player">
      {status === "loading" && <p className="score-player__msg">Loading score…</p>}
      {error && <p className="score-player__msg score-player__msg--error">{error}</p>}

      <div className="score-player__paper" ref={wrapRef}>
        <div className="score-player__cursor" ref={cursorRef} />
        <div className="score-player__svg" ref={scoreRef} onClick={onScoreClick} />
      </div>

      {status === "ready" && (
        <div className="dock">
          <PianoKeyboard active={activePitches} selected={selected} />
          <div className="transport" role="toolbar" aria-label="Playback">
            <button className="transport__play" onClick={togglePlay} aria-label={playing ? "Pause" : "Play"}>
              {playing ? "❚❚" : "▶"}
            </button>
            <span className="transport__time">{formatTime(time)}</span>
            <input
              className="transport__seek"
              type="range"
              min={0}
              max={duration || 0}
              step={0.05}
              value={Math.min(time, duration || 0)}
              onChange={(e) => seek(Number(e.target.value))}
              aria-label="Seek"
            />
            <span className="transport__time">{formatTime(duration)}</span>
  
            {hasAudio && (
              <div className="segmented" role="radiogroup" aria-label="Sound">
                <button role="radio" aria-checked={mode === "audio"} className={mode === "audio" ? "on" : ""} onClick={() => switchMode("audio")}>
                  Recording
                </button>
                <button role="radio" aria-checked={mode === "synth"} className={mode === "synth" ? "on" : ""} onClick={() => switchMode("synth")}>
                  {modeLoading ? "Loading…" : "Piano"}
                </button>
              </div>
            )}
  
            <select className="transport__select" value={rate} onChange={(e) => changeRate(Number(e.target.value))} aria-label="Speed">
              {SPEEDS.map((s) => (
                <option key={s} value={s}>{s}×</option>
              ))}
            </select>
            <label className="transport__follow">
              <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Follow
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
