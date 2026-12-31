/** The finished clip: the video from the first frame to the last, stopping at each freeze. Times are in seconds. */
import { newId, type Clip, type Item } from './model.ts'

type Timing = Pick<Clip, 'fps' | 'first' | 'last' | 'freezes'>

const inOrder = ({ freezes, first, last }: Timing) => freezes.filter((f) => f.frame >= first && f.frame <= last).sort((a, b) => a.frame - b.frame)

export function lengthOf(clip: Timing): number {
  return (clip.last - clip.first + 1) / clip.fps + inOrder(clip).reduce((s, f) => s + f.seconds, 0)
}

/** When the finished clip gets to a frame. If it freezes there, this is when the freeze begins. */
export function timeOf(clip: Timing, frame: number): number {
  const held = inOrder(clip).reduce((s, f) => (f.frame < frame ? s + f.seconds : s), 0)
  return (frame - clip.first) / clip.fps + held
}

/** Which frame shows at a time, and the freeze it belongs to if it is being held. */
export function frameAt(clip: Timing, time: number): { frame: number; freeze: string | null } {
  let left = Math.max(0, time)
  let from = clip.first
  // Times are sums of fractions, so allow for rounding at the edges.
  const tiny = 1e-6
  for (const f of inOrder(clip)) {
    const run = (f.frame - from) / clip.fps
    if (left < run - tiny) break
    left -= run
    from = f.frame
    if (left < f.seconds - tiny) return { frame: f.frame, freeze: f.id }
    left -= f.seconds
  }
  return { frame: Math.min(clip.last, from + Math.floor(left * clip.fps + tiny * clip.fps)), freeze: null }
}

/** Moves drawings that come after a point in time along with the video. */
function shift(items: readonly Item[], after: number, by: number): Item[] {
  const move = (t: number) => (t > after + 1e-6 ? Math.max(after, t + by) : t)
  return items.map((i) => ({ ...i, start: move(i.start), end: i.end === null ? null : move(i.end) }))
}

/** Sets how long the clip stops on a frame. 0 takes the freeze away. */
export function setFreeze(clip: Clip, frame: number, seconds: number): Clip {
  const old = clip.freezes.find((f) => f.frame === frame)
  const was = old?.seconds ?? 0
  const begins = timeOf(clip, frame)
  const others = clip.freezes.filter((f) => f.frame !== frame)
  const freezes = seconds > 0 ? [...others, { id: old?.id ?? newId(), frame, seconds }] : others
  // Drawings made during the freeze keep their place in it. Later ones stay with their part of the video.
  const items = clip.items.map((i) => {
    const later = (t: number) => (t >= begins + was - 1e-6 && t > begins + 1e-6 ? t + seconds - was : Math.min(t, t > begins ? begins + Math.max(seconds, 0) : t))
    return { ...i, start: later(i.start), end: i.end === null ? null : later(i.end) }
  })
  return { ...clip, freezes, items }
}

/** Changes which part of the video is used, keeping each drawing with the picture it was drawn on. */
export function trim(clip: Clip, first: number, last: number): Clip {
  const from = Math.max(0, Math.min(first, clip.total - 2))
  const to = Math.max(from + 1, Math.min(last, clip.total - 1))
  const next = { ...clip, first: from, last: to }
  const moved = from < clip.first ? timeOf({ ...next }, clip.first) : -timeOf(clip, from)
  const items = shift(clip.items, -Infinity, moved).map((i) => ({ ...i, start: Math.max(0, i.start) }))
  return { ...next, items }
}

/** Whether a drawing is on screen in the finished clip, and for how long it has been. */
export function ageAt(item: Item, time: number): number | null {
  if (time < item.start - 1e-6 || (item.end !== null && time >= item.end - 1e-6)) return null
  return time - item.start
}
