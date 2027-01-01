import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { clipOf, type App } from '../app.ts'
import { apply, projectPath, type Pt } from '../pitch/geometry.ts'
import { inWords, sports } from '../pitch/sports.ts'
import { useStore } from '../store.ts'
import { onPlayers, type Pointer } from '../tools.ts'
import { tools } from './keys.ts'
import { VideoButton } from './Tray.tsx'

export function Stage({ app, pointer }: { app: App; pointer: Pointer }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const s = useStore(app.store, (x) => x)
  const at = useStore(app.player.store, (x) => x)
  const clip = clipOf(s)
  const [aim, setAim] = useState<Pt | null>(null)
  const dragging = useRef<string | null>(null)
  const has = clip !== null
  useEffect(() => (has ? app.attach(canvas.current!) : undefined), [app, has])

  if (!clip)
    return (
      <div className="stage-area">
        <div className="empty">
          {s.video === 'loading' ? (
            <p>Opening Pundit…</p>
          ) : s.video === 'failed' ? (
            <>
              <p role="alert">{s.videoError}</p>
              <button type="button" className="main" onClick={() => void app.start()}>Try again</button>
              <p>You can also start with your own video.</p>
            </>
          ) : (
            <>
              <h2>Open a video to start</h2>
              <p>MP4, MOV and WebM files work. Your video stays on this computer.</p>
            </>
          )}
          {s.video !== 'loading' && <VideoButton app={app} className={s.video === 'failed' ? undefined : 'main'} label="Open a video" />}
        </div>
      </div>
    )

  const high = clip.height / clip.width
  const where = (e: PointerEvent): Pt => {
    const b = canvas.current!.getBoundingClientRect()
    return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.width]
  }
  const { lining } = s

  const down = (e: PointerEvent) => {
    if (e.button || !e.isPrimary) return
    ;(document.activeElement as HTMLElement | null)?.blur()
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = where(e)
    if (!lining) return pointer.down(p)
    const near = lining.marks.map((m) => ({ m, d: Math.hypot(m.at[0] - p[0], m.at[1] - p[1]) })).sort((a, b) => a.d - b.d)[0]
    if (lining.active) {
      dragging.current = lining.active
      app.mark(lining.active, p)
    } else if (near && near.d < 0.025) dragging.current = near.m.id
    setAim(dragging.current ? p : null)
  }
  const move = (e: PointerEvent) => {
    if (!e.isPrimary) return
    const p = where(e)
    if (!lining) return pointer.move(p)
    if (!dragging.current) return
    app.mark(dragging.current, p)
    setAim(p)
  }
  const up = (e: PointerEvent) => {
    if (!e.isPrimary) return
    dragging.current = null
    setAim(null)
    if (!lining) pointer.up(where(e))
  }

  const camera = app.camera(at.frame)
  const people = !lining && s.tool !== 'select' && s.video === 'ready' && !at.playing && [...onPlayers, 'offside', 'text'].includes(s.tool as never) && camera ? app.people().filter((p) => p.seen) : []
  const selected = s.selected ? app.visible().find((v) => v.item.id === s.selected)?.item : undefined
  const outline = selected && pointer.outline(selected)
  const hint = tools.find((t) => t.id === s.tool)?.hint
  const placed = s.mode !== 'make' && !lining && !at.playing && s.video === 'ready' && !camera && !s.flat && !onPlayers.includes(s.tool as never)

  return (
    <div className="stage-area" style={{ '--ratio': clip.width / clip.height } as React.CSSProperties}>
      <div className="stage" data-spot="stage" data-lining={!!lining}>
        <canvas
          ref={canvas}
          width={clip.width}
          height={clip.height}
          role="img"
          aria-label={`${clip.name}, frame ${at.frame - clip.first + 1} of ${clip.last - clip.first + 1}`}
          data-ready={at.ready && s.video === 'ready'}
          data-tool={s.tool}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={() => {
            dragging.current = null
            setAim(null)
            pointer.cancel()
          }}
          onContextMenu={(e) => e.preventDefault()}
        />
        <svg className="over" viewBox={`0 0 1 ${high}`} aria-hidden="true">
          {people.map((p, i) => {
            const [x, y] = apply(camera!, p.at)
            return <ellipse key={i} className="person" cx={x} cy={y} rx={p.height * 0.32} ry={p.height * 0.14} />
          })}
          {outline && (
            <g className="handles">
              <polyline points={outline.path.map((p) => p.join(',')).join(' ')} />
              {outline.dots.length < 12 && outline.dots.map((d, i) => <circle key={i} cx={d[0]} cy={d[1]} r={0.008} />)}
            </g>
          )}
          {lining && <Lines app={app} />}
        </svg>
        {s.typing && <Typing app={app} />}
        {aim && lining && <Loupe canvas={canvas.current!} at={aim} high={high} />}
        {s.video !== 'ready' && <NoPicture app={app} />}
        {placed && s.mode === 'prepare' && !clip.lineups.length && (
          <p className="hint">The pitch isn’t lined up yet, so drawings will lie flat on the picture.</p>
        )}
        {placed && clip.lineups.length > 0 && <p className="hint">The pitch isn’t tracked on this frame, so drawings will lie flat on the picture.</p>}
      </div>
      {!lining && s.mode !== 'make' && hint && s.video === 'ready' && <p className="tip">{inWords(hint, clip.sport)}</p>}
    </div>
  )
}

function Lines({ app }: { app: App }) {
  const lining = useStore(app.store, (s) => s.lining)!
  const h = lining.snapped?.h ?? lining.rough
  return (
    <>
      {h &&
        sports[lining.sport].markings(lining.size).filter((m) => !m.unpainted).map((m, i) => (
          <polyline key={i} className="marking" points={projectPath(h, m.points, false).map((p) => p.map((v) => v.toFixed(5)).join(',')).join(' ')} />
        ))}
      {lining.marks.map((m) => (
        <g key={m.id} className="mark" transform={`translate(${m.at[0]} ${m.at[1]})`}>
          <circle r="0.009" />
          <path d="M-.018 0h.036M0-.018v.036" />
        </g>
      ))}
    </>
  )
}

/** A close-up beside the finger, which would otherwise hide the spot being pointed at. */
function Loupe({ canvas, at, high }: { canvas: HTMLCanvasElement; at: Pt; high: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current!.getContext('2d')!
    const { width } = canvas
    const n = width / 16
    c.fillStyle = '#000'
    c.fillRect(0, 0, 180, 180)
    c.imageSmoothingEnabled = false
    c.drawImage(canvas, at[0] * width - n / 2, at[1] * width - n / 2, n, n, 0, 0, 180, 180)
    c.strokeStyle = '#ffdb1f'
    c.lineWidth = 2
    c.beginPath()
    c.moveTo(90, 0)
    c.lineTo(90, 80)
    c.moveTo(90, 100)
    c.lineTo(90, 180)
    c.moveTo(0, 90)
    c.lineTo(80, 90)
    c.moveTo(100, 90)
    c.lineTo(180, 90)
    c.stroke()
  }, [canvas, at])
  const left = at[0] > 0.5 ? at[0] - 0.02 : at[0] + 0.02
  return (
    <canvas ref={ref} className="loupe" width={180} height={180} aria-hidden="true"
      style={{ left: `${left * 100}%`, top: `${Math.min(0.98, at[1] / high) * 100}%`, transform: `translate(${at[0] > 0.5 ? '-100%' : '0'}, ${at[1] / high > 0.5 ? '-110%' : '10%'})` }} />
  )
}

function Typing({ app }: { app: App }) {
  const item = useStore(app.store, (s) => s.typing)!
  const done = () => {
    const now = app.store.get().typing
    if (!now) return
    app.store.set({ typing: null })
    if (now.text.trim()) app.add({ ...now, text: now.text.trim() })
  }
  return (
    <form className="typing" onSubmit={(e) => { e.preventDefault(); done() }}>
      <label htmlFor="label-text">Label</label>
      <input id="label-text" autoFocus autoComplete="off" maxLength={60} value={item.text}
        onChange={(e) => app.store.set({ typing: { ...item, text: e.target.value } })}
        onKeyDown={(e) => e.key === 'Escape' && app.store.set({ typing: null })} />
      <button type="submit" className="main">Add</button>
      <button type="button" onClick={() => app.store.set({ typing: null })}>Cancel</button>
    </form>
  )
}

function NoPicture({ app }: { app: App }) {
  const video = useStore(app.store, (s) => s.video)
  const error = useStore(app.store, (s) => s.videoError)
  const clip = useStore(app.store, clipOf)
  const name = clip?.source.kind === 'file' ? clip.source.name : 'the video'
  if (video === 'loading') return <div className="no-picture"><p>Opening the video…</p></div>
  return (
    <div className="no-picture">
      {video === 'ask' ? (
        <>
          <p>Your browser needs your permission to open {name} again.</p>
          <button type="button" className="main" onClick={() => void app.openClip(clip!.id, true)}>Open it</button>
        </>
      ) : video === 'missing' ? (
        <>
          <p>Pundit can’t find {name}. It may have been moved, renamed or deleted.</p>
          <VideoButton app={app} replace className="main" label="Find the video" />
        </>
      ) : (
        <>
          <p>{error}</p>
          <button type="button" className="main" onClick={() => void app.openClip(clip!.id, true)}>Try again</button>
        </>
      )}
    </div>
  )
}
