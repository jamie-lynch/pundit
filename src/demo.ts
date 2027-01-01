/** The clips that come with Pundit, already lined up, tracked and drawn on. */
import { download } from './fetch.ts'
import { anchorAt, peopleAt } from './follow.ts'
import { defaultLook, unpack, type Clip, type Item, type Kind, type PackedTracking, type Project, type Tracking } from './model.ts'
import type { Pt } from './pitch/geometry.ts'
import { sportList, sports, type SportId } from './pitch/sports.ts'
import { lengthOf, timeOf } from './timeline.ts'

interface Sample {
  kind: Kind
  points?: Pt[]
  /** Roughly where the players are. The nearest one is followed. */
  on?: Pt[]
  /** Seconds after the freeze begins. */
  after: number
  /** Seconds after the freeze ends. */
  until: number
  ink?: Item['ink']
  text?: string
  /** For a trail: how many seconds it shows. */
  back?: number
}
const samples: Record<SportId, { name: string; note: string; freeze: number; seconds: number; items: Sample[] }> = {
  football: {
    name: 'Cut-back from the byline',
    note: 'Football. The winger beats the full-back and picks out a late runner.',
    freeze: 155,
    seconds: 6,
    items: [
      { kind: 'spot', on: [[94.7, 11]], after: 0, until: 1.5 },
      { kind: 'area', points: [[89.5, 28], [97, 28], [97, 36.5], [89.5, 36.5]], after: 1.4, until: 2.2 },
      { kind: 'arrow', points: [[95.8, 14], [93.4, 30.6]], after: 2.6, until: 2.2 },
      { kind: 'ring', on: [[87, 28]], after: 3.8, until: 2.5, ink: 'second' },
    ],
  },
  union: {
    name: 'Space on the far wing',
    note: 'Rugby union. Quick hands leave the last defender with two to cover.',
    freeze: 118,
    seconds: 6,
    items: [
      { kind: 'link', on: [[69, 47.4], [72.5, 54.3]], after: 0, until: 1, ink: 'second' },
      { kind: 'spot', on: [[64, 59.5]], after: 1.4, until: 3 },
      { kind: 'freeArrow', points: [[65.8, 59.8], [75, 61.4], [86, 61.6], [97, 60]], after: 2.6, until: 3 },
      { kind: 'text', points: [[84, 65.5]], after: 3.6, until: 1.5, text: 'Two against one' },
    ],
  },
  league: {
    name: 'Back ten metres',
    note: 'Rugby league. The defence is back its ten metres, but only one marker is square.',
    freeze: 150,
    seconds: 6,
    items: [
      { kind: 'distance', points: [[77.4, 26], [87.4, 26]], after: 0, until: 0.8, ink: 'white' },
      { kind: 'offside', points: [[87.4, 34]], after: 1.4, until: 0.8 },
      { kind: 'ring', on: [[79, 32.6]], after: 2.8, until: 2.5, ink: 'second' },
      { kind: 'arrow', points: [[74.6, 38.6], [78.4, 47]], after: 3.8, until: 2.5 },
    ],
  },
  hockey: {
    name: 'Into the circle',
    note: 'Hockey. Carried down the near side, then slipped inside the last defender.',
    freeze: 170,
    seconds: 6,
    items: [
      { kind: 'spot', on: [[82, 13]], after: 0, until: 1.2 },
      { kind: 'ring', on: [[78, 25.6]], after: 1.4, until: 3, ink: 'second' },
      { kind: 'arrow', points: [[82.2, 14.6], [80.2, 23.6]], after: 2.4, until: 1.2 },
      { kind: 'arrow', points: [[81.4, 27.4], [90.6, 28.4]], after: 3.6, until: 2.2, ink: 'second' },
    ],
  },
  basketball: {
    name: 'Drive and kick',
    note: 'Basketball. The drive off a screen pulls in the corner defender and leaves a shooter free.',
    freeze: 112,
    seconds: 6,
    items: [
      { kind: 'trail', on: [[23, 6.2]], after: 0, until: 1 },
      { kind: 'ring', on: [[25, 5]], after: 1.4, until: 1.5, ink: 'second' },
      { kind: 'spot', on: [[26, 0.7]], after: 2.6, until: 2.5 },
      { kind: 'arrow', points: [[23.4, 5.4], [25.6, 1.5]], after: 3.6, until: 1.2 },
    ],
  },
  tennis: {
    name: 'Pulled wide, then in',
    note: 'Tennis. Chased from one corner to the other, then a short ball to come in on.',
    freeze: 108,
    seconds: 6,
    items: [
      { kind: 'trail', on: [[-0.6, 9.7]], after: 0, until: 1.5 },
      { kind: 'distance', points: [[-0.9, 2], [-0.9, 9.4]], after: 1.4, until: 0.6, ink: 'white' },
      { kind: 'area', points: [[18, 0.2], [23.4, 0.2], [23.4, 4.6], [18, 4.6]], after: 2.6, until: 2, ink: 'second' },
      { kind: 'arrow', points: [[1, 9.4], [20.6, 2.8]], after: 3.6, until: 1.4 },
    ],
  },
  cricket: {
    name: 'Through the covers',
    note: 'Cricket. A good-length ball outside off stump, driven into the gap between cover and mid-off.',
    freeze: 126,
    seconds: 6,
    items: [
      { kind: 'distance', points: [[14.6, 1.95], [20.12, 1.95]], after: 0, until: 0.6, ink: 'white' },
      { kind: 'link', on: [[3.1, 23.8], [-5.2, 19.9]], after: 1.4, until: 0.8, ink: 'second' },
      { kind: 'arrow', points: [[16.6, 3.3], [1, 19]], after: 2.6, until: 1.4 },
      { kind: 'spot', on: [[13.9, 2]], after: 3.6, until: 3 },
    ],
  },
  dressage: {
    name: 'Is the circle round?',
    note: 'Dressage. A 20-metre circle in canter that starts well, then falls in.',
    freeze: 226,
    seconds: 6,
    items: [
      { kind: 'trail', on: [[22.7, 7.4]], after: 0, until: 0.9, back: 9 },
      { kind: 'circle', points: [[30, 10], [40, 10]], after: 1.4, until: 0.9, ink: 'white' },
      { kind: 'arrow', points: [[26.2, 15.7], [24.7, 18]], after: 2.8, until: 0.9, ink: 'second' },
    ],
  },
}

export function demoClip(sport: SportId, tracking: Tracking, base: string): Clip {
  const s = samples[sport]
  const clip: Clip = {
    id: `demo-${sport}`, name: s.name, note: s.note, source: { kind: 'demo', url: `${base}clips/${sport}.mp4` },
    fps: 25, width: 1920, height: 1080, total: 250, first: 0, last: 249, sport, size: sports[sport].size,
    lineups: [{ frame: 125, h: tracking.camera[125]!.h }], tracking, items: [], thumb: `${base}clips/${sport}.jpg`,
    freezes: [{ id: 'demo', frame: s.freeze, seconds: s.seconds }],
  }
  const from = timeOf(clip, s.freeze)
  const people = peopleAt(tracking, s.freeze)
  clip.items = s.items.map((i, n) => ({
    id: `${sport}-${n}`, kind: i.kind, space: 'pitch', points: i.points ?? [], ink: i.ink ?? 'main', filled: i.kind === 'area', text: i.text ?? '', ...(i.back && { seconds: i.back }), over: false, frame: s.freeze,
    follow: (i.on ?? []).map((at) => ({ anchors: [anchorAt(people, s.freeze, at)] })),
    start: from + i.after,
    end: Math.min(lengthOf(clip), from + s.seconds + i.until),
  }))
  return clip
}

export async function demoProject(base: string): Promise<Project> {
  const ids = sportList.map((s) => s.id)
  const clips = await Promise.all(
    ids.map(async (id) => {
      const r = await download(`${base}clips/${id}.json`).catch(() => {
        throw new Error('The demo clips didn’t load. Check your connection and try again.')
      })
      return demoClip(id, unpack((await r.json()) as PackedTracking), base)
    }),
  )
  return { version: 1, name: 'Demo', look: defaultLook, clips }
}
