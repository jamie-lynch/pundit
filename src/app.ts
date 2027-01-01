/** Everything the screens can do. React only draws what is in `store` and calls these. */
import { Compositor } from './draw/compositor.ts'
import type { Shown } from './draw/shapes.ts'
import { demoProject } from './demo.ts'
import { download } from './fetch.ts'
import { cameraAt, peopleAt } from './follow.ts'
import { defaultLook, newId, unpack, type Clip, type Ink, type Item, type Kind, type Project } from './model.ts'
import { FIRST_CUT, MOST_TRACKED } from './limits.ts'
import { Output } from './output.ts'
import { apply, type Mat3, type Pt } from './pitch/geometry.ts'
import { lineUp } from './pitch/level.ts'
import { canSnap, inWords, sports, viewOf, type PitchSize, type SportId, type View } from './pitch/sports.ts'
import { Player } from './player.ts'
import { sceneOf, shownAt, type Glance } from './scene.ts'
import * as storage from './storage.ts'
import { Store } from './store.ts'
import { setFreeze, timeOf, trim } from './timeline.ts'
import { steps, type Before } from './tour.ts'
import { parseTimecode, rateOf, type ClipList } from './touchline.ts'
import { Cancelled, quick, slow } from './track/tracker.ts'
import { exportClip, fileName, save } from './video/export.ts'
import { openVideo, type Frames } from './video/frames.ts'

export type Mode = 'prepare' | 'present' | 'make'
export type Tool = 'select' | Kind

export interface Mark {
  id: string
  at: Pt
}
export interface Lining {
  frame: number
  sport: SportId
  size: PitchSize
  /** Which way up the plan is, to match the picture. */
  view: View
  marks: Mark[]
  /** The landmark waiting to be pointed at. */
  active: string | null
  /** From the marks alone. */
  rough: Mat3 | null
  /** After being pulled onto the painted lines. */
  snapped: { h: Mat3; fit: number } | null
  snap: boolean
}
export interface Job {
  kind: 'track' | 'export'
  clip: string
  stage: string
  share: number
}
export interface State {
  project: Project
  current: string | null
  mode: Mode
  tool: Tool
  ink: Ink
  filled: boolean
  flat: boolean
  selected: string | null
  /** Being drawn at the moment. */
  draft: Item | null
  /** A label waiting for its words. */
  typing: Item | null
  /** Present only: prepared drawings brought on so far, and ones drawn live. */
  shown: string[]
  live: Item[]
  glances: Record<string, Glance>
  job: Job | null
  lining: Lining | null
  notice: { text: string; bad: boolean } | null
  /** Why there is no picture, if there isn't. */
  video: 'loading' | 'ready' | 'ask' | 'missing' | 'failed'
  videoError: string
  canUndo: boolean
  canRedo: boolean
  output: boolean
  /** Which step of the tour is showing. 0 offers it. */
  tour: number | null
  /** Clips read from a Touchline list, waiting for their recording. */
  list: ClipList | null
}

const empty: Project = { version: 1, name: 'Untitled', look: defaultLook, clips: [] }
const BASE = new URL(import.meta.env.BASE_URL, location.href).href

export class App {
  readonly store = new Store<State>({
    project: empty, current: null, mode: 'present', tool: 'arrow', ink: 'main', filled: true, flat: false, selected: null, draft: null, typing: null,
    shown: [], live: [], glances: {}, job: null, lining: null, notice: null, video: 'loading', videoError: '', canUndo: false, canRedo: false, output: false, tour: null, list: null,
  })
  readonly player = new Player()
  readonly output = new Output(() => this.store.set({ output: false }))
  private compositor: Compositor | null = null
  private frames: Frames | null = null
  private past: { project: Project; key: string }[] = []
  private future: Project[] = []
  private appeared = new Map<string, number>()
  private drawing = 0
  private saving = 0
  private opening = 0
  private stopExport: AbortController | null = null

  constructor() {
    this.player.onDraw = () => this.draw()
    this.store.subscribe(() => this.draw())
  }

  // ---- Starting, saving and undoing

  async start(): Promise<void> {
    this.store.set({ video: 'loading', videoError: '' })
    let project: Project | null = null
    let fresh = false
    try {
      project = await storage.loadProject()
    } catch {
      this.say('This browser won’t let Pundit save, so your work will be lost when you close the page.', true)
    }
    try {
      fresh = project === null
      project ??= await demoProject(BASE)
    } catch (e) {
      this.store.set({ video: 'failed', videoError: message(e) })
      return
    }
    this.store.set({ project })
    void this.tidyFiles(project)
    await this.openClip(project.clips[0]?.id ?? null)
    const asked = new URLSearchParams(location.search).has('tour')
    if (asked) {
      history.replaceState(null, '', location.pathname)
      await this.startTour()
    } else if (fresh && !toured()) this.store.set({ tour: 0 })
  }

  // ---- The tour. It runs on its own copy of the demo, and never saves, so nobody's work can be changed by it.

  private before: { project: Project; current: string | null; mode: Mode; tool: Tool; frame: number; past: App['past']; future: Project[] } | null = null
  tourBefore: Before = { frame: 0, live: 0 }

  async startTour(): Promise<void> {
    const s = this.store.get()
    if (this.before) return this.tourTo(1)
    if (s.output) return this.say('Close the output window first, or your viewers will see the tour.', true)
    if (s.job) return this.say('Wait for this to finish before you take the tour, or stop it.', true)
    let demo: Project
    try {
      demo = await demoProject(BASE)
    } catch (e) {
      return this.say(message(e), true)
    }
    this.cancelLining()
    if (this.saving) await this.keep()
    this.before = { project: this.store.get().project, current: s.current, mode: s.mode, tool: s.tool, frame: this.player.store.get().frame, past: this.past, future: this.future }
    this.past = []
    this.future = []
    this.store.set({ project: demo, mode: 'present', flat: false, notice: null, canUndo: false, canRedo: false })
    await this.openClip(demo.clips[0]!.id)
    if (this.before) this.tourTo(1)
  }
  tourTo(n: number): void {
    const step = steps[n]
    if (!step) return
    step.enter?.(this)
    this.tourBefore = { frame: this.player.store.get().frame, live: this.store.get().live.length }
    this.store.set({ tour: n })
  }
  /** Puts everything back as it was. */
  async endTour(): Promise<void> {
    rememberTour()
    const { before } = this
    this.store.set({ tour: null })
    if (!before) return
    this.before = null
    this.stopJob()
    this.player.pause()
    this.past = before.past
    this.future = before.future
    this.store.set({ project: before.project, mode: before.mode, tool: before.tool, canUndo: this.past.length > 0, canRedo: this.future.length > 0 })
    await this.openClip(before.current, true)
    this.player.seek(before.frame)
  }
  /** Lets go of videos whose clips were removed last time. Until then, undo can still bring them back. */
  private async tidyFiles(project: Project): Promise<void> {
    const used = new Set(project.clips.map((c) => (c.source.kind === 'file' ? c.source.file : '')))
    for (const id of await storage.fileIds().catch(() => [])) if (!used.has(id)) await storage.dropFile(id)
  }

  get clip(): Clip | null {
    return clipOf(this.store.get())
  }

  /** Changes the project, so that it can be undone. Changes in a row with the same key undo together. */
  edit(change: (p: Project) => Project, key = ''): void {
    const { project } = this.store.get()
    const next = change(project)
    if (next === project) return
    if (!key || this.past.at(-1)?.key !== key) this.past.push({ project, key })
    if (this.past.length > 100) this.past.shift()
    this.future = []
    this.put(next)
  }
  editClip(change: (c: Clip) => Clip, key = '', id = this.store.get().current): void {
    this.edit((p) => ({ ...p, clips: p.clips.map((c) => (c.id === id ? change(c) : c)) }), key && `${id}:${key}`)
  }
  /** Ends a run of changes, so the next one undoes separately. */
  settle(): void {
    const last = this.past.at(-1)
    if (last) last.key = ''
  }
  private put(project: Project): void {
    const { current, selected } = this.store.get()
    const clip = project.clips.find((c) => c.id === current) ?? null
    this.store.set({ project, canUndo: this.past.length > 0, canRedo: this.future.length > 0, selected: clip?.items.some((i) => i.id === selected) ? selected : null })
    if (clip) this.player.refresh(clip, this.store.get().mode === 'make')
    else void this.openClip(project.clips[0]?.id ?? null)
    clearTimeout(this.saving)
    this.saving = window.setTimeout(() => void this.keep(), 400)
  }
  async keep(): Promise<void> {
    clearTimeout(this.saving)
    this.saving = 0
    if (this.before) return
    await storage.saveProject(this.store.get().project).catch(() => this.say('Couldn’t save in this browser. Save a project file to be safe.', true))
  }

  undo(): void {
    const { draft, mode, live, shown } = this.store.get()
    if (draft) {
      // While tapping out a shape, take back one point at a time.
      const n = Math.max(draft.points.length, draft.follow.length)
      this.store.set({ draft: n > 1 ? { ...draft, points: draft.points.slice(0, -1), follow: draft.follow.slice(0, -1) } : null })
      return
    }
    if (mode === 'present') {
      if (live.length) this.store.set({ live: live.slice(0, -1) })
      else this.store.set({ shown: shown.slice(0, -1) })
      return
    }
    const last = this.past.pop()
    if (!last) return
    this.future.push(this.store.get().project)
    this.put(last.project)
  }
  redo(): void {
    const next = this.future.pop()
    if (!next || this.store.get().mode === 'present') return
    this.past.push({ project: this.store.get().project, key: '' })
    this.put(next)
  }

  say(text: string, bad = false): void {
    this.store.set({ notice: { text, bad } })
  }

  // ---- Clips and videos

  async openClip(id: string | null, mayAsk = false): Promise<void> {
    const turn = ++this.opening
    this.frames?.close()
    this.frames = null
    const same = this.store.get().current === id
    this.store.set({ current: id, video: 'loading', videoError: '', selected: null, draft: null, typing: null, lining: null, shown: [], live: [] })
    const { clip } = this
    if (!clip) {
      this.store.set({ video: 'missing' })
      return
    }
    this.player.load(clip, null, same ? this.player.store.get().frame : clip.first)
    this.player.refresh(clip, this.store.get().mode === 'make')
    try {
      const from = await this.videoOf(clip, mayAsk)
      if (turn !== this.opening) return
      if (from === 'ask' || from === 'missing') {
        this.store.set({ video: from })
        return
      }
      const frames = await openVideo(from)
      if (turn !== this.opening) {
        frames.close()
        return
      }
      this.frames = frames
      this.player.load(this.clip!, frames, this.player.store.get().frame)
      this.store.set({ video: 'ready' })
      if (!clip.thumb) void this.makeThumb(clip.id, clip.first)
    } catch (e) {
      if (turn === this.opening) this.store.set({ video: 'failed', videoError: message(e) })
    }
  }
  private async videoOf(clip: Clip, mayAsk: boolean): Promise<Blob | string | 'ask' | 'missing'> {
    if (clip.source.kind === 'demo') {
      // The whole file at once, so stepping about never waits for the network.
      const r = await download(clip.source.url).catch(() => {
        throw new Error('This clip didn’t load. Check your connection and try again.')
      })
      return r.blob()
    }
    const loose = this.loose.get(clip.source.file)
    if (loose) return loose
    const kept = await storage.findFile(clip.source.file)
    return kept ? storage.openKept(kept, mayAsk).catch(() => 'missing' as const) : 'missing'
  }
  private async makeThumb(id: string, frame: number): Promise<void> {
    const picture = await this.frames?.one(frame).catch(() => null)
    if (!picture) return
    const c = document.createElement('canvas')
    c.width = 320
    c.height = Math.round((320 * picture.height) / picture.width)
    c.getContext('2d')!.drawImage(picture, 0, 0, c.width, c.height)
    picture.close()
    const thumb = c.toDataURL('image/jpeg', 0.7)
    const { project } = this.store.get()
    this.store.set({ project: { ...project, clips: project.clips.map((x) => (x.id === id ? { ...x, thumb } : x)) } })
    void this.keep()
  }

  /** Adds a video from this computer. It is read where it is and never sent anywhere. */
  async addVideo(file: File, handle?: FileSystemFileHandle): Promise<void> {
    if (this.store.get().tour !== null) await this.endTour()
    this.say(`Opening ${file.name}…`)
    let info
    try {
      const frames = await openVideo(file)
      info = frames.info
      frames.close()
    } catch (e) {
      this.say(message(e), true)
      return
    }
    const id = newId()
    try {
      await storage.keepFile(id, handle ?? file)
    } catch {
      this.say('There isn’t room in this browser to remember that video. You can work on it now, but you’ll need to open it again next time.', true)
      this.loose.set(id, file)
    }
    const { list } = this.store.get()
    const base = (name: string, first: number, last: number): Clip => ({
      id: newId(), name, note: '', source: { kind: 'file', file: id, name: file.name }, ...info, first, last,
      sport: null, size: null, lineups: [], tracking: null, items: [], freezes: [], thumb: '',
    })
    let clips: Clip[]
    let text = ''
    if (list) {
      const rate = rateOf(list, info.fps)
      clips = list.clips.flatMap((w) => {
        const [a, b] = [parseTimecode(w.from, rate), parseTimecode(w.to, rate)]
        if (a === null || b === null) return []
        const [first, last] = [a, b].map((f) => Math.round((f / Math.round(rate)) * info.fps)) as [number, number]
        if (first >= info.total - 1) return []
        return [{ ...base(w.name, first, Math.min(info.total - 1, last)), note: w.note, sport: list.sport, size: list.sport && sports[list.sport].size }]
      })
      const missed = list.clips.length - clips.length
      text = clips.length
        ? `Added ${count(clips.length, 'clip')}.${missed ? ` ${count(missed, 'clip')} fell outside this recording.` : ''}`
        : 'None of the clips are inside this recording. Check that it’s the right video, and that the timecodes in Touchline count from its start.'
      if (!clips.length) {
        this.say(text, true)
        return
      }
    } else {
      const cut = Math.round(FIRST_CUT * info.fps)
      const long = info.total > cut * 1.5
      clips = [base(file.name.replace(/\.[^.]+$/, ''), 0, long ? cut : info.total - 1)]
      text = long ? `Using the first ${FIRST_CUT} seconds. Set where the clip starts and ends in Prepare.` : `Added ${file.name}.`
    }
    this.edit((p) => ({ ...p, clips: [...p.clips, ...clips] }))
    this.store.set({ list: null })
    this.setMode('prepare')
    await this.openClip(clips[0]!.id)
    this.say(text)
  }
  /** Videos that couldn't be kept, for this visit only. */
  private loose = new Map<string, File>()

  /** Points a clip whose video has moved at the file again. */
  async replaceVideo(file: File, handle?: FileSystemFileHandle): Promise<void> {
    const { clip } = this
    if (clip?.source.kind !== 'file') return
    try {
      const frames = await openVideo(file)
      const { info } = frames
      frames.close()
      if (Math.abs(info.total - clip.total) > 2 || Math.abs(info.fps - clip.fps) > 0.01) {
        this.say(`${file.name} is a different length from the video this clip was made with. Choose ${clip.source.name}.`, true)
        return
      }
      await storage.keepFile(clip.source.file, handle ?? file)
      await this.openClip(clip.id)
    } catch (e) {
      this.say(message(e), true)
    }
  }

  /** Another clip from the same video, starting where this one ends. */
  another(): void {
    const { clip } = this
    if (!clip) return
    const long = clip.last - clip.first
    const first = clip.last + 1 >= clip.total - 5 ? 0 : clip.last + 1
    const next: Clip = {
      ...clip, id: newId(), name: `${clip.name} 2`, note: '', first, last: Math.min(clip.total - 1, first + long), lineups: [], tracking: null, items: [], freezes: [], thumb: '',
    }
    this.edit((p) => ({ ...p, clips: p.clips.flatMap((c) => (c.id === clip.id ? [c, next] : [c])) }))
    void this.openClip(next.id)
  }
  removeClip(id: string): void {
    const { project, current } = this.store.get()
    const i = project.clips.findIndex((c) => c.id === id)
    const next = project.clips[i + 1] ?? project.clips[i - 1]
    if (this.store.get().job?.clip === id) this.stopJob()
    if (current === id) this.store.set({ current: next?.id ?? null })
    this.edit((p) => ({ ...p, clips: p.clips.filter((c) => c.id !== id) }))
    if (current === id) void this.openClip(next?.id ?? null)
    this.say('Clip removed. Undo brings it back.')
  }
  moveClip(id: string, by: number): void {
    this.edit((p) => {
      const i = p.clips.findIndex((c) => c.id === id)
      const j = i + by
      if (j < 0 || j >= p.clips.length) return p
      const clips = [...p.clips]
      ;[clips[i], clips[j]] = [clips[j]!, clips[i]!]
      return { ...p, clips }
    })
  }

  /** Starts again with the clips that come with Pundit. */
  async reset(): Promise<void> {
    try {
      await this.replace(await demoProject(BASE), new Map())
    } catch (e) {
      this.say(message(e), true)
    }
  }
  newProject(): void {
    void this.replace({ ...empty, name: 'Untitled' }, new Map())
  }
  private async replace(project: Project, videos: ReadonlyMap<string, Blob>): Promise<void> {
    if (this.store.get().tour !== null) await this.endTour()
    this.stopJob()
    for (const id of await storage.fileIds().catch(() => [])) await storage.dropFile(id)
    for (const [id, blob] of videos) await storage.keepFile(id, blob)
    this.past = []
    this.future = []
    this.store.set({ project, canUndo: false, canRedo: false, glances: {} })
    await this.keep()
    await this.openClip(project.clips[0]?.id ?? null)
  }
  async saveFile(withVideos: boolean): Promise<void> {
    const { project } = this.store.get()
    const videos = new Map<string, { name: string; blob: Blob }>()
    if (withVideos)
      for (const c of project.clips) {
        if (c.source.kind !== 'file' || videos.has(c.source.file)) continue
        const from = await this.videoOf(c, true).catch(() => 'missing' as const)
        if (typeof from === 'string') {
          this.say(`Couldn’t include ${c.source.name}, because Pundit can’t open it. Open that clip first.`, true)
          return
        }
        videos.set(c.source.file, { name: c.source.name, blob: from })
      }
    save(storage.toFile(project, videos), `${fileName(project.name)}.pundit`)
  }
  async openFile(file: Blob): Promise<void> {
    try {
      const { project, videos } = await storage.fromFile(file)
      // The demo clips live wherever this copy of Pundit is, not where the file was saved.
      const clips = project.clips.map((c) => (c.source.kind === 'demo' ? { ...c, source: { kind: 'demo' as const, url: `${BASE}clips/${c.source.url.split('/').at(-1)}` }, thumb: `${BASE}clips/${c.thumb.split('/').at(-1)}` } : c))
      await this.replace({ ...project, clips }, videos)
      this.say(`Opened ${project.name}.`)
    } catch (e) {
      this.say(message(e), true)
    }
  }

  // ---- Modes and what is on screen

  setMode(mode: Mode): void {
    const { clip } = this
    this.finishDraft()
    this.store.set({ mode, selected: null, lining: null, shown: [], live: [] })
    if (clip) this.player.refresh(clip, mode === 'make')
    if (mode === 'make' && clip) this.player.seekTime(timeOf(clip, this.player.store.get().frame))
  }
  setTool(tool: Tool): void {
    this.finishDraft()
    this.store.set({ tool, selected: null, typing: null })
  }
  /** Next prepared drawing on, in Present. */
  next(): void {
    const { shown } = this.store.get()
    const next = this.clip?.items.find((i) => !shown.includes(i.id))
    if (next) this.toggleShown(next.id)
  }
  toggleShown(id: string): void {
    const { shown } = this.store.get()
    this.appeared.set(id, performance.now())
    this.store.set({ shown: shown.includes(id) ? shown.filter((s) => s !== id) : [...shown, id] })
  }
  clear(): void {
    const { mode, draft } = this.store.get()
    if (mode === 'present') this.store.set({ live: [], shown: [], draft: null })
    else if (draft) this.store.set({ draft: null })
    else if (this.clip?.items.length) this.editClip((c) => ({ ...c, items: [] }))
  }
  /** Adds what was drawn live to the clip's own drawings. */
  keepLive(): void {
    const { live, shown } = this.store.get()
    if (!live.length) return
    this.editClip((c) => ({ ...c, items: [...c.items, ...live] }))
    this.store.set({ live: [], shown: [...shown, ...live.map((i) => i.id)] })
    this.say(`Kept ${count(live.length, 'drawing')} with this clip.`)
  }

  add(item: Item): void {
    this.appeared.set(item.id, performance.now())
    const { mode, live } = this.store.get()
    if (mode === 'present') this.store.set({ live: [...live, item] })
    else this.editClip((c) => ({ ...c, items: [...c.items, item] }))
  }
  /** Changes a drawing wherever it is kept. */
  change(id: string, change: (i: Item) => Item, key = ''): void {
    const { live } = this.store.get()
    if (live.some((i) => i.id === id)) this.store.set({ live: live.map((i) => (i.id === id ? change(i) : i)) })
    else this.editClip((c) => ({ ...c, items: c.items.map((i) => (i.id === id ? change(i) : i)) }), key)
  }
  remove(id: string): void {
    const { live } = this.store.get()
    if (live.some((i) => i.id === id)) this.store.set({ live: live.filter((i) => i.id !== id), selected: null })
    else this.editClip((c) => ({ ...c, items: c.items.filter((i) => i.id !== id) }))
  }
  /** Finishes a shape made by tapping points. */
  finishDraft(): void {
    const { draft } = this.store.get()
    if (!draft) return
    const least = draft.kind === 'area' ? 3 : 2
    this.store.set({ draft: null })
    if (Math.max(draft.points.length, draft.follow.length) >= least) this.add(draft)
  }

  camera(frame = this.player.store.get().frame): Mat3 | null {
    return this.clip && cameraAt(this.clip, frame)
  }
  people(): { at: Pt; height: number; width: number; seen: boolean; path: number | null }[] {
    const { clip } = this
    if (!clip) return []
    const { frame } = this.player.store.get()
    const tracked = peopleAt(clip.tracking, frame)
    return tracked.length ? tracked : (this.store.get().glances[`${clip.id}:${frame}`]?.people ?? []).map((p) => ({ ...p, path: null }))
  }

  visible(): Shown[] {
    const s = this.store.get()
    const { clip } = this
    if (!clip) return []
    const now = performance.now()
    const age = (i: Item) => (now - (this.appeared.get(i.id) ?? 0)) / 1000
    const extra = s.draft ? [{ item: s.draft, age: 9 }] : []
    const typing = s.typing ? [{ item: { ...s.typing, text: s.typing.text || '…' }, age: 9 }] : []
    if (s.mode === 'make') return [...shownAt(clip.items, this.player.store.get().time), ...extra, ...typing]
    if (s.mode === 'prepare') return [...clip.items.map((item) => ({ item, age: 9 })), ...extra, ...typing]
    // In the order they came on.
    const on = s.shown.flatMap((id) => clip.items.find((i) => i.id === id) ?? [])
    return [...[...on, ...s.live].map((item) => ({ item, age: age(item) })), ...extra, ...typing]
  }

  attach(canvas: HTMLCanvasElement): () => void {
    try {
      this.compositor = new Compositor(canvas)
    } catch (e) {
      this.say(message(e), true)
      return () => {}
    }
    const lost = (e: Event) => e.preventDefault()
    const back = () => {
      this.compositor = new Compositor(canvas)
      this.draw()
    }
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', back)
    this.draw()
    return () => {
      canvas.removeEventListener('webglcontextlost', lost)
      canvas.removeEventListener('webglcontextrestored', back)
      this.compositor = null
    }
  }
  private painted = ''
  /** Redraws on the next screen refresh, and keeps going while something is still appearing. */
  draw(): void {
    if (this.drawing) return
    this.drawing = requestAnimationFrame(() => {
      this.drawing = 0
      const { clip, compositor } = this
      if (!clip || !compositor) return
      const { project, glances, lining } = this.store.get()
      const { frame } = this.player.store.get()
      const picture = this.frames?.peek(frame) ?? null
      // Never show drawings over the wrong picture. Hold the last whole one until this frame is ready.
      if (!picture && this.painted === clip.id) return
      const shown = lining || !picture ? [] : this.visible()
      compositor.render(sceneOf(clip, frame, picture, shown, project.look, glances[`${clip.id}:${frame}`] ?? null))
      this.painted = picture ? clip.id : ''
      if (picture) this.output.show(compositor.canvas)
      if (shown.some((s) => s.age < 0.5) && this.store.get().mode === 'present') this.draw()
    })
  }

  // ---- Lining up the pitch

  startLining(): void {
    const { clip } = this
    if (!clip) return
    this.player.pause()
    this.finishDraft()
    const { frame } = this.player.store.get()
    const sport = clip.sport ?? 'football'
    const size = clip.size ?? sports[sport].size
    const now = this.camera(frame)
    const h = clip.height / clip.width
    // Start from what is already there, if anything, so a small slip only needs a small fix.
    const inView = now ? sports[sport].landmarks(size).map((l) => ({ id: l.id, at: apply(now, l.at) })).filter((m) => m.at[0] > 0.02 && m.at[0] < 0.98 && m.at[1] > 0.02 && m.at[1] < h - 0.02) : []
    this.store.set({ lining: { frame, sport, size, view: now ? viewOf(now, size, sports[sport]) : sports[sport].view, marks: spread(inView, 6), active: null, rough: null, snapped: null, snap: true }, selected: null })
    this.relined()
  }
  setLining(change: Partial<Lining>): void {
    const { lining } = this.store.get()
    if (!lining) return
    const next = { ...lining, ...change }
    if (change.sport && change.sport !== lining.sport) {
      next.size = sports[change.sport].size
      next.view = sports[change.sport].view
      next.marks = []
      next.active = null
    }
    this.store.set({ lining: next })
    this.relined()
  }
  mark(id: string, at: Pt): void {
    const { lining } = this.store.get()
    if (!lining) return
    this.setLining({ active: null, marks: [...lining.marks.filter((m) => m.id !== id), { id, at }] })
  }
  private lineTurn = 0
  private relined(): void {
    const { lining } = this.store.get()
    if (!lining) return
    const spots = new Map(sports[lining.sport].landmarks(lining.size).map((l) => [l.id, l.at]))
    const marks = lining.marks.filter((m) => spots.has(m.id))
    const { clip } = this
    const rough = lineUp(sports[lining.sport], marks.map((m) => spots.get(m.id)!), marks.map((m) => m.at), 1, clip ? clip.height / clip.width : 9 / 16)
    this.store.set({ lining: { ...lining, rough, snapped: null } })
    const turn = ++this.lineTurn
    if (!rough || !lining.snap || !canSnap(lining)) return
    // Wait for dragging to stop.
    setTimeout(async () => {
      if (turn !== this.lineTurn) return
      const picture = this.frames?.peek(lining.frame)
      if (!picture) return
      try {
        const s = await quick.ask<'snap'>({ type: 'snap', image: await createImageBitmap(picture), h: rough, pitch: { sport: lining.sport, size: lining.size } })
        const now = this.store.get().lining
        if (turn !== this.lineTurn || !now) return
        // Only trust it if it found lines, and didn't wander off to different ones.
        const moved = Math.max(...marks.map((m) => Math.hypot(...minus(apply(s.h, spots.get(m.id)!), m.at))))
        this.store.set({ lining: { ...now, snapped: s.fit > 0.45 && s.seen > 20 && moved < 0.03 ? { h: s.h, fit: s.fit } : null } })
      } catch (e) {
        console.warn(e)
      }
    }, 150)
  }
  finishLining(): void {
    const { lining } = this.store.get()
    const { clip } = this
    const h = lining && (lining.snap && lining.snapped ? lining.snapped.h : lining.rough)
    if (!lining || !h || !clip) return
    const had = clip.tracking
    const changed = clip.sport !== lining.sport || clip.size?.length !== lining.size.length || clip.size.width !== lining.size.width
    // Line-ups for another pitch no longer mean anything.
    const others = changed ? [] : clip.lineups.filter((l) => l.frame !== lining.frame)
    this.editClip((c) => ({ ...c, sport: lining.sport, size: lining.size, lineups: [...others, { frame: lining.frame, h }], tracking: changed ? null : c.tracking }))
    this.store.set({ lining: null })
    if (had) void this.track()
    else void this.glance()
  }
  cancelLining(): void {
    this.lineTurn++
    this.store.set({ lining: null })
  }

  /** Finds the players on the one frame that was lined up, so drawings go behind them before any tracking. */
  private async glance(): Promise<void> {
    const { clip } = this
    const { frame } = this.player.store.get()
    const h = this.camera(frame)
    const picture = this.frames?.peek(frame)
    if (!clip?.sport || !clip.size || !h || !picture) return
    try {
      const { look } = await quick.ask<'look'>({ type: 'look', image: await createImageBitmap(picture), h, pitch: { sport: clip.sport, size: clip.size } })
      this.store.set({ glances: { ...this.store.get().glances, [`${clip.id}:${frame}`]: look } })
    } catch (e) {
      console.warn(e)
    }
  }

  async track(): Promise<void> {
    const { clip } = this
    if (!clip?.sport || !clip.size || !clip.lineups.length) return
    if (this.store.get().job) this.stopJob()
    if ((clip.last - clip.first) / clip.fps > MOST_TRACKED) {
      this.say(`Clips can be tracked up to ${MOST_TRACKED} seconds. Shorten this one first.`, true)
      return
    }
    const report = (stage: string, share: number) => this.store.set({ job: { kind: 'track', clip: clip.id, stage, share } })
    report('Following the camera', 0)
    try {
      const video = await this.videoOf(clip, true)
      if (video === 'ask' || video === 'missing') throw new Error('Open this clip’s video first.')
      const source = clip.source.kind === 'demo' ? clip.source.url : clip.source.file
      const { tracking, byColour } = await slow.ask<'track'>(
        {
          type: 'track', key: [source, clip.first, clip.last].join('|'), video, first: clip.first, last: clip.last,
          lineups: clip.lineups.filter((l) => l.frame >= clip.first && l.frame <= clip.last).map((l) => [l.frame, l.h]), pitch: { sport: clip.sport, size: clip.size },
        },
        (p) => report({ camera: 'Following the camera', model: inWords('Loading the player finder', clip.sport), players: inWords('Finding the players', clip.sport) }[p.stage], p.stage === 'camera' ? p.share * 0.35 : 0.35 + p.share * 0.65),
      )
      const done = unpack(tracking)
      this.store.set({ job: null })
      this.editClip((c) => ({ ...c, tracking: done, items: c.items.map((i) => ({ ...i, follow: i.follow.map((f) => ({ anchors: f.anchors.map((a) => reattach(done, a)) })) })) }), '', clip.id)
      const lost = done.camera.filter((c) => !c).length
      this.say(
        [
          lost ? `Tracked all but ${count(lost, 'frame')}. Line up the pitch on one of the missing frames to fill them in.` : 'Tracked the whole clip.',
          byColour && inWords('The player finder didn’t load, so players were found by colour, which is less reliable.', clip.sport),
        ].filter(Boolean).join(' '),
        lost > 0 || byColour,
      )
    } catch (e) {
      this.store.set({ job: null })
      if (!(e instanceof Cancelled)) this.say(`Tracking didn’t finish. ${message(e)}`, true)
    }
  }
  stopJob(): void {
    slow.stop()
    this.stopExport?.abort()
    this.store.set({ job: null })
  }

  // ---- Making a finished clip

  trimTo(which: 'first' | 'last', frame = this.player.store.get().frame): void {
    const { clip } = this
    if (!clip) return
    const next = which === 'first' ? trim(clip, frame, clip.last) : trim(clip, clip.first, frame)
    this.editClip(() => next, `trim-${which}`)
    this.player.seek(which === 'first' ? next.first : next.last)
  }
  freeze(frame: number, seconds: number, key = ''): void {
    this.editClip((c) => setFreeze(c, frame, seconds), key)
  }
  async export(): Promise<void> {
    const { clip, frames } = this
    if (!clip || !frames || this.store.get().job) return
    this.player.pause()
    const stop = (this.stopExport = new AbortController())
    const report = (share: number) => this.store.set({ job: { kind: 'export', clip: clip.id, stage: 'Making the video', share } })
    report(0)
    try {
      await document.fonts.load('700 30px "Archivo Variable"').catch(() => {})
      const own = await openVideo((await this.videoOf(clip, true)) as Blob)
      try {
        const { project, glances } = this.store.get()
        const blob = await exportClip(clip, own, project.look, (f) => glances[`${clip.id}:${f}`] ?? null, report, stop.signal)
        save(blob, `${fileName(clip.name)}.mp4`)
        this.say(`Saved ${fileName(clip.name)}.mp4 to your downloads.`)
      } finally {
        own.close()
      }
    } catch (e) {
      if (!stop.signal.aborted) this.say(`The video wasn’t made. ${message(e)}`, true)
    } finally {
      if (this.stopExport === stop) this.store.set({ job: null })
    }
  }

  openOutput(): void {
    void this.output.open().then((ok) => {
      this.store.set({ output: ok })
      if (!ok) this.say('The browser blocked the output window. Allow pop-ups for this site and try again.', true)
      this.painted = ''
      this.draw()
    })
  }
}

export const clipOf = (s: State): Clip | null => s.project.clips.find((c) => c.id === s.current) ?? null

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Whether someone has already taken the tour or turned it down. Blocked storage counts as no. */
function toured(): boolean {
  try {
    return localStorage.getItem('pundit-toured') !== null
  } catch {
    return false
  }
}
function rememberTour(): void {
  try {
    localStorage.setItem('pundit-toured', 'yes')
  } catch {
    // It will be offered again next time.
  }
}
const minus = (a: Pt, b: Pt): [number, number] => [a[0] - b[0], a[1] - b[1]]
export const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`

/** Picks points as far apart as possible. */
function spread(marks: Mark[], most: number): Mark[] {
  const rest = [...marks]
  const out = rest.splice(0, 1)
  while (rest.length && out.length < most) {
    const far = rest.map((m) => Math.min(...out.map((o) => Math.hypot(...minus(m.at, o.at)))))
    out.push(...rest.splice(far.indexOf(Math.max(...far)), 1))
  }
  return out
}

/** Paths get new numbers when a clip is tracked again, so find whoever is standing in the same place. */
function reattach(tracking: NonNullable<Clip['tracking']>, a: { frame: number; path: number | null; at: Pt }) {
  const near = peopleAt(tracking, a.frame).map((p) => ({ p, d: Math.hypot(...minus(p.at, a.at)) })).sort((x, y) => x.d - y.d)[0]
  return near && near.d < 2 ? { frame: a.frame, path: near.p.path, at: near.p.at } : { ...a, path: null }
}
