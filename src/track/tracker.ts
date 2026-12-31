import type { Answer, Ask } from './tracker.worker.ts'

type Final = Exclude<Answer, { type: 'progress' | 'error' }>
type Progress = Extract<Answer, { type: 'progress' }>
export class Cancelled extends Error {}

/** Talks to the worker. Tracking gets its own, so quick jobs don't wait behind it and it can be stopped. */
class Desk {
  private worker: Worker | null = null
  private waiting = new Map<number, { ok: (a: Final) => void; no: (e: Error) => void; progress?: (p: Progress) => void }>()
  private next = 1

  private start(): Worker {
    if (this.worker) return this.worker
    const w = new Worker(new URL('./tracker.worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = ({ data }: MessageEvent<Answer>) => {
      const job = this.waiting.get(data.id)
      if (!job) return
      if (data.type === 'progress') return job.progress?.(data)
      this.waiting.delete(data.id)
      if (data.type === 'error') job.no(new Error(data.message))
      else job.ok(data)
    }
    w.onerror = (e) => {
      e.preventDefault()
      this.stop(new Error(e.message || 'Tracking stopped unexpectedly.'))
    }
    return (this.worker = w)
  }

  ask<T extends Ask['type']>(ask: Extract<Ask, { type: T }>, progress?: (p: Progress) => void): Promise<Extract<Final, { type: T }>> {
    const id = this.next++
    return new Promise((ok, no) => {
      this.waiting.set(id, { ok: ok as (a: Final) => void, no, progress })
      this.start().postMessage({ ...ask, id }, 'image' in ask ? [ask.image] : [])
    })
  }

  stop(why: Error = new Cancelled()): void {
    this.worker?.terminate()
    this.worker = null
    for (const j of this.waiting.values()) j.no(why)
    this.waiting.clear()
  }
}

export const quick = new Desk()
export const slow = new Desk()
