import { describe, expect, it } from 'vitest'
import { apply, dist, homography, oddOneOut, inv, mul, projectPath, type Mat3, type Pt } from './geometry.ts'
import { random } from '../track/motion.ts'
import { levelView, lineUp, type Level } from './level.ts'
import { inWords, nameFrom, sportList, sports, viewOf } from './sports.ts'

const camera: Mat3 = [12, 3, 100, 1, -4, 500, 0.001, 0.01, 1]

describe('homography', () => {
  const pts: Pt[] = [
    [0, 0],
    [105, 0],
    [105, 68],
    [0, 68],
    [50, 30],
  ]
  it('recovers a known camera', () => {
    const h = homography(pts, pts.map((p) => apply(camera, p)))!
    for (const p of [[20, 20], [80, 55]] as Pt[]) {
      const [a, b] = [apply(h, p), apply(camera, p)]
      expect(a[0]).toBeCloseTo(b[0], 6)
      expect(a[1]).toBeCloseTo(b[1], 6)
    }
  })
  it('refuses points in a line', () => {
    const line: Pt[] = [[0, 0], [1, 1], [2, 2], [3, 3]]
    expect(homography(line, line)).toBeNull()
  })
  it('inverts', () => {
    const i = mul(camera, inv(camera))
    expect(i[0]).toBeCloseTo(1)
    expect(i[1]).toBeCloseTo(0)
  })
})

it('cuts a line off where it passes behind the camera', () => {
  const behind: Mat3 = [1, 0, 0, 0, 1, 0, 1, 0, 0]
  const path = projectPath(behind, [[-1, 1], [1, 1]], false)
  expect(path).toHaveLength(2)
  expect(path.flat().every(Number.isFinite)).toBe(true)
})

describe.each(sportList)('$name', (sport) => {
  const { length, width } = sport.size
  it('has the same markings at both ends', () => {
    const all = sport.markings(sport.size).flatMap((m) => m.points)
    for (const [x, y] of all) expect(all.some((q) => Math.hypot(q[0] - (length - x), q[1] - y) < 1e-6)).toBe(true)
  })
  it('stays inside the pitch', () => {
    for (const { points } of sport.markings(sport.size).filter((m) => !m.unpainted))
      for (const [x, y] of points) {
        expect(x).toBeGreaterThanOrEqual(-sport.inGoal - 1e-9)
        expect(x).toBeLessThanOrEqual(length + sport.inGoal + 1e-9)
        expect(y).toBeGreaterThanOrEqual(-1e-9)
        expect(y).toBeLessThanOrEqual(width + 1e-9)
      }
  })
  it('names every landmark once', () => {
    const marks = sport.landmarks(sport.size)
    expect(new Set(marks.map((m) => m.id)).size).toBe(marks.length)
    expect(new Set(marks.map((m) => m.name)).size).toBe(marks.length)
  })
})

describe('oddOneOut', () => {
  const pitch: Pt[] = [[0, 0], [100, 0], [100, 60], [0, 60], [50, 30], [84, 14]]
  const h = homography([[0, 0], [100, 0], [100, 60], [0, 60]], [[0.1, 0.5], [0.9, 0.45], [0.7, 0.1], [0.2, 0.12]])!
  const seen = pitch.map((p) => apply(h, p))
  it('names the one misplaced point', () => {
    for (let i = 0; i < pitch.length; i++) expect(oddOneOut(pitch, seen.map((p, k) => (k === i ? [p[0] + 0.1, p[1]] : p)), 0.012)).toBe(i)
  })
  it('says nothing when small slips are all there is, or there are too few points to tell', () => {
    expect(oddOneOut(pitch, seen.map((p, i) => [p[0] + (i % 2 ? 0.002 : -0.002), p[1]]), 0.012)).toBeNull()
    expect(oddOneOut(pitch.slice(0, 5), seen.slice(0, 5).map((p, i) => (i ? p : [0.5, 0.3])), 0.012)).toBeNull()
  })
})

it('draws the FIBA three-point line where it should be', () => {
  const { markings, size } = sports.basketball
  const points = markings(size).flatMap((m) => m.points)
  const has = (x: number, y: number) => points.some((p) => Math.hypot(p[0] - x, p[1] - y) < 0.005)
  // 6.75 m from the middle of the ring, and straight for the last 2.99 m.
  expect(has(1.575 + 6.75, 7.5)).toBe(true)
  expect(has(2.99, 0.9)).toBe(true)
  expect(has(28 - 2.99, 14.1)).toBe(true)
})

it('draws the creases where the Laws put them', () => {
  const { markings, size } = sports.cricket
  const points = markings(size).flatMap((m) => m.points)
  const has = (x: number, y: number) => points.some((p) => Math.hypot(p[0] - x, p[1] - y) < 0.005)
  // The bowling crease is 2.64 m long. The popping crease is 1.22 m in front of it, and the return creases go 2.44 m back from that.
  expect(has(0, 1.525 - 1.32)).toBe(true)
  expect(has(1.22, 0)).toBe(true)
  expect(has(-1.22, 1.525 + 1.32)).toBe(true)
  expect(has(20.12 - 1.22, 3.05)).toBe(true)
})

describe('a dressage arena', () => {
  const at = (length: number, id: string) => sports.dressage.landmarks({ length, width: 20 }).find((l) => l.id === id)?.at
  it('puts the letters where they belong, in both sizes', () => {
    expect(at(60, 'K')).toEqual([6, 20])
    expect(at(60, 'B')).toEqual([30, 0])
    expect(at(60, 'S')).toEqual([42, 20])
    expect(at(40, 'E')).toEqual([20, 20])
    expect(at(40, 'M')).toEqual([34, 0])
    expect(at(40, 'S')).toBeUndefined()
  })
  it('knows which of its four sides it is being looked at from', () => {
    const { size } = sports.dressage
    // Near left, near right, far right, far left in the picture.
    const seen: Pt[] = [[0.1, 0.5], [0.9, 0.5], [0.7, 0.1], [0.3, 0.1]]
    const from = (corners: Pt[], sport = sports.dressage) => viewOf(homography(corners, seen)!, size, sport)
    const [AF, AK, CH, CM]: Pt[] = [[0, 0], [0, 20], [60, 20], [60, 0]]
    expect(from([AF!, CM!, CH!, AK!])).toBe('side')
    expect(from([CH!, AK!, AF!, CM!])).toBe('farSide')
    expect(from([AK!, AF!, CM!, CH!])).toBe('end')
    expect(from([CM!, CH!, AK!, AF!])).toBe('farEnd')
    // Both sides of a football pitch look the same, so it doesn't ask.
    expect(from([CH!, AK!, AF!, CM!], sports.football)).toBe('side')
  })
  it('calls them horses', () => {
    expect(inWords('Tap a player. Players follow players.', 'dressage')).toBe('Tap a horse. Horses follow horses.')
    expect(inWords('Tap a player.', 'cricket')).toBe('Tap a player.')
  })
})

describe('lining up as a level camera', () => {
  const camera: Level = [0.03, 0.2, 0, -70, 2, Math.log(16), Math.log(960 * 4.5)]
  const real = levelView(camera, 960, 540)
  const spots = sports.cricket.landmarks(sports.cricket.size).map((l) => l.at)
  const places = spots.map((p) => apply(real, p))
  const field: Pt[] = [[-5, 14], [9, 20], [30, 5], [60, -10], [10, -18]]
  const off = (h: Mat3) => Math.max(...field.map((p) => dist(apply(h, p), apply(real, p))))
  it('finds the camera exactly from exact points', () => {
    expect(off(lineUp(sports.cricket, spots, places, 960, 540)!)).toBeLessThan(0.01)
    // The same in picture widths, which the app uses.
    const h = lineUp(sports.cricket, spots, places.map((p) => [p[0] / 960, p[1] / 960]), 1, 540 / 960)!
    expect(off([...h.slice(0, 6).map((v) => v * 960), ...h.slice(6)])).toBeLessThan(0.01)
  })
  it('stays closer than a free fit when the points are a little out', () => {
    const rnd = random(3)
    let [level, free] = [0, 0]
    for (let i = 0; i < 40; i++) {
      const shaky = places.map((p): Pt => [p[0] + (rnd() - 0.5) * 4, p[1] + (rnd() - 0.5) * 4])
      level += off(lineUp(sports.cricket, spots, shaky, 960, 540)!)
      free += off(homography(spots, shaky)!)
    }
    expect(level).toBeLessThan(free * 0.8)
  })
  it('gives nothing when the points can’t settle it', () => {
    expect(lineUp(sports.cricket, [[0, 0], [1, 0], [2, 0], [3, 0]], [[0, 0], [1, 0], [2, 0], [3, 0]], 960, 540)).toBeNull()
  })
})

describe('looking along the pitch', () => {
  it('names places as they look from behind the end', () => {
    expect(nameFrom('Left baseline, far singles sideline', 'end')).toBe('Near baseline, left singles sideline')
    expect(nameFrom('Right 22, near touchline', 'end')).toBe('Far 22, right touchline')
    expect(nameFrom('Right 22, near touchline', 'side')).toBe('Right 22, near touchline')
  })
  it('tells which way a court is being looked at', () => {
    const { size } = sports.tennis
    const corners: Pt[] = [[0, 0], [size.length, 0], [size.length, size.width], [0, size.width]]
    // From behind, x = 0 is at the bottom and y = 0 is on the right.
    expect(viewOf(homography(corners, [[0.85, 0.5], [0.68, 0.1], [0.32, 0.1], [0.15, 0.5]])!, size, sports.tennis)).toBe('end')
    expect(viewOf(homography(corners, [[0.1, 0.5], [0.9, 0.45], [0.7, 0.1], [0.2, 0.12]])!, size, sports.tennis)).toBe('side')
  })
})
