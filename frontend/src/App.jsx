import { useCallback, useEffect, useState } from "react";
import { errorMessage, pollJob, renameSong, unpublishSong } from "./lib/api";
import { fetchLibrary } from "./lib/files";
import { navigate, useHashRoute } from "./lib/route";
import JobPage from "./pages/JobPage";
import LibraryPage from "./pages/LibraryPage";
import Shell from "./pages/Shell";
import SongPage from "./pages/SongPage";
import Uploader from "./pages/components/Uploader";

export default function App() {
  const route = useHashRoute();
  const [result, setResult] = useState(null);
  const [jobError, setJobError] = useState(null);
  const [songs, setSongs] = useState(null);
  const [libraryError, setLibraryError] = useState(null);

  const reloadSongs = useCallback(() => {
    fetchLibrary()
      .then((list) => {
        setSongs(list);
        setLibraryError(null);
      })
      .catch((e) => setLibraryError(errorMessage(e)));
  }, []);
  useEffect(reloadSongs, [reloadSongs]);

  useEffect(() => {
    if (!route.job || result?.jobId === route.job) return;
    let cancelled = false;
    setJobError(null);
    pollJob(route.job)
      .then((s) => {
        if (cancelled) return;
        if (s.status === "completed") setResult({ ...s.result, jobId: route.job });
        else setJobError(s.status === "failed" ? s.error : "This job isn't finished yet.");
      })
      .catch((e) => !cancelled && setJobError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, [route.job, result?.jobId]);

  function onResult(r) {
    setResult(r);
    setJobError(null);
    navigate({ job: r.jobId });
  }

  async function rename(song) {
    const title = window.prompt("New title", song.title);
    if (!title || title.trim() === song.title) return;
    try {
      await renameSong(song.slug, title);
      reloadSongs();
    } catch (e) {
      window.alert(errorMessage(e));
    }
  }

  async function unpublish(song) {
    if (!window.confirm(`Remove “${song.title}” from the library? Push to GitHub afterwards to take it offline.`)) return;
    try {
      await unpublishSong(song.slug);
      reloadSongs();
    } catch (e) {
      window.alert(errorMessage(e));
    }
  }

  let page;
  if (route.song) {
    const song = songs?.find((s) => s.slug === route.song);
    page = song ? (
      <SongPage
        song={song}
        banner={<p className="notice">Preview: this is how the song looks on the public site once you push.</p>}
      />
    ) : (
      <p className="muted">{songs ? "That song isn't in the library." : "Loading…"}</p>
    );
  } else if (route.job) {
    page =
      result?.jobId === route.job ? (
        <JobPage result={result} onPublished={reloadSongs} />
      ) : (
        <p className="muted">{jobError ?? "Loading…"}</p>
      );
  } else {
    page = (
      <>
        <div className="panel">
          <Uploader onResult={onResult} />
        </div>
        <h2 className="library__heading">Published library</h2>
        <p className="muted small" style={{ margin: "0 0 14px" }}>
          These songs go online at noteify.osutoglu.com when you push to GitHub.
        </p>
        <LibraryPage
          songs={songs}
          error={libraryError}
          renderActions={(song) => (
            <>
              <button className="btn btn--ghost" onClick={() => rename(song)}>Rename</button>
              <button className="btn btn--danger" onClick={() => unpublish(song)}>Unpublish</button>
            </>
          )}
        />
      </>
    );
  }

  return <Shell>{page}</Shell>;
}
