/** What a finger, pen or mouse does on the picture, for each drawing tool. Free of React, so it can be tested directly. */
import type { App } from './app.ts'
import { circle, tidy, smoothLine } from './draw/shapes.ts'
import { anchorAt, correct, whereIs } from './follow.ts'
import { newId, type Item, type Kind } from './model.ts'
import { apply, dist, inv, project, projectPath, type Mat3, type Pt } from './pitch/geometry.ts'
import { inWords } from './pitch/sports.ts'

/** Tools that pick out a player. */
export const onPlayers: readonly Kind[] = ['spot', 'ring', 'link', 'trail']
/** Tools that need to know where the pitch is. */
export const needPitch: readonly Kind[] = ['circle', 'distance', 'offside']
export const byDragging: readonly Kind[] = ['arrow', 'line', 'circle', 'distance', 'freeArrow', 'pen']
export const byTapping: readonly Kind[] = ['curve', 'area', 'link']

const TAP = 0.012

/** The pitch position under a point in the picture, or null if that is sky or far off the pitch. */
export function toPitch(camera: Mat3, p: Pt): Pt | null {
  const q = apply(inv(camera), p)
  if (project(camera, q)[2] <= 0 || Math.abs(q[0]) > 200 || Math.abs(q[1]) > 160) return null
  return q
}

type Drag =
  | { kind: 'draw'; from: Pt; raw: Pt[] }
  | { kind: 'move'; id: string; last: Pt; part: number | null; follow: number | null; moved: boolean }

export class Pointer {
  private drag: Drag | null = null
  private app: App
  constructor(app: App) {
    this.app = app
  }

  private get camera(): Mat3 | null {
    return this.app.store.get().flat ? null : this.app.camera()
  }
  private place(p: Pt, space: Item['space']): Pt | null {
    if (space === 'picture') return p
    const c = this.app.camera()
    return c && toPitch(c, p)
  }
  private blank(kind: Kind): Item {
    const s = this.app.store.get()
    const { frame, time } = this.app.player.store.get()
    return {
      id: newId(), kind, space: this.camera ? 'pitch' : 'picture', points: [], follow: [], ink: s.ink, filled: s.filled, text: '', over: false, frame, start: Math.round(time * 1000) / 1000, end: null,
    }
  }
  private people(space: Item['space']) {
    return space === 'pitch' ? this.app.people() : []
  }
  /** The player whose body is under a point, not only their feet. */
  private personAt(p: Pt): Pt | null {
    const c = this.app.camera()
    if (!c) return null
    let best = 1.4
    let who: Pt | null = null
    for (const q of this.app.people()) {
      const [x, y] = apply(c, q.at)
      const d = Math.hypot((p[0] - x) / (q.height * 0.45), (p[1] - (y - q.height * 0.5)) / (q.height * 0.75)) + (q.seen ? 0 : 0.5)
      if (d < best) {
        best = d
        who = q.at
      }
    }
    return who
  }

  down(p: Pt): void {
    const { app } = this
    const s = app.store.get()
    if (s.typing || s.video !== 'ready') return
    app.player.jog(0)
    if (s.tool === 'select') return this.pick(p)
    const kind = s.tool
    if (needPitch.includes(kind) && !this.camera) {
      app.say(`${kind === 'distance' ? 'Distances need' : kind === 'circle' ? 'Circles need' : 'The offside line needs'} the pitch lined up on this frame. You can do that in Prepare.`, true)
      return
    }
    // Drawing on a moving picture would smear, so stop first. Tapping a player is fine.
    if (!onPlayers.includes(kind) && s.mode !== 'present') app.player.pause()
    const item = s.draft?.kind === kind ? s.draft : this.blank(kind)
    if (onPlayers.includes(kind)) return this.tapPlayer(item, p)
    const at = this.place(p, item.space)
    if (!at) return
    if (kind === 'text') {
      const who = item.space === 'pitch' ? this.personAt(p) : null
      app.store.set({ typing: who ? { ...item, follow: [{ anchors: [anchorAt(app.people(), item.frame, who, 0.5)] }] } : { ...item, points: [at] } })
      return
    }
    if (kind === 'offside') {
      const who = this.personAt(p)
      app.add(who ? { ...item, points: [who], follow: [{ anchors: [anchorAt(app.people(), item.frame, who, 0.5)] }] } : { ...item, points: [at] })
      return
    }
    this.drag = { kind: 'draw', from: p, raw: [at] }
    if (kind === 'curve') app.store.set({ draft: { ...item, points: [...item.points, at] } })
    else if (kind === 'area') app.store.set({ draft: { ...item, points: item.points.length ? item.points : [at] } })
    else app.store.set({ draft: { ...item, points: [at, at] } })
  }

  private tapPlayer(item: Item, p: Pt): void {
    const { app } = this
    const who = item.space === 'pitch' ? this.personAt(p) : null
    const at = who ?? this.place(p, item.space)
    if (!at) return
    if (item.kind === 'trail' && !(who && app.people().some((q) => q.at === who && q.path !== null))) {
      app.say(inWords(app.clip?.tracking ? 'Tap a player to show where they have been.' : 'A trail needs the players tracked. You can do that in Prepare.', app.clip?.sport ?? null), true)
      return
    }
    const follow = { anchors: [anchorAt(who ? this.people(item.space) : [], item.frame, at, 0.5)] }
    if (item.kind !== 'link') {
      // Tapping the same player again takes it off.
      const same = app.visible().find(({ item: i }) => i.kind === item.kind && i.space === item.space && i.follow.some((f) => dist(whereIs(f, app.clip?.tracking ?? null, item.frame).at, at) < (item.space === 'pitch' ? 0.6 : 0.02)))
      if (same) app.remove(same.item.id)
      else app.add({ ...item, follow: [follow] })
      return
    }
    const last = item.follow.at(-1)?.anchors[0]?.at
    if (last && dist(last, at) < (item.space === 'pitch' ? 0.6 : 0.02)) return app.finishDraft()
    app.store.set({ draft: { ...item, follow: [...item.follow, follow] } })
  }

  move(p: Pt): void {
    const { app, drag } = this
    if (!drag) return
    if (drag.kind === 'move') return this.shift(drag, p)
    const { draft } = app.store.get()
    if (!draft) return
    const at = this.place(p, draft.space)
    if (!at) return
    drag.raw.push(at)
    const { kind } = draft
    if (kind === 'freeArrow' || kind === 'pen') app.store.set({ draft: { ...draft, points: tidy(drag.raw, draft.space === 'pitch' ? 1 : 0.012) } })
    else if (kind === 'curve') app.store.set({ draft: { ...draft, points: [...draft.points.slice(0, -1), at] } })
    else if (kind === 'area') {
      // Dragging from nothing draws a box. Once points are down, dragging moves the newest.
      if (draft.points.length > 1 && !this.box) app.store.set({ draft: { ...draft, points: [...draft.points.slice(0, -1), at] } })
      else if (dist(p, drag.from) > TAP) {
        this.box = true
        const [a, b] = [drag.raw[0]!, at]
        app.store.set({ draft: { ...draft, points: [a, [b[0], a[1]], b, [a[0], b[1]]] } })
      }
    } else app.store.set({ draft: { ...draft, points: [draft.points[0]!, at] } })
  }
  private box = false

  up(p: Pt): void {
    const { app, drag } = this
    this.drag = null
    if (!drag) return
    if (drag.kind === 'move') {
      app.settle()
      return
    }
    const { draft } = app.store.get()
    if (!draft) return
    const moved = dist(p, drag.from) > TAP
    if (draft.kind === 'area') {
      if (this.box) {
        this.box = false
        return app.finishDraft()
      }
      const at = drag.raw.at(-1)!
      const first = draft.points[0]!
      const close = draft.space === 'pitch' ? 1.2 : 0.02
      if (draft.points.length >= 3 && dist(at, first) < close) return app.finishDraft()
      if (drag.raw[0] !== first) app.store.set({ draft: { ...draft, points: [...draft.points, at] } })
      return
    }
    if (draft.kind === 'curve') {
      const [a, b] = draft.points.slice(-2)
      // Tapping the last point again finishes it.
      if (a && b && draft.points.length > 2 && dist(a, b) < (draft.space === 'pitch' ? 0.8 : 0.014)) {
        app.store.set({ draft: { ...draft, points: draft.points.slice(0, -1) } })
        app.finishDraft()
      }
      return
    }
    app.store.set({ draft: null })
    if (moved || drag.raw.length > 12) app.add(draft)
  }
  cancel(): void {
    this.drag = null
    this.box = false
    const { draft } = this.app.store.get()
    if (draft && byDragging.includes(draft.kind)) this.app.store.set({ draft: null })
  }

  // ---- Choosing and moving

  /** Where an item's own points are in the picture now. */
  outline(item: Item): { dots: Pt[]; path: Pt[] } {
    const c = this.app.camera()
    const { frame } = this.app.player.store.get()
    const places = item.follow.length ? item.follow.map((f) => whereIs(f, this.app.clip?.tracking ?? null, frame).at) : item.points
    if (item.space === 'picture') return { dots: [...places], path: [...places] }
    if (!c) return { dots: [], path: [] }
    const run = item.kind === 'freeArrow' || item.kind === 'curve' || item.kind === 'pen' ? smoothLine(places) : item.kind === 'area' ? [...places, places[0]!] : item.kind === 'circle' ? round(places) : places
    const size = this.app.clip?.size
    if (item.kind === 'offside' && size) return { dots: projectPath(c, places, false), path: projectPath(c, [[places[0]![0], 0], [places[0]![0], size.width]], false) }
    return { dots: places.map((p) => apply(c, p)), path: projectPath(c, run, false) }
  }

  private pick(p: Pt): void {
    const { app } = this
    let best = 0.022
    let hit: Item | null = null
    for (const { item } of app.visible()) {
      const { dots, path } = this.outline(item)
      const lift = item.kind === 'text' ? 0.03 : item.follow.length ? 0.025 : 0
      const near = Math.min(...dots.map((d) => dist(d, p) - (item.follow.length ? 0.008 : 0)), ...dots.map((d) => dist([d[0], d[1] - lift], p)), ...path.slice(1).map((b, i) => toSegment(p, path[i]!, b)))
      if (near < best) {
        best = near
        hit = item
      } else if (!hit && item.kind === 'area' && within(p, path)) hit = item
    }
    app.store.set({ selected: hit?.id ?? null })
    if (!hit) return
    app.player.pause()
    const { dots } = this.outline(hit)
    const part = dots.findIndex((d) => dist(d, p) < 0.02)
    this.drag = { kind: 'move', id: hit.id, last: p, part: hit.follow.length || part < 0 ? null : part, follow: hit.follow.length ? Math.max(0, nearest(dots, p)) : null, moved: false }
  }
  private shift(drag: Extract<Drag, { kind: 'move' }>, p: Pt): void {
    const { app } = this
    if (!drag.moved && dist(p, drag.last) < 0.005) return
    drag.moved = true
    const { frame } = app.player.store.get()
    app.change(
      drag.id,
      (i) => {
        const [to, from] = [this.place(p, i.space), this.place(drag.last, i.space)]
        if (!to || !from) return i
        if (drag.follow !== null) {
          // Snap to whoever is there. From this frame on, that is who it follows.
          const who = i.space === 'pitch' ? (this.personAt(p) ?? to) : to
          return { ...i, follow: i.follow.map((f, k) => (k === drag.follow ? correct(f, anchorAt(this.people(i.space), frame, who, 0.8)) : f)) }
        }
        const [dx, dy] = [to[0] - from[0], to[1] - from[1]]
        return { ...i, points: i.points.map((q, k) => (drag.part === null ? [q[0] + dx, q[1] + dy] : k === drag.part ? to : q)) }
      },
      `move-${drag.id}-${frame}`,
    )
    drag.last = p
  }
}

const round = ([a, b]: readonly Pt[]): Pt[] => {
  const edge = circle(a!, dist(a!, b!))
  return [...edge, edge[0]!]
}
const nearest = (dots: readonly Pt[], p: Pt) => dots.reduce((b, d, i) => (dist(d, p) < dist(dots[b]!, p) ? i : b), 0)
function toSegment(p: Pt, a: Pt, b: Pt): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)))
  return dist(p, [a[0] + dx * t, a[1] + dy * t])
}
function within(p: Pt, shape: readonly Pt[]): boolean {
  let hit = false
  shape.forEach((a, i) => {
    const b = shape[(i + 1) % shape.length]!
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit
  })
  return hit
}
