import { useEffect, useRef, useState } from "react";
import { errorMessage, fetchEngines, startPolling, uploadFile } from "../../lib/api";

const selectStyle = {
  background: "rgba(255,255,255,0.06)",
  color: "#f1f5f9",
  border: "1px solid rgba(255,255,255,0.15)",
  borderRadius: 8,
  padding: "8px 10px",
  fontSize: 13,
  width: "100%",
};

export default function Uploader({ onResult }) {
  const [phase, setPhase] = useState("idle");
  const [label, setLabel] = useState("");
  const [pct, setPct] = useState(0);
  const [error, setError] = useState(null);
  const [engines, setEngines] = useState(null);
  const [transcriber, setTranscriber] = useState("transkun");
  const [notation, setNotation] = useState("");
  const [target, setTarget] = useState("local");
  const stopRef = useRef(null);

  useEffect(() => {
    fetchEngines().then(setEngines).catch(() => setEngines(null));
    return () => stopRef.current?.();
  }, []);

  async function handleFile(file) {
    if (!file) return;
    setError(null);
    setPhase("uploading");
    setLabel("Uploading");
    setPct(3);
    try {
      const { job_id: jobId, queue } = await uploadFile(file, {
        transcriber,
        notation: notation || undefined,
        target,
      });
      setPhase("processing");
      setLabel(queue === "gpu" ? "Waiting for the GPU PC…" : "Queued…");
      stopRef.current = startPolling(jobId, {
        onUpdate(status) {
          if (status.status === "processing") {
            setLabel(status.details?.step ?? "Processing");
            setPct(status.details?.pct ?? 50);
          }
        },
        onDone(status) {
          setPhase("done");
          setPct(100);
          onResult?.({ ...status.result, jobId });
        },
        onError(err) {
          setPhase("error");
          setError(errorMessage(err));
        },
      });
    } catch (err) {
      setPhase("error");
      setError(errorMessage(err));
    }
  }

  const busy = phase === "uploading" || phase === "processing";
  const gpuOnly = engines?.transcribers.find((t) => t.id === transcriber)?.gpu_only;

  return (
    <div>
      <h2 style={{ fontSize: 18, fontWeight: 600, margin: "0 0 8px" }}>Upload a piano recording or MIDI</h2>
      <p style={{ color: "#94a3b8", margin: "0 0 20px", fontSize: 14 }}>
        MP3, WAV, FLAC, M4A or MIDI. Solo piano recordings give the most accurate scores.
      </p>

      <input
        type="file"
        accept="audio/*,.mid,.midi"
        disabled={busy}
        onChange={(e) => handleFile(e.target.files?.[0])}
      />

      {engines && (
        <details style={{ marginTop: 20 }}>
          <summary style={{ cursor: "pointer", fontSize: 13, color: "#94a3b8" }}>Engine settings</summary>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14, marginTop: 14 }}>
            <label style={{ fontSize: 12, color: "#94a3b8" }}>
              Audio → notes
              <select style={selectStyle} value={transcriber} disabled={busy} onChange={(e) => setTranscriber(e.target.value)}>
                {engines.transcribers.map((t) => (
                  <option key={t.id} value={t.id} disabled={!t.available_here && !t.gpu_only}>
                    {t.label}{!t.available_here && !t.gpu_only ? " (not installed)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ fontSize: 12, color: "#94a3b8" }}>
              Notes → sheet music
              <select style={selectStyle} value={notation} disabled={busy} onChange={(e) => setNotation(e.target.value)}>
                <option value="">Automatic (best available)</option>
                {engines.notations.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.label}{n.available_here ? "" : " (not installed here)"}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ fontSize: 12, color: "#94a3b8" }}>
              Run on
              <select style={selectStyle} value={gpuOnly ? "gpu" : target} disabled={busy || gpuOnly} onChange={(e) => setTarget(e.target.value)}>
                <option value="local">This Mac</option>
                <option value="gpu">GPU PC worker</option>
              </select>
            </label>
          </div>
        </details>
      )}

      {busy && (
        <div style={{ marginTop: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14, marginBottom: 6 }}>
            <span>{label}</span>
            <span>{pct}%</span>
          </div>
          <div style={{ background: "rgba(255,255,255,0.1)", borderRadius: 8, height: 8 }}>
            <div style={{ background: "#6c63ff", height: "100%", borderRadius: 8, width: `${pct}%`, transition: "width 0.3s ease" }} />
          </div>
        </div>
      )}

      {phase === "error" && (
        <p style={{ color: "#f87171", marginTop: 12, fontSize: 14 }}>{error ?? "Something went wrong. Please try again."}</p>
      )}
    </div>
  );
}
