/** Moves through a clip: playing, jogging and stepping. Waits for a frame that isn't ready instead of skipping it. */
import type { Clip } from './model.ts'
import { Store } from './store.ts'
import { frameAt, lengthOf, timeOf } from './timeline.ts'
import type { Frames } from './video/frames.ts'

export interface Position {
  frame: number
  /** Seconds into the finished clip. */
  time: number
  playing: boolean
  /** 0.1 to 1. */
  speed: number
  /** -10 to 10. The slider springs back to 0. */
  jog: number
  /** The frame on screen, which can be behind `frame` while the video loads. */
  ready: boolean
}

export class Player {
  readonly store = new Store<Position>({ frame: 0, time: 0, playing: false, speed: 1, jog: 0, ready: false })
  private clip: Clip | null = null
  private frames: Frames | null = null
  /** Follow the finished clip, with its freezes, instead of the plain video. */
  private finished = false
  /** Exact place between frames. */
  private exact = 0
  private last = 0
  private request = 0
  onDraw: () => void = () => {}

  load(clip: Clip, frames: Frames | null, frame = clip.first): void {
    this.clip = clip
    this.frames = frames
    if (frames) frames.onReady = (f) => {
      if (f !== this.store.get().frame) return
      this.store.set({ ready: true })
      this.onDraw()
    }
    this.store.set({ playing: false, jog: 0 })
    this.seek(frame)
  }
  /** The clip changed, but the place in it should stay the same. */
  refresh(clip: Clip, finished: boolean): void {
    const changed = finished !== this.finished
    this.clip = clip
    this.finished = finished
    const { frame, time } = this.store.get()
    if (finished && !changed) this.seekTime(Math.min(time, lengthOf(clip)))
    else this.seek(frame)
  }

  seek(frame: number): void {
    const { clip } = this
    if (!clip) return
    const f = Math.max(clip.first, Math.min(clip.last, Math.round(frame)))
    this.exact = f
    this.show(f, timeOf(clip, f))
  }
  seekTime(time: number): void {
    const { clip } = this
    if (!clip) return
    const t = Math.max(0, Math.min(lengthOf(clip) - 0.5 / clip.fps, time))
    const { frame } = frameAt(clip, t)
    this.exact = frame
    this.show(frame, t)
  }
  private show(frame: number, time: number, back = false): void {
    this.frames?.want(frame, back)
    this.store.set({ frame, time, ready: !!this.frames?.peek(frame) })
    this.onDraw()
  }

  step(n: number): void {
    this.pause()
    if (this.finished && this.clip) this.seekTime(this.store.get().time + n / this.clip.fps)
    else this.seek(this.store.get().frame + n)
  }
  toggle(): void {
    if (this.store.get().playing) this.pause()
    else this.play()
  }
  play(): void {
    const { clip } = this
    if (!clip) return
    const { frame, time } = this.store.get()
    if (this.finished ? time >= lengthOf(clip) - 1.5 / clip.fps : frame >= clip.last) this.seek(clip.first)
    this.store.set({ playing: true })
    this.go()
  }
  pause(): void {
    if (this.store.get().playing) this.store.set({ playing: false })
  }
  jog(amount: number): void {
    this.store.set({ jog: amount, playing: false })
    if (amount) this.go()
  }

  private go(): void {
    if (this.request) return
    this.last = performance.now()
    this.request = requestAnimationFrame(this.tick)
  }
  private tick = (now: number): void => {
    this.request = 0
    const { clip } = this
    const { playing, speed, jog, frame, time } = this.store.get()
    if (!clip || (!playing && !jog)) return
    const dt = Math.min(0.1, (now - this.last) / 1000)
    this.last = now
    // A little push creeps and a big one flies, up to four times normal speed.
    const rate = jog ? Math.sign(jog) * (Math.abs(jog) / 10) ** 1.7 * 4 : speed
    if (this.frames && !this.frames.peek(frame)) this.frames.want(frame, rate < 0)
    else if (this.finished) {
      const end = lengthOf(clip) - 0.5 / clip.fps
      const t = Math.max(0, Math.min(end, time + rate * dt))
      const next = frameAt(clip, t).frame
      this.exact = next
      this.show(next, t, rate < 0)
      if (playing && t >= end) this.pause()
    } else {
      this.exact = Math.max(clip.first, Math.min(clip.last, this.exact + rate * dt * clip.fps))
      const next = Math.floor(this.exact + 1e-6)
      if (next !== frame) this.show(next, timeOf(clip, next), rate < 0)
      if (playing && this.exact >= clip.last) this.pause()
    }
    this.request = requestAnimationFrame(this.tick)
  }
}
