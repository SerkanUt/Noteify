import axios from "axios";
import { errorMessage } from "./files";

const api = axios.create({ baseURL: "/api" });

export async function fetchEngines() {
  const { data } = await api.get("/jobs/engines");
  return data;
}

export async function uploadFile(file, { transcriber, notation, target } = {}) {
  const form = new FormData();
  form.append("file", file);
  if (transcriber) form.append("transcriber", transcriber);
  if (notation) form.append("notation", notation);
  if (target) form.append("target", target);
  const { data } = await api.post("/jobs", form);
  return data;
}

export async function pollJob(jobId) {
  const { data } = await api.get(`/jobs/${jobId}`);
  return data;
}

export const fileUrl = (jobId, name, download = false) =>
  `/api/jobs/${jobId}/files/${name}${download ? "?download=true" : ""}`;

export function jobSource(jobId, hasAudio) {
  return {
    id: `job:${jobId}`,
    score: fileUrl(jobId, "score.musicxml"),
    timing: fileUrl(jobId, "timing.json"),
    midi: fileUrl(jobId, "performance.mid"),
    audio: hasAudio ? `/api/jobs/${jobId}/audio` : null,
  };
}

export async function publishJob(jobId, title) {
  const { data } = await api.post("/library", { job_id: jobId, title });
  return data;
}

export async function renameSong(slug, title) {
  const { data } = await api.patch(`/library/${slug}`, { title });
  return data;
}

export async function unpublishSong(slug) {
  await api.delete(`/library/${slug}`);
}

export { errorMessage };

export function startPolling(jobId, { onUpdate, onDone, onError, interval = 1500 }) {
  let stopped = false;
  let timer;
  async function tick() {
    if (stopped) return;
    try {
      const status = await pollJob(jobId);
      onUpdate?.(status);
      if (status.status === "completed") return onDone(status);
      if (status.status === "failed") return onError(new Error(status.error ?? "Job failed"));
    } catch (error) {
      return onError(error);
    }
    timer = setTimeout(tick, interval);
  }
  tick();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
