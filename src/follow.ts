/** Where the pitch and the players are on a given frame. */
import type { Mat3, Pt } from './pitch/geometry.ts'
import { dist } from './pitch/geometry.ts'
import type { Clip, Follow, PersonAt, Tracking } from './model.ts'

/** The pitch's place in the picture, or null if this frame hasn't been lined up or tracked. */
export function cameraAt(clip: Pick<Clip, 'tracking' | 'lineups'>, frame: number): Mat3 | null {
  const lined = clip.lineups.find((l) => l.frame === frame)
  const { tracking: t } = clip
  return t?.camera[frame - t.from]?.h ?? lined?.h ?? null
}

export function peopleAt(tracking: Tracking | null, frame: number): (PersonAt & { path: number })[] {
  return tracking?.paths.flatMap((p) => {
    const q = p.points[frame - p.start]
    return q ? [{ ...q, path: p.id }] : []
  }) ?? []
}

/** How long a drawing stays after its player is lost, before it goes. */
const LINGER = 10

export interface Found {
  at: Pt
  height: number | null
  /** 1 when the player is there, falling to 0 just after they are lost. */
  strength: number
}

export function whereIs(follow: Follow, tracking: Tracking | null, frame: number): Found {
  const anchors = [...follow.anchors].sort((a, b) => a.frame - b.frame)
  const anchor = anchors.findLast((a) => a.frame <= frame) ?? anchors[0]!
  const path = anchor.path === null ? undefined : tracking?.paths.find((p) => p.id === anchor.path)
  if (!path) return { at: anchor.at, height: null, strength: 1 }
  const i = frame - path.start
  const q = path.points[Math.max(0, Math.min(path.points.length - 1, i))]!
  const gone = i < 0 ? -i : Math.max(0, i - path.points.length + 1)
  return { at: q.at, height: q.height, strength: Math.max(0, 1 - gone / LINGER) }
}

/** The path someone has taken over the last few seconds, oldest first. Nothing if nobody is being followed there. */
export function trailOf(follow: Follow, tracking: Tracking | null, frame: number, back: number): Pt[] {
  const out: { at: Pt; frame: number }[] = []
  for (let f = frame; f >= frame - back; f--) {
    const anchor = [...follow.anchors].sort((a, b) => a.frame - b.frame).findLast((a) => a.frame <= f) ?? follow.anchors[0]
    const here = anchor && tracking?.paths.find((p) => p.id === anchor.path)
    const q = here?.points[f - here.start]
    if (!q) continue
    const last = out.at(-1)
    // Nobody can run that far between two looks, so it was someone else before then.
    if (last && dist(last.at, q.at) > 1 + 0.4 * (last.frame - f)) break
    out.push({ at: q.at, frame: f })
  }
  return out.reverse().map((p) => p.at)
}

/** How many metres further away a hidden player counts as. */
const HIDDEN = 0.6

/** Says who a drawing follows from this frame on: the nearest player, or the spot itself if nobody is near. */
export function anchorAt(people: readonly { at: Pt; path: number | null; seen?: boolean }[], frame: number, at: Pt, within = 2.5): Follow['anchors'][number] {
  let best = within
  let who: { at: Pt; path: number | null } | null = null
  for (const p of people) {
    // Someone hidden may only be a guess, so prefer anyone in plain sight.
    const d = dist(p.at, at) + (p.seen === false ? HIDDEN : 0)
    if (d < best) {
      best = d
      who = p
    }
  }
  return { frame, path: who?.path ?? null, at: who?.at ?? at }
}

export function correct(follow: Follow, anchor: Follow['anchors'][number]): Follow {
  return { anchors: [...follow.anchors.filter((a) => a.frame < anchor.frame), anchor] }
}
