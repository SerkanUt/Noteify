import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage, fetchAudio, fetchMidi, fetchScore, fetchTiming } from "../../lib/api";
import { AudioPlayer, SynthPlayer } from "../../lib/players";
import { createTimeMapper, eventIndexAt, indexTimemap } from "../../lib/timing";
import "./ScorePlayer.css";

const SCALE = 40;
const SPEEDS = [0.5, 0.75, 1, 1.25];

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

export default function ScorePlayer({ jobId, hasAudio }) {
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

  const [status, setStatus] = useState("loading");
  const [error, setError] = useState(null);
  const [mode, setMode] = useState(hasAudio ? "audio" : "synth");
  const [modeLoading, setModeLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRate] = useState(1);
  const [follow, setFollow] = useState(true);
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
    litRef.current = [];
    lastEventRef.current = -2;
  }, []);

  useEffect(() => {
    let cancelled = false;
    const players = playersRef.current;
    (async () => {
      try {
        const [tk, xml, timing] = await Promise.all([createToolkit(), fetchScore(jobId), fetchTiming(jobId)]);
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
  }, [jobId, hasAudio, renderScore]);

  async function createPlayer(kind) {
    const p = kind === "audio" ? new AudioPlayer(await fetchAudio(jobId)) : new SynthPlayer(await fetchMidi(jobId));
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
      return;
    }
    const ev = idx.events[i];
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
      const margin = 140;
      if (sysBox.top < 80 || sysBox.bottom > window.innerHeight - margin) {
        window.scrollBy({ top: sysBox.top - window.innerHeight * 0.3, behavior: "smooth" });
      }
    }
  }, []);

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
    const noteEl = e.target.closest?.("g.note");
    const q = noteEl && indexRef.current?.noteStartQ.get(noteEl.id);
    if (q == null || !mapperRef.current) return;
    seek(mapperRef.current.qToSeconds(q));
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
      )}
    </div>
  );
}
