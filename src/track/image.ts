/** Small-image work: grey levels, corners, and following corners from one frame to the next. */
import type { Pt } from '../pitch/geometry.ts'

export interface Rgba {
  width: number
  height: number
  data: Uint8Array | Uint8ClampedArray
}
export interface Grey {
  width: number
  height: number
  data: Float32Array
}

export function toGrey({ width, height, data }: Rgba): Grey {
  const out = new Float32Array(width * height)
  for (let i = 0, j = 0; i < out.length; i++, j += 4) out[i] = 0.299 * data[j]! + 0.587 * data[j + 1]! + 0.114 * data[j + 2]!
  return { width, height, data: out }
}

/** Half size, lightly blurred. */
function halve({ width: w, height: h, data }: Grey): Grey {
  const [W, H] = [w >> 1, h >> 1]
  const out = new Float32Array(W * H)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * 2 * w + x * 2
      out[y * W + x] = (data[i]! + data[i + 1]! + data[i + w]! + data[i + w + 1]!) / 4
    }
  return { width: W, height: H, data: out }
}

export type Pyramid = Grey[]
export function pyramid(g: Grey, levels = 4): Pyramid {
  const out = [g]
  while (out.length < levels) out.push(halve(out.at(-1)!))
  return out
}

/** Corners weaker than this share of the strong ones are likely to be noise. */
const FAINT = 0.04

function box(p: Float32Array, q: Float32Array, w: number, h: number, R: number): Float32Array {
  const rows = new Float32Array(w * h)
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = R, sum = 0; x < w - R; x++) {
      const i = y * w + x
      if (x === R) for (let k = -R; k <= R; k++) sum += p[i + k]! * q[i + k]!
      else sum += p[i + R]! * q[i + R]! - p[i - R - 1]! * q[i - R - 1]!
      rows[i] = sum
    }
  for (let y = R; y < h - R; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      let sum = 0
      for (let k = -R; k <= R; k++) sum += rows[i + k * w]!
      out[i] = sum
    }
  return out
}

/** The best corner in each small square of the picture, so they are spread over all of it. */
export function corners({ width: w, height: h, data }: Grey, cell = 36): Pt[] {
  const R = 2
  const found: { at: Pt; strength: number }[] = []
  const gx = new Float32Array(w * h)
  const gy = new Float32Array(w * h)
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      gx[i] = (data[i + 1]! - data[i - 1]!) / 2
      gy[i] = (data[i + w]! - data[i - w]!) / 2
    }
  // Running totals make the 5×5 sums cost the same whatever their size.
  const [A, B, D] = [box(gx, gx, w, h, R), box(gx, gy, w, h, R), box(gy, gy, w, h, R)]
  const edge = 10
  for (let cy = edge; cy < h - edge; cy += cell)
    for (let cx = edge; cx < w - edge; cx += cell) {
      let best = 12
      let at: Pt | null = null
      for (let y = cy; y < Math.min(cy + cell, h - edge); y++)
        for (let x = cx; x < Math.min(cx + cell, w - edge); x++) {
          const c = y * w + x
          const [a, b, d] = [A[c]!, B[c]!, D[c]!]
          if (a * d - b * b < best * best) continue
          const low = (a + d - Math.sqrt((a - d) ** 2 + 4 * b * b)) / 2
          if (low > best) {
            best = low
            at = [x, y]
          }
        }
      if (at) found.push({ at, strength: best })
    }
  // Compression can freeze faint grass texture while the camera moves, so leave the weakest corners out.
  const strong = found.map((f) => f.strength).sort((a, b) => a - b)[Math.floor(found.length * 0.9)] ?? 0
  const kept = found.filter((f) => f.strength > strong * FAINT)
  return (kept.length >= 60 ? kept : found).map((f) => f.at)
}

/** Copies a square patch centred on (x, y) into `out`. Every pixel in it is offset by the same fraction. */
function patch({ width: w, height: h, data }: Grey, x: number, y: number, R: number, out: Float32Array): void {
  const n = 2 * R + 1
  const [x0, y0] = [Math.floor(x) - R, Math.floor(y) - R]
  const [fx, fy] = [x - Math.floor(x), y - Math.floor(y)]
  const [a, b, c, d] = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy]
  if (x0 >= 0 && y0 >= 0 && x0 + n < w && y0 + n < h) {
    for (let j = 0, o = 0; j < n; j++)
      for (let i = (y0 + j) * w + x0, end = i + n; i < end; i++, o++) out[o] = data[i]! * a + data[i + 1]! * b + data[i + w]! * c + data[i + w + 1]! * d
    return
  }
  const at = (i: number, j: number) => data[Math.max(0, Math.min(h - 1, j)) * w + Math.max(0, Math.min(w - 1, i))]!
  for (let j = 0, o = 0; j < n; j++)
    for (let i = 0; i < n; i++, o++) out[o] = at(x0 + i, y0 + j) * a + at(x0 + i + 1, y0 + j) * b + at(x0 + i, y0 + j + 1) * c + at(x0 + i + 1, y0 + j + 1) * d
}

/** Finds where each point went, or null if it was lost (Lucas–Kanade, coarse to fine). */
export function follow(from: Pyramid, to: Pyramid, pts: readonly Pt[], guess: (p: Pt) => Pt = (p) => p): (Pt | null)[] {
  const R = 5
  const N = (2 * R + 1) ** 2
  const T = new Float32Array(N)
  const wide = new Float32Array((2 * R + 3) ** 2)
  const now = new Float32Array(N)
  const Gx = new Float32Array(N)
  const Gy = new Float32Array(N)
  const top = from.length - 1
  return pts.map((p) => {
    const g = guess(p)
    let [dx, dy] = [(g[0] - p[0]) / 2 ** top, (g[1] - p[1]) / 2 ** top]
    let error = Infinity
    for (let level = top; level >= 0; level--) {
      const [A, B] = [from[level]!, to[level]!]
      const k = 2 ** level
      // Pixel centres sit half a pixel in, so scale about the corner of the picture.
      const [px, py] = [(p[0] + 0.5) / k - 0.5, (p[1] + 0.5) / k - 0.5]
      let [a, b, d] = [0, 0, 0]
      patch(A, px, py, R + 1, wide)
      const W = 2 * R + 3
      for (let j = 1, n = 0; j < W - 1; j++)
        for (let i = 1; i < W - 1; i++, n++) {
          const c = j * W + i
          T[n] = wide[c]!
          const ix = (wide[c + 1]! - wide[c - 1]!) / 2
          const iy = (wide[c + W]! - wide[c - W]!) / 2
          Gx[n] = ix
          Gy[n] = iy
          a += ix * ix
          b += ix * iy
          d += iy * iy
        }
      const det = a * d - b * b
      if (det < 1) {
        if (level === 0) return null
        dx *= 2
        dy *= 2
        continue
      }
      for (let it = 0; it < 10; it++) {
        let [u, v] = [0, 0]
        error = 0
        patch(B, px + dx, py + dy, R, now)
        for (let n = 0; n < N; n++) {
          const e = T[n]! - now[n]!
          u += e * Gx[n]!
          v += e * Gy[n]!
          error += Math.abs(e)
        }
        const [sx, sy] = [(d * u - b * v) / det, (a * v - b * u) / det]
        dx += sx
        dy += sy
        if (sx * sx + sy * sy < 1e-4) break
      }
      if (level) {
        dx *= 2
        dy *= 2
      }
    }
    const q: Pt = [p[0] + dx, p[1] + dy]
    const { width, height } = from[0]!
    if (!(error / N < 14) || q[0] < R || q[1] < R || q[0] > width - R || q[1] > height - R) return null
    return q
  })
}
