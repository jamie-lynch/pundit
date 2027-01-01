import { clipOf, type App } from '../app.ts'
import type { Ink } from '../model.ts'
import { useStore } from '../store.ts'
import { Icon } from './icons.tsx'
import { toolsFor } from './keys.ts'

export const inks: [Ink, string][] = [['main', 'Main colour'], ['second', 'Second colour'], ['white', 'White']]

export function Tools({ app, hidden }: { app: App; hidden: boolean }) {
  const s = useStore(app.store, (x) => x)
  const { look } = s.project
  const canUndo = s.mode === 'present' ? s.live.length + s.shown.length > 0 || s.draft : s.canUndo || s.draft
  return (
    <nav className="tools" aria-label="Drawing tools" hidden={hidden}>
      <div className="toolset">
        {toolsFor(clipOf(s)?.sport ?? null).map((t) => (
          <button key={t.id} type="button" className="tool" aria-pressed={s.tool === t.id} title={`${t.name} (${t.key.toUpperCase()})`} onClick={() => app.setTool(t.id)}>
            <Icon name={t.id} />
            <span>{t.name}</span>
          </button>
        ))}
      </div>
      <div className="inks" role="group" aria-label="Colour">
        {inks.map(([id, name]) => (
          <button key={id} type="button" aria-label={name} title={name} aria-pressed={s.ink === id} style={{ '--ink': id === 'white' ? '#fff' : look[id] } as React.CSSProperties} onClick={() => app.store.set({ ink: id })} />
        ))}
      </div>
      <div className="doing">
        <button type="button" className="tool" disabled={!canUndo} title="Undo (Ctrl+Z)" onClick={() => app.undo()}>
          <Icon name="undo" />
          <span>Undo</span>
        </button>
        {s.mode !== 'present' && (
          <button type="button" className="tool" disabled={!s.canRedo} title="Redo (Ctrl+Shift+Z)" onClick={() => app.redo()}>
            <Icon name="redo" />
            <span>Redo</span>
          </button>
        )}
        <button type="button" className="tool" data-spot="clear" title={s.mode === 'present' ? 'Takes everything off the screen (C). Prepared drawings can come back.' : 'Deletes every drawing on this clip'} onClick={() => app.clear()}>
          <Icon name="clear" />
          <span>Clear</span>
        </button>
      </div>
    </nav>
  )
}
