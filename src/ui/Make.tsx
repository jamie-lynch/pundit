import { useRef, type PointerEvent } from 'react'
import { clipOf, type App } from '../app.ts'
import { useStore } from '../store.ts'
import { lengthOf, timeOf } from '../timeline.ts'
import { Icon } from './icons.tsx'
import { Chosen, colourOf, nameOf } from './Items.tsx'

export function Make({ app }: { app: App }) {
  const s = useStore(app.store, (x) => x)
  const { frame } = useStore(app.player.store, (x) => x)
  const clip = clipOf(s)!
  const { job } = s
  const freeze = clip.freezes.find((f) => f.frame === frame)
  const selected = clip.items.find((i) => i.id === s.selected)
  const total = lengthOf(clip)
  return (
    <>
      <section>
        <h2 className="title">{clip.name}</h2>
        {job?.kind === 'export' ? (
          <>
            <p>{job.stage}…</p>
            <progress max={1} value={job.share} aria-label="Making the video" />
            <button type="button" onClick={() => app.stopJob()}>Stop</button>
          </>
        ) : (
          <>
            <p className="aside">{total.toFixed(1)} seconds, {clip.width} × {clip.height}, no sound.</p>
            <button type="button" className="main" disabled={!!job || s.video !== 'ready'} onClick={() => void app.export()}>Save as a video</button>
            {job && <p className="aside">Tracking is still running.</p>}
          </>
        )}
      </section>
      <section>
        <h2>Freeze</h2>
        {freeze ? (
          <>
            <label className="field">Hold this frame for {freeze.seconds.toFixed(1)} seconds
              <input type="range" min={0.5} max={20} step={0.5} value={freeze.seconds} onChange={(e) => app.freeze(freeze.frame, +e.target.value, 'freeze')} onPointerUp={() => app.settle()} onKeyUp={() => app.settle()} />
            </label>
            <button type="button" onClick={() => app.freeze(freeze.frame, 0)}>Remove the freeze</button>
          </>
        ) : (
          <>
            <p>Stop the picture on this frame while the drawings come on.</p>
            <button type="button" onClick={() => app.freeze(frame, 3)}>Freeze here</button>
          </>
        )}
      </section>
      <Chosen app={app} />
      <section>
        <h2>Drawings</h2>
        {clip.items.length ? <Bars app={app} /> : <p>Draw on the picture. Each drawing comes on at the moment you draw it.</p>}
        {selected && (
          <div className="row">
            <button type="button" onClick={() => app.change(selected.id, (i) => ({ ...i, start: Math.min(app.player.store.get().time, (i.end ?? total) - 0.2) }))}>Comes on here</button>
            <button type="button" onClick={() => app.change(selected.id, (i) => ({ ...i, end: Math.max(app.player.store.get().time, i.start + 0.2) }))}>Goes off here</button>
          </div>
        )}
      </section>
    </>
  )
}

/** When each drawing is on screen. Drag a bar to move it, or its ends to change its length. */
function Bars({ app }: { app: App }) {
  const s = useStore(app.store, (x) => x)
  const time = useStore(app.player.store, (x) => x.time)
  const clip = clipOf(s)!
  const total = lengthOf(clip)
  const box = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: string; part: 'start' | 'end' | 'all'; x: number; start: number; end: number } | null>(null)
  const pc = (t: number) => `${(t / total) * 100}%`
  const tidy = (t: number) => Math.round(t * clip.fps) / clip.fps
  const down = (id: string) => (e: PointerEvent<HTMLElement>) => {
    const i = clip.items.find((x) => x.id === id)!
    const b = e.currentTarget.getBoundingClientRect()
    const edge = Math.min(14, b.width / 4)
    const part = e.clientX < b.left + edge ? 'start' : e.clientX > b.right - edge ? 'end' : 'all'
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { id, part, x: e.clientX, start: i.start, end: i.end ?? total }
    app.store.set({ selected: id })
  }
  const move = (e: PointerEvent) => {
    const d = drag.current
    if (!d) return
    const by = ((e.clientX - d.x) / box.current!.getBoundingClientRect().width) * total
    if (Math.abs(e.clientX - d.x) < 3) return
    const long = d.end - d.start
    const start = d.part === 'end' ? d.start : Math.max(0, Math.min(d.part === 'all' ? total - long : d.end - 0.2, tidy(d.start + by)))
    const end = d.part === 'start' ? d.end : d.part === 'all' ? start + long : Math.min(total, Math.max(d.start + 0.2, tidy(d.end + by)))
    app.change(d.id, (i) => ({ ...i, start, end: end >= total - 0.01 ? null : end }), `time-${d.id}`)
  }
  const up = () => {
    drag.current = null
    app.settle()
  }
  const nudge = (id: string, by: number, end: boolean) =>
    app.change(id, (i) => {
      const e = i.end ?? total
      if (end) return { ...i, end: Math.min(total, Math.max(i.start + 0.2, e + by)) }
      const go = Math.max(-i.start, Math.min(total - e, by))
      return { ...i, start: i.start + go, end: i.end === null && go === 0 ? null : e + go }
    }, `time-${id}`)
  return (
    <div className="bars" ref={box}>
      <div className="freezes" aria-hidden="true">
        {clip.freezes.map((f) => <span key={f.id} style={{ left: pc(timeOf(clip, f.frame)), width: pc(f.seconds) }}>Freeze</span>)}
      </div>
      {clip.items.map((i) => (
        <div className="bar-row" key={i.id}>
          <button type="button" className="bar" aria-pressed={s.selected === i.id} style={{ left: pc(i.start), width: pc((i.end ?? total) - i.start), '--ink': colourOf(i, s.project.look) } as React.CSSProperties}
            aria-label={`${nameOf(i)}, ${i.start.toFixed(1)} to ${(i.end ?? total).toFixed(1)} seconds. Arrow keys move it, with Shift they change its end.`}
            onPointerDown={down(i.id)} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
            onClick={() => app.store.set({ selected: i.id })}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
              e.preventDefault()
              e.stopPropagation()
              nudge(i.id, (e.key === 'ArrowLeft' ? -1 : 1) * 0.2, e.shiftKey)
            }}>
            <Icon name={i.kind} />
          </button>
        </div>
      ))}
      <span className="now" style={{ left: pc(time) }} aria-hidden="true" />
    </div>
  )
}
