/** Where the pitch is in every frame, worked out from the frames where someone lined it up. */
import { mul, inv, type Mat3 } from '../pitch/geometry.ts'
import type { Marking } from '../pitch/sports.ts'
import { snap, type Ridges } from './lines.ts'

export interface CameraFrame {
  h: Mat3
  /** Share of the markings in view that have a line on them, or null when too few are in view to say. */
  fit: number | null
}

/**
 * `moves[i]` takes frame i-1 to frame i, and is null where the shot changed.
 * Works outwards from each lined-up frame, checking against the pitch lines on the way.
 */
export function followCamera(
  moves: readonly (Mat3 | null)[],
  lines: readonly Ridges[],
  lineups: ReadonlyMap<number, Mat3>,
  markings: readonly Marking[],
  level = false,
): (CameraFrame | null)[] {
  const n = lines.length
  const out: (CameraFrame | null)[] = new Array(n).fill(null)
  const step = (predicted: Mat3, i: number): CameraFrame => {
    if (!markings.some((m) => !m.unpainted && !m.boards)) return { h: predicted, fit: null }
    // A few short lines are good for stopping slow drift, but not worth following closely.
    const s = snap(predicted, lines[i]!, markings, { reach: 5, steps: 4, ...(level ? { hold: 3, level: 'moving' } : { hold: 0.08 }) })
    // With almost nothing to go on, trust the movement instead.
    if (s.seen < 25) return { h: predicted, fit: null }
    return { h: s.h, fit: s.fit }
  }
  const starts = [...lineups.keys()].filter((f) => f >= 0 && f < n).sort((a, b) => a - b)
  for (const f of starts) out[f] = step(lineups.get(f)!, f)
  for (const f of starts)
    for (let i = f + 1; i < n && !lineups.has(i); i++) {
      const m = moves[i]
      if (!m) break
      out[i] = step(mul(m, out[i - 1]!.h), i)
    }
  for (const f of starts)
    for (let i = f - 1; i >= 0 && !out[i]; i--) {
      const m = moves[i + 1]
      if (!m) break
      out[i] = step(mul(inv(m), out[i + 1]!.h), i)
    }
  return out
}
