/** Makes a finished video file, one exact frame at a time. */
import { BufferTarget, CanvasSource, getFirstEncodableVideoCodec, Mp4OutputFormat, Output, QUALITY_HIGH } from 'mediabunny'
import { Compositor } from '../draw/compositor.ts'
import type { Clip, Look } from '../model.ts'
import { sceneOf, shownAt, type Glance } from '../scene.ts'
import { frameAt, lengthOf } from '../timeline.ts'
import type { Frames } from './frames.ts'

export async function exportClip(
  clip: Clip,
  frames: Frames,
  look: Look,
  glance: (frame: number) => Glance | null,
  progress: (share: number) => void,
  signal: AbortSignal,
): Promise<Blob> {
  // H.264 plays everywhere. Some browsers can only make the others.
  const codec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width: clip.width, height: clip.height })
  if (!codec) throw new Error('This browser can’t make video files. Chrome and Edge can.')
  const draw = new Compositor()
  draw.canvas.width = clip.width
  draw.canvas.height = clip.height
  const target = new BufferTarget()
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target })
  const source = new CanvasSource(draw.canvas, { codec, bitrate: QUALITY_HIGH, keyFrameInterval: 2 })
  output.addVideoTrack(source, { frameRate: clip.fps })
  let picture: ImageBitmap | null = null
  try {
    await output.start()
    const total = Math.round(lengthOf(clip) * clip.fps)
    const from = frames.decode(Array.from({ length: clip.last - clip.first + 1 }, (_, i) => clip.first + i))
    let have = clip.first - 1
    for (let n = 0; n < total; n++) {
      signal.throwIfAborted()
      const time = (n + 0.25) / clip.fps
      const { frame } = frameAt(clip, time)
      while (have < frame) {
        const next = await from.next()
        have++
        if (next.done) break
        if (next.value) {
          picture?.close()
          picture = next.value
        }
      }
      draw.render(sceneOf(clip, frame, picture, shownAt(clip.items, time), look, glance(frame)))
      await source.add(n / clip.fps, 1 / clip.fps)
      if (n % 5 === 0) progress(n / total)
    }
    await from.return(undefined)
    await output.finalize()
    return new Blob([target.buffer!], { type: 'video/mp4' })
  } catch (e) {
    if (output.state !== 'finalized') await output.cancel().catch(() => {})
    throw e
  } finally {
    picture?.close()
    draw.dispose()
  }
}

export function save(blob: Blob, name: string): void {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
}

export const fileName = (text: string): string => text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'clip'
