/** Exact video frames. Frame n is the picture showing n/fps seconds in, whatever the file's own timing. */
import { ALL_FORMATS, BlobSource, Input, UrlSource, VideoSampleSink } from 'mediabunny'

export interface VideoInfo {
  fps: number
  width: number
  height: number
  total: number
}

const LONG_SIDE = 1920
const usual = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 100, 119.88, 120]

export class VideoError extends Error {}

export async function openVideo(from: Blob | string): Promise<Frames> {
  if (!('VideoDecoder' in globalThis)) throw new VideoError('This browser is too old to open video frame by frame. Update it, or use Chrome or Edge.')
  const input = new Input({ formats: ALL_FORMATS, source: typeof from === 'string' ? new UrlSource(from) : new BlobSource(from) })
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track) throw new VideoError('There is no video in this file.')
    if (!(await track.canDecode())) {
      const codec = (await track.getCodec()) ?? 'unknown'
      const hint = codec === 'hevc' ? 'This is an HEVC video, which this browser can’t play. iPhones record these.' : `This browser can’t play this kind of video (${codec}).`
      throw new VideoError(`${hint} Convert it to an H.264 MP4 and try again.`)
    }
    const [stats, start, duration, w, h] = await Promise.all([track.computePacketStats(120), track.getFirstTimestamp(), track.computeDuration(), track.getDisplayWidth(), track.getDisplayHeight()])
    const measured = Math.max(1, Math.min(120, stats.averagePacketRate))
    // Phones vary their frame rate a little. Settle on the usual one nearby.
    const fps = usual.find((f) => Math.abs(f - measured) / f < 0.004) ?? Number(measured.toFixed(3))
    const k = Math.min(1, LONG_SIDE / Math.max(w, h))
    const even = (n: number) => Math.round((n * k) / 2) * 2
    return new Frames(input, new VideoSampleSink(track), start, { fps, width: even(w), height: even(h), total: Math.max(2, Math.round((duration - start) * fps)) })
  } catch (e) {
    input.dispose()
    if (e instanceof VideoError) throw e
    throw new VideoError('Pundit can’t read this file. It opens MP4, MOV and WebM videos.')
  }
}

export class Frames {
  readonly info: VideoInfo
  private cache = new Map<number, ImageBitmap>()
  private limit: number
  private wanted: { frame: number; back: boolean } | null = null
  private running = false
  private closed = false
  private failed = 0
  private input: Input
  private sink: VideoSampleSink
  private start: number
  /** Called whenever another frame is ready. */
  onReady: (frame: number) => void = () => {}

  constructor(input: Input, sink: VideoSampleSink, start: number, info: VideoInfo) {
    this.input = input
    this.sink = sink
    this.start = start
    this.info = info
    // About 400 MB of pictures.
    this.limit = Math.max(24, Math.min(160, Math.floor(4e8 / (info.width * info.height * 4))))
  }

  /** Half a frame in, so rounding can't land on the one before. */
  private time = (frame: number) => this.start + (frame + 0.5) / this.info.fps

  peek(frame: number): ImageBitmap | null {
    const b = this.cache.get(frame)
    if (!b) return null
    // Most recently used goes last.
    this.cache.delete(frame)
    this.cache.set(frame, b)
    return b
  }

  /** Asks for a frame and the ones after it, or before it when going backwards. */
  want(frame: number, back = false): void {
    this.wanted = { frame, back }
    if (!this.running) void this.run()
  }

  /** The next stretch that is missing around where someone is looking. */
  private next(): [number, number] | null {
    const w = this.wanted
    if (!w) return null
    const { total } = this.info
    const reach = Math.min(16, Math.floor(this.limit / 3))
    if (!this.cache.has(w.frame) && !w.back) return [w.frame, Math.min(total - 1, w.frame + reach)]
    if (w.back) {
      for (let f = w.frame; f >= Math.max(0, w.frame - reach); f--) if (!this.cache.has(f)) return [Math.max(0, f - reach), f]
      return null
    }
    for (let f = w.frame; f <= Math.min(total - 1, w.frame + reach); f++) if (!this.cache.has(f)) return [f, Math.min(total - 1, f + reach)]
    return null
  }

  private async run(): Promise<void> {
    this.running = true
    try {
      for (let span = this.next(); span && !this.closed && this.failed < 3; span = this.next()) {
        const [from, to] = span
        const list = Array.from({ length: to - from + 1 }, (_, i) => from + i)
        let i = 0
        for await (const picture of this.decode(list)) {
          const f = list[i++]!
          if (picture) this.keep(f, picture)
          const w = this.wanted
          // Stop early if they have moved somewhere else.
          if (this.closed || (w && !this.cache.has(w.frame) && (w.frame < from || w.frame > to))) break
        }
        this.failed = i ? 0 : this.failed + 1
      }
    } catch (e) {
      if (!this.closed) console.error(e)
    } finally {
      this.running = false
    }
  }

  private keep(frame: number, picture: ImageBitmap): void {
    this.cache.get(frame)?.close()
    this.cache.delete(frame)
    this.cache.set(frame, picture)
    for (const [f, b] of this.cache) {
      if (this.cache.size <= this.limit) break
      if (Math.abs(f - (this.wanted?.frame ?? f)) < 3) continue
      this.cache.delete(f)
      b.close()
    }
    this.onReady(frame)
  }

  /** Decodes frames in order without keeping them. Frame numbers must go up. */
  async *decode(list: readonly number[]): AsyncGenerator<ImageBitmap | null> {
    let last: ImageBitmap | null = null
    for await (const sample of this.sink.samplesAtTimestamps(list.map(this.time))) {
      if (!sample) {
        yield last && (await createImageBitmap(last))
        continue
      }
      const frame = sample.toVideoFrame()
      sample.close()
      try {
        const { width, height } = this.info
        last = await createImageBitmap(frame, frame.displayWidth > width ? { resizeWidth: width, resizeHeight: height, resizeQuality: 'medium' } : {})
      } finally {
        frame.close()
      }
      yield last
    }
  }

  async one(frame: number): Promise<ImageBitmap> {
    for await (const b of this.decode([frame])) if (b) return b
    throw new VideoError('That frame can’t be read.')
  }

  close(): void {
    this.closed = true
    for (const b of this.cache.values()) b.close()
    this.cache.clear()
    this.input.dispose()
  }
}
