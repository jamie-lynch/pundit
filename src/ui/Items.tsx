import type { App } from '../app.ts'
import type { Item } from '../model.ts'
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
      {item.kind === 'trail' && (
        <label className="field">Last {item.seconds ?? TRAIL} {item.seconds === 1 ? 'second' : 'seconds'}
          <input type="range" min={1} max={10} step={1} value={item.seconds ?? TRAIL} onChange={(e) => set({ seconds: +e.target.value }, 'seconds')} onPointerUp={() => app.settle()} onKeyUp={() => app.settle()} />
        </label>
      )}
      {item.space === 'pitch' && item.kind !== 'text' && <label className="check"><input type="checkbox" checked={item.over} onChange={(e) => set({ over: e.target.checked })} />In front of players</label>}
      {item.follow.length > 0 && item.space === 'pitch' && <p className="aside">If it follows the wrong player, go to where it goes wrong and drag it to the right one.</p>}
      <button type="button" onClick={() => app.remove(item.id)}><Icon name="clear" /><span>Delete</span></button>
    </section>
  )
}
