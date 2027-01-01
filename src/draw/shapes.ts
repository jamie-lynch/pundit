/** Turns drawings into shapes on a canvas. Everything on the pitch goes through the pitch's place in the picture. */
import { apply, dist, inv, project, projectPath, scaleAt, type Mat3, type Pt } from '../pitch/geometry.ts'
import type { PitchSize, Sport } from '../pitch/sports.ts'
import type { Item, Look, Tracking } from '../model.ts'
import { trailOf, whereIs, type Found } from '../follow.ts'

export interface View {
  /** Size of the canvas in pixels. */
  width: number
  height: number
  frame: number
  fps: number
  /** The pitch's place in the picture, in picture widths. */
  camera: Mat3 | null
  tracking: Tracking | null
  size: PitchSize | null
  /** How big drawings are on this sport's pitch. */
  scale: Sport['scale']
  look: Look
}
export interface Shown {
  item: Item
  /** Seconds since it appeared, for drawing it on. */
  age: number
}

const GROW = 0.45
/** Seconds of someone's path that a new trail shows. */
export const TRAIL = 4
const ease = (t: number) => 1 - (1 - Math.max(0, Math.min(1, t))) ** 3

interface Surface {
  m: Mat3
  /** Everything is drawn in proportion to this. About a metre, in the units the points use. */
  unit: number
  /** The same for rings round whoever is followed. */
  round: number
  /** How flat a circle on the ground looks, when there is no pitch to say. */
  squash: number
}
function surface(item: Item, v: View): Surface | null {
  const k = v.width
  if (item.space === 'picture') return { m: [k, 0, 0, 0, k, 0, 0, 0, 1], unit: 0.018, round: 0.018, squash: 0.42 }
  if (!v.camera) return null
  return { m: v.camera.map((n, i) => (i < 6 ? n * k : n)), unit: v.scale.lines, round: v.scale.rings, squash: 1 }
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
const trace = (c: Ctx, pts: readonly Pt[], closed = false) => {
  c.beginPath()
  pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
  if (closed) c.closePath()
}
export const ink = (item: Item, look: Look): string => (item.ink === 'white' ? '#ffffff' : look[item.ink])

/** A smooth line through every point. */
export function smoothLine(pts: readonly Pt[]): Pt[] {
  if (pts.length < 3) return [...pts]
  const out: Pt[] = []
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b, c, d] = [pts[Math.max(0, i - 1)]!, pts[i]!, pts[i + 1]!, pts[Math.min(pts.length - 1, i + 2)]!]
    const n = 8
    for (let k = 0; k < n; k++) {
      const t = k / n
      const f = (p: number, q: number, r: number, s: number) => 0.5 * (2 * q + (r - p) * t + (2 * p - 5 * q + 4 * r - s) * t * t + (3 * q - p - 3 * r + s) * t ** 3)
      out.push([f(a[0], b[0], c[0], d[0]), f(a[1], b[1], c[1], d[1])])
    }
  }
  out.push(pts.at(-1)!)
  return out
}

/** Takes the wobble out of a hand-drawn line, keeping its ends. */
export function tidy(pts: readonly Pt[], step: number): Pt[] {
  const kept: Pt[] = []
  for (const p of pts) if (!kept.length || dist(kept.at(-1)!, p) >= step) kept.push(p)
  const last = pts.at(-1)!
  if (kept.length > 1 && dist(kept.at(-1)!, last) < step / 2) kept.pop()
  if (kept.at(-1) !== last) kept.push(last)
  let out = kept
  for (let n = 0; n < 2; n++)
    out = out.map((p, i) => (i && i < out.length - 1 ? [(out[i - 1]![0] + 2 * p[0] + out[i + 1]![0]) / 4, (out[i - 1]![1] + 2 * p[1] + out[i + 1]![1]) / 4] as Pt : p))
  return out
}

/** The first part of a line, for drawing it on. */
function upTo(pts: readonly Pt[], share: number): Pt[] {
  if (share >= 1) return [...pts]
  let left = share * pts.slice(1).reduce((s, p, i) => s + dist(p, pts[i]!), 0)
  const out: Pt[] = [pts[0]!]
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1]!, pts[i]!]
    const d = dist(a, b)
    if (d >= left) {
      const k = left / (d || 1)
      out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k])
      return out
    }
    left -= d
    out.push(b)
  }
  return out
}

/** The outline of a line with real width, and its arrowhead. */
export function ribbon(path: readonly Pt[], half: number, head: number, thin = 1): { body: Pt[]; tip: Pt[] | null } {
  let pts = path.filter((p, i) => !i || dist(p, path[i - 1]!) > half * 0.05)
  if (pts.length < 2) return { body: [], tip: null }
  let tip: Pt[] | null = null
  if (head) {
    const end = pts.at(-1)!
    const total = pts.slice(1).reduce((s, p, i) => s + dist(p, pts[i]!), 0)
    const long = Math.min(head, total * 0.7)
    // The head points the way the last stretch goes, not the last tiny wobble.
    while (pts.length > 2 && dist(pts.at(-2)!, end) < long) pts = [...pts.slice(0, -2), end]
    const from = pts.at(-2)!
    const d = dist(from, end) || 1
    const [ux, uy] = [(end[0] - from[0]) / d, (end[1] - from[1]) / d]
    const neck: Pt = [end[0] - ux * long, end[1] - uy * long]
    const wide = long * 0.62
    tip = [end, [neck[0] - uy * wide, neck[1] + ux * wide], [neck[0] + uy * wide, neck[1] - ux * wide]]
    pts = [...pts.slice(0, -1), [neck[0] + ux * long * 0.05, neck[1] + uy * long * 0.05]]
  }
  const left: Pt[] = []
  const right: Pt[] = []
  pts.forEach((p, i) => {
    const a = pts[Math.max(0, i - 1)]!
    const b = pts[Math.min(pts.length - 1, i + 1)]!
    const d = dist(a, b) || 1
    const w = half * (thin + ((1 - thin) * i) / (pts.length - 1))
    const [nx, ny] = [(-(b[1] - a[1]) / d) * w, ((b[0] - a[0]) / d) * w]
    left.push([p[0] + nx, p[1] + ny])
    right.unshift([p[0] - nx, p[1] - ny])
  })
  return { body: [...left, ...right], tip }
}

export const circle = ([x, y]: Pt, r: number, squash = 1, n = 48): Pt[] =>
  Array.from({ length: n }, (_, i) => [x + r * Math.cos((i / n) * 2 * Math.PI), y + r * squash * Math.sin((i / n) * 2 * Math.PI)] as const)

function shape(c: Ctx, s: Surface, pts: readonly Pt[], colour: string, alpha = 1) {
  const path = projectPath(s.m, pts, true)
  if (path.length < 3) return
  trace(c, path, true)
  c.globalAlpha *= alpha
  c.fillStyle = colour
  c.fill()
  c.globalAlpha /= alpha
}
/** A line of real width: soft shadow, then colour. Self-crossing scribbles still fill solidly. */
function stroke(c: Ctx, s: Surface, pts: readonly Pt[], half: number, head: number, colour: string, thin = 1) {
  const { body, tip } = ribbon(pts, half, head, thin)
  if (!body.length) return
  shape(c, s, body, colour)
  if (tip) shape(c, s, tip, colour)
}
function outline(c: Ctx, s: Surface, pts: readonly Pt[], half: number, colour: string) {
  const closed = [...pts, pts[0]!, pts[1]!]
  // Each side by itself keeps the corners square.
  for (let i = 0; i < closed.length - 2; i++) stroke(c, s, [closed[i]!, closed[i + 1]!], half, 0, colour)
  for (const p of pts) shape(c, s, circle(p, half), colour)
}

export function follows(item: Item, v: View): Found[] {
  return item.follow.map((f) => whereIs(f, v.tracking, v.frame))
}

/** Where a drawing's own points are now, with anyone it follows. */
export function placesOf(item: Item, v: View): Pt[] {
  return item.follow.length ? follows(item, v).map((f) => f.at) : item.points
}

/** The part that lies on the ground. */
export function drawGround(c: Ctx, { item, age }: Shown, v: View): void {
  const s = surface(item, v)
  if (!s) return
  const u = s.unit
  const colour = ink(item, v.look)
  const grown = ease(age / GROW)
  c.save()
  c.shadowColor = 'rgba(0,0,0,.35)'
  c.shadowBlur = v.width / 480
  const { points: p } = item
  switch (item.kind) {
    case 'arrow':
      stroke(c, s, upTo(p, grown), 0.32 * u, 2 * u, colour)
      break
    case 'freeArrow':
      stroke(c, s, upTo(smoothLine(p), grown), 0.32 * u, 2 * u, colour)
      break
    case 'line':
      stroke(c, s, upTo(p, grown), 0.2 * u, 0, colour)
      break
    case 'curve':
      stroke(c, s, upTo(smoothLine(p), grown), 0.25 * u, 0, colour)
      break
    case 'pen':
      stroke(c, s, upTo(smoothLine(p), grown), 0.18 * u, 0, colour)
      break
    case 'area':
      c.globalAlpha = grown
      if (item.filled) shape(c, s, p, colour, 0.36)
      if (p.length > 1) outline(c, s, p, 0.14 * u, colour)
      break
    case 'circle': {
      const round = circle(p[0]!, dist(p[0]!, p[1]!), 1, 96)
      stroke(c, s, upTo([...round, round[0]!], grown), 0.14 * u, 0, colour)
      break
    }
    case 'distance': {
      const [a, b] = upTo(p, grown) as [Pt, Pt]
      stroke(c, s, [a, b], 0.13 * u, 0, colour)
      const d = dist(a, b) || 1
      const [nx, ny] = [(-(b[1] - a[1]) / d) * 0.8 * u, ((b[0] - a[0]) / d) * 0.8 * u]
      for (const e of [a, b]) stroke(c, s, [[e[0] - nx, e[1] - ny], [e[0] + nx, e[1] + ny]], 0.13 * u, 0, colour)
      break
    }
    case 'offside': {
      if (!v.size) break
      const f = follows(item, v)[0]
      const x = f ? f.at[0] : p[0]![0]
      c.globalAlpha = f?.strength ?? 1
      const side = v.size.width
      const mid = side / 2
      stroke(c, s, [[x, mid - mid * grown], [x, mid + mid * grown]], 0.12 * u, 0, colour)
      shape(c, s, [[x, mid - mid * grown], [x + 1.4, mid - mid * grown], [x + 1.4, mid + mid * grown], [x, mid + mid * grown]], colour, 0.22)
      break
    }
    case 'spot':
    case 'ring':
      for (const f of follows(item, v)) {
        c.globalAlpha = f.strength
        const r = (item.kind === 'spot' ? 1.35 : 1.1) * s.round * (0.6 + 0.4 * grown)
        if (item.kind === 'spot') shape(c, s, circle(f.at, r, s.squash), '#ffffff', 0.38)
        ring(c, s, f.at, r, 0.13 * u, item.kind === 'spot' ? '#ffffff' : colour)
      }
      break
    case 'link': {
      const f = follows(item, v)
      f.forEach((q, i) => {
        c.globalAlpha = q.strength
        ring(c, s, q.at, 0.95 * s.round, 0.12 * u, colour)
        const next = f[i + 1]
        if (!next) return
        c.globalAlpha = Math.min(q.strength, next.strength)
        // Start and finish at the rings, not in the middle of the players.
        const d = dist(q.at, next.at)
        if (d < 2.2 * s.round) return
        const k = (0.95 * s.round) / d
        const along = (t: number): Pt => [q.at[0] + (next.at[0] - q.at[0]) * t, q.at[1] + (next.at[1] - q.at[1]) * t]
        stroke(c, s, upTo([along(k), along(1 - k)], grown), 0.13 * u, 0, colour)
      })
      break
    }
    case 'trail':
      for (const f of item.follow) {
        const back = Math.round((item.seconds ?? TRAIL) * v.fps)
        const path = trailOf(f, v.tracking, v.frame, back)
        // A few points a second is plenty, and hides the small wobbles of tracking.
        const step = Math.max(1, Math.round(v.fps / 5))
        const kept = path.filter((_, i) => (path.length - 1 - i) % step === 0 || !i)
        c.globalAlpha = whereIs(f, v.tracking, v.frame).strength
        // It starts thin, so you can tell which way they went.
        if (kept.length > 1) stroke(c, s, upTo(smoothLine(kept), grown), 0.24 * u, 0, colour, 0.25)
      }
      break
    case 'text':
  }
  c.restore()
}

function ring(c: Ctx, s: Surface, at: Pt, r: number, half: number, colour: string) {
  const outer = projectPath(s.m, circle(at, r + half, s.squash), true)
  const inner = projectPath(s.m, circle(at, r - half, s.squash), true)
  if (outer.length < 3 || inner.length < 3) return
  c.beginPath()
  outer.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
  c.closePath()
  inner.reverse().forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
  c.closePath()
  c.fillStyle = colour
  c.fill()
}

export const FONT = '"Archivo Variable", Archivo, "Arial Narrow", Arial, sans-serif'

function label(c: Ctx, text: string, x: number, y: number, v: View, bg: string, fg: string) {
  const size = v.width * 0.0165
  c.font = `700 ${size}px ${FONT}`
  const w = c.measureText(text).width + size * 1.1
  const h = size * 1.65
  const left = Math.max(size * 0.4, Math.min(v.width - w - size * 0.4, x - w / 2))
  const top = Math.max(size * 0.4, Math.min(v.height - h - size * 0.4, y - h))
  c.fillStyle = bg
  c.beginPath()
  c.roundRect(left, top, w, h, size * 0.22)
  c.fill()
  c.fillStyle = fg
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillText(text, left + w / 2, top + h * 0.53)
}

/** Dark or light, whichever reads better on a colour. */
export function readable(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
  return 0.299 * r + 0.587 * g + 0.114 * b > 140 ? '#141412' : '#ffffff'
}

/** The part that stands up off the ground: beams of light and labels. */
export function drawTop(c: Ctx, { item, age }: Shown, v: View): void {
  const s = surface(item, v)
  if (!s) return
  const colour = ink(item, v.look)
  const grown = ease(age / GROW)
  c.save()
  if (item.kind === 'spot') {
    for (const f of follows(item, v)) {
      const edge = projectPath(s.m, circle(f.at, 1.35 * s.round, s.squash), true)
      if (edge.length < 8) continue
      const xs = edge.map((p) => p[0])
      const [x0, x1] = [Math.min(...xs), Math.max(...xs)]
      const left = edge[xs.indexOf(x0)]!
      const right = edge[xs.indexOf(x1)]!
      const mid = (x0 + x1) / 2
      const y = Math.max(left[1], right[1])
      const g = c.createLinearGradient(0, 0, 0, y)
      g.addColorStop(0, 'rgba(255,255,255,.05)')
      g.addColorStop(1, 'rgba(255,255,255,.34)')
      c.globalAlpha = f.strength * grown
      c.fillStyle = g
      c.beginPath()
      c.moveTo(mid - (x1 - x0) * 0.22, 0)
      c.lineTo(mid + (x1 - x0) * 0.22, 0)
      c.lineTo(right[0], right[1])
      // Round the near side of the ring, so the beam meets the grass there.
      const low = edge.filter((p) => p[1] >= Math.min(left[1], right[1])).sort((a, b) => b[0] - a[0])
      for (const p of low) c.lineTo(p[0], p[1])
      c.lineTo(left[0], left[1])
      c.closePath()
      c.fill()
    }
  }
  if (item.kind === 'distance') {
    const [a, b] = item.points as [Pt, Pt]
    const q = project(s.m, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])
    if (q[2] > 0) {
      c.globalAlpha = grown
      label(c, `${dist(a, b).toFixed(1)} m`, q[0] / q[2], q[1] / q[2] - v.width * 0.008, v, '#141412', '#ffffff')
    }
  }
  if (item.kind === 'circle') {
    const [a, b] = item.points as [Pt, Pt]
    const q = project(s.m, a)
    if (q[2] > 0 && dist(a, b) > 0.05) {
      c.globalAlpha = grown
      label(c, `${(2 * dist(a, b)).toFixed(1)} m across`, q[0] / q[2], q[1] / q[2] + v.width * 0.013, v, '#141412', '#ffffff')
    }
  }
  if (item.kind === 'text' && item.text) {
    const f = follows(item, v)[0]
    const q = project(s.m, f?.at ?? item.points[0]!)
    if (q[2] > 0) {
      c.globalAlpha = grown * (f?.strength ?? 1)
      const lift = f ? (f.height ?? tallAt(item, v, f.at)) * v.width * 1.12 : 0
      label(c, item.text, q[0] / q[2], q[1] / q[2] - lift, v, colour, readable(colour))
    }
  }
  c.restore()
}

/** Roughly how tall a player looks at a place on the pitch, in picture widths. */
export function tallAt(item: Pick<Item, 'space'>, v: Pick<View, 'camera'>, at: Pt): number {
  if (item.space === 'picture' || !v.camera) return 0.045
  return Math.min(0.4, 1.75 * scaleAt(v.camera, inv(v.camera), at) * 0.93)
}

/** Rough shapes around everyone in the picture. Inside them, anything that isn't grass goes in front of drawings. */
export function drawPeople(c: Ctx, people: readonly { at: Pt; height: number; width: number }[], camera: Mat3 | null, k: number): void {
  c.fillStyle = '#fff'
  if (!camera) return
  for (const p of people) {
    const [x, y] = apply(camera, p.at)
    const [w, h] = [Math.max(p.width * 1.35, p.height * 0.55) * k, p.height * k]
    c.beginPath()
    c.roundRect(x * k - w / 2, y * k - h * 1.04, w, h * 1.13, w * 0.25)
    c.fill()
  }
}
