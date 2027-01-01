/** Everything a project holds. Drawings are data, in metres on the pitch, and are drawn afresh for every frame. */
import type { Mat3, Pt } from './pitch/geometry.ts'
import type { PitchSize, SportId } from './pitch/sports.ts'

/**
 * Picture positions are measured in picture widths: x goes from 0 to 1 and y from 0 to height ÷ width.
 * That way nothing depends on the size a video is shown at.
 */
export interface PersonAt {
  /** Metres on the pitch. */
  at: Pt
  height: number
  width: number
  seen: boolean
}
export interface Path {
  id: number
  /** Source frame of the first point. There is one point per frame after it. */
  start: number
  colour: readonly [number, number, number]
  points: PersonAt[]
}
export interface TurfColour {
  colours: (readonly [number, number])[]
  within: number
  /** A limit for each colour, where one doesn't suit them all. */
  each?: number[]
}
export interface Tracking {
  /** Source frame of `camera[0]`. */
  from: number
  camera: ({ h: Mat3; fit: number | null } | null)[]
  paths: Path[]
  turf: TurfColour | null
}

export interface Lineup {
  frame: number
  h: Mat3
}

/** Who a drawing is attached to. Each anchor says who it is from that frame on, so mistakes can be corrected. */
export interface Follow {
  anchors: { frame: number; path: number | null; at: Pt }[]
}

export type Kind = 'arrow' | 'freeArrow' | 'line' | 'curve' | 'area' | 'circle' | 'pen' | 'distance' | 'offside' | 'spot' | 'ring' | 'link' | 'trail' | 'text'
export type Ink = 'main' | 'second' | 'white'

export interface Item {
  id: string
  kind: Kind
  /** On the grass in metres, or flat on the picture in picture widths. */
  space: 'pitch' | 'picture'
  points: Pt[]
  follow: Follow[]
  ink: Ink
  filled: boolean
  text: string
  /** Drawn over the players instead of behind them. */
  over: boolean
  /** For a trail: how many seconds of someone's path it shows. */
  seconds?: number
  /** Source frame it was drawn on. */
  frame: number
  /** When it shows in the finished clip, in seconds. No end means until the clip finishes. */
  start: number
  end: number | null
}

export interface Freeze {
  id: string
  frame: number
  seconds: number
}

export type Source = { kind: 'demo'; url: string } | { kind: 'file'; file: string; name: string }

export interface Clip {
  id: string
  name: string
  note: string
  source: Source
  fps: number
  width: number
  height: number
  /** Frames in the whole video. */
  total: number
  /** First and last frame used. */
  first: number
  last: number
  sport: SportId | null
  size: PitchSize | null
  lineups: Lineup[]
  tracking: Tracking | null
  items: Item[]
  freezes: Freeze[]
  /** A small picture for the clip tray. */
  thumb: string
}

export interface Look {
  main: string
  second: string
}
export interface Project {
  version: 1
  name: string
  look: Look
  clips: Clip[]
}

export const defaultLook: Look = { main: '#ffdb1f', second: '#ff4d3d' }

export const newId = (): string => Math.random().toString(36).slice(2, 10)

/** Numbers only, so a tracked clip is about a third of the size. */
export interface PackedTracking {
  from: number
  camera: (number[] | null)[]
  paths: { id: number; start: number; colour: readonly number[]; points: number[] }[]
  turf: TurfColour | null
}
const short = (v: number, digits = 6) => Number(v.toPrecision(digits))

export function pack(t: Tracking): PackedTracking {
  return {
    from: t.from,
    camera: t.camera.map((c) => c && [...c.h.map((v) => short(v, 9)), c.fit === null ? -1 : short(c.fit, 2)]),
    paths: t.paths.map((p) => ({
      id: p.id,
      start: p.start,
      colour: p.colour,
      points: p.points.flatMap((q) => [short(q.at[0], 5), short(q.at[1], 5), short(q.height, 4), short(q.width, 4), q.seen ? 1 : 0]),
    })),
    turf: t.turf,
  }
}

export function unpack(t: PackedTracking): Tracking {
  return {
    from: t.from,
    camera: t.camera.map((c) => c && { h: c.slice(0, 9), fit: c[9]! < 0 ? null : c[9]! }),
    paths: t.paths.map((p) => ({
      id: p.id,
      start: p.start,
      colour: p.colour as [number, number, number],
      points: Array.from({ length: p.points.length / 5 }, (_, i) => {
        const [x, y, height, width, seen] = p.points.slice(i * 5, i * 5 + 5) as [number, number, number, number, number]
        return { at: [x, y] as const, height, width, seen: !!seen }
      }),
    })),
    turf: t.turf,
  }
}
