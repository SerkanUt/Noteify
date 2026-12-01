import axios from "axios";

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

export async function fetchScore(jobId) {
  const { data } = await api.get(`/jobs/${jobId}/files/score.musicxml`, { responseType: "text" });
  return data;
}

export async function fetchTiming(jobId) {
  const { data } = await api.get(`/jobs/${jobId}/files/timing.json`);
  return data;
}

export async function fetchMidi(jobId) {
  const { data } = await api.get(`/jobs/${jobId}/files/performance.mid`, { responseType: "arraybuffer" });
  return data;
}

export async function fetchAudio(jobId) {
  const { data } = await api.get(`/jobs/${jobId}/audio`, { responseType: "blob" });
  return data;
}

export function errorMessage(err) {
  return err?.response?.data?.detail ?? err?.message ?? "Something went wrong";
}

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
