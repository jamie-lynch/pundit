/** Tracks a whole clip: the camera first, then the players. The same code runs in the app and in the measuring script. */
import { mul, type Mat3 } from '../pitch/geometry.ts'
import type { Tracking, TurfColour } from '../model.ts'
import { followCamera } from './camera.ts'
import { pyramid, toGrey, type Pyramid, type Rgba } from './image.ts'
import { ridges, type Ridges } from './lines.ts'
import { linkPlayers } from './link.ts'
import { Motion } from './motion.ts'
import type { Ground, Player } from './players.ts'

/** Tracking works on pictures this wide. */
export const WORK_WIDTH = 960

/** Tracking counts from the middle of the first pixel; everything else counts from the picture's edge. */
export function toPicture(h: Mat3, width = WORK_WIDTH): Mat3 {
  return mul([1 / width, 0, 0.5 / width, 0, 1 / width, 0.5 / width, 0, 0, 1], h)
}
export function fromPicture(h: Mat3, width = WORK_WIDTH): Mat3 {
  return mul([width, 0, -0.5, 0, width, -0.5, 0, 0, 1], h)
}

/** What the first pass over a clip finds out. It doesn't depend on the line-up, so it can be kept for later. */
export interface Survey {
  moves: (Mat3 | null)[]
  lines: Ridges[]
}

export class Surveyor {
  readonly survey: Survey = { moves: [], lines: [] }
  private motion = new Motion()
  private last: Pyramid | null = null
  add(image: Rgba): void {
    const now = pyramid(toGrey(image))
    this.survey.moves.push(this.motion.next(now, this.last))
    this.survey.lines.push(ridges(now[0]!))
    this.last = now
  }
}

/** Line-ups are given by frame number within the clip, in picture widths. */
export function solveCamera({ moves, lines }: Survey, lineups: ReadonlyMap<number, Mat3>, ground: Ground): Tracking['camera'] {
  const work = new Map([...lineups].map(([f, h]) => [f, fromPicture(h)]))
  return followCamera(moves, lines, work, ground.markings, ground.level).map((c) => c && { h: toPicture(c.h), fit: c.fit })
}

export function buildTracking(from: number, camera: Tracking['camera'], players: readonly (readonly Player[])[], fps: number, every: number, turf: TurfColour | null): Tracking {
  const work = camera.map((c) => c && fromPicture(c.h))
  const paths = linkPlayers(players, work, fps, every).map((t) => ({
    id: t.id,
    start: t.start + from,
    colour: t.colour,
    points: t.points.map((p) => ({ ...p, height: p.height / WORK_WIDTH, width: p.width / WORK_WIDTH })),
  }))
  return { from, camera, paths, turf }
}
