import { apply, type Mat3, type Pt } from './geometry.ts'

export type SportId = 'football' | 'union' | 'league' | 'hockey' | 'basketball' | 'tennis'

export interface PitchSize {
  /** Goal line to goal line, in metres. x runs along it. */
  length: number
  /** Touchline to touchline, in metres. y runs across it. */
  width: number
}
export interface Marking {
  points: Pt[]
  dashed?: boolean
  /** Part of the plan, such as a net, but not a line on the ground. */
  unpainted?: boolean
}
/** A spot on the pitch that is easy to point at in a picture. */
export interface Landmark {
  id: string
  name: string
  at: Pt
}
export type View = 'side' | 'end'
export interface Sport {
  id: SportId
  name: string
  size: PitchSize
  /** Smallest and largest sizes allowed when changing it. */
  limits: { length: [number, number]; width: [number, number] }
  /** Extra playing area past each goal line. */
  inGoal: number
  /** How far outside the lines people still count as playing, past each end and each side. */
  runOff: { ends: number; sides: number }
  /** Most colours the playing surface is likely to have, with its surround. */
  floors: number
  /** Whether the game has an offside line. */
  offside: boolean
  /** Where the camera usually is: beside the pitch, or behind one end. */
  view: View
  markings: (size: PitchSize) => Marking[]
  landmarks: (size: PitchSize) => Landmark[]
}

const arc = (cx: number, cy: number, r: number, from: number, to: number): Pt[] => {
  // An even number, so that a full circle has the same points on both sides.
  const n = Math.max(4, 2 * Math.ceil((Math.abs(to - from) * r) / 1.2))
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / n
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const
  })
}
const across = (x: number, width: number): Pt[] => [
  [x, 0],
  [x, width],
]
const along = (y: number, from: number, to: number): Pt[] => [
  [from, y],
  [to, y],
]
const line = (...points: Pt[]): Marking => ({ points })
const dash = (points: Pt[]): Marking => ({ points, dashed: true })
const outline = ({ length, width }: PitchSize, extra: number): Marking =>
  line([-extra, 0], [length + extra, 0], [length + extra, width], [-extra, width], [-extra, 0])

/** Draws the right-hand end, then its mirror image. */
const bothEnds = ({ length }: PitchSize, end: (x: (fromGoalLine: number) => number, flip: boolean) => Marking[]): Marking[] => [
  ...end((d) => length - d, false),
  ...end((d) => d, true),
]

const ends = [
  ['left', 'Left'],
  ['right', 'Right'],
] as const
const sides = [
  ['near', 'near'],
  ['far', 'far'],
] as const

/** Every crossing of lines across the pitch with lines along it. */
function crossings(xs: readonly (readonly [string, string, number])[], ys: readonly (readonly [string, string, number])[]): Landmark[] {
  return xs.flatMap(([xi, xn, x]) => ys.map(([yi, yn, y]) => ({ id: `${xi}-${yi}`, name: `${xn}, ${yn}`, at: [x, y] as Pt })))
}

/** True of every game on a big field. */
const field = { runOff: { ends: 1.5, sides: 1.5 }, floors: 2, view: 'side' } as const

const football: Sport = {
  id: 'football',
  name: 'Football',
  size: { length: 105, width: 68 },
  limits: { length: [90, 120], width: [45, 90] },
  inGoal: 0,
  ...field,
  offside: true,
  markings(size) {
    const m = size.width / 2
    const half = Math.acos(5.5 / 9.15)
    return [
      outline(size, 0),
      line(...across(size.length / 2, size.width)),
      line(...arc(size.length / 2, m, 9.15, 0, 2 * Math.PI)),
      ...bothEnds(size, (x, flip) => [
        line([x(0), m - 20.16], [x(16.5), m - 20.16], [x(16.5), m + 20.16], [x(0), m + 20.16]),
        line([x(0), m - 9.16], [x(5.5), m - 9.16], [x(5.5), m + 9.16], [x(0), m + 9.16]),
        line(...(flip ? arc(x(11), m, 9.15, -half, half) : arc(x(11), m, 9.15, Math.PI - half, Math.PI + half))),
      ]),
    ]
  },
  landmarks(size) {
    const { length: L, width: W } = size
    const m = W / 2
    const d = Math.sqrt(9.15 ** 2 - 5.5 ** 2)
    return [
      ...crossings(
        [
          ['left', 'Left goal line', 0],
          ['half', 'Halfway line', L / 2],
          ['right', 'Right goal line', L],
        ],
        [
          ['near', 'near touchline', 0],
          ['far', 'far touchline', W],
        ],
      ),
      { id: 'centre', name: 'Centre spot', at: [L / 2, m] },
      { id: 'circle-near', name: 'Centre circle, near side of halfway', at: [L / 2, m - 9.15] },
      { id: 'circle-far', name: 'Centre circle, far side of halfway', at: [L / 2, m + 9.15] },
      { id: 'circle-left', name: 'Centre circle, left edge', at: [L / 2 - 9.15, m] },
      { id: 'circle-right', name: 'Centre circle, right edge', at: [L / 2 + 9.15, m] },
      ...ends.flatMap(([e, E]) => {
        const x = (v: number) => (e === 'left' ? v : L - v)
        return [
          { id: `${e}-spot`, name: `${E} penalty spot`, at: [x(11), m] as Pt },
          ...sides.flatMap(([s, S]) => {
            const y = (v: number) => (s === 'near' ? m - v : m + v)
            return [
              { id: `${e}-box-line-${s}`, name: `${E} penalty area, goal line, ${S}`, at: [x(0), y(20.16)] as Pt },
              { id: `${e}-box-front-${s}`, name: `${E} penalty area, front, ${S}`, at: [x(16.5), y(20.16)] as Pt },
              { id: `${e}-six-line-${s}`, name: `${E} goal area, goal line, ${S}`, at: [x(0), y(9.16)] as Pt },
              { id: `${e}-six-front-${s}`, name: `${E} goal area, front, ${S}`, at: [x(5.5), y(9.16)] as Pt },
              { id: `${e}-d-${s}`, name: `${E} penalty arc, ${S} end`, at: [x(16.5), y(d)] as Pt },
              { id: `${e}-post-${s}`, name: `${E} goalpost, ${S}`, at: [x(0), y(3.66)] as Pt },
            ]
          }),
        ]
      }),
    ]
  },
}

const union: Sport = {
  id: 'union',
  name: 'Rugby union',
  size: { length: 100, width: 68 },
  limits: { length: [85, 100], width: [55, 70] },
  inGoal: 10,
  ...field,
  offside: true,
  markings(size) {
    const { length: L, width: W } = size
    return [
      outline(size, 10),
      ...[0, 22, L / 2, L - 22, L].map((x) => line(...across(x, W))),
      ...[L / 2 - 10, L / 2 + 10].map((x) => dash(across(x, W))),
      ...[5, 15, W - 15, W - 5].map((y) => dash(along(y, 5, L - 5))),
    ]
  },
  landmarks({ length: L, width: W }) {
    return [
      ...crossings(
        [
          ['left', 'Left goal line', 0],
          ['left22', 'Left 22', 22],
          ['left10', 'Left 10-metre line', L / 2 - 10],
          ['half', 'Halfway line', L / 2],
          ['right10', 'Right 10-metre line', L / 2 + 10],
          ['right22', 'Right 22', L - 22],
          ['right', 'Right goal line', L],
        ],
        [
          ['near', 'near touchline', 0],
          ['near5', 'near 5-metre line', 5],
          ['near15', 'near 15-metre line', 15],
          ['far15', 'far 15-metre line', W - 15],
          ['far5', 'far 5-metre line', W - 5],
          ['far', 'far touchline', W],
        ],
      ).filter((l) => !/^(left|right)-(near|far)\d/.test(l.id)),
      ...posts(L, W / 2, 2.8),
    ]
  },
}

const league: Sport = {
  id: 'league',
  name: 'Rugby league',
  size: { length: 100, width: 68 },
  limits: { length: [88, 100], width: [55, 70] },
  inGoal: 8,
  ...field,
  offside: true,
  markings(size) {
    const { length: L, width: W } = size
    return [
      outline(size, 8),
      ...tens(L).map(([, , x]) => line(...across(x, W))),
      ...[10, 20, W - 20, W - 10].map((y) => dash(along(y, 0, L))),
    ]
  },
  landmarks({ length: L, width: W }) {
    return [
      ...crossings(tens(L), [
        ['near', 'near touchline', 0],
        ['near10', 'near 10-metre line', 10],
        ['near20', 'near 20-metre line', 20],
        ['far20', 'far 20-metre line', W - 20],
        ['far10', 'far 10-metre line', W - 10],
        ['far', 'far touchline', W],
      ]),
      ...posts(L, W / 2, 2.75),
    ]
  },
}

/** Lines are measured from each goal line, so a short pitch loses its length around halfway. */
function tens(L: number): (readonly [string, string, number])[] {
  const from = [0, 10, 20, 30, 40].filter((d) => d < L / 2 - 1)
  const label = (d: number) => (d ? `${d}` : 'goal line')
  return [
    ...from.map((d) => [`left${d}`, `Left ${label(d)}`, d] as const),
    ['half', 'Halfway line', L / 2] as const,
    ...from.reverse().map((d) => [`right${d}`, `Right ${label(d)}`, L - d] as const),
  ]
}

function posts(L: number, m: number, half: number): Landmark[] {
  return ends.flatMap(([e, E]) =>
    sides.map(([s, S]) => ({
      id: `${e}-post-${s}`,
      name: `${E} posts, ${S}`,
      at: [e === 'left' ? 0 : L, s === 'near' ? m - half : m + half] as Pt,
    })),
  )
}

const hockey: Sport = {
  id: 'hockey',
  name: 'Hockey',
  size: { length: 91.4, width: 55 },
  limits: { length: [91.4, 91.4], width: [55, 55] },
  inGoal: 0,
  ...field,
  offside: false,
  markings(size) {
    const { length: L, width: W } = size
    const m = W / 2
    const circle = (x: (d: number) => number, flip: boolean, r: number): Pt[] => {
      const [a, b] = flip ? [0, -1] : [2, 3]
      const q = Math.PI / 2
      return flip
        ? [...arc(x(0), m + 1.83, r, q, a! * q), ...arc(x(0), m - 1.83, r, 0, b! * q)]
        : [...arc(x(0), m + 1.83, r, q, a! * q), ...arc(x(0), m - 1.83, r, 2 * q, b! * q)]
    }
    return [
      outline(size, 0),
      line(...across(L / 2, W)),
      line(...across(22.9, W)),
      line(...across(L - 22.9, W)),
      ...bothEnds(size, (x, flip) => [line(...circle(x, flip, 14.63)), dash(circle(x, flip, 19.63))]),
    ]
  },
  landmarks({ length: L, width: W }) {
    const m = W / 2
    return [
      ...crossings(
        [
          ['left', 'Left back line', 0],
          ['left23', 'Left 23-metre line', 22.9],
          ['half', 'Halfway line', L / 2],
          ['right23', 'Right 23-metre line', L - 22.9],
          ['right', 'Right back line', L],
        ],
        [
          ['near', 'near sideline', 0],
          ['far', 'far sideline', W],
        ],
      ),
      ...ends.flatMap(([e, E]) => {
        const x = (v: number) => (e === 'left' ? v : L - v)
        return [
          { id: `${e}-spot`, name: `${E} penalty spot`, at: [x(6.475), m] as Pt },
          ...sides.flatMap(([s, S]) => {
            const y = (v: number) => (s === 'near' ? m - v : m + v)
            return [
              { id: `${e}-circle-line-${s}`, name: `${E} circle, back line, ${S}`, at: [x(0), y(1.83 + 14.63)] as Pt },
              { id: `${e}-circle-top-${s}`, name: `${E} circle, top of straight, ${S}`, at: [x(14.63), y(1.83)] as Pt },
              { id: `${e}-post-${s}`, name: `${E} goalpost, ${S}`, at: [x(0), y(1.83)] as Pt },
            ]
          }),
        ]
      }),
    ]
  },
}

/** FIBA lines. */
const basketball: Sport = {
  id: 'basketball',
  name: 'Basketball',
  size: { length: 28, width: 15 },
  limits: { length: [22, 28.7], width: [12, 15.3] },
  inGoal: 0,
  runOff: { ends: 1.5, sides: 1.5 },
  floors: 3,
  offside: false,
  view: 'side',
  markings(size) {
    const { length: L, width: W } = size
    const m = W / 2
    // The three-point line runs straight, 0.9 m in from the side, until it meets the curve.
    const side = m - 0.9
    const turn = Math.asin(side / 6.75)
    const curve = (flip: boolean, cx: number, r: number, half: number) => (flip ? arc(cx, m, r, -half, half) : arc(cx, m, r, Math.PI + half, Math.PI - half))
    return [
      outline(size, 0),
      line(...across(L / 2, W)),
      line(...arc(L / 2, m, 1.8, 0, 2 * Math.PI)),
      ...bothEnds(size, (x, flip) => [
        line([x(0), m - 2.45], [x(5.8), m - 2.45], [x(5.8), m + 2.45], [x(0), m + 2.45]),
        line(...curve(flip, x(5.8), 1.8, Math.PI / 2)),
        line([x(0), 0.9], ...curve(flip, x(1.575), 6.75, turn), [x(0), W - 0.9]),
        line([x(1.2), m - 1.25], ...curve(flip, x(1.575), 1.25, Math.PI / 2), [x(1.2), m + 1.25]),
      ]),
    ]
  },
  landmarks({ length: L, width: W }) {
    const m = W / 2
    return [
      ...crossings(
        [
          ['left', 'Left baseline', 0],
          ['half', 'Halfway line', L / 2],
          ['right', 'Right baseline', L],
        ],
        [
          ['near', 'near sideline', 0],
          ['far', 'far sideline', W],
        ],
      ),
      { id: 'circle-near', name: 'Centre circle, near side of halfway', at: [L / 2, m - 1.8] },
      { id: 'circle-far', name: 'Centre circle, far side of halfway', at: [L / 2, m + 1.8] },
      ...ends.flatMap(([e, E]) => {
        const x = (v: number) => (e === 'left' ? v : L - v)
        return [
          { id: `${e}-three-top`, name: `${E} three-point line, top of the curve`, at: [x(1.575 + 6.75), m] as Pt },
          { id: `${e}-free-top`, name: `${E} free-throw circle, top of the curve`, at: [x(5.8 + 1.8), m] as Pt },
          ...sides.flatMap(([s, S]) => {
            const y = (v: number) => (s === 'near' ? m - v : m + v)
            return [
              { id: `${e}-key-line-${s}`, name: `${E} key, baseline, ${S}`, at: [x(0), y(2.45)] as Pt },
              { id: `${e}-key-front-${s}`, name: `${E} key, free-throw line, ${S}`, at: [x(5.8), y(2.45)] as Pt },
              { id: `${e}-three-line-${s}`, name: `${E} three-point line, baseline, ${S}`, at: [x(0), y(m - 0.9)] as Pt },
            ]
          }),
        ]
      }),
    ]
  },
}

const tennis: Sport = {
  id: 'tennis',
  name: 'Tennis',
  size: { length: 23.77, width: 10.97 },
  limits: { length: [23.77, 23.77], width: [10.97, 10.97] },
  inGoal: 0,
  // Players stand well behind the baseline, and chase balls far outside the lines.
  runOff: { ends: 6.4, sides: 3.7 },
  floors: 2,
  offside: false,
  view: 'end',
  markings(size) {
    const { length: L, width: W } = size
    return [
      outline(size, 0),
      line(...along(1.37, 0, L)),
      line(...along(W - 1.37, 0, L)),
      line(...along(W / 2, L / 2 - 6.4, L / 2 + 6.4)),
      ...[L / 2 - 6.4, L / 2 + 6.4].map((x) => line([x, 1.37], [x, W - 1.37])),
      ...bothEnds(size, (x) => [line([x(0), W / 2], [x(0.1), W / 2])]),
      { points: [[L / 2, -0.91], [L / 2, W + 0.91]], unpainted: true },
    ]
  },
  landmarks({ length: L, width: W }) {
    const at = [
      ['near', 'near doubles sideline', 0],
      ['near-in', 'near singles sideline', 1.37],
      ['far-in', 'far singles sideline', W - 1.37],
      ['far', 'far doubles sideline', W],
    ] as const
    return [
      ...crossings([['left', 'Left baseline', 0], ['right', 'Right baseline', L]], [...at, ['mark', 'centre mark', W / 2]]),
      ...crossings([['left-serve', 'Left service line', L / 2 - 6.4], ['right-serve', 'Right service line', L / 2 + 6.4]], [at[1], ['mid', 'centre line', W / 2], at[2]]),
    ]
  },
}

/** From behind an end, left and right become near and far, and near and far become right and left. */
const turns: Record<string, string> = { left: 'near', right: 'far', near: 'right', far: 'left' }
export function nameFrom(name: string, view: View): string {
  if (view === 'side') return name
  return name.replace(/\b(left|right|near|far)\b/gi, (w) => {
    const to = turns[w.toLowerCase()]!
    return w[0] === w[0]!.toUpperCase() ? to[0]!.toUpperCase() + to.slice(1) : to
  })
}

/** Which way a lined-up pitch is being looked at: along it, or across it. */
export function viewOf(h: Mat3, { length, width }: PitchSize): View {
  const steep = (a: Pt, b: Pt) => {
    const [p, q] = [apply(h, a), apply(h, b)]
    return Math.abs(q[1] - p[1]) / (Math.hypot(q[0] - p[0], q[1] - p[1]) || 1)
  }
  const [x, y] = [length / 2, width / 2]
  return steep([x - 1, y], [x + 1, y]) > steep([x, y - 1], [x, y + 1]) ? 'end' : 'side'
}

export const sportList: readonly Sport[] = [football, union, league, hockey, basketball, tennis]
export const sports = Object.fromEntries(sportList.map((s) => [s.id, s])) as Record<SportId, Sport>
