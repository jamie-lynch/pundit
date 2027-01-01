/** Finds thin bright lines in the picture, and nudges the pitch onto them. */
import { apply, inv, mul, project, solve, type Mat3, type Pt } from '../pitch/geometry.ts'
import { levelBetter, levelFit, levelView, type Clue, type Level } from '../pitch/level.ts'
import type { Marking } from '../pitch/sports.ts'
import type { Grey } from './image.ts'

/** Pixels that are brighter than both sides, kept as a list so a whole clip fits in memory. */
export interface Ridges {
  width: number
  height: number
  at: Uint32Array
  strength: Uint8Array
}

export function ridges({ width: w, height: h, data }: Grey, least = 9): Ridges {
  const at: number[] = []
  const strength: number[] = []
  const D = 4
  for (let y = D; y < h - D; y++)
    for (let x = D; x < w - D; x++) {
      const i = y * w + x
      const v = data[i]!
      let best = 0
      for (const step of [D, D * w]) {
        const [a, b] = [data[i - step]!, data[i + step]!]
        const rise = v - Math.max(a, b)
        // Both sides of a pitch line look alike. Either side of a board or a shirt doesn't.
        if (rise > best && Math.abs(a - b) < rise + 6) best = rise
      }
      if (best >= least) {
        at.push(i)
        strength.push(Math.min(255, best * 3))
      }
    }
  return { width: w, height: h, at: Uint32Array.from(at), strength: Uint8Array.from(strength) }
}

/** Points about every half metre along each marking. */
export function samplePoints(markings: readonly Marking[], every = 0.5): { p: Pt; q: Pt; dashed: boolean }[] {
  return markings.filter((m) => !m.unpainted && !m.boards).flatMap(({ points, dashed }) =>
    points.slice(1).flatMap((b, i) => {
      const a = points[i]!
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      const n = Math.max(1, Math.round(len / every))
      const at = (k: number): Pt => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]
      return Array.from({ length: n }, (_, k) => ({ p: at(k + 0.5), q: at(k + 0.6), dashed: !!dashed }))
    }),
  )
}

export interface SnapOptions {
  /** How far to look for a line, in pixels. */
  reach: number
  steps?: number
  /** How strongly to hold on to the starting position where no line says otherwise. */
  hold?: number
  /**
   * Only allow what a level camera could see, for when the lines cover too little of the picture to trust by themselves.
   * `fresh` starts from points placed by hand, which say little about places far from them. Otherwise the start is good everywhere.
   */
  level?: 'fresh' | 'moving'
}
export interface Snapped {
  h: Mat3
  /** Share of the solid markings in view that have a line on them, 0 to 1. */
  fit: number
  /** How many solid marking points were in view. */
  seen: number
}

/** Moves the pitch so its markings sit on the lines in the picture. */
export function snap(start: Mat3, r: Ridges, markings: readonly Marking[], options: SnapOptions): Snapped {
  if (options.level !== 'fresh') return settle(start, r, markings, options)
  // Creases are close together, so looking too far finds the wrong one and not far enough finds none. Keep the closest fit.
  const tries = [0.35, 0.5, 0.7, 1].map((k) => settle(start, r, markings, { ...options, reach: options.reach * k }))
  return tries.reduce((a, b) => (b.close > a.close ? b : a))
}

function settle(start: Mat3, r: Ridges, markings: readonly Marking[], { reach, steps = 6, hold = 0.05, level }: SnapOptions): Snapped & { close: number } {
  const { width: w, height: h } = r
  const map = new Uint8Array(w * h)
  r.at.forEach((i, k) => (map[i] = r.strength[k]!))
  const look = (x: number, y: number) => {
    const [ix, iy] = [x | 0, y | 0]
    if (ix < 0 || iy < 0 || ix >= w - 1 || iy >= h - 1) return 0
    const [fx, fy] = [x - ix, y - iy]
    const i = iy * w + ix
    return (map[i]! * (1 - fx) + map[i + 1]! * fx) * (1 - fy) + (map[i + w]! * (1 - fx) + map[i + w + 1]! * fx) * fy
  }
  const samples = samplePoints(markings)
  // Work in units around the middle of the picture, so the sums stay well behaved.
  const k = w / 2
  const toUnit: Mat3 = [1 / k, 0, -1, 0, 1 / k, -h / 2 / k, 0, 0, 1]
  const fromUnit = inv(toUnit)
  const back = inv(start)
  const grid: Pt[] = []
  for (const gx of [0.05, 0.35, 0.65, 0.95]) for (const gy of [0.25, 0.6, 0.95]) grid.push([gx * w, gy * h])
  const anchors = grid.map((g) => ({ pitch: apply(back, g), at: g }))
  const corners = level === 'fresh' ? samples.filter((_, i) => i % 3 === 0).map(({ p }) => ({ pitch: p, at: apply(start, p) })) : anchors
  // Both ways of starting give a camera that sees what `start` does, as nearly as a level one can.
  let camera: Level | null = level ? levelFit(corners.map((c) => c.pitch), corners.map((c) => c.at), w, h) : null

  let H = camera ? levelView(camera, w, h) : start
  let [fit, seen, close] = [0, 0, 0]
  for (let step = 0; step <= steps; step++) {
    const far = Math.max(2.5, reach * (1 - step / (steps + 1)))
    const A = Array.from({ length: 8 }, () => new Array<number>(8).fill(0))
    const B = new Array<number>(8).fill(0)
    const row = (x: number, y: number, nx: number, ny: number, d: number, weight: number) => {
      const s = x * nx + y * ny
      const v = [nx * x, nx * y, nx, ny * x, ny * y, ny, -s * x, -s * y]
      for (let i = 0; i < 8; i++) {
        const wi = v[i]! * weight
        B[i]! += wi * d
        for (let j = 0; j < 8; j++) A[i]![j]! += wi * v[j]!
      }
    }
    ;[fit, seen, close] = [0, 0, 0]
    const clues: Clue[] = []
    let used = 0
    for (const { p, q, dashed } of samples) {
      const a = project(H, p)
      if (a[2] <= 0) continue
      const [x, y] = [a[0] / a[2], a[1] / a[2]]
      if (x < 4 || y < 4 || x > w - 5 || y > h - 5) continue
      const b = apply(H, q)
      const len = Math.hypot(b[0] - x, b[1] - y) || 1
      const [nx, ny] = [-(b[1] - y) / len, (b[0] - x) / len]
      let best = 0
      let at = 0
      for (let d = -far; d <= far; d += 0.5) {
        const v = look(x + nx * d, y + ny * d) * (1 - (0.5 * Math.abs(d)) / far)
        if (v > best) {
          best = v
          at = d
        }
      }
      if (!dashed) seen++
      if (best < 12) continue
      let [sum, total] = [0, 0]
      for (let d = at - 1.5; d <= at + 1.5; d += 0.5) {
        const v = look(x + nx * d, y + ny * d)
        sum += v * d
        total += v
      }
      const d = sum / total
      if (!dashed && Math.abs(d) < 1.5) fit++
      close += Math.exp(-(d ** 2) / 0.5)
      const width = Math.max(0.8, far / 3)
      const weight = Math.min(1, best / 60) / (1 + (d / width) ** 2) ** 2
      const u = apply(toUnit, [x, y])
      if (camera) clues.push({ p, at: [x + nx * d, y + ny * d], along: [nx, ny], weight: weight * 4 })
      else row(u[0], u[1], nx, ny, d / k, weight)
      used += weight
    }
    if (step === steps) break
    if (camera) {
      for (const { pitch, at } of corners) clues.push({ p: pitch, at, weight: hold })
      camera = levelBetter(camera, clues, w, h, 1)
      H = levelView(camera, w, h)
      continue
    }
    for (const { pitch, at } of anchors) {
      const now = apply(H, pitch)
      const u = apply(toUnit, now)
      const weight = hold * (1 + used / 60)
      row(u[0], u[1], 1, 0, (at[0] - now[0]) / k, weight)
      row(u[0], u[1], 0, 1, (at[1] - now[1]) / k, weight)
    }
    const s = solve(A, B)
    if (!s) break
    const delta: Mat3 = [1 + s[0]!, s[1]!, s[2]!, s[3]!, 1 + s[4]!, s[5]!, s[6]!, s[7]!, 1]
    H = mul(fromUnit, mul(delta, mul(toUnit, H)))
  }
  const size = Math.hypot(...H)
  return { h: H.map((v) => v / size), fit: seen ? fit / seen : 0, seen, close }
}
