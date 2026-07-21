import { useEffect, useRef, useState } from "react";
import { OpenSheetMusicDisplay } from "opensheetmusicdisplay";
import { fetchMusicXml } from "../../lib/api";

export default function SheetMusicViewer({ jobId }) {
  const containerRef = useRef(null);
  const osmdRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!jobId || !containerRef.current) return;

    let cancelled = false;
    const container = containerRef.current;

    async function loadScore() {
      setLoading(true);
      setError(null);
      container.innerHTML = "";

      try {
        const xml = await fetchMusicXml(jobId);
        if (cancelled) return;

        if (osmdRef.current) {
          osmdRef.current.clear();
          osmdRef.current = null;
        }

        const osmd = new OpenSheetMusicDisplay(container, {
          autoResize: true,
          backend: "svg",
          drawTitle: true,
          drawComposer: false,
          drawLyricist: false,
        });

        await osmd.load(xml);
        if (cancelled) {
          osmd.clear();
          return;
        }

        osmdRef.current = osmd;
        osmd.render();
      } catch (err) {
        if (!cancelled) {
          setError(err?.message ?? "Failed to load sheet music");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadScore();

    return () => {
      cancelled = true;
      if (osmdRef.current) {
        osmdRef.current.clear();
        osmdRef.current = null;
      }
      container.innerHTML = "";
    };
  }, [jobId]);

  return (
    <div className="sheet-music-viewer">
      {loading && (
        <p style={{ color: "#64748b", fontSize: 14, margin: "0 0 12px" }}>
          Loading score…
        </p>
      )}
      {error && (
        <p style={{ color: "#dc2626", fontSize: 14, margin: "0 0 12px" }}>
          {error}
        </p>
      )}
      <div ref={containerRef} className="sheet-music-viewer__canvas" />
    </div>
  );
}
