import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  assignFiles,
  filesForStretch,
  maskUndrivable,
  stepFaults,
  stretchRanges,
} from './irClock.mjs';

const rec = (from, to, lapOf) => {
  const n = Math.round((to - from) * 60);
  const t = Float64Array.from({length: n}, (_, i) => from + i / 60);
  return {t, lapDist: Float64Array.from(t, lapOf)};
};

test('a session clock that steps back by more than a second is two stretches', () => {
  const et = [0, 0, 0.2, 0.2, 1.4, 0, 0, 0.2];
  assert.deepEqual(stretchRanges(et), [
    [0, 5],
    [5, 8],
  ]);
  assert.deepEqual(stretchRanges([0, 0.2, 0.4, 0, 0]), [[0, 5]]);
});

test('a file matches the stretch with its own session clock, and a tail file can share it', () => {
  const lap = t => (t - 4) * 20;
  const et = [];
  const m = [];
  for (let t = 4; t <= 8.001; t += 0.2) {
    et.push(Math.round(t * 10) / 10);
    m.push(lap(et[et.length - 1]));
  }
  const stretch = {et, m};
  const same = rec(4, 8, lap);
  const tail = rec(6, 8.2, lap);
  const other = rec(4, 8, t => lap(t) + 200);
  const hits = filesForStretch(stretch.et, stretch.m, [same, tail, other], 3622);
  assert.deepEqual(
    hits.map(h => h.index),
    [0, 1],
  );
  assert.equal(hits[0].med, 0);
  const second = {
    et: stretch.et,
    m: stretch.m.map(v => v + 200),
  };
  const owned = assignFiles([
    hits,
    filesForStretch(second.et, second.m, [same, tail, other], 3622),
  ]);
  assert.deepEqual(owned[0], [0, 1]);
  assert.deepEqual(owned[1], [2]);
});

test('a file 15 m off with one more sample does not take the stretch that matches at 0 m', () => {
  const owned = assignFiles([
    [
      {index: 0, n: 3773, med: 0},
      {index: 1, n: 1184, med: 14.99},
    ],
    [
      {index: 0, n: 1225, med: 15.63},
      {index: 1, n: 1183, med: 0},
    ],
  ]);
  assert.deepEqual(owned[0], [0]);
  assert.deepEqual(owned[1], [1]);
});

test('a step the car cannot drive is counted, and the sample stays available to the next step', () => {
  const faults = stepFaults(
    [0, 0.2, 0.4, 0.6],
    [0, 0, 0, 0],
    [10, 1012, 1020, 1028],
    3622,
  );
  assert.deepEqual(faults, {steps: 3, bad: 1, worstM: 1002});
});

test('masking an undrivable sample leaves it out and keeps the later sample at its recorded place', () => {
  const field = {
    et0: 0,
    tDs: [0, 2, 4, 6],
    lapDistDm: [[100, 100, 100200, 80]],
  };
  const masked = maskUndrivable(field, 3622);
  assert.equal(masked.skipped, 1);
  // 10 m, 20 m, the 10040 m sample absent, then 10048 m from the last kept sample.
  assert.deepEqual(masked.field.lapDistDm[0], [100, 100, null, 100280]);
  assert.deepEqual(field.lapDistDm[0], [100, 100, 100200, 80]);
});
