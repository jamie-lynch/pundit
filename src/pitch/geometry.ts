/** Plane geometry between the pitch (metres) and the picture (pixels). */

export type Pt = readonly [number, number]
/** A 3×3 matrix, row by row. */
export type Mat3 = readonly number[]

export const identity: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1]

export function mul(a: Mat3, b: Mat3): Mat3 {
  const out = new Array<number>(9)
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++) out[r * 3 + c] = a[r * 3]! * b[c]! + a[r * 3 + 1]! * b[3 + c]! + a[r * 3 + 2]! * b[6 + c]!
  return out
}

export function inv(m: Mat3): Mat3 {
  const [a, b, c, d, e, f, g, h, i] = m as [number, number, number, number, number, number, number, number, number]
  const A = e * i - f * h
  const B = f * g - d * i
  const C = d * h - e * g
  const det = a * A + b * B + c * C
  return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map((v) => v / det)
}

/** The point before dividing by its depth. A depth of 0 or less is behind the camera. */
export function project(m: Mat3, [x, y]: Pt): [number, number, number] {
  return [m[0]! * x + m[1]! * y + m[2]!, m[3]! * x + m[4]! * y + m[5]!, m[6]! * x + m[7]! * y + m[8]!]
}

export function apply(m: Mat3, p: Pt): Pt {
  const [x, y, w] = project(m, p)
  return [x / w, y / w]
}

/**
 * The matched point that spoils the fit, if one clearly does: without it the others agree, and it is far from where they say.
 * Needs at least six points, because any four always agree with each other.
 */
export function oddOneOut(from: readonly Pt[], to: readonly Pt[], within: number): number | null {
  if (from.length < 6) return null
  const worst = (h: Mat3, skip: number) => Math.max(...from.map((p, i) => (i === skip ? 0 : dist(apply(h, p), to[i]!))))
  const all = homography(from, to)
  if (all && worst(all, -1) < within) return null
  let best: { i: number; error: number } | null = null
  from.forEach((p, i) => {
    const h = homography(from.filter((_, k) => k !== i), to.filter((_, k) => k !== i))
    if (!h || dist(apply(h, p), to[i]!) < within) return
    const error = worst(h, i)
    if (error < within && (!best || error < best.error)) best = { i, error }
  })
  return (best as { i: number } | null)?.i ?? null
}

export const dist = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1])

/** Solves the square system `a x = b` in place. Returns null when there is no single answer. */
export function solve(a: number[][], b: number[]): number[] | null {
  const n = b.length
  for (let c = 0; c < n; c++) {
    let best = c
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r]![c]!) > Math.abs(a[best]![c]!)) best = r
    if (Math.abs(a[best]![c]!) < 1e-12) return null
    ;[a[c], a[best]] = [a[best]!, a[c]!]
    ;[b[c], b[best]] = [b[best]!, b[c]!]
    for (let r = c + 1; r < n; r++) {
      const k = a[r]![c]! / a[c]![c]!
      if (!k) continue
      for (let j = c; j < n; j++) a[r]![j]! -= k * a[c]![j]!
      b[r]! -= k * b[c]!
    }
  }
  for (let r = n - 1; r >= 0; r--) {
    for (let j = r + 1; j < n; j++) b[r]! -= a[r]![j]! * b[j]!
    b[r]! /= a[r]![r]!
  }
  return b
}

/** Moves points to be centred on 0 with an average size of √2, which keeps the solving accurate. */
function normaliser(pts: readonly Pt[]): Mat3 {
  const n = pts.length
  const cx = pts.reduce((s, p) => s + p[0], 0) / n
  const cy = pts.reduce((s, p) => s + p[1], 0) / n
  const k = Math.SQRT2 / (pts.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cy), 0) / n || 1)
  return [k, 0, -k * cx, 0, k, -k * cy, 0, 0, 1]
}

/** The mapping that best takes `from` to `to`. Needs 4 pairs, no 3 of them in a line. */
export function homography(from: readonly Pt[], to: readonly Pt[]): Mat3 | null {
  if (from.length < 4) return null
  const nf = normaliser(from)
  const nt = normaliser(to)
  const ata = Array.from({ length: 8 }, () => new Array<number>(8).fill(0))
  const atb = new Array<number>(8).fill(0)
  const add = (row: number[], v: number) => {
    for (let i = 0; i < 8; i++) {
      if (!row[i]) continue
      atb[i]! += row[i]! * v
      for (let j = 0; j < 8; j++) ata[i]![j]! += row[i]! * row[j]!
    }
  }
  from.forEach((p, i) => {
    const [x, y] = apply(nf, p)
    const [u, v] = apply(nt, to[i]!)
    add([x, y, 1, 0, 0, 0, -u * x, -u * y], u)
    add([0, 0, 0, x, y, 1, -v * x, -v * y], v)
  })
  const h = solve(ata, atb)
  if (!h || h.some((v) => !Number.isFinite(v))) return null
  const m = mul(inv(nt), mul([...h, 1], nf))
  const w = project(m, from[0]!)[2]
  if (!Number.isFinite(w) || Math.abs(w) < 1e-12) return null
  // Positive depth means in front of the camera. Every point given has to be.
  const signed = m.map((v) => v / Math.sign(w))
  if (from.some((p) => project(signed, p)[2] <= 0)) return null
  const size = Math.hypot(...signed)
  return signed.map((v) => v / size)
}

/** Cuts a polygon or line off just before it passes behind the camera, and projects the rest. */
export function projectPath(m: Mat3, pts: readonly Pt[], closed: boolean): Pt[] {
  const q = pts.map((p) => project(m, p))
  const near = 1e-3 * Math.max(...q.map((p) => Math.abs(p[2])), 1e-9)
  const out: Pt[] = []
  const n = q.length
  for (let i = 0; i < n; i++) {
    const a = q[i]!
    if (a[2] > near) out.push([a[0] / a[2], a[1] / a[2]])
    if (i === n - 1 && !closed) break
    const b = q[(i + 1) % n]!
    if (a[2] > near !== b[2] > near) {
      const t = (near - a[2]) / (b[2] - a[2])
      out.push([(a[0] + (b[0] - a[0]) * t) / near, (a[1] + (b[1] - a[1]) * t) / near])
    }
  }
  return out
}

/** Pixels per metre across the picture at a pitch position. */
export function scaleAt(m: Mat3, minv: Mat3, p: Pt): number {
  const [u, v] = apply(m, p)
  return 2 / dist(apply(minv, [u - 1, v]), apply(minv, [u + 1, v]))
}
