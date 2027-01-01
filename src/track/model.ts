/** Finds people, or horses and their riders, with YOLOX-nano, a small detection model trained on photographs. */
import type { InferenceSession, Tensor } from 'onnxruntime-web'
import { apply, inv, type Mat3 } from '../pitch/geometry.ts'
import type { Rgba } from './image.ts'
import { bodies, inPlay, shirtColour, sizeAt, type Ground, type Player, type Turf } from './players.ts'

const T = 416
const OVERLAP = 60
const LEAST = 0.2
/** How much of a horse and rider's usual height counts as more than a person: 2.1 m. */
const MOUNTED = 2.1 / bodies.horses.tall

export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
  score: number
  /** Found as a person with no horse. In dressage that is either someone on foot, or a horse and rider seen head-on. */
  alone?: true
}
/** The parts of the ONNX runtime used here, so it can be loaded differently in the browser and in Node. */
export interface Runtime {
  Tensor: new (type: 'float32', data: Float32Array, dims: number[]) => Tensor
}

/** Evenly spread squares that cover a length. */
function starts(length: number): number[] {
  const n = Math.max(1, Math.ceil((length - OVERLAP) / (T - OVERLAP)))
  return Array.from({ length: n }, (_, i) => Math.max(0, Math.round((i * (length - T)) / Math.max(1, n - 1))))
}

/** Where the model keeps its score for each. They are numbers 0 and 17 in the COCO list it was trained on. */
const PERSON = 5
const HORSE = 5 + 17

export async function findFigures(session: InferenceSession, ort: Runtime, { width, height, data }: Rgba, follows: Ground['follows']): Promise<Box[]> {
  const people: Box[] = []
  const horses: Box[] = []
  const input = new Float32Array(3 * T * T)
  for (const ty of starts(height))
    for (const tx of starts(width)) {
      input.fill(114)
      for (let y = 0; y < Math.min(T, height - ty); y++)
        for (let x = 0; x < Math.min(T, width - tx); x++) {
          const i = ((y + ty) * width + x + tx) * 4
          const o = y * T + x
          // The model expects blue, green, red.
          input[o] = data[i + 2]!
          input[T * T + o] = data[i + 1]!
          input[2 * T * T + o] = data[i]!
        }
      const result = await session.run({ [session.inputNames[0]!]: new ort.Tensor('float32', input, [1, 3, T, T]) })
      const out = result[session.outputNames[0]!]!.data as Float32Array
      let k = 0
      for (const stride of [8, 16, 32])
        for (let gy = 0; gy < T / stride; gy++)
          for (let gx = 0; gx < T / stride; gx++, k += 85) {
            const [person, horse] = [out[k + 4]! * out[k + PERSON]!, follows === 'horses' ? out[k + 4]! * out[k + HORSE]! : 0]
            if (person < LEAST && horse < LEAST) continue
            const [cx, cy] = [(out[k]! + gx) * stride + tx, (out[k + 1]! + gy) * stride + ty]
            const [w, h] = [Math.exp(out[k + 2]!) * stride, Math.exp(out[k + 3]!) * stride]
            const box = { x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 }
            if (person >= LEAST) people.push({ ...box, score: person })
            if (horse >= LEAST) horses.push({ ...box, score: horse })
          }
    }
  return follows === 'horses' ? withRiders(strongest(horses), strongest(people)) : strongest(people)
}

/** Stretches the box round each horse to take in whoever is on it. Anyone left over is marked as alone. */
export function withRiders(horses: readonly Box[], people: readonly Box[]): Box[] {
  const riding = new Set<Box>()
  const mounted = horses.map((h) => {
    const rider = people.find((p) => p.y0 < h.y0 && p.y1 < h.y1 + (h.y1 - h.y0) * 0.1 && p.x0 > h.x0 - (h.x1 - h.x0) * 0.2 && p.x1 < h.x1 + (h.x1 - h.x0) * 0.2 && overlap(h, p) > 0.15 * area(p))
    if (!rider) return h
    riding.add(rider)
    return { x0: Math.min(h.x0, rider.x0), y0: rider.y0, x1: Math.max(h.x1, rider.x1), y1: Math.max(h.y1, rider.y1), score: h.score }
  })
  // Horses keep well apart, so two boxes that share much of the same space are one horse found twice.
  const once: Box[] = []
  const others = people.filter((p) => !riding.has(p)).map((p) => ({ ...p, alone: true as const }))
  for (const b of [...mounted.sort((p, q) => q.score - p.score), ...others])
    if (!once.some((k) => overlap(b, k) > 0.5 * Math.min(area(b), area(k)))) once.push(b)
  return once
}

const area = (b: Box) => (b.x1 - b.x0) * (b.y1 - b.y0)
export function overlap(a: Box, b: Box): number {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)
  return w > 0 && h > 0 ? w * h : 0
}

/** Keeps the best of each group of boxes around the same person. */
export function strongest(boxes: readonly Box[]): Box[] {
  const kept: Box[] = []
  for (const b of [...boxes].sort((p, q) => q.score - p.score)) {
    const same = kept.some((k) => {
      const o = overlap(b, k)
      // The second test drops half a person cut off at the edge of a square.
      return o / (area(b) + area(k) - o) > 0.55 || o / area(b) > 0.8
    })
    if (!same) kept.push(b)
  }
  return kept
}

/** Drops anyone off the pitch or the wrong size, such as people in the crowd. */
export function toPlayers(boxes: readonly Box[], image: Rgba, h: Mat3, ground: Ground, turf: Turf): Player[] {
  const back = inv(h)
  return boxes.flatMap((b) => {
    const [tall, wide] = [b.y1 - b.y0, b.x1 - b.x0]
    const foot = [(b.x0 + b.x1) / 2, b.y1 - 0.03 * tall] as const
    if (!inPlay(apply(back, foot), ground)) return []
    const expected = bodies[ground.follows].tall * sizeAt(h, back, foot)[1]
    // Seen head-on, a horse and its rider look like one very tall person. Nobody on foot is that tall.
    if (tall < expected * (b.alone ? MOUNTED : 0.5) || tall > expected * 1.6) return []
    return [{ foot, height: tall, width: wide, colour: shirtColour(image, turf, foot[0], b.y1, tall, wide), score: b.score }]
  })
}
