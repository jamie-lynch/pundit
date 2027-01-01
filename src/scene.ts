/** Gathers what the compositor needs to draw one frame of a clip. */
import type { Clip, Item, Look, PersonAt, TurfColour } from './model.ts'
import type { Scene } from './draw/compositor.ts'
import { sports } from './pitch/sports.ts'
import { cameraAt, peopleAt } from './follow.ts'
import { ageAt } from './timeline.ts'

/** What was found by looking at one still frame, for clips that haven't been tracked. */
export interface Glance {
  people: PersonAt[]
  turf: TurfColour
}
export function sceneOf(clip: Clip, frame: number, picture: TexImageSource | null, shown: Scene['shown'], look: Look, glance: Glance | null): Scene {
  const tracked = peopleAt(clip.tracking, frame)
  return {
    width: clip.width,
    height: clip.height,
    frame,
    fps: clip.fps,
    camera: cameraAt(clip, frame),
    tracking: clip.tracking,
    size: clip.size,
    scale: sports[clip.sport ?? 'football'].scale,
    look,
    picture,
    shown,
    people: tracked.length ? tracked : (glance?.people ?? []),
    turf: clip.tracking?.turf ?? glance?.turf ?? null,
  }
}

/** The drawings on screen at a moment in the finished clip. */
export function shownAt(items: readonly Item[], time: number): Scene['shown'] {
  return items.flatMap((item) => {
    const age = ageAt(item, time)
    return age === null ? [] : [{ item, age }]
  })
}
