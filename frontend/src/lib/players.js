import * as Tone from "tone";
import { Midi } from "@tonejs/midi";

export class AudioPlayer {
  constructor(blob) {
    this.url = URL.createObjectURL(blob);
    this.el = new Audio(this.url);
    this.el.preload = "auto";
    this.onEnded = null;
    this.el.addEventListener("ended", () => this.onEnded?.());
  }
  async ready() {
    if (this.el.readyState >= 1) return;
    await new Promise((resolve, reject) => {
      this.el.addEventListener("loadedmetadata", resolve, { once: true });
      this.el.addEventListener("error", () => reject(new Error("Could not load audio")), { once: true });
    });
  }
  get currentTime() { return this.el.currentTime; }
  get duration() { return this.el.duration || 0; }
  get playing() { return !this.el.paused; }
  async play() { await this.el.play(); }
  pause() { this.el.pause(); }
  seek(t) { this.el.currentTime = Math.max(0, Math.min(t, this.duration)); }
  setRate(r) { this.el.playbackRate = r; this.el.preservesPitch = true; }
  dispose() { this.el.pause(); this.el.src = ""; URL.revokeObjectURL(this.url); }
}

const SAMPLE_NOTES = ["A0", "C1", "D#1", "F#1", "A1", "C2", "D#2", "F#2", "A2", "C3", "D#3", "F#3", "A3",
  "C4", "D#4", "F#4", "A4", "C5", "D#5", "F#5", "A5", "C6", "D#6", "F#6", "A6", "C7", "D#7", "F#7", "A7", "C8"];

let sharedSampler = null;
function getSampler() {
  if (!sharedSampler) {
    sharedSampler = new Promise((resolve, reject) => {
      const urls = Object.fromEntries(SAMPLE_NOTES.map((n) => [n, n.replace("#", "s") + ".mp3"]));
      const s = new Tone.Sampler({
        urls,
        release: 1,
        baseUrl: "https://tonejs.github.io/audio/salamander/",
        onload: () => resolve(s),
        onerror: (e) => { sharedSampler = null; reject(e); },
      }).toDestination();
    });
  }
  return sharedSampler;
}

export class SynthPlayer {
  constructor(midiArrayBuffer) {
    const midi = new Midi(midiArrayBuffer);
    this.notes = midi.tracks
      .flatMap((t) => t.notes)
      .map((n) => ({ time: n.time, dur: n.duration, name: n.name, vel: n.velocity }))
      .sort((a, b) => a.time - b.time);
    this._duration = this.notes.reduce((m, n) => Math.max(m, n.time + n.dur), 0);
    this.rate = 1;
    this.offset = 0;
    this.ctxStart = 0;
    this._playing = false;
    this.nextIdx = 0;
    this.timer = null;
    this.onEnded = null;
  }
  async ready() { this.sampler = await getSampler(); }
  get duration() { return this._duration; }
  get playing() { return this._playing; }
  get currentTime() {
    if (!this._playing) return this.offset;
    return this.offset + (Tone.now() - this.ctxStart) * this.rate;
  }
  async play() {
    await Tone.start();
    if (this.offset >= this._duration) this.offset = 0;
    this.ctxStart = Tone.now() + 0.05;
    this._playing = true;
    this.nextIdx = this._indexAt(this.offset);
    this._tick();
    this.timer = setInterval(() => this._tick(), 25);
  }
  _indexAt(t) {
    let i = 0;
    while (i < this.notes.length && this.notes[i].time < t) i++;
    return i;
  }
  _tick() {
    const now = this.currentTime;
    const horizon = now + 0.15 * this.rate;
    while (this.nextIdx < this.notes.length && this.notes[this.nextIdx].time < horizon) {
      const n = this.notes[this.nextIdx++];
      const when = this.ctxStart + (n.time - this.offset) / this.rate;
      if (when >= Tone.now() - 0.01) {
        this.sampler.triggerAttackRelease(n.name, Math.max(n.dur / this.rate, 0.05), when, n.vel);
      }
    }
    if (now >= this._duration + 0.5) {
      this.pause();
      this.offset = this._duration;
      this.onEnded?.();
    }
  }
  pause() {
    if (!this._playing) return;
    this.offset = this.currentTime;
    this._playing = false;
    clearInterval(this.timer);
    this.sampler?.releaseAll();
  }
  seek(t) {
    const wasPlaying = this._playing;
    if (wasPlaying) this.pause();
    this.offset = Math.max(0, Math.min(t, this._duration));
    if (wasPlaying) this.play();
  }
  setRate(r) {
    const wasPlaying = this._playing;
    if (wasPlaying) this.pause();
    this.rate = r;
    if (wasPlaying) this.play();
  }
  dispose() { this.pause(); }
}
