import { clipOf, type App } from '../app.ts'
import { useStore } from '../store.ts'
import { Chosen, colourOf, nameOf } from './Items.tsx'

export function Present({ app }: { app: App }) {
  const s = useStore(app.store, (x) => x)
  const clip = clipOf(s)!
  const frame = clip.items[0]?.frame
  const at = useStore(app.player.store, (x) => x.frame)
  const left = clip.items.some((i) => !s.shown.includes(i.id))
  return (
    <>
      <section>
        <h2 className="title">{clip.name}</h2>
        {clip.note && <p className="aside">{clip.note}</p>}
      </section>
      <section>
        <h2>Prepared drawings</h2>
        {clip.items.length ? (
          <>
            {frame !== undefined && at !== frame && !s.shown.length && <button type="button" onClick={() => { app.player.pause(); app.player.seek(frame) }}>Go to the drawings</button>}
            <button type="button" className="main next" data-spot="next" disabled={!left} onClick={() => app.next()}>{left ? 'Next drawing' : 'All on screen'}</button>
            <ol className="items">
              {clip.items.map((i) => (
                <li key={i.id}>
                  <button type="button" className="pick" aria-pressed={s.shown.includes(i.id)} onClick={() => app.toggleShown(i.id)}>
                    <span className="dot" style={{ background: colourOf(i, s.project.look) }} />{nameOf(i)}
                  </button>
                </li>
              ))}
            </ol>
          </>
        ) : <p>None for this clip. You can still draw live.</p>}
      </section>
      <Chosen app={app} />
      {s.live.length > 0 && (
        <section>
          <h2>Drawn live</h2>
          <p>{s.live.length === 1 ? 'This drawing goes' : `These ${s.live.length} drawings go`} when you change clip.</p>
          <button type="button" onClick={() => app.keepLive()}>Keep with this clip</button>
        </section>
      )}
    </>
  )
}
