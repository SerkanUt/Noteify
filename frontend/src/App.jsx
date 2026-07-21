import { useState } from "react";
import "./App.css";
import Uploader from "./pages/components/Uploader";
import SheetMusicViewer from "./pages/components/SheetMusicViewer";
import MidiPlayer from './pages/components/MidiPlayer'

export default function App() {
  const [result, setResult] = useState(null);

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#0f172a",
        color: "#f1f5f9",
        fontFamily: "system-ui, sans-serif",
      }}
    >
      <header
        style={{
          padding: "24px 40px",
          borderBottom: "1px solid rgba(255,255,255,0.08)",
        }}
      >
        <span style={{ fontSize: 22, fontWeight: 700 }}>🎼 Transcribe</span>
      </header>

      <main style={{ maxWidth: 820, margin: "0 auto", padding: "56px 24px" }}>
        {!result && (
          <div
            style={{
              background: "rgba(255,255,255,0.04)",
              border: "1px solid rgba(255,255,255,0.1)",
              borderRadius: 16,
              padding: 32,
              marginBottom: 32,
            }}
          >
            <Uploader onResult={setResult} />
          </div>
        )}

        {result && (
          <div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                marginBottom: 20,
              }}
            >
              <h2 style={{ fontSize: 20, fontWeight: 700 }}>Your score</h2>
              <div style={{ display: "flex", gap: 10 }}>
                <a
                  href={result.result.xml_url}
                  download
                  style={dlBtn("#6c63ff")}
                >
                  ↓ MusicXML
                </a>
                <a href={result.result.midi_url} download style={dlBtn("#0ea5e9")}>
                  ↓ MIDI
                </a>
              </div>
            </div>

            <div
              style={{ background: "#fff", borderRadius: 12, padding: 24 }}
            >
              <MidiPlayer midiUrl={result.result.midi_url} />
              <SheetMusicViewer jobId={result.jobId} />
            </div>

            <button
              onClick={() => setResult(null)}
              style={{
                marginTop: 24,
                background: "none",
                border: "1px solid rgba(255,255,255,0.15)",
                color: "#94a3b8",
                padding: "8px 20px",
                borderRadius: 8,
                cursor: "pointer",
              }}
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
  return {
    background: color,
    color: "#fff",
    padding: "8px 18px",
    borderRadius: 8,
    textDecoration: "none",
    fontSize: 13,
    fontWeight: 600,
  };
}
