/** Finds players as shapes that aren't the colour of the pitch and are the right size for where they stand. */
import { apply, inv, project, projectPath, type Mat3, type Pt } from '../pitch/geometry.ts'
import type { PitchSize, Marking, Sport } from '../pitch/sports.ts'
import { samplePoints } from './lines.ts'
import type { Rgba } from './image.ts'

/** Share of red and green in the pitch colour, which light and shade hardly change. */
export interface Turf {
  /** One colour, or two when the surround is different. */
  colours: (readonly [number, number])[]
  /** How far from those colours still counts as pitch. */
  within: number
  /** The same for each colour by itself, on floors where one limit doesn't suit them all. */
  each?: number[]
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
  runOff: Sport['runOff']
  floors: number
  markings: readonly Marking[]
  follows: Sport['follows']
  patch: Pt[] | null
  level: boolean
}

export const groundOf = (sport: Sport, size: PitchSize): Ground => ({ size, inGoal: sport.inGoal, runOff: sport.runOff, floors: sport.floors, markings: sport.markings(size), follows: sport.follows, patch: sport.patch?.(size) ?? null, level: !!sport.level })

/** Metres tall and wide that something stands, seen from the side. A horse counts with its rider. */
export const bodies = { people: { tall: 1.8, wide: 0.62 }, horses: { tall: 2.4, wide: 2.6 } } as const

/** The pitch, everywhere people play around it, and a little more. */
function pitchArea({ size, inGoal, runOff }: Ground, more: number): Pt[] {
  const [far, extra] = [inGoal + runOff.ends + more, runOff.sides + more]
  const [a, b] = [-far, size.length + far]
  return [
    [a, -extra],
    [b, -extra],
    [b, size.width + extra],
    [a, size.width + extra],
  ]
}

export const inPlay = ([x, y]: Pt, { size, inGoal, runOff: { ends, sides } }: Ground): boolean =>
  x > -inGoal - ends && x < size.length + inGoal + ends && y > -sides && y < size.width + sides

/** How unlike the pitch a colour is, given as shares of red and green. Under 1 is pitch. */
export function unlike({ colours, within, each }: Turf, r: number, g: number): number {
  let d = Infinity
  for (let i = 0; i < colours.length; i++) d = Math.min(d, Math.hypot(r - colours[i]![0], g - colours[i]![1]) / (each?.[i] ?? within))
  return d
}

/** Average colour of the upper body, leaving out the grass around it. */
export function shirtColour({ width: w, height: h, data }: Rgba, turf: Turf, x: number, y: number, tall: number, wide: number): [number, number, number] {
  let [r, g, b, n] = [0, 0, 0, 0]
  for (let j = Math.max(0, Math.round(y - tall * 0.8)); j < Math.min(h, y - tall * 0.5); j++)
    for (let i = Math.max(0, Math.round(x - wide * 0.3)); i <= Math.min(w - 1, x + wide * 0.3); i++) {
      const k = (j * w + i) * 4
      const [cr, cg, cb] = [data[k]!, data[k + 1]!, data[k + 2]!]
      const sum = cr + cg + cb + 1
      if (unlike(turf, cr / sum, cg / sum) < 1) continue
      r += cr
      g += cg
      b += cb
      n++
    }
  n ||= 1
  return [r / n, g / n, b / n]
}

/** Redder than green and greener than blue, as skin, wood and clay all are. */
const warm = ([r, g]: readonly [number, number]) => r > g && g > 1 - r - g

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

/** The commonest colour on the pitch, and another one or two if there is plenty of them. */
export function findTurf({ width, height, data }: Rgba, h: Mat3 | null, ground: Ground | null): Turf {
  const area = h && ground ? inside(projectPath(h, pitchArea(ground, 1.5), true), width, height) : null
  const patch = h && ground?.patch ? inside(projectPath(h, ground.patch, true), width, height) : null
  const N = 64
  const count = new Float32Array(N * N)
  const onPatch = new Float32Array(N * N)
  let total = 0
  for (let y = 0; y < height; y += 2)
    for (let x = 0; x < width; x += 2) {
      const i = y * width + x
      if (area && !area[i]) continue
      const [r, g, b] = [data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!]
      const sum = r + g + b
      if (sum < 60) continue
      const cell = Math.min(N - 1, ((r / sum) * N) | 0) * N + Math.min(N - 1, ((g / sum) * N) | 0)
      count[cell]!++
      if (patch?.[i]) onPatch[cell]!++
      total++
    }
  const near = (c: number, d: number) => Math.hypot(((c / N) | 0) - ((d / N) | 0), (c % N) - (d % N))
  const peak = (skip: readonly number[], count: Float32Array) => {
    let [best, most] = [0, -1]
    for (let i = 0; i < count.length; i++)
      if (count[i]! > most && skip.every((c) => near(i, c) > 6)) {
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
  const first = peak([], count)
  // White, grey and black all sit at a third each. Anything over a third of the way there isn't pitch.
  const grey = (c: readonly [number, number]) => Math.hypot(c[0] - 1 / 3, c[1] - 1 / 3)
  const colours = [first.colour]
  const used = [first.cell]
  // The patch is known to be ground, so its colour counts however little of it there is and however pale it is.
  const strip = patch && peak([], onPatch)
  if (strip && onPatch.reduce((s, n) => s + n, 0) > 150 && near(strip.cell, first.cell) > 2) {
    colours.push(strip.colour)
    used.push(strip.cell)
  }
  for (let n = colours.length; n < (ground?.floors ?? 2); n++) {
    const next = peak(used, count)
    used.push(next.cell)
    if (next.share > 0.02 && grey(next.colour) > 0.06) colours.push(next.colour)
  }
  const wide = Math.max(0.03, 0.36 * Math.min(...colours.map(grey)))
  // Nobody is the colour of grass, so there is room to spare. But skin is close to wood and clay, so allow those only as much as they really vary.
  if (!colours.some(warm)) return { colours, within: wide }
  const gaps: number[][] = colours.map(() => [])
  for (let y = 0; y < height; y += 3)
    for (let x = 0; x < width; x += 3) {
      const i = y * width + x
      if (area && !area[i]) continue
      const [r, g, b] = [data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!]
      const sum = r + g + b + 1
      if (sum < 90) continue
      const d = colours.map((c) => Math.hypot(r / sum - c[0], g / sum - c[1]))
      const k = d.indexOf(Math.min(...d))
      if (d[k]! < 0.05) gaps[k]!.push(d[k]!)
    }
  const each = colours.map((c, k) => {
    const most = Math.max(0.03, 0.36 * grey(c))
    const list = gaps[k]!.sort((p, q) => p - q)
    return warm(c) ? Math.min(most, Math.max(0.018, 2 * (list[Math.floor(list.length * 0.9)] ?? 0))) : most
  })
  return { colours, within: Math.min(...each), each }
}

/** Pixels that aren't pitch. */
function standsOut({ data }: Rgba, area: Uint8Array, turf: Turf): Uint8Array {
  const out = new Uint8Array(area.length)
  for (let i = 0, j = 0; i < area.length; i++, j += 4) {
    if (!area[i]) continue
    const [r, g, b] = [data[j]!, data[j + 1]!, data[j + 2]!]
    const sum = r + g + b + 1
    // Very dark pixels have unreliable colour, so they need to be further off.
    if (unlike(turf, r / sum, g / sum) > (sum < 90 ? 1.5 : 1)) out[i] = 1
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
  const area = inside(projectPath(h, pitchArea(ground, 0.5), true), w, height)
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
  const solid = mask.map((v, i) => (line[i] ? 0 : v))
  for (let i = w * 5; i < solid.length - w * 5; i++) {
    if (!line[i] || !mask[i]) continue
    let [up, down] = [false, false]
    for (let k = 1; k <= 5; k++) {
      up ||= !!solid[i - k * w] && !line[i - k * w]
      down ||= !!solid[i + k * w] && !line[i + k * w]
    }
    if (up && down) solid[i] = 2
  }

  const label = new Int32Array(w * height)
  const found: Player[] = []
  const add = (x: number, y: number, tall: number, wide: number) => {
    // Boots reach a little below where the feet meet the ground.
    const foot: Pt = [x, y - 0.03 * tall]
    if (inPlay(apply(back, foot), ground)) found.push({ foot, height: tall, width: wide, colour: shirtColour(image, turf, x, y, tall, wide), score: 0.3 })
  }
  const stack: number[] = []
  for (let s = 0; s < solid.length; s++) {
    if (!solid[s] || label[s]) continue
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
          if (solid[j] && !label[j]) {
            label[j] = 1
            stack.push(j)
          }
        }
    }
    const [across, up] = sizeAt(h, back, [(x0 + x1) / 2, y1])
    const body = bodies[ground.follows]
    const tall = body.tall * up
    const wide = body.wide * across
    if (ground.follows === 'horses') {
      // There is one in the arena at a time, and it may be side on or end on.
      if (pixels.length > 0.15 * tall * wide && y1 - y0 > 0.5 * tall && y1 - y0 < 1.4 * tall && x1 - x0 < 1.5 * wide) add((x0 + x1) / 2, y1, y1 - y0 + 1, x1 - x0 + 1)
      continue
    }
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
