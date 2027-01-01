import { useState } from 'react'
import type { App } from '../app.ts'
import { canSnap, nameFrom, sportList, sports } from '../pitch/sports.ts'
import { oddOneOut, type Pt } from '../pitch/geometry.ts'
import { useStore } from '../store.ts'

/** Matching points on a plan of the pitch with the same points in the picture. */
export function LiningPanel({ app }: { app: App }) {
  const l = useStore(app.store, (s) => s.lining)!
  const sport = sports[l.sport]
  const { size } = l
  const behind = l.view === 'end' || l.view === 'farEnd'
  const turned = l.view === 'farSide' || l.view === 'farEnd'
  const [end, setEnd] = useState<'left' | 'all' | 'right'>('all')
  const spots = sport.landmarks(size).map((p) => ({ ...p, name: nameFrom(p.name, l.view) }))
  const active = spots.find((x) => x.id === l.active)
  // Letters stand outside the lines, so they need more room.
  const pad = size.length / (spots.some((p) => p.letter) ? 11 : 20)
  const from = end === 'right' ? size.length * 0.38 : -sport.inGoal - pad
  const wide = (end === 'all' ? size.length + 2 * sport.inGoal : size.length * 0.62 + sport.inGoal) + (end === 'all' ? 2 * pad : pad)
  const dot = wide / 48
  // Whatever is furthest from the camera goes at the top, as it is in the picture.
  const on = ([x, y]: Pt): Pt => {
    if (turned) return behind ? [y, x] : [-x, y]
    return behind ? [size.width - y, -x] : [x, size.width - y]
  }
  const first = behind === turned ? from : -from - wide
  const box = behind ? [-pad, first, size.width + 2 * pad, wide] : [first, -pad, wide, size.width + 2 * pad]
  /** Just outside the line, where a letter stands. */
  const outside = ([x, y]: Pt): Pt => {
    const out = (v: number, most: number) => (v === 0 ? -0.6 * pad : v === most ? most + 0.6 * pad : v)
    return on([out(x, size.length), out(y, size.width)])
  }
  const need = 4 - l.marks.length
  const placed = l.marks.flatMap((m) => {
    const p = spots.find((x) => x.id === m.id)
    return p ? [{ ...m, name: p.name, pitch: p.at }] : []
  })
  const odd = oddOneOut(placed.map((m) => m.pitch), placed.map((m) => m.at), 0.012)
  const range = (k: 'length' | 'width') => sport.limits[k]
  const fixed = range('length')[0] === range('length')[1]
  const pick = (id: string) => app.setLining({ active: l.active === id ? null : id })
  return (
    <>
      <section>
        <h2>Line up the pitch</h2>
        <label className="field">Sport
          <select value={l.sport} onChange={(e) => app.setLining({ sport: e.target.value as typeof l.sport })}>
            {sportList.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        {sport.sizes && (
          <label className="field">Size
            <select value={size.length} onChange={(e) => app.setLining({ size: sport.sizes!.find((s) => s.length === +e.target.value)! })}>
              {sport.sizes.map((s) => <option key={s.length} value={s.length}>{s.length} × {s.width} m</option>)}
            </select>
          </label>
        )}
        {!fixed && !sport.sizes && (
          <div className="row sizes">
            {(['length', 'width'] as const).map((k) => (
              <label key={k} className="field">{k === 'length' ? 'Length, m' : 'Width, m'}
                <input type="number" min={range(k)[0]} max={range(k)[1]} step="0.1" defaultValue={size[k]} key={`${l.sport}${size[k]}`}
                  onBlur={(e) => {
                    const v = Math.max(range(k)[0], Math.min(range(k)[1], +e.target.value || size[k]))
                    e.target.value = String(v)
                    if (v !== size[k]) app.setLining({ size: { ...size, [k]: v } })
                  }} />
              </label>
            ))}
          </div>
        )}
      </section>
      <section>
        <p className="step" role="status">
          {active ? <>Now tap <strong>{active.letter ? `the ground at ${active.letter}` : active.name.replace(/^./, (c) => c.toLowerCase())}</strong> in the picture.</>
            : need > 0 ? <>Choose a point on this plan, then tap the same point in the picture. {need === 4 ? 'You need four' : `${need} more to go`}, spread out.</>
              : odd !== null ? <><strong>{placed[odd]!.name}</strong> doesn’t fit with the others. Drag it to the right place, or remove it.</>
              : l.rough ? <>Check the yellow lines sit on {canSnap(l) ? 'the painted ones' : 'the foot of the boards'}. Drag a point to adjust it.</> : <>Those points are too close to one line. Add one further away.</>}
        </p>
        <div className="speeds" role="group" aria-label="Part of the pitch">
          {(['left', 'all', 'right'] as const).map((e) => <button key={e} type="button" aria-pressed={end === e} onClick={() => setEnd(e)}>{{ left: sport.endNames?.[0] ?? (behind ? 'Near end' : 'Left end'), all: 'Whole pitch', right: sport.endNames?.[1] ?? (behind ? 'Far end' : 'Right end') }[e]}</button>)}
        </div>
        <svg className="plan" data-view={behind ? 'end' : 'side'} style={{ '--w': dot * 0.146 } as React.CSSProperties} viewBox={box.join(' ')} role="group" aria-label="Plan of the pitch, seen from the camera side">
          {sport.markings(size).map((m, i) => <polyline key={i} className={m.unpainted ? 'net' : undefined} strokeDasharray={m.dashed ? '1.5 1' : undefined} points={m.points.map((p) => on(p).join(',')).join(' ')} />)}
          {spots.map((p) => p.letter && <text key={p.id} className="letter" x={outside(p.at)[0]} y={outside(p.at)[1]} fontSize={dot * 2.4}>{p.letter}</text>)}
          {spots.filter((p) => p.at[0] >= from && p.at[0] <= from + wide).map((p) => {
            const done = l.marks.some((m) => m.id === p.id)
            return (
              <g key={p.id} role="button" tabIndex={0} className="spot" data-done={done} aria-pressed={l.active === p.id} aria-label={`${p.name}${done ? ', placed' : ''}`} transform={`translate(${on(p.at).join(' ')})`}
                onClick={() => pick(p.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); pick(p.id) } }}>
                <circle className="hit" r={dot * 1.7} />
                <circle r={dot} />
                <title>{p.name}</title>
              </g>
            )
          })}
        </svg>
        <label className="field">Filmed from
          <select value={l.view} onChange={(e) => app.setLining({ view: e.target.value as typeof l.view })}>
            {sport.views.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
          </select>
        </label>
        <p className="aside">The camera is at the bottom of this plan.</p>
        {active && l.marks.some((m) => m.id === active.id) && <button type="button" onClick={() => app.setLining({ active: null, marks: l.marks.filter((m) => m.id !== active.id) })}>Remove this point</button>}
        {canSnap(l) && <label className="check"><input type="checkbox" checked={l.snap} onChange={(e) => app.setLining({ snap: e.target.checked })} />Snap to the painted lines</label>}
        {canSnap(l) && l.snap && l.rough && <p className="aside">{l.snapped ? 'Snapped to the lines it found.' : 'Using your points as they are.'}</p>}
      </section>
      <section>
        <div className="row">
          <button type="button" className="main" disabled={!l.rough} onClick={() => app.finishLining()}>Use this</button>
          <button type="button" onClick={() => app.cancelLining()}>Cancel</button>
        </div>
      </section>
    </>
  )
}
