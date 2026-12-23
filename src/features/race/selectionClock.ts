import {type LapPlace, type RaceClock} from '@/src/analysis/raceClock';

// Race and Compare share one moment (handoff R1: "Race playback's playhead is
// Compare's cursor"). Compare keeps its moment as a cursor distance on a lap
// in the URL; these turn that into race time and back. Pure.

export type RaceSelection = {
  /** Checked lap ids; their order carries no meaning. */
  laps: string[];
  /** The Ref lap when one is picked. */
  ref?: string | null;
  /** Highlighted lap id. */
  hl: string | null;
  /** Cursor distance, metres from the line; null when none is set. */
  cursorM: number | null;
};

/** `timeS` is the lap time, to find the set's best lap. */
export type LapRef = {
  id: string;
  lapNumber: number | null;
  timeS?: number | null;
  recordingId?: string | null;
};

/**
 * `?at=` on the Race page: a moment on the race clock the screen shows, in seconds from the start (negative in the
 * formation: `at=-60` reads −1:00.0, `at=186.2` reads 3:06.2), for a page opened with no lap to hang Compare's cursor
 * on (the Android WebView's `embed=3d`, a 3D proof). `startS` is the field's own clock at the start, `endS` its end.
 * Null for anything that is not a finite number of seconds, else the field time held inside the race. The cursor wins
 * when it resolves.
 */
export function openAtOf(
  raw: string | undefined,
  startS: number,
  endS: number,
): number | null {
  if (raw == null || raw.trim() === '') return null;
  const s = Number(raw);
  if (!Number.isFinite(s)) return null;
  return Math.min(Math.max(startS + s, 0), endS);
}

/** What Race writes back: the cursor, and the highlighted lap when it changed. */
export type SelectionPatch = {hl: string | null; cursorM: number};

function anchorId(
  selection: RaceSelection,
  laps: LapRef[],
): string | undefined {
  if (selection.hl) return selection.hl;
  if (selection.ref && selection.laps.includes(selection.ref))
    return selection.ref;
  const checked = laps.filter(l => selection.laps.includes(l.id));
  // The best of the checked laps; with no times known, the lowest lap number.
  const timed = checked.filter(l => l.timeS != null);
  if (timed.length > 0)
    return timed.reduce((a, b) =>
      (b.timeS as number) < (a.timeS as number) ? b : a,
    ).id;
  return checked
    .filter(l => l.lapNumber != null)
    .sort((a, b) => (a.lapNumber as number) - (b.lapNumber as number))[0]?.id;
}

/**
 * Race time for the URL's cursor: on the highlighted lap, else the picked Ref
 * lap, else the best of the checked laps (never the first in the list). Null
 * when the URL has no cursor or the lap is not one the player drove in this
 * field (an old lap doc without a lap number).
 */
/** The lap the race is showing: highlight, else Ref, else the best checked lap. */
export function anchorLap(
  selection: RaceSelection,
  laps: LapRef[],
): LapRef | undefined {
  const id = anchorId(selection, laps);
  return id ? laps.find(l => l.id === id) : undefined;
}

/**
 * The lap the race opens on. A highlight, Ref, or checked lap wins. With
 * none of those, it is the session's best lap: that lap's line is already
 * the map, and its recording is the file to draw.
 */
export function shownLap(
  selection: RaceSelection,
  laps: LapRef[],
  bestLapId?: string | null,
): LapRef | undefined {
  return (
    anchorLap(selection, laps) ??
    (bestLapId ? laps.find(l => l.id === bestLapId) : undefined)
  );
}

/**
 * One iRacing file counts laps from zero again. The lap list numbers them
 * straight through the session, so lap 42 is this file's lap 13. When the
 * file's clock already answers the list's numbers, it is left alone.
 */
export function clockForRecording(
  clock: RaceClock,
  laps: LapRef[],
  recordingId: string | null,
): RaceClock {
  if (!recordingId) return clock;
  const numbers = laps
    .filter(l => l.recordingId === recordingId && l.lapNumber != null)
    .map(l => l.lapNumber as number);
  if (!numbers.length) return clock;
  const answers = (n: number) =>
    clock.timeAtLapDistance(n, 0) != null ||
    clock.timeAtLapDistance(n, 100) != null;
  // The file already speaks the list's numbers.
  if (numbers.some(answers)) return clock;
  const base = Math.min(...numbers);
  let fieldLo: number | null = null;
  for (let n = -1; n <= base; n++) {
    if (answers(n)) {
      fieldLo = n;
      break;
    }
  }
  if (fieldLo == null) return clock;
  // The file's first lap, often its out-lap at -1, is the list's first lap.
  const shift = base - fieldLo;
  if (shift === 0 || !numbers.some(n => answers(n - shift))) return clock;
  return {
    playerAt(timeS) {
      const at = clock.playerAt(timeS);
      if (!at) return at;
      return {...at, lapNumber: at.lapNumber + shift};
    },
    timeAtLapDistance(lapNumber, distanceM) {
      return clock.timeAtLapDistance(lapNumber - shift, distanceM);
    },
  };
}

export function raceTimeFor(
  selection: RaceSelection,
  laps: LapRef[],
  clock: RaceClock,
): number | null {
  const lap = anchorLap(selection, laps);
  if (selection.cursorM == null || lap?.lapNumber == null) return null;
  return clock.timeAtLapDistance(lap.lapNumber, selection.cursorM);
}

/**
 * The URL patch for the player's place at the paused race time. The
 * highlighted lap follows only onto a lap that is in the selection, so
 * Race never adds a lap to Compare by itself.
 */
export function selectionFor(
  place: LapPlace,
  selection: RaceSelection,
  laps: LapRef[],
): SelectionPatch {
  const lap = laps.find(l => l.lapNumber === place.lapNumber);
  const follow = lap != null && selection.laps.includes(lap.id);
  return {
    hl: follow ? lap.id : selection.hl,
    cursorM: Math.round(place.distanceM),
  };
}
