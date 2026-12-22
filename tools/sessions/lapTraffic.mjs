// The traffic block of every lap, from a field: the seconds and counts of
// fieldTags.mjs plus the faster-class cars that passed the player
// (src/analysis/traffic.ts), stamped with TRAFFIC_VERSION.
import {carsArePhysical} from '../../src/analysis/carsArePhysical.ts';
import {paceOf} from '../../src/analysis/classLaps.ts';
import {overtakesOf, TRAFFIC_VERSION} from '../../src/analysis/traffic.ts';
import {fieldFeedsDerived} from './field.mjs';
import {decodeField, fieldLengthM, lapFieldFacts} from './fieldTags.mjs';
import {maskUndrivable} from './irClock.mjs';

// windows: [{from, to}] on the session clock. One block per window, null when
// the field has no player car, and for every window of a qualifying: its other
// cars are not on the track with the player (carsArePhysical), so no lap has
// traffic, tow or passes.
export function lapTraffic(field, windows, session) {
  if (!carsArePhysical(session)) return windows.map(() => null);
  const facts = lapFieldFacts(field, windows);
  const overtakes = overtakesOf(
    field,
    windows,
    paceOf,
    fieldLengthM(decodeField(field).cars),
  );
  return facts.map((f, k) =>
    f ? {...f, v: TRAFFIC_VERSION, overtakes: overtakes[k]} : null,
  );
}

// Which field the blocks are read from. The capture folder is pruned after 7
// days, so a resync without it must not wipe what was found while it was
// there: with no fresh field, the uploaded one is read (`load` returns it, or
// null when it cannot be read, and the next sync tries again).
export async function lapTrafficFrom({fresh, stored, load, windows, session}) {
  // A qualifying has no traffic whatever its field: the uploaded one is not even loaded.
  if (!carsArePhysical(session)) return windows.map(() => null);
  const field = fresh ?? (stored ? await load() : null);
  return field ? lapTraffic(field, windows, session) : windows.map(() => null);
}

// Samples the mask removed inside [from, to). The stored field is not the
// copy: a null here is a sample left out of the speed and the pass.
function skippedIn(original, masked, from, to) {
  const et = original.tDs.map(d => original.et0 + d / 10);
  let n = 0;
  for (let car = 0; car < original.lapDistDm.length; car++) {
    const before = original.lapDistDm[car];
    const after = masked.lapDistDm[car];
    for (let i = 0; i < et.length; i++) {
      if (et[i] < from || et[i] >= to) continue;
      if (before[i] != null && after[i] == null) n++;
    }
  }
  return n;
}

// One block per lap window. `windows[k].rec` is that lap's recording index.
// The block is read from the stretch whose game file is that recording, on
// a copy that leaves an undrivable sample out of the maths. A window with
// no such stretch is null. Class laps and the finish are not read here:
// those are one number for the session, and these stretches do not share a clock.
export function trafficFromStretches(stretches, windows, session) {
  if (!carsArePhysical(session)) return windows.map(() => null);
  const masked = new Map();
  const maskOf = stretch => {
    let copy = masked.get(stretch);
    if (!copy) {
      copy = maskUndrivable(stretch.field, stretch.meta.lengthM);
      masked.set(stretch, copy);
    }
    return copy;
  };
  return windows.map(w => {
    if (w.rec == null) return null;
    const stretch = stretches.find(s => s.meta.recIndexes?.includes(w.rec));
    if (!stretch || !fieldFeedsDerived(stretch.meta)) return null;
    const copy = maskOf(stretch);
    const [block] = lapTraffic(copy.field, [w], session);
    if (!block) return null;
    return {...block, skipped: skippedIn(stretch.field, copy.field, w.from, w.to)};
  });
}
