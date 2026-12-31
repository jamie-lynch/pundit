/** Finds players as shapes that aren't the colour of the pitch and are the right size for where they stand. */
import { apply, inv, project, projectPath, type Mat3, type Pt } from '../pitch/geometry.ts'
import type { PitchSize, Marking } from '../pitch/sports.ts'
import { samplePoints } from './lines.ts'
import type { Rgba } from './image.ts'

/** Share of red and green in the pitch colour, which light and shade hardly change. */
export interface Turf {
  /** One colour, or two when the surround is different. */
  colours: (readonly [number, number])[]
  /** How far from those colours still counts as pitch. */
  within: number
}
export interface Player {
  /** Between the feet, in pixels. */
  foot: Pt
  height: number
  width: number
  /** Average shirt colour. */
  colour: readonly [number, number, number]
  /** How sure the model was, 0 to 1. */
  score: number
}
export interface Ground {
  size: PitchSize
  inGoal: number
  markings: readonly Marking[]
}

const OUT = 3

function pitchArea({ size, inGoal }: Ground, extra: number): Pt[] {
  const [a, b] = [-inGoal - extra, size.length + inGoal + extra]
  return [
    [a, -extra],
    [b, -extra],
    [b, size.width + extra],
    [a, size.width + extra],
  ]
}

export const inPlay = ([x, y]: Pt, { size, inGoal }: Ground): boolean =>
  x > -inGoal - 1.5 && x < size.length + inGoal + 1.5 && y > -1.5 && y < size.width + 1.5

/** Average colour of the upper body, leaving out the grass around it. */
export function shirtColour({ width: w, height: h, data }: Rgba, turf: Turf, x: number, y: number, tall: number, wide: number): [number, number, number] {
  let [r, g, b, n] = [0, 0, 0, 0]
  for (let j = Math.max(0, Math.round(y - tall * 0.8)); j < Math.min(h, y - tall * 0.5); j++)
    for (let i = Math.max(0, Math.round(x - wide * 0.3)); i <= Math.min(w - 1, x + wide * 0.3); i++) {
      const k = (j * w + i) * 4
      const [cr, cg, cb] = [data[k]!, data[k + 1]!, data[k + 2]!]
      const sum = cr + cg + cb + 1
      if (turf.colours.some(([tr, tg]) => Math.hypot(cr / sum - tr, cg / sum - tg) < turf.within)) continue
      r += cr
      g += cg
      b += cb
      n++
    }
  n ||= 1
  return [r / n, g / n, b / n]
}

/** Which pixels are inside a shape. */
function inside(shape: readonly Pt[], width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    const xs: number[] = []
    shape.forEach((a, i) => {
      const b = shape[(i + 1) % shape.length]!
      if (a[1] <= y !== b[1] <= y) xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]))
    })
    xs.sort((p, q) => p - q)
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const from = Math.max(0, Math.ceil(xs[i]!))
      const to = Math.min(width - 1, Math.floor(xs[i + 1]!))
      if (to >= from) out.fill(1, y * width + from, y * width + to + 1)
    }
  }
  return out
}

/** The commonest colour on the pitch, and a second one if there is plenty of it. */
export function findTurf({ width, height, data }: Rgba, h: Mat3 | null, ground: Ground | null): Turf {
  const area = h && ground ? inside(projectPath(h, pitchArea(ground, OUT), true), width, height) : null
  const N = 64
  const count = new Float32Array(N * N)
  let total = 0
  for (let y = 0; y < height; y += 2)
    for (let x = 0; x < width; x += 2) {
      const i = y * width + x
      if (area && !area[i]) continue
      const [r, g, b] = [data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!]
      const sum = r + g + b
      if (sum < 60) continue
      count[Math.min(N - 1, ((r / sum) * N) | 0) * N + Math.min(N - 1, ((g / sum) * N) | 0)]!++
      total++
    }
  const near = (c: number, d: number) => Math.hypot(((c / N) | 0) - ((d / N) | 0), (c % N) - (d % N))
  const peak = (skip: number | null) => {
    let [best, most] = [0, -1]
    for (let i = 0; i < count.length; i++)
      if (count[i]! > most && (skip === null || near(i, skip) > 6)) {
        best = i
        most = count[i]!
      }
    let [r, g, n] = [0, 0, 0]
    for (let i = 0; i < count.length; i++)
      if (near(i, best) <= 2.5) {
        r += count[i]! * (((i / N) | 0) + 0.5)
        g += count[i]! * ((i % N) + 0.5)
        n += count[i]!
      }
    return { cell: best, colour: [r / n / N, g / n / N] as const, share: n / (total || 1) }
  }
  if (!total) return { colours: [[0.28, 0.5]], within: 0.07 }
  const first = peak(null)
  const second = peak(first.cell)
  // White, grey and black all sit at a third each. Anything over a third of the way there isn't pitch.
  const grey = (c: readonly [number, number]) => Math.hypot(c[0] - 1 / 3, c[1] - 1 / 3)
  const colours = [first.colour]
  if (second.share > 0.02 && grey(second.colour) > 0.06) colours.push(second.colour)
  return { colours, within: Math.max(0.03, 0.36 * Math.min(...colours.map(grey))) }
}

/** Pixels that aren't pitch. */
function standsOut({ data }: Rgba, area: Uint8Array, turf: Turf): Uint8Array {
  const out = new Uint8Array(area.length)
  for (let i = 0, j = 0; i < area.length; i++, j += 4) {
    if (!area[i]) continue
    const [r, g, b] = [data[j]!, data[j + 1]!, data[j + 2]!]
    const sum = r + g + b + 1
    let d = 1
    for (const [tr, tg] of turf.colours) d = Math.min(d, Math.hypot(r / sum - tr, g / sum - tg))
    // Very dark pixels have unreliable colour, so they need to be further off.
    if (d > turf.within * (sum < 90 ? 1.5 : 1)) out[i] = 1
  }
  return out
}

/** Pixels per metre across the picture and up a standing player, at a pixel on the ground. */
export function sizeAt(h: Mat3, back: Mat3, at: Pt): [number, number] {
  const p = apply(back, at)
  const o = apply(h, p)
  const a = apply(h, [p[0] + 0.5, p[1]])
  const b = apply(h, [p[0], p[1] + 0.5])
  const [ax, ay, bx, by] = [(a[0] - o[0]) * 2, (a[1] - o[1]) * 2, (b[0] - o[0]) * 2, (b[1] - o[1]) * 2]
  const s = ax * ax + ay * ay + bx * bx + by * by
  const det = Math.abs(ax * by - ay * bx)
  const big = Math.sqrt((s + Math.sqrt(Math.max(0, s * s - 4 * det * det))) / 2)
  const small = det / big
  return [big, big * Math.sqrt(Math.max(0.05, 1 - (small / big) ** 2))]
}

export function findPlayers(image: Rgba, h: Mat3, ground: Ground, turf: Turf): Player[] {
  const { width: w, height } = image
  const back = inv(h)
  const area = inside(projectPath(h, pitchArea(ground, OUT - 1), true), w, height)
  const mask = standsOut(image, area, turf)

  // Take the painted lines out, then close the gaps that leaves in anyone standing on one.
  const line = new Uint8Array(w * height)
  for (const { p } of samplePoints(ground.markings, 0.12)) {
    const q = project(h, p)
    if (q[2] <= 0) continue
    const [x, y] = [q[0] / q[2], q[1] / q[2]]
    if (x < 2 || y < 2 || x > w - 3 || y > height - 3) continue
    const r = Math.max(1.6, 0.13 * sizeAt(h, back, [x, y])[0])
    for (let j = Math.ceil(y - r); j <= y + r; j++) for (let i = Math.ceil(x - r); i <= x + r; i++) if (j >= 0 && j < height && i >= 0 && i < w) line[j * w + i] = 1
  }
  const body = mask.map((v, i) => (line[i] ? 0 : v))
  for (let i = w * 5; i < body.length - w * 5; i++) {
    if (!line[i] || !mask[i]) continue
    let [up, down] = [false, false]
    for (let k = 1; k <= 5; k++) {
      up ||= !!body[i - k * w] && !line[i - k * w]
      down ||= !!body[i + k * w] && !line[i + k * w]
    }
    if (up && down) body[i] = 2
  }

  const label = new Int32Array(w * height)
  const found: Player[] = []
  const add = (x: number, y: number, tall: number, wide: number) => {
    // Boots reach a little below where the feet meet the ground.
    const foot: Pt = [x, y - 0.03 * tall]
    if (inPlay(apply(back, foot), ground)) found.push({ foot, height: tall, width: wide, colour: shirtColour(image, turf, x, y, tall, wide), score: 0.3 })
  }
  const stack: number[] = []
  for (let s = 0; s < body.length; s++) {
    if (!body[s] || label[s]) continue
    const pixels: number[] = []
    stack.push(s)
    label[s] = 1
    let [x0, x1, y0, y1] = [w, 0, height, 0]
    while (stack.length) {
      const i = stack.pop()!
      pixels.push(i)
      const [x, y] = [i % w, (i / w) | 0]
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const [nx, ny] = [x + dx, y + dy]
          if (nx < 0 || ny < 0 || nx >= w || ny >= height) continue
          const j = ny * w + nx
          if (body[j] && !label[j]) {
            label[j] = 1
            stack.push(j)
          }
        }
    }
    const [across, up] = sizeAt(h, back, [(x0 + x1) / 2, y1])
    const tall = 1.8 * up
    const wide = 0.62 * across
    if (pixels.length < Math.max(8, 0.13 * tall * wide) || y1 - y0 < 0.45 * tall) continue
    if (x1 - x0 < 0.95 * tall && y1 - y0 < 1.25 * tall && pixels.length < 1.05 * tall * wide) {
      add((x0 + x1) / 2, y1, y1 - y0 + 1, Math.max(wide, x1 - x0 + 1))
      continue
    }
    if (pixels.length > 60 * tall * wide) continue
    // Several people overlapping: keep placing a person where most of the shape is still unexplained.
    const left = new Uint8Array(w * height)
    for (const i of pixels) left[i] = 1
    for (let n = 0; n < 14; n++) {
      let best = 0.4
      let at: [number, number, number, number] | null = null
      for (let fy = y0 + Math.round(tall * 0.6); fy <= y1 + 1; fy += 2) {
        const [fa, fu] = sizeAt(h, back, [(x0 + x1) / 2, fy])
        const [bh, bw] = [Math.round(1.72 * fu), Math.max(3, Math.round(0.5 * fa))]
        for (let fx = x0; fx <= x1; fx += 2) {
          let hit = 0
          let size = 0
          for (let y = Math.max(0, fy - bh); y <= Math.min(height - 1, fy); y += 2)
            for (let x = Math.max(0, fx - (bw >> 1)); x <= Math.min(w - 1, fx + (bw >> 1)); x += 1) {
              hit += left[y * w + x]!
              size++
            }
          // Feet should be at the bottom of the shape, not halfway down it.
          const under = fy + 3 < height && left[(fy + 3) * w + fx] ? 0.06 : 0
          const score = hit / (size || 1) - under
          if (score > best) {
            best = score
            at = [fx, fy, bh, bw]
          }
        }
      }
      if (!at) break
      const [fx, fy, bh, bw] = at
      add(fx, fy, bh, bw * 1.2)
      const clear = Math.round(bw * 0.62)
      for (let y = Math.max(0, fy - bh - 2); y <= Math.min(height - 1, fy + 3); y++)
        for (let x = Math.max(0, fx - clear); x <= Math.min(w - 1, fx + clear); x++) left[y * w + x] = 0
    }
  }
  return found
}
