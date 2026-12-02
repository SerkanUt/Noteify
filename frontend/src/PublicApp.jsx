import { useEffect, useState } from "react";
import { errorMessage, fetchLibrary } from "./lib/files";
import { routeHref, useHashRoute } from "./lib/route";
import LibraryPage from "./pages/LibraryPage";
import Shell from "./pages/Shell";
import SongPage from "./pages/SongPage";

export default function PublicApp() {
  const route = useHashRoute();
  const [songs, setSongs] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    fetchLibrary()
      .then(setSongs)
      .catch((e) => setError(errorMessage(e)));
  }, []);

  let page;
  if (route.song) {
    const song = songs?.find((s) => s.slug === route.song);
    page = song ? (
      <SongPage song={song} />
    ) : (
      <p className="muted">
        {songs || error ? (
          <>
            That song isn't here. <a className="back-link" href={routeHref()}>See all songs</a>
          </>
        ) : (
          "Loading…"
        )}
      </p>
    );
  } else {
    page = (
      <>
        <section className="library__intro">
          <h1>Piano sheet music from recordings</h1>
          <p className="muted">
            Each score here was generated from a piano recording with Noteify. Open a song to read the sheet music,
            play it back with the original recording or a piano, and watch every note on the keyboard.
          </p>
        </section>
        <LibraryPage songs={songs} error={error} />
      </>
    );
  }

  return (
    <Shell
      aside={
        <a className="muted small" href="https://github.com/SerkanUt/Noteify" target="_blank" rel="noopener">
          Code on GitHub
        </a>
      }
    >
      {page}
    </Shell>
  );
}
