function interp(x, xs, ys) {
  const n = xs.length;
  if (n === 0) return x;
  if (n === 1) return ys[0] + (x - xs[0]);
  let i;
  if (x <= xs[0]) i = 0;
  else if (x >= xs[n - 1]) i = n - 2;
  else {
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] <= x) lo = mid;
      else hi = mid;
    }
    i = lo;
  }
  const dx = xs[i + 1] - xs[i];
  return dx === 0 ? ys[i] : ys[i] + ((x - xs[i]) * (ys[i + 1] - ys[i])) / dx;
}

export function createTimeMapper(anchors) {
  const qs = anchors.map((a) => a[0]);
  const ts = anchors.map((a) => a[1]);
  return {
    secondsToQ: (t) => interp(t, ts, qs),
    qToSeconds: (q) => Math.max(0, interp(q, qs, ts)),
  };
}

export function indexTimemap(timemap) {
  const events = [];
  const noteStartQ = new Map();
  const sounding = new Set();
  for (const entry of timemap) {
    const q = entry.qstamp;
    for (const id of entry.off ?? []) sounding.delete(id);
    for (const id of entry.on ?? []) {
      sounding.add(id);
      if (!noteStartQ.has(id)) noteStartQ.set(id, q);
    }
    if (entry.on?.length || entry.off?.length) {
      events.push({ q, sounding: [...sounding], onsets: entry.on ?? [] });
    }
  }
  return { events, noteStartQ };
}

export function eventIndexAt(events, q) {
  let lo = 0, hi = events.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid].q <= q + 1e-6) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}
