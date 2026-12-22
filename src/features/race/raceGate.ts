// Which state the Race screen is in before it can draw, from what has loaded.
// Pure, so every way the screen can end up waiting is tested: a state that can
// never resolve must not read as "loading" (pitboard #4507: a one-lap parked
// race waited for a racing line forever; radio #4511: so did a failed trace).

export type RaceGate =
  | 'loading'
  | 'error'
  | 'no-field'
  | 'field-error'
  | 'no-lap'
  | 'no-line'
  | 'line-error'
  | 'field-loading'
  | 'ready';

/**
 * The racing line, drawn from the best lap's trace: still on its way, drawn,
 * failed (a request; a retry can help), or missing (no lap length to grid it
 * on, or a trace with no GPS; nothing can help).
 */
export type LineState = 'pending' | 'drawn' | 'failed' | 'missing';

/** An iRacing race's field comes only from the tray's live recorder (an .ibt holds no other cars), so an older race has none (pit-wall thread 123, ticket 61). */
export const IRACING_NO_FIELD_WHY =
  'Other cars: not recorded. This race is from before the recorder.';

/**
 * The field hash the Race screen loads, and the line its empty state shows.
 * A garbage mark is stored and not drawn: the gate sees no field, and `why`
 * is that field's note (useRaceData).
 */
export function raceScreenField(
  detail:
    | {
        sim?: string;
        field?: {
          hash?: string | null;
          mark?: {kind?: string} | null;
          note?: string | null;
          parts?: {hash: string; recordingIds: string[]}[] | null;
        } | null;
        fieldMissing?: string | null;
      }
    | null
    | undefined,
  which?: {recordingId?: string | null; recordingPending?: boolean},
): {hash: string | null; why: string | null; pending: boolean} {
  const field = detail?.field;
  const parts = field?.parts ?? [];
  const recordingId = which?.recordingId ?? null;
  const part = recordingId
    ? parts.find(p => p.recordingIds.includes(recordingId))
    : undefined;
  // The lap's own recording. The stored file is a different thing: several
  // session clocks written as one, which is why it is marked.
  if (part) return {hash: part.hash, why: null, pending: false};
  if (parts.length > 0 && which?.recordingPending)
    return {hash: null, why: field?.note ?? null, pending: true};
  if (parts.length > 0 && field?.mark?.kind === 'misaligned')
    return {hash: null, why: field.note ?? null, pending: false};
  const hide = field?.mark?.kind === 'garbage';
  return {
    hash: hide ? null : field?.hash ?? null,
    why:
      field?.note ??
      detail?.fieldMissing ??
      (detail?.sim === 'iracing' ? IRACING_NO_FIELD_WHY : null),
    pending: false,
  };
}

export function raceGate(input: {
  sessionPending: boolean;
  hasDetail: boolean;
  /** The session doc names a field (`field.hash`). */
  hasField: boolean;
  fieldError: boolean;
  /** The session has a best lap, the racing line's source. */
  hasBestLap: boolean;
  line: LineState;
  /** Everything else the ready screen needs (prepared field, clock, laps). */
  readyInputs: boolean;
}): RaceGate {
  if (input.sessionPending) return 'loading';
  if (!input.hasDetail) return 'error';
  if (!input.hasField) return 'no-field';
  if (input.fieldError) return 'field-error';
  // No line means no track to put any car on, whether or not they have positions.
  if (!input.hasBestLap) return 'no-lap';
  if (input.line === 'missing') return 'no-line';
  if (input.line === 'failed') return 'line-error';
  return input.line === 'drawn' && input.readyInputs
    ? 'ready'
    : 'field-loading';
}
