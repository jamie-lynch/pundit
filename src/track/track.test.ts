import { describe, expect, it } from 'vitest'
import { apply, dist, homography, mul, project, type Mat3, type Pt } from '../pitch/geometry.ts'
import { sports } from '../pitch/sports.ts'
import { followCamera } from './camera.ts'
import { fromPicture, toPicture } from './clip.ts'
import { pyramid, toGrey, type Rgba } from './image.ts'
import { ridges, samplePoints, snap } from './lines.ts'
import { assign, linkPlayers } from './link.ts'
import { strongest } from './model.ts'
import { Motion, random } from './motion.ts'
import { findPlayers, findTurf, groundOf, inPlay, unlike } from './players.ts'

const W = 480
const H = 270
const sport = sports.football
const markings = sport.markings(sport.size)
const ground = groundOf(sport, sport.size)
/** Looks at the right-hand penalty area from behind the near touchline. */
const view = homography(
  [[70, 5], [105, 5], [105, 60], [70, 60]],
  [[-60, 262], [520, 200], [330, 40], [60, 60]],
)!
const pan = (dx: number): Mat3 => mul([1, 0, dx, 0, 1, 0, 0, 0, 1], view)

/** A plain picture of the pitch, with speckled ground so there is something to follow. */
function paint(h: Mat3, people: { at: Pt; shirt: [number, number, number] }[] = []): Rgba {
  const data = new Uint8Array(W * H * 4)
  const set = (x: number, y: number, c: readonly number[]) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return
    data.set([c[0]!, c[1]!, c[2]!, 255], (Math.floor(y) * W + Math.floor(x)) * 4)
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) set(x, y, [50, 120, 45])
  const rnd = random(3)
  for (let i = 0; i < 900; i++) {
    const p = project(h, [40 + rnd() * 90, -5 + rnd() * 90])
    const v = 20 + rnd() * 70
    if (p[2] > 0) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) set(p[0] / p[2] + j, p[1] / p[2] + k, [v * 0.42, v * 1.3, v * 0.38])
  }
  for (const { p } of samplePoints(markings, 0.05)) {
    const q = project(h, p)
    if (q[2] > 0) for (const [j, k] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) set(q[0] / q[2] + j, q[1] / q[2] + k, [240, 240, 240])
  }
  for (const { at, shirt } of people) {
    const [x, y] = apply(h, at)
    for (let j = -20; j <= 0; j++) for (let i = -3; i <= 3; i++) set(x + i, y + j, j > -9 ? [250, 250, 250] : shirt)
  }
  return { width: W, height: H, data }
}
const worst = (a: Mat3, b: Mat3) => Math.max(...([[92, 14], [92, 50], [100, 30], [80, 40]] as Pt[]).map((p) => dist(apply(a, p), apply(b, p))))

it('works out how far the camera panned', () => {
  const [a, b] = [pyramid(toGrey(paint(pan(0)))), pyramid(toGrey(paint(pan(-6))))]
  const m = new Motion()
  expect(m.next(a, null)).toBeNull()
  const move = m.next(b, a)!
  expect(dist(apply(move, [240, 135]), [234, 135])).toBeLessThan(0.7)
})

it('notices when the shot changes', () => {
  const noise = (seed: number): Rgba => {
    const rnd = random(seed)
    return { width: W, height: H, data: Uint8Array.from({ length: W * H * 4 }, () => rnd() * 255) }
  }
  const m = new Motion()
  const a = pyramid(toGrey(noise(1)))
  m.next(a, null)
  expect(m.next(pyramid(toGrey(noise(2))), a)).toBeNull()
})

it('pulls a rough line-up onto the painted lines', () => {
  const lines = ridges(toGrey(paint(view)))
  const rough = mul([1.004, 0.003, 2.5, -0.002, 1.003, -2, 0, 0, 1], view)
  expect(worst(rough, view)).toBeGreaterThan(2)
  const s = snap(rough, lines, markings, { reach: 8, steps: 10, hold: 0.02 })
  expect(worst(s.h, view)).toBeLessThan(1)
  expect(s.fit).toBeGreaterThan(0.9)
})

it('follows the camera both ways from the frame that was lined up', () => {
  const views = [0, -4, -8, -12, -16].map(pan)
  const m = new Motion()
  let last = null
  const moves = []
  const lines = []
  for (const v of views) {
    const p = pyramid(toGrey(paint(v)))
    moves.push(m.next(p, last))
    lines.push(ridges(p[0]!))
    last = p
  }
  const camera = followCamera(moves, lines, new Map([[2, views[2]!]]), markings)
  views.forEach((v, f) => expect(worst(camera[f]!.h, v)).toBeLessThan(1.2))
  moves[1] = null
  expect(followCamera(moves, lines, new Map([[2, views[2]!]]), markings)[0]).toBeNull()
})

it('finds players by colour, standing on lines or not', () => {
  const people = [
    { at: [92, 14] as Pt, shirt: [200, 30, 40] as [number, number, number] },
    { at: [88.5, 30] as Pt, shirt: [30, 40, 160] as [number, number, number] },
  ]
  const image = paint(view, people)
  const found = findPlayers(image, view, ground, findTurf(image, view, ground))
  for (const p of people) expect(found.some((f) => dist(f.foot, apply(view, p.at)) < 4)).toBe(true)
  expect(found.length).toBeLessThanOrEqual(3)
})

describe('joining players into paths', () => {
  const player = (at: Pt, colour: [number, number, number]) => ({ foot: at, height: 40, width: 16, colour, score: 1 })
  const id: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1]
  const run = Array.from({ length: 40 }, (_, f) => [
    ...(f > 14 && f < 20 ? [] : [player([10 + f * 0.2, 20], [200, 20, 20])]),
    player([18 - f * 0.2, 20.4], [20, 20, 200]),
  ])
  it('keeps two players apart when they cross and one is hidden', () => {
    const paths = linkPlayers(run, run.map(() => id), 25)
    expect(paths).toHaveLength(2)
    const red = paths.find((p) => p.colour[0] > 100)!
    expect(red.points).toHaveLength(40)
    expect(red.points[39]!.at[0]).toBeCloseTo(17.8, 0)
    expect(red.points[17]!.seen).toBe(false)
  })
  it('gives a position for every frame when only every third was looked at', () => {
    const paths = linkPlayers(run.map((p, f) => (f % 3 ? [] : p)), run.map(() => id), 25, 3)
    expect(paths).toHaveLength(2)
    for (const p of paths) expect(p.start + p.points.length).toBe(40)
  })
  it('pairs things up at the lowest total cost', () => {
    expect(assign([[1, 2], [1, 9]], 10)).toEqual([1, 0])
    expect(assign([[50, 50]], 10)).toEqual([-1])
  })
})

it('keeps one box per person', () => {
  const box = (x0: number, score: number, x1 = x0 + 10) => ({ x0, y0: 0, x1, y1: 20, score })
  expect(strongest([box(0, 0.5), box(1, 0.9), box(30, 0.4)]).map((b) => b.score)).toEqual([0.9, 0.4])
})

it('converts between picture widths and pixels without a shift', () => {
  const back = fromPicture(toPicture(view, 960), 960)
  expect(worst(back, view)).toBeLessThan(1e-6)
})

it('counts a tennis player behind the baseline as playing, but not a footballer behind the goal', () => {
  const court = groundOf(sports.tennis, sports.tennis.size)
  expect(inPlay([-4, 5], court)).toBe(true)
  expect(inPlay([-4, 30], ground)).toBe(false)
})

describe('telling people from the floor by colour', () => {
  const skins = { light: [205, 155, 130], dark: [110, 72, 55] }
  const floors = { grass: [80, 130, 60], wood: [205, 165, 115], clay: [190, 105, 65], 'hard court': [60, 100, 160] }
  const share = ([r, g, b]: readonly number[]) => [r! / (r! + g! + b! + 1), g! / (r! + g! + b! + 1)] as const
  it.each(Object.entries(floors))('%s', (_, floor) => {
    // The same floor in light and shade, with a little noise in the colour.
    const rnd = random(4)
    const data = new Uint8Array(100 * 100 * 4)
    for (let i = 0; i < 10000; i++) data.set([...floor.map((v) => v * (i % 7 ? 1 : 0.6) + (rnd() - 0.5) * 8), 255], i * 4)
    const turf = findTurf({ width: 100, height: 100, data }, null, null)
    for (const skin of Object.values(skins)) expect(unlike(turf, ...share(skin))).toBeGreaterThan(1)
    expect(unlike(turf, ...share(floor))).toBeLessThan(0.7)
    expect(unlike(turf, ...share(floor.map((v) => v * 0.5)))).toBeLessThan(0.7)
  })
})
