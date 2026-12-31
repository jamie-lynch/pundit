import { describe, expect, it } from 'vitest'
import { apply, homography, inv, mul, projectPath, type Mat3, type Pt } from './geometry.ts'
import { sportList } from './sports.ts'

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
    for (const { points } of sport.markings(sport.size))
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
