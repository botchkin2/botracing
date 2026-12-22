// A capture's SessionTime is the game's clock. It is not a unique key once it
// steps backwards: the runs before and after are different stretches, and a
// lap distance is compared with a game file only at the same SessionTime.
// Nothing here builds a new clock.

import {MAX_ALIGN_M} from './field.mjs';

// A drop larger than this starts another stretch. Sample spacing is 0.2 s.
export const SESSION_CLOCK_DROP_S = 1;

// Faster than a formula car or a prototype. A step past this is counted and
// left out of a speed or a pass. The sample stays in the field.
export const DRIVE_MAX_MPS = 120;
export const DRIVE_SLACK_M = 5;

// Half-open index ranges [from, to) of one monotonic SessionTime run.
// `et` is in update order, several cars sharing an update.
export function stretchRanges(et) {
  const ranges = [];
  let start = 0;
  let prev = null;
  for (let i = 0; i < et.length; i++) {
    if (prev != null && et[i] < prev - SESSION_CLOCK_DROP_S) {
      ranges.push([start, i]);
      start = i;
    }
    prev = et[i];
  }
  if (start < et.length) ranges.push([start, et.length]);
  return ranges;
}

function nearest(t, x) {
  let lo = 0;
  let hi = t.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (t[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo > 0 && x - t[lo - 1] < t[lo] - x ? lo - 1 : lo;
}

const wrapped = (step, lapM) =>
  lapM > 0 ? step - lapM * Math.round(step / lapM) : step;

// Median |field minus game file| at the same SessionTime, within 0.05 s.
// No offset is added. Null when fewer than 10 samples overlap.
export function medianGap(et, lapDist, rec, lapM) {
  const gaps = [];
  for (let i = 0; i < et.length; i++) {
    if (et[i] < rec.t[0] || et[i] > rec.t[rec.t.length - 1]) continue;
    const j = nearest(rec.t, et[i]);
    if (Math.abs(rec.t[j] - et[i]) > 0.05) continue;
    const d = Math.abs(lapDist[i] - rec.lapDist[j]);
    gaps.push(lapM > 0 ? Math.min(d, lapM - d) : d);
  }
  if (gaps.length < 10) return null;
  gaps.sort((a, b) => a - b);
  return {n: gaps.length, med: gaps[gaps.length >> 1]};
}

// Medians within this are the same match. Below it, the smaller gap wins.
const MEDIAN_TIE_M = 0.05;

// File indexes whose unshifted median is within MAX_ALIGN_M. A file that
// matches two stretches belongs to the one with the smaller median. The
// larger overlap is not that stretch: on the 2026-12-20 VIR capture the
// other outing is 15 m off with 1184 samples, and the file at 0 m has 1183.
export function assignFiles(stretchHits) {
  const owner = new Map();
  stretchHits.forEach((hits, stretch) => {
    for (const hit of hits) {
      const cur = owner.get(hit.index);
      const closer = !cur || hit.med < cur.med - MEDIAN_TIE_M;
      const tie =
        cur &&
        Math.abs(hit.med - cur.med) <= MEDIAN_TIE_M &&
        hit.n > cur.n;
      if (closer || tie)
        owner.set(hit.index, {stretch, n: hit.n, med: hit.med});
    }
  });
  return stretchHits.map((_, stretch) =>
    [...owner.entries()]
      .filter(([, own]) => own.stretch === stretch)
      .map(([index]) => index)
      .sort((a, b) => a - b),
  );
}

export function filesForStretch(et, lapDist, recs, lapM) {
  const hits = [];
  recs.forEach((rec, index) => {
    const gap = medianGap(et, lapDist, rec, lapM);
    if (gap && gap.med <= MAX_ALIGN_M) hits.push({index, ...gap});
  });
  return hits;
}

// Steps whose wrapped lap distance a car cannot drive. One car's previous
// sample is the one before it in this stretch, including a step that failed.
export function stepFaults(et, id, lapDist, lapM) {
  const prev = new Map();
  let bad = 0;
  let steps = 0;
  let worstM = 0;
  for (let i = 0; i < et.length; i++) {
    const p = prev.get(id[i]);
    if (p) {
      const dt = et[i] - p.et;
      const step = Math.abs(wrapped(lapDist[i] - p.m, lapM));
      steps++;
      if (step > worstM) worstM = step;
      if (step > DRIVE_SLACK_M + DRIVE_MAX_MPS * Math.max(0, dt)) bad++;
    }
    prev.set(id[i], {et: et[i], m: lapDist[i]});
  }
  return {steps, bad, worstM};
}

function undeltaMetres(row) {
  let last = 0;
  return row.map(d => (d === null ? null : (last += d) / 10));
}

// A copy of an encoded field whose undrivable lap-distance samples are absent,
// so a speed or a pass is not taken across that step. The stored field is
// untouched. `skipped` is how many samples were left out.
export function maskUndrivable(field, lapM) {
  const et = field.tDs.map(d => field.et0 + d / 10);
  let skipped = 0;
  const lapDistDm = field.lapDistDm.map(row => {
    const metres = undeltaMetres(row);
    const keep = metres.map(() => true);
    let prev = null;
    for (let i = 0; i < metres.length; i++) {
      if (metres[i] == null) continue;
      if (prev) {
        const dt = et[i] - prev.et;
        const step = wrapped(metres[i] - prev.m, lapM);
        if (Math.abs(step) > DRIVE_SLACK_M + DRIVE_MAX_MPS * Math.max(0, dt)) {
          keep[i] = false;
          skipped++;
        }
      }
      prev = {et: et[i], m: metres[i]};
    }
    let last = 0;
    return metres.map((v, i) => {
      if (v == null || !keep[i]) return null;
      const dm = Math.round(v * 10);
      const d = dm - last;
      last = dm;
      return d;
    });
  });
  return {field: {...field, lapDistDm}, skipped};
}
