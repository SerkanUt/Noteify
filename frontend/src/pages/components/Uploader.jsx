import React from "react";
import { uploadAudio, startPolling } from "../../lib/api";

export default function Uploader({ onResult }) {
  const [phase, setPhase] = React.useState("idle");
  const [label, setLabel] = React.useState("");
  const [pct, setPct] = React.useState(0);

  async function handleFile(file) {
    if (!file) return;
    setPhase("uploading");
    setLabel("Uploading audio");
    setPct(10);

    try {
      const jobId = await uploadAudio(file);
      setPhase("processing");
      setLabel("Processing");

      startPolling(jobId, {
        onUpdate(status) {
          if (status.status === "processing") {
            setPhase("processing");
            setLabel(status.details?.step ?? "Processing");
            setPct(status.details?.pct ?? 50);
          }
        },
        onDone(status) {
          setPhase("done");
          setPct(100);
          onResult?.({ ...status, jobId });
        },
        onError(error) {
          setPhase("error");
          console.error("Something went wrong, try again later", error);
        },
      });
    } catch (error) {
      setPhase("error");
      console.error("Something went wrong, try again later", error);
    }
  }

  const busy = phase === "uploading" || phase === "processing";

  return (
    <div>
      <h2 style={{ fontSize: 18, fontWeight: 600, marginBottom: 8 }}>Upload audio</h2>
      <p style={{ color: "#94a3b8", marginBottom: 16, fontSize: 14 }}>
        Upload an audio file to transcribe it into sheet music.
      </p>
      <input
        type="file"
        accept="audio/*"
        disabled={busy}
        onChange={(e) => handleFile(e.target.files?.[0])}
      />

      {busy && (
        <div style={{ marginTop: 16 }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: 14,
              marginBottom: 6,
            }}
          >
            <span>{label}</span>
            <span>{pct}%</span>
          </div>
          <div
            style={{
              background: "rgba(255,255,255,0.1)",
              borderRadius: 8,
              height: 8,
            }}
          >
            <div
              style={{
                background: "#6c63ff",
                height: "100%",
                borderRadius: 8,
                width: `${pct}%`,
                transition: "width 0.3s ease",
              }}
            />
          </div>
        </div>
      )}

      {phase === "error" && (
        <p style={{ color: "#f87171", marginTop: 12, fontSize: 14 }}>
          Something went wrong. Please try again.
        </p>
      )}
    </div>
  );
}
