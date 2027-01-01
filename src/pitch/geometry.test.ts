import { describe, expect, it } from 'vitest'
import { apply, homography, oddOneOut, inv, mul, projectPath, type Mat3, type Pt } from './geometry.ts'
import { nameFrom, sportList, sports, viewOf } from './sports.ts'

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
    expect(viewOf(homography(corners, [[0.85, 0.5], [0.68, 0.1], [0.32, 0.1], [0.15, 0.5]])!, size)).toBe('end')
    expect(viewOf(homography(corners, [[0.1, 0.5], [0.9, 0.45], [0.7, 0.1], [0.2, 0.12]])!, size)).toBe('side')
  })
})
