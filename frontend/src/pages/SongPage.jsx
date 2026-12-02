import { useMemo } from "react";
import { formatDuration, librarySource } from "../lib/files";
import { routeHref } from "../lib/route";
import ScorePlayer from "./components/ScorePlayer";

const filename = (title, ext) => `${title.replace(/[\\/:*?"<>|]+/g, "").trim() || "score"}.${ext}`;

export default function SongPage({ song, banner }) {
  const source = useMemo(() => librarySource(song), [song]);
  const info = [
    formatDuration(song.duration),
    song.bpm ? `~${song.bpm} BPM` : null,
    song.published ? `published ${song.published}` : null,
  ].filter(Boolean);

  return (
    <div>
      <a className="back-link" href={routeHref()}>← All songs</a>
      {banner}
      <div className="song-head">
        <div>
          <h2>{song.title}</h2>
          {info.length > 0 && <p className="muted small">{info.join(" · ")}</p>}
        </div>
        <div className="song-head__actions">
          <a className="btn" href={source.score} download={filename(song.title, "musicxml")}>↓ MusicXML</a>
          <a className="btn btn--blue" href={source.midi} download={filename(song.title, "mid")}>↓ MIDI</a>
        </div>
      </div>
      <ScorePlayer key={source.id} source={source} />
    </div>
  );
}
