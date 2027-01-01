/**
 * Lines up a picture as a real camera would see it: standing level, with square pixels.
 * A plain homography has no such sense. When the lines cover only a small part of the picture, as on a cricket strip,
 * being a pixel out on them puts everything far away from them badly out. A level camera has much less room to be wrong.
 */
import { apply, dist, homography, mul, solve, type Mat3, type Pt } from './geometry.ts'

/** Turn, tilt and lean in radians, where it stands in metres, and the logs of its height and focal length. */
export type Level = readonly [pan: number, tilt: number, roll: number, x: number, y: number, height: number, focal: number]

/** A camera leans by about this much, in radians, without anyone noticing. */
const LEAN = 0.006
const bump = [1e-6, 1e-6, 1e-6, 1e-4, 1e-4, 1e-6, 1e-6]

export function levelView([pan, tilt, roll, x, y, height, focal]: Level, w: number, h: number): Mat3 {
  const [cp, sp, ct, st, cr, sr] = [Math.cos(pan), Math.sin(pan), Math.cos(tilt), Math.sin(tilt), Math.cos(roll), Math.sin(roll)]
  const [z, f] = [Math.exp(height), Math.exp(focal)]
  // Right, down and forwards, for a camera that looks along x when it hasn't turned. y is to its left and up is up.
  const right = [sp, -cp, 0]
  const fwd = [cp * ct, sp * ct, -st]
  const down = [-cp * st, -sp * st, -ct]
  const row = (a: number[]) => [a[0]!, a[1]!, -(a[0]! * x + a[1]! * y + a[2]! * z)]
  const [r, d, a] = [row(right.map((v, i) => cr * v + sr * down[i]!)), row(right.map((v, i) => -sr * v + cr * down[i]!)), row(fwd)]
  return mul([f, 0, w / 2, 0, f, h / 2, 0, 0, 1], [...r, ...d, ...a])
}

/** One thing the camera should satisfy: a place on the pitch should be at `at`, measured along `along` only if that is given. */
export interface Clue {
  p: Pt
  at: Pt
  along?: Pt
  weight: number
}

/** A step that is sure to help, or else no step. Long strides from a few lines can otherwise end somewhere absurd. */
export function levelBetter(now: Level, clues: readonly Clue[], w: number, h: number, unit: number): Level {
  for (let damp = 1e-7; damp < 1e3; damp *= 30) {
    const s = levelStep(now, clues, w, h, unit, damp)
    const after = s && levelStep(s.next, clues, w, h, unit, damp)
    if (s && after && after.cost < s.cost) return s.next
  }
  return now
}

/** One step towards satisfying the clues. `unit` is the size of a pixel, which says how strongly to assume the camera is level. */
export function levelStep(now: Level, clues: readonly Clue[], w: number, h: number, unit: number, damp = 1e-6): { next: Level; cost: number } | null {
  const n = 7
  const m = levelView(now, w, h)
  const bumped = now.map((_, i) => levelView(now.map((v, j) => (i === j ? v + bump[i]! : v)) as unknown as Level, w, h))
  const A = Array.from({ length: n }, () => new Array<number>(n).fill(0))
  const B = new Array<number>(n).fill(0)
  let cost = 0
  const row = (j: number[], e: number, weight: number) => {
    cost += weight * e * e
    for (let i = 0; i < n; i++) {
      B[i]! += weight * j[i]! * e
      for (let k = 0; k < n; k++) A[i]![k]! += weight * j[i]! * j[k]!
    }
  }
  for (const { p, at, along, weight } of clues) {
    const o = apply(m, p)
    const q = bumped.map((b) => apply(b, p))
    for (const [ax, ay] of along ? [along] : [[1, 0], [0, 1]] as const) {
      const on = (v: Pt) => (v[0] * ax + v[1] * ay) / unit
      row(q.map((v, i) => (on(v) - on(o)) / bump[i]!), on(at) - on(o), weight)
    }
  }
  const lean = new Array<number>(n).fill(0)
  lean[2] = 1 / LEAN
  row(lean, -now[2] / LEAN, 1)
  for (let i = 0; i < n; i++) A[i]![i]! *= 1 + damp
  const s = solve(A, B)
  if (!s || s.some((v) => !Number.isFinite(v))) return null
  return { next: now.map((v, i) => v + s[i]!) as unknown as Level, cost }
}

/** The level camera that best puts each place where it was seen. Needs 4 pairs, no 3 of them in a line. */
export function levelFit(from: readonly Pt[], to: readonly Pt[], w: number, h: number, unit = w / 960): Level | null {
  const rough = homography(from, to)
  if (!rough) return null
  const clues = from.map((p, i) => ({ p, at: to[i]!, weight: 1 }))
  const mid: Pt = [from.reduce((s, p) => s + p[0], 0) / from.length, from.reduce((s, p) => s + p[1], 0) / from.length]
  const seen = apply(rough, mid)
  let best: { at: Level; cost: number } | null = null
  // Which way it looks across the pitch is clear from the picture, but how far off it is isn't. So try near and far.
  const up = (q: Pt) => (seen[1] - apply(rough, q)[1]) / (dist(seen, apply(rough, q)) || 1)
  const pan = Math.atan2(up([mid[0], mid[1] + 0.5]), up([mid[0] + 0.5, mid[1]]))
  for (const focal of [1, 2, 4, 8])
    for (const tilt of [0.12, 0.3, 0.7]) {
      const f = focal * w
      // Stand where the middle of the points comes out at the right size.
      const size = Math.max(...from.map((p) => dist(p, mid)))
      const shown = Math.max(...to.map((p) => dist(p, seen)))
      const away = (f * size) / shown
      const turn = pan - Math.atan((seen[0] - w / 2) / f)
      let at: Level = [turn, Math.max(0.03, tilt - Math.atan((seen[1] - h / 2) / f)), 0, mid[0] - Math.cos(pan) * away * Math.cos(tilt), mid[1] - Math.sin(pan) * away * Math.cos(tilt), Math.log(away * Math.sin(tilt)), Math.log(f)]
      let damp = 1e-2
      let cost = Infinity
      for (let i = 0; i < 60; i++) {
        const s = levelStep(at, clues, w, h, unit, damp)
        if (!s) break
        const after = levelStep(s.next, clues, w, h, unit, damp)?.cost ?? Infinity
        if (after < s.cost) {
          const settled = s.cost - after < 1e-9 * s.cost
          at = s.next
          cost = after
          damp = Math.max(1e-9, damp / 5)
          if (settled) break
        } else {
          cost = s.cost
          damp *= 8
          if (damp > 1e8) break
        }
      }
      if (cost < (best?.cost ?? Infinity) && from.every((p) => inFront(at, p, w, h))) best = { at, cost }
    }
  return best?.at ?? null
}
function inFront(c: Level, [x, y]: Pt, w: number, h: number): boolean {
  const m = levelView(c, w, h)
  return m[6]! * x + m[7]! * y + m[8]! > 0
}

/** The pitch's place in a picture, from points matched by hand. */
export function lineUp({ level }: { level?: boolean }, from: readonly Pt[], to: readonly Pt[], w: number, h: number): Mat3 | null {
  if (!level) return homography(from, to)
  const c = levelFit(from, to, w, h)
  return c && levelView(c, w, h)
}
