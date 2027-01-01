import type { App } from '../app.ts'
import type { Item } from '../model.ts'
import { dist } from '../pitch/geometry.ts'
import { inWords } from '../pitch/sports.ts'
import { useStore } from '../store.ts'
import { Icon } from './icons.tsx'
import { tools } from './keys.ts'
import { TRAIL } from '../draw/shapes.ts'
import { inks } from './Tools.tsx'

export const nameOf = (i: Item): string => (i.kind === 'text' ? `“${i.text}”` : (tools.find((t) => t.id === i.kind)?.name ?? ''))
export const colourOf = (i: Item, look: { main: string; second: string }) => (i.ink === 'white' ? '#fff' : look[i.ink])

/** What can be changed about the chosen drawing. */
export function Chosen({ app }: { app: App }) {
  const s = useStore(app.store, (x) => x)
  const clip = s.project.clips.find((c) => c.id === s.current)
  const item = [...s.live, ...(clip?.items ?? [])].find((i) => i.id === s.selected)
  if (!item) return null
  const set = (change: Partial<Item>, key = '') => app.change(item.id, (i) => ({ ...i, ...change }), key && `${key}-${item.id}`)
  return (
    <section className="chosen">
      <h2>{nameOf(item)}</h2>
      {item.kind === 'text' && (
        <label className="field">Words<input value={item.text} maxLength={60} onChange={(e) => set({ text: e.target.value }, 'text')} onBlur={() => app.settle()} /></label>
      )}
      {item.kind !== 'spot' && (
        <div className="inks" role="group" aria-label="Colour of this drawing">
          {inks.map(([id, name]) => (
            <button key={id} type="button" aria-label={name} aria-pressed={item.ink === id} style={{ '--ink': id === 'white' ? '#fff' : s.project.look[id] } as React.CSSProperties} onClick={() => set({ ink: id })} />
          ))}
        </div>
      )}
      {item.kind === 'area' && <label className="check"><input type="checkbox" checked={item.filled} onChange={(e) => set({ filled: e.target.checked })} />Filled in</label>}
      {item.kind === 'circle' && <Across item={item} set={set} />}
      {item.kind === 'trail' && (
        <label className="field">Last {item.seconds ?? TRAIL} {item.seconds === 1 ? 'second' : 'seconds'}
          <input type="range" min={1} max={10} step={1} value={item.seconds ?? TRAIL} onChange={(e) => set({ seconds: +e.target.value }, 'seconds')} onPointerUp={() => app.settle()} onKeyUp={() => app.settle()} />
        </label>
      )}
      {item.space === 'pitch' && item.kind !== 'text' && <label className="check"><input type="checkbox" checked={item.over} onChange={(e) => set({ over: e.target.checked })} />{inWords('In front of players', clip?.sport ?? null)}</label>}
      {item.follow.length > 0 && item.space === 'pitch' && <p className="aside">{inWords('If it follows the wrong player, go to where it goes wrong and drag it to the right one.', clip?.sport ?? null)}</p>}
      <button type="button" onClick={() => app.remove(item.id)}><Icon name="clear" /><span>Delete</span></button>
    </section>
  )
}

/** Sets a circle to an exact size, which is hard to do by dragging. */
function Across({ item, set }: { item: Item; set: (change: Partial<Item>) => void }) {
  const [a, b] = item.points as [Item['points'][number], Item['points'][number]]
  const now = 2 * dist(a, b)
  return (
    <label className="field">Distance across, m
      <input type="number" min={1} max={100} step={0.5} defaultValue={now.toFixed(1)} key={now.toFixed(3)}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        onBlur={(e) => {
          const want = Math.max(1, Math.min(100, +e.target.value || now))
          e.target.value = want.toFixed(1)
          if (Math.abs(want - now) < 0.05) return
          const k = want / now
          set({ points: [a, [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]] })
        }} />
    </label>
  )
}
