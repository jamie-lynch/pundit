/** Joins the players found in each frame into one path per player. */
import { apply, dist, inv, type Mat3, type Pt } from '../pitch/geometry.ts'
import type { Player } from './players.ts'

export interface TrackPoint {
  /** Metres on the pitch. */
  at: Pt
  /** Height in the picture, in pixels. */
  height: number
  width: number
  /** False where the player was hidden and the position is worked out from either side. */
  seen: boolean
}
export interface Track {
  id: number
  start: number
  points: TrackPoint[]
  colour: readonly [number, number, number]
}

/** Pairs rows with columns at the lowest total cost. Returns the column for each row, or -1. */
export function assign(cost: readonly (readonly number[])[], limit: number): number[] {
  const n = cost.length
  const m = cost[0]?.length ?? 0
  const N = Math.max(n, m)
  if (!n || !m) return new Array(n).fill(-1)
  const c = (i: number, j: number) => (i < n && j < m ? Math.min(cost[i]![j]!, limit) : limit)
  const u = new Array<number>(N + 1).fill(0)
  const v = new Array<number>(N + 1).fill(0)
  const p = new Array<number>(N + 1).fill(0)
  const way = new Array<number>(N + 1).fill(0)
  for (let i = 1; i <= N; i++) {
    p[0] = i
    let j0 = 0
    const min = new Array<number>(N + 1).fill(Infinity)
    const used = new Array<boolean>(N + 1).fill(false)
    do {
      used[j0] = true
      const i0 = p[j0]!
      let delta = Infinity
      let j1 = 0
      for (let j = 1; j <= N; j++) {
        if (used[j]) continue
        const cur = c(i0 - 1, j - 1) - u[i0]! - v[j]!
        if (cur < min[j]!) {
          min[j] = cur
          way[j] = j0
        }
        if (min[j]! < delta) {
          delta = min[j]!
          j1 = j
        }
      }
      for (let j = 0; j <= N; j++) {
        if (used[j]) {
          u[p[j]!]! += delta
          v[j]! -= delta
        } else min[j]! -= delta
      }
      j0 = j1
    } while (p[j0] !== 0)
    do {
      const j1 = way[j0]!
      p[j0] = p[j1]!
      j0 = j1
    } while (j0)
  }
  const out = new Array<number>(n).fill(-1)
  for (let j = 1; j <= m; j++) {
    const i = p[j]! - 1
    if (i >= 0 && i < n && cost[i]![j - 1]! < limit) out[i] = j - 1
  }
  return out
}

interface Live {
  start: number
  at: Pt
  v: Pt
  missed: number
  hits: number
  height: number
  width: number
  colour: [number, number, number]
  points: TrackPoint[]
}

const colourGap = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!) / 90

/** `every` says how often players were looked for: 3 means frames 0, 3, 6 and so on. */
export function linkPlayers(all: readonly (readonly Player[])[], allCameras: readonly (Mat3 | null)[], allFps: number, every = 1): Track[] {
  const frames = all.filter((_, f) => f % every === 0)
  const cameras = allCameras.filter((_, f) => f % every === 0)
  const fps = allFps / every
  const done: Live[] = []
  let live: Live[] = []
  const patience = Math.round(fps * 1.2)
  frames.forEach((players, f) => {
    const cam = cameras[f]
    if (!cam) {
      done.push(...live)
      live = []
      return
    }
    const back = inv(cam)
    const spots = players.map((p) => apply(back, p.foot))
    for (const t of live) t.at = [t.at[0] + t.v[0], t.at[1] + t.v[1]]
    // The further away, the less sure we are about distance from the camera, so allow more in that direction.
    const cost = live.map((t) => {
      const slack = 1 + Math.min(1.6, (t.missed * 3) / fps) + (t.hits < 3 ? 0.4 : 0)
      return players.map((p, i) => {
        const [dx, dy] = [spots[i]![0] - t.at[0], (spots[i]![1] - t.at[1]) * 0.6]
        return Math.hypot(dx, dy) / slack + colourGap(p.colour, t.colour)
      })
    })
    const pick = assign(cost, 2.4)
    const taken = new Set(pick)
    live.forEach((t, i) => {
      const p = players[pick[i]!]
      if (p) {
        const z = spots[pick[i]!]!
        const k = t.hits < 4 ? 0.75 : Math.min(0.8, 0.4 + 0.1 * every)
        const g = t.hits < 4 ? 0.5 : Math.min(0.5, 0.08 + 0.08 * every)
        const [ex, ey] = [z[0] - t.at[0], z[1] - t.at[1]]
        t.at = [t.at[0] + ex * k, t.at[1] + ey * k]
        t.v = [t.v[0] + ex * g, t.v[1] + ey * g]
        for (let c = 0; c < 3; c++) t.colour[c]! += (p.colour[c]! - t.colour[c]!) * 0.06
        t.height = p.height
        t.width = p.width
        t.missed = 0
        t.hits++
        t.points.push({ at: z, height: p.height, width: p.width, seen: true })
      } else {
        t.missed++
        t.v = [t.v[0] * 0.95 ** every, t.v[1] * 0.95 ** every]
        t.points.push({ at: t.at, height: t.height, width: t.width, seen: false })
      }
    })
    players.forEach((p, i) => {
      if (taken.has(i)) return
      live.push({
        start: f, at: spots[i]!, v: [0, 0], missed: 0, hits: 1, height: p.height, width: p.width,
        colour: [...p.colour] as [number, number, number],
        points: [{ at: spots[i]!, height: p.height, width: p.width, seen: true }],
      })
    })
    live = live.filter((t) => {
      if (t.missed <= patience) return true
      done.push(t)
      return false
    })
  })
  done.push(...live)

  const cut = done
    .map((t) => ({ ...t, points: t.points.slice(0, t.points.findLastIndex((p) => p.seen) + 1) }))
    .filter((t) => t.hits >= Math.max(3, fps * 0.3))
    .sort((a, b) => a.start - b.start)
  return withoutDoubles(join(cut, fps)).map((t, id) => ({ id, start: t.start * every, points: smooth(spread(t.points, every, all.length - t.start * every)), colour: t.colour.map(Math.round) as [number, number, number] }))
}

/** Joins a path that stops to one that starts soon after, where the first was heading, in the same shirt. */
function join(tracks: Live[], fps: number): Live[] {
  const speed = (pts: TrackPoint[], end: boolean): Pt => {
    const s = end ? pts.slice(-8) : pts.slice(0, 8)
    const n = Math.max(1, s.length - 1)
    return [(s.at(-1)!.at[0] - s[0]!.at[0]) / n, (s.at(-1)!.at[1] - s[0]!.at[1]) / n]
  }
  for (;;) {
    let best = 2.6
    let pair: [Live, Live, number] | null = null
    for (const a of tracks)
      for (const b of tracks) {
        const gap = b.start - (a.start + a.points.length - 1)
        if (a === b || gap < 1 || gap > fps * 2) continue
        const [p, q] = [a.points.at(-1)!.at, b.points[0]!.at]
        const [v, u] = [speed(a.points, true), speed(b.points, false)]
        const meet = dist([p[0] + (v[0] * gap) / 2, p[1] + (v[1] * gap) / 2], [q[0] - (u[0] * gap) / 2, q[1] - (u[1] * gap) / 2])
        const cost = meet / (1 + gap / fps) + colourGap(a.colour, b.colour) * 1.5
        if (cost < best) {
          best = cost
          pair = [a, b, gap]
        }
      }
    if (!pair) return tracks
    const [a, b, gap] = pair
    const [p, q] = [a.points.at(-1)!, b.points[0]!]
    for (let k = 1; k < gap; k++) {
      const u = k / gap
      a.points.push({ at: [p.at[0] + (q.at[0] - p.at[0]) * u, p.at[1] + (q.at[1] - p.at[1]) * u], height: p.height, width: p.width, seen: false })
    }
    a.points.push(...b.points)
    a.hits += b.hits
    tracks = tracks.filter((t) => t !== b)
  }
}

/** Drops a path that mostly runs along beside a longer one: two boxes round one player. */
function withoutDoubles(tracks: Live[]): Live[] {
  const long = [...tracks].sort((a, b) => b.hits - a.hits)
  return long
    .filter((t, i) => {
      if (t.points.length < 4) return false
      return !long.slice(0, i).some((o) => {
        let close = 0
        t.points.forEach((p, k) => {
          const q = o.points[t.start + k - o.start]
          if (q && dist(p.at, q.at) < 0.7) close++
        })
        return close / t.points.length > 0.6
      })
    })
    .sort((a, b) => a.start - b.start)
}

/** Fills in the frames where nobody looked. */
function spread(points: readonly TrackPoint[], every: number, room: number): TrackPoint[] {
  if (every === 1) return [...points]
  const out = points.flatMap((p, i) => {
    const q = points[i + 1]
    return q
      ? Array.from({ length: every }, (_, k) => ({ ...p, at: [p.at[0] + ((q.at[0] - p.at[0]) * k) / every, p.at[1] + ((q.at[1] - p.at[1]) * k) / every] as Pt, seen: p.seen && q.seen }))
      : [p]
  })
  // Nobody looked at the last frame or two of the clip, so hold still for them.
  while (out.length < room && room - out.length < every) out.push({ ...out.at(-1)! })
  return out
}

/** Fills hidden stretches in a straight line, then takes the jitter out. */
function smooth(points: readonly TrackPoint[]): TrackPoint[] {
  const pts = points.map((p) => ({ ...p }))
  for (let i = 0; i < pts.length; i++) {
    if (pts[i]!.seen) continue
    const from = i - 1
    let to = i
    while (to < pts.length && !pts[to]!.seen) to++
    if (from < 0 || to >= pts.length) break
    const [a, b] = [pts[from]!.at, pts[to]!.at]
    for (; i < to; i++) {
      const u = (i - from) / (to - from)
      pts[i]!.at = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]
    }
  }
  const R = 5
  return pts.map((p, i) => {
    let [x, y, h, w, n] = [0, 0, 0, 0, 0]
    // Keep the window the same on both sides, so the ends don't lag.
    const r = Math.min(R, i, pts.length - 1 - i)
    for (let k = -r; k <= r; k++) {
      const q = pts[i + k]!
      const g = Math.exp(-((k / 2.6) ** 2))
      x += q.at[0] * g
      y += q.at[1] * g
      h += q.height * g
      w += q.width * g
      n += g
    }
    return { at: [x / n, y / n], height: h / n, width: w / n, seen: p.seen }
  })
}
