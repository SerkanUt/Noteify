import { useMemo, useState } from "react";
import { errorMessage, fileUrl, jobSource, publishJob } from "../lib/api";
import { routeHref } from "../lib/route";
import ScorePlayer from "./components/ScorePlayer";

const ENGINE_NAMES = {
  transkun: "Transkun",
  bytedance: "ByteDance",
  aria_amt: "aria-amt",
  m2st: "MIDI2ScoreTransformer",
  beatgrid: "beat grid",
  rubato: "Rubato",
  musescore: "MuseScore",
};

const titleFromFilename = (name = "") => name.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").trim();

function PublishControl({ jobId, filename, onPublished }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(() => titleFromFilename(filename));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [published, setPublished] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const song = await publishJob(jobId, title);
      setPublished(song);
      setOpen(false);
      onPublished?.(song);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (published) {
    return (
      <p className="notice">
        Published as “{published.title}”. Push to GitHub to put it online ·{" "}
        <a href={routeHref({ song: published.slug })}>preview the public page</a>
      </p>
    );
  }
  if (!open) {
    return (
      <button className="btn btn--ghost" onClick={() => setOpen(true)}>
        Publish to library…
      </button>
    );
  }
  return (
    <form className="publish" onSubmit={submit}>
      <input
        className="input"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Song title"
        aria-label="Song title"
        autoFocus
      />
      <button className="btn" type="submit" disabled={busy || !title.trim()}>
        {busy ? "Publishing…" : "Publish"}
      </button>
      <button className="btn btn--ghost" type="button" onClick={() => setOpen(false)} disabled={busy}>
        Cancel
      </button>
      {error && <p className="small" style={{ color: "#f87171", width: "100%", margin: 0 }}>{error}</p>}
    </form>
  );
}

export default function JobPage({ result, onPublished }) {
  const { jobId, meta } = result;
  const source = useMemo(() => jobSource(jobId, result.has_audio), [jobId, result.has_audio]);

  return (
    <div>
      <a className="back-link" href={routeHref()}>← Transcribe another file</a>
      <div className="song-head">
        <div>
          <h2>{result.filename}</h2>
          {meta && (
            <p className="muted small">
              {meta.transcriber && `${ENGINE_NAMES[meta.transcriber] ?? meta.transcriber} → `}
              {ENGINE_NAMES[meta.notation] ?? meta.notation}
              {meta.bpm ? ` · ~${Math.round(meta.bpm)} BPM` : ""}
              {result.worker ? ` · ran on ${result.worker} (${meta.device})` : ""}
            </p>
          )}
        </div>
        <div className="song-head__actions">
          <a className="btn" href={fileUrl(jobId, "score.musicxml", true)}>↓ MusicXML</a>
          <a className="btn btn--blue" href={fileUrl(jobId, "performance.mid", true)}>↓ MIDI</a>
        </div>
      </div>

      <div style={{ marginBottom: 16 }}>
        <PublishControl key={jobId} jobId={jobId} filename={result.filename} onPublished={onPublished} />
      </div>

      {meta?.warnings?.length > 0 && (
        <ul className="warnings">
          {meta.warnings.map((w) => <li key={w}>{w}</li>)}
        </ul>
      )}

      <ScorePlayer key={source.id} source={source} />
    </div>
  );
}
