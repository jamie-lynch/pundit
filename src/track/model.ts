/** Finds people with YOLOX-nano, a small detection model trained on photographs. */
import type { InferenceSession, Tensor } from 'onnxruntime-web'
import { apply, inv, type Mat3 } from '../pitch/geometry.ts'
import type { Rgba } from './image.ts'
import { inPlay, shirtColour, sizeAt, type Ground, type Player, type Turf } from './players.ts'

const T = 416
const OVERLAP = 60
const LEAST = 0.2

export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
  score: number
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

export async function findPeople(session: InferenceSession, ort: Runtime, { width, height, data }: Rgba): Promise<Box[]> {
  const found: Box[] = []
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
            const score = out[k + 4]! * out[k + 5]!
            if (score < LEAST) continue
            const [cx, cy] = [(out[k]! + gx) * stride + tx, (out[k + 1]! + gy) * stride + ty]
            const [w, h] = [Math.exp(out[k + 2]!) * stride, Math.exp(out[k + 3]!) * stride]
            found.push({ x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2, score })
          }
    }
  return strongest(found)
}

const area = (b: Box) => (b.x1 - b.x0) * (b.y1 - b.y0)
export function overlap(a: Box, b: Box): number {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)
  return w > 0 && h > 0 ? w * h : 0
}

/** Keeps the best of each group of boxes around the same person. */
export function strongest(boxes: Box[]): Box[] {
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
    const expected = 1.8 * sizeAt(h, back, foot)[1]
    if (tall < expected * 0.5 || tall > expected * 1.6) return []
    return [{ foot, height: tall, width: wide, colour: shirtColour(image, turf, foot[0], b.y1, tall, wide), score: b.score }]
  })
}
