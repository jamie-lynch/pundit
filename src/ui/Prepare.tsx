import { clipOf, type App } from '../app.ts'
import { inWords, sports } from '../pitch/sports.ts'
import { useStore } from '../store.ts'
import { Icon } from './icons.tsx'
import { Chosen, colourOf, nameOf } from './Items.tsx'

export function Prepare({ app }: { app: App }) {
  const s = useStore(app.store, (x) => x)
  const frame = useStore(app.player.store, (x) => x.frame)
  const clip = clipOf(s)!
  const { job } = s
  const mine = job?.kind === 'track' && job.clip === clip.id
  const t = clip.tracking
  const count = clip.last - clip.first + 1
  const have = t ? t.camera.filter((c, i) => c && i + t.from >= clip.first && i + t.from <= clip.last).length : 0
  const here = app.camera(frame) !== null
  const order = (id: string, by: number) =>
    app.editClip((c) => {
      const i = c.items.findIndex((x) => x.id === id)
      const j = i + by
      if (j < 0 || j >= c.items.length) return c
      const items = [...c.items]
      ;[items[i], items[j]] = [items[j]!, items[i]!]
      return { ...c, items }
    })
  return (
    <>
      <section>
        <label className="field">Clip name<input value={clip.name} maxLength={80} onChange={(e) => app.editClip((c) => ({ ...c, name: e.target.value }), 'name')} onBlur={() => app.settle()} /></label>
        {clip.note && <p className="aside">{clip.note}</p>}
      </section>
      <Chosen app={app} />
      <section>
        <h2>Pitch</h2>
        {!clip.lineups.length ? (
          <>
            <p>Line up the pitch so drawings lie on the grass and distances are right. Pick a frame where you can see plenty of lines.</p>
            <button type="button" className="main" onClick={() => app.startLining()}>Line up the pitch</button>
          </>
        ) : (
          <>
            <p>{sports[clip.sport!].name}, {clip.size!.length} × {clip.size!.width} m. {here ? 'Lined up on this frame.' : 'Not lined up on this frame.'}</p>
            <button type="button" onClick={() => app.startLining()}>{here ? 'Correct it here' : 'Line up again here'}</button>
          </>
        )}
      </section>
      <section>
        <h2>Tracking</h2>
        {mine ? (
          <>
            <p>{job.stage}…</p>
            <progress max={1} value={job.share} aria-label="Tracking" />
            <button type="button" onClick={() => app.stopJob()}>Stop</button>
          </>
        ) : t ? (
          <>
            <p>{have >= count ? 'The whole clip is tracked.' : `${Math.round((have / count) * 100)}% of the clip is tracked. Line up the pitch in the part that’s missing, or track again.`}</p>
            <button type="button" disabled={!!job} onClick={() => void app.track()}>Track again</button>
          </>
        ) : (
          <>
            <p>{inWords('Tracking keeps drawings in place as the camera moves, and lets them follow players. It can take a few minutes, so do it before you go on air.', clip.sport)}</p>
            <button type="button" className={clip.lineups.length ? 'main' : undefined} disabled={!clip.lineups.length || !!job} onClick={() => void app.track()}>Track this clip</button>
            {!clip.lineups.length && <p className="aside">Line up the pitch first.</p>}
          </>
        )}
      </section>
      <section>
        <h2>Drawings</h2>
        {clip.items.length ? (
          <>
            <p className="aside">In Present, they come on in this order.</p>
            <ol className="items">
              {clip.items.map((i, n) => (
                <li key={i.id}>
                  <button type="button" className="pick" aria-pressed={s.selected === i.id} onClick={() => { app.player.seek(i.frame); app.store.set({ selected: i.id, tool: 'select' }) }}>
                    <span className="dot" style={{ background: colourOf(i, s.project.look) }} />{nameOf(i)}
                  </button>
                  <button type="button" className="bare" aria-label={`Move ${nameOf(i)} earlier`} disabled={!n} onClick={() => order(i.id, -1)}><Icon name="left" /></button>
                  <button type="button" className="bare" aria-label={`Move ${nameOf(i)} later`} disabled={n === clip.items.length - 1} onClick={() => order(i.id, 1)}><Icon name="right" /></button>
                </li>
              ))}
            </ol>
          </>
        ) : <p>Draw on the picture to prepare something for this clip.</p>}
        <label className="check"><input type="checkbox" checked={s.flat} onChange={(e) => app.store.set({ flat: e.target.checked })} />Draw flat on the picture</label>
      </section>
      <section>
        <h2>Part of the video</h2>
        <div className="row">
          <button type="button" onClick={() => app.trimTo('first')}>Start here</button>
          <button type="button" onClick={() => app.trimTo('last')}>End here</button>
        </div>
        <Whole app={app} />
        <div className="row">
          <button type="button" onClick={() => app.another()}>New clip from this video</button>
          <button type="button" onClick={() => app.removeClip(clip.id)}>Remove clip</button>
        </div>
        <div className="row">
          <button type="button" disabled={s.project.clips[0]?.id === clip.id} onClick={() => app.moveClip(clip.id, -1)}>Move earlier</button>
          <button type="button" disabled={s.project.clips.at(-1)?.id === clip.id} onClick={() => app.moveClip(clip.id, 1)}>Move later</button>
        </div>
      </section>
    </>
  )
}

/** Start and end against the whole video, for reaching parts outside the clip. */
function Whole({ app }: { app: App }) {
  const clip = useStore(app.store, clipOf)!
  const at = (f: number) => {
    const s = f / clip.fps
    return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`
  }
  return (
    <>
      {(['first', 'last'] as const).map((k) => (
        <label key={k} className="field">{k === 'first' ? 'Starts at' : 'Ends at'} {at(clip[k])}
          <input type="range" min={0} max={clip.total - 1} value={clip[k]} onChange={(e) => app.trimTo(k, +e.target.value)} onPointerUp={() => app.settle()} onKeyUp={() => app.settle()} />
        </label>
      ))}
    </>
  )
}
