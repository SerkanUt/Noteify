import axios from "axios";

const api = axios.create({ baseURL: "/api" });

export async function uploadAudio(file) {
  const form = new FormData();
  form.append("file", file);
  const { data } = await api.post("/jobs", form);
  return data.job_id;
}

export async function pollJob(job_id) {
  const { data } = await api.get(`/jobs/${job_id}`);
  return data;
}

export async function fetchMusicXml(jobId) {
  const { data } = await api.get(`/jobs/${jobId}/musicxml`, {
    responseType: "text",
  });
  return data;
}

export function startPolling(jobId, { onUpdate, onDone, onError, interval = 1500 }) {
  const id = setInterval(async () => {
    try {
      const status = await pollJob(jobId);
      onUpdate(status);

      if (status.status === "completed") {
        clearInterval(id);
        onDone(status);
      } else if (status.status === "failed") {
        clearInterval(id);
        onError(new Error(status.error ?? "Job failed"));
      }
    } catch (error) {
      clearInterval(id);
      onError(error);
    }
  }, interval);

  return () => clearInterval(id);
}
