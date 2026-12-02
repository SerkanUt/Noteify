async function get(url, init) {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`Couldn't load ${url.split("/").pop()} (${res.status})`);
  return res;
}

export const fetchText = async (url) => (await get(url)).text();
export const fetchJson = async (url, init) => (await get(url, init)).json();
export const fetchArrayBuffer = async (url) => (await get(url)).arrayBuffer();
export const fetchBlob = async (url) => (await get(url)).blob();

export function errorMessage(err) {
  return err?.response?.data?.detail ?? err?.message ?? "Something went wrong";
}

const LIBRARY = `${import.meta.env.BASE_URL}library`;

export const fetchLibrary = () => fetchJson(`${LIBRARY}/index.json`, { cache: "no-cache" });

export function librarySource(song) {
  const base = `${LIBRARY}/${song.slug}`;
  return {
    id: `song:${song.slug}`,
    score: `${base}/score.musicxml`,
    timing: `${base}/timing.json`,
    midi: `${base}/performance.mid`,
    audio: song.audio ? `${base}/${song.audio}` : null,
  };
}

export function formatDuration(seconds) {
  if (!Number.isFinite(seconds)) return "";
  const m = Math.floor(seconds / 60);
  return `${m}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;
}
