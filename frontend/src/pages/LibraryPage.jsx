import { formatDuration } from "../lib/files";
import { routeHref } from "../lib/route";

function details(song) {
  return [formatDuration(song.duration), song.bpm ? `~${song.bpm} BPM` : null].filter(Boolean).join(" · ");
}

export default function LibraryPage({ songs, error, renderActions }) {
  if (error) return <p className="muted">Couldn't load the library: {error}</p>;
  if (!songs) return <p className="muted">Loading songs…</p>;
  if (!songs.length) return <p className="muted">No songs published yet.</p>;

  return (
    <ul className="library__grid">
      {songs.map((song) => (
        <li key={song.slug} className="song-card">
          <a className="song-card__open" href={routeHref({ song: song.slug })}>
            <h3 className="song-card__title">{song.title}</h3>
            <span className="muted small">{details(song)}</span>
          </a>
          {renderActions && <div className="song-card__actions">{renderActions(song)}</div>}
        </li>
      ))}
    </ul>
  );
}
