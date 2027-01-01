/** Does the slow work away from the screen: following the camera, finding players and snapping a line-up to the lines. */
import type { InferenceSession } from 'onnxruntime-web'
import { apply, inv, type Mat3 } from '../pitch/geometry.ts'
import { sports, type PitchSize, type SportId } from '../pitch/sports.ts'
import { pack, type PackedTracking, type PersonAt, type TurfColour } from '../model.ts'
import { download } from '../fetch.ts'
import { openVideo, type Frames } from '../video/frames.ts'
import { buildTracking, fromPicture, solveCamera, Surveyor, toPicture, WORK_WIDTH, type Survey } from './clip.ts'
import { toGrey, type Rgba } from './image.ts'
import { ridges, snap } from './lines.ts'
import { findFigures, toPlayers } from './model.ts'
import { findPlayers, findTurf, groundOf, type Ground, type Player, type Turf } from './players.ts'

export interface Pitch {
  sport: SportId
  size: PitchSize
}
export type Ask =
  | { type: 'track'; key: string; video: Blob | string; first: number; last: number; lineups: [number, Mat3][]; pitch: Pitch }
  | { type: 'look'; image: ImageBitmap; h: Mat3; pitch: Pitch }
  | { type: 'snap'; image: ImageBitmap; h: Mat3; pitch: Pitch }
export interface Look {
  people: PersonAt[]
  turf: TurfColour
}
export type Answer =
  | { id: number; type: 'progress'; stage: 'camera' | 'model' | 'players'; share: number }
  | { id: number; type: 'track'; tracking: PackedTracking; byColour: boolean }
  | { id: number; type: 'look'; look: Look }
  | { id: number; type: 'snap'; h: Mat3; fit: number; seen: number }
  | { id: number; type: 'error'; message: string }

const post = (a: Answer) => self.postMessage(a)

let canvas: OffscreenCanvas | null = null
function pixels(image: ImageBitmap): Rgba {
  const height = Math.round((WORK_WIDTH * image.height) / image.width)
  if (canvas?.height !== height) canvas = new OffscreenCanvas(WORK_WIDTH, height)
  const c = canvas.getContext('2d', { willReadFrequently: true })!
  c.imageSmoothingQuality = 'high'
  c.drawImage(image, 0, 0, WORK_WIDTH, height)
  image.close()
  return { width: WORK_WIDTH, height, data: c.getImageData(0, 0, WORK_WIDTH, height).data }
}

type Finder = (image: Rgba, h: Mat3, ground: Ground, turf: Turf) => Promise<Player[]>
let finder: Promise<{ find: Finder; byColour: boolean }> | null = null

/** Uses the model, on the graphics card if possible. If it can't be loaded, falls back to finding players by colour. */
function getFinder() {
  finder ??= (async () => {
    try {
      const ort = await import('onnxruntime-web/webgpu')
      ort.env.wasm.numThreads = 1
      ort.env.logLevel = 'error'
      const url = new URL(`${import.meta.env.BASE_URL}models/yolox_nano.onnx`, import.meta.env.DEV ? self.location.origin : new URL('../', self.location.href)).href
      const response = await download(url)
      const bytes = await response.arrayBuffer()
      const gpu = 'gpu' in navigator && (await (navigator as unknown as { gpu: { requestAdapter: () => Promise<unknown> } }).gpu.requestAdapter().catch(() => null))
      let session: InferenceSession | null = null
      if (gpu) session = await ort.InferenceSession.create(bytes.slice(0), { executionProviders: ['webgpu'] }).catch(() => null)
      session ??= await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] })
      const ready = session
      return { byColour: false, find: async (image: Rgba, h: Mat3, ground: Ground, turf: Turf) => toPlayers(await findFigures(ready, ort, image, ground.follows), image, h, ground, turf) }
    } catch (e) {
      console.warn('Finding players by colour instead of with the model.', e)
      return { byColour: true, find: async (image: Rgba, h: Mat3, ground: Ground, turf: Turf) => findPlayers(image, h, ground, turf) }
    }
  })()
  return finder
}

let kept: { key: string; survey: Survey } | null = null

async function track(id: number, ask: Extract<Ask, { type: 'track' }>): Promise<void> {
  const ground = groundOf(sports[ask.pitch.sport], ask.pitch.size)
  let frames: Frames | null = null
  try {
    frames = await openVideo(ask.video)
    const { fps } = frames.info
    const list = Array.from({ length: ask.last - ask.first + 1 }, (_, i) => ask.first + i)
    if (kept?.key !== ask.key) {
      const s = new Surveyor()
      let n = 0
      for await (const image of frames.decode(list)) {
        if (!image) break
        s.add(pixels(image))
        if (++n % 5 === 0) post({ id, type: 'progress', stage: 'camera', share: n / list.length })
      }
      kept = { key: ask.key, survey: s.survey }
    }
    const camera = solveCamera(kept.survey, new Map(ask.lineups.map(([f, h]) => [f - ask.first, h])), ground)
    post({ id, type: 'progress', stage: 'model', share: 0 })
    const { find, byColour } = await getFinder()
    // About eight looks a second is enough to keep up with a sprint.
    const every = Math.max(1, Math.round(fps / 8.3))
    const looks = list.filter((_, i) => i % every === 0)
    const players: Player[][] = list.map(() => [])
    let turf: Turf | null = null
    let n = 0
    for await (const image of frames.decode(looks)) {
      const i = looks[n]! - ask.first
      const c = camera[i]
      if (image && c) {
        const rgba = pixels(image)
        const h = fromPicture(c.h)
        if (!turf || n % 8 === 0) turf = findTurf(rgba, h, ground)
        players[i] = await find(rgba, h, ground, turf)
      } else image?.close()
      post({ id, type: 'progress', stage: 'players', share: ++n / looks.length })
    }
    post({ id, type: 'track', byColour, tracking: pack(buildTracking(ask.first, camera, players, fps, every, turf)) })
  } finally {
    frames?.close()
  }
}

async function look(id: number, ask: Extract<Ask, { type: 'look' }>): Promise<void> {
  const image = pixels(ask.image)
  const ground = groundOf(sports[ask.pitch.sport], ask.pitch.size)
  const h = fromPicture(ask.h)
  const turf = findTurf(image, h, ground)
  const { find } = await getFinder()
  const back = inv(h)
  const people = (await find(image, h, ground, turf)).map((p) => ({ at: apply(back, p.foot), height: p.height / WORK_WIDTH, width: p.width / WORK_WIDTH, seen: true }))
  post({ id, type: 'look', look: { people, turf } })
}

let queue: Promise<void> = Promise.resolve()
self.onmessage = ({ data }: MessageEvent<Ask & { id: number }>) => {
  const { id } = data
  const work = async () => {
    try {
      if (data.type === 'track') await track(id, data)
      else if (data.type === 'look') await look(id, data)
      else {
        const { level } = sports[data.pitch.sport]
        const s = snap(fromPicture(data.h), ridges(toGrey(pixels(data.image))), sports[data.pitch.sport].markings(data.pitch.size), { reach: 9, steps: 12, hold: 0.02, ...(level && { level: 'fresh' }) })
        post({ id, type: 'snap', h: toPicture(s.h), fit: s.fit, seen: s.seen })
      }
    } catch (e) {
      console.error(e)
      post({ id, type: 'error', message: e instanceof Error ? e.message : String(e) })
    }
  }
  queue = queue.then(work)
}
