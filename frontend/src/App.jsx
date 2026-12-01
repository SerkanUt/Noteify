import { useEffect, useState } from "react";
import Uploader from "./pages/components/Uploader";
import ScorePlayer from "./pages/components/ScorePlayer";
import { fileUrl, pollJob } from "./lib/api";

const jobFromHash = () => new URLSearchParams(window.location.hash.slice(1)).get("job");

const ENGINE_NAMES = {
  transkun: "Transkun",
  bytedance: "ByteDance",
  aria_amt: "aria-amt",
  m2st: "MIDI2ScoreTransformer",
  beatgrid: "beat grid",
  rubato: "Rubato",
  musescore: "MuseScore",
};

export default function App() {
  const [result, setResultState] = useState(null);
  const meta = result?.meta;

  function setResult(r) {
    setResultState(r);
    window.history.replaceState(null, "", r ? `#job=${r.jobId}` : window.location.pathname);
  }
  useEffect(() => {
    const jobId = jobFromHash();
    if (!jobId) return;
    pollJob(jobId)
      .then((s) => s.status === "completed" && setResultState({ ...s.result, jobId }))
      .catch(() => {});
  }, []);

  return (
    <div style={{ minHeight: "100vh", background: "#0f172a", color: "#f1f5f9", fontFamily: "system-ui, sans-serif" }}>
      <header style={{ padding: "24px 40px", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
        <span style={{ fontSize: 22, fontWeight: 700 }}>🎼 Noteify</span>
      </header>

      <main style={{ maxWidth: 1100, margin: "0 auto", padding: "40px 24px 80px" }}>
        {!result && (
          <div style={{ maxWidth: 760, margin: "0 auto", background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 16, padding: 32 }}>
            <Uploader onResult={setResult} />
          </div>
        )}

        {result && (
          <div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12, justifyContent: "space-between", alignItems: "flex-end", marginBottom: 16 }}>
              <div>
                <h2 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>{result.filename}</h2>
                {meta && (
                  <p style={{ margin: "6px 0 0", fontSize: 13, color: "#94a3b8" }}>
                    {meta.transcriber && `${ENGINE_NAMES[meta.transcriber] ?? meta.transcriber} → `}
                    {ENGINE_NAMES[meta.notation] ?? meta.notation}
                    {meta.bpm ? ` · ~${Math.round(meta.bpm)} BPM` : ""}
                    {result.worker ? ` · ran on ${result.worker} (${meta.device})` : ""}
                  </p>
                )}
              </div>
              <div style={{ display: "flex", gap: 10 }}>
                <a href={fileUrl(result.jobId, "score.musicxml", true)} style={dlBtn("#6c63ff")}>↓ MusicXML</a>
                <a href={fileUrl(result.jobId, "performance.mid", true)} style={dlBtn("#0ea5e9")}>↓ MIDI</a>
              </div>
            </div>

            {meta?.warnings?.length > 0 && (
              <ul style={{ margin: "0 0 16px", padding: "10px 14px 10px 30px", fontSize: 13, color: "#fcd34d", background: "rgba(252,211,77,0.08)", borderRadius: 10 }}>
                {meta.warnings.map((w) => <li key={w}>{w}</li>)}
              </ul>
            )}

            <ScorePlayer key={result.jobId} jobId={result.jobId} hasAudio={result.has_audio} />

            <button
              onClick={() => setResult(null)}
              style={{ marginTop: 24, background: "none", border: "1px solid rgba(255,255,255,0.15)", color: "#94a3b8", padding: "8px 20px", borderRadius: 8, cursor: "pointer" }}
            >
              ← Transcribe another file
            </button>
          </div>
        )}
      </main>
    </div>
  );
}

function dlBtn(color) {
  return { background: color, color: "#fff", padding: "8px 18px", borderRadius: 8, textDecoration: "none", fontSize: 13, fontWeight: 600 };
}
