import { useEffect, useMemo, useRef } from 'react'
import { clipOf, type App, type Mode } from '../app.ts'
import { useStore } from '../store.ts'
import { Pointer } from '../tools.ts'
import { Icon } from './icons.tsx'
import { Help } from './Help.tsx'
import { useKeys } from './keys.ts'
import { LiningPanel } from './Lining.tsx'
import { Make } from './Make.tsx'
import { Menu } from './Menu.tsx'
import { Prepare } from './Prepare.tsx'
import { Present } from './Present.tsx'
import { Stage } from './Stage.tsx'
import { Tools } from './Tools.tsx'
import { Transport } from './Transport.tsx'
import { Tour } from './Tour.tsx'
import { Tray } from './Tray.tsx'

const modes: [Mode, string][] = [['prepare', 'Prepare'], ['present', 'Present'], ['make', 'Make a clip']]

export function Screen({ app }: { app: App }) {
  const pointer = useMemo(() => new Pointer(app), [app])
  useKeys(app)
  const mode = useStore(app.store, (s) => s.mode)
  const lining = useStore(app.store, (s) => s.lining !== null)
  const output = useStore(app.store, (s) => s.output)
  const has = useStore(app.store, (s) => clipOf(s) !== null)
  return (
    <div className="screen" data-mode={mode}>
      <header>
        <h1>Pundit</h1>
        <div className="modes" role="group" aria-label="What you’re doing">
          {modes.map(([id, name]) => (
            <button key={id} type="button" data-spot={`mode-${id}`} aria-pressed={mode === id} onClick={() => app.setMode(id)}>
              {name}
            </button>
          ))}
        </div>
        <button type="button" className="quiet" data-spot="output" aria-pressed={output} onClick={() => (output ? app.output.close() : app.openOutput())} title="Opens a window with only the picture and drawings, for the screen viewers see">
          <Icon name="screen" />
          <span>{output ? 'Close output' : 'Output window'}</span>
        </button>
        <Help app={app} />
        <Menu app={app} />
      </header>
      <Tools app={app} hidden={lining || !has} />
      <main>
        <Stage app={app} pointer={pointer} />
        {has && !lining && <Transport app={app} />}
      </main>
      <div className="side">
      <Tour app={app} />
      <aside aria-label="Details">
        {has && (lining ? <LiningPanel app={app} /> : mode === 'prepare' ? <Prepare app={app} /> : mode === 'present' ? <Present app={app} /> : <Make app={app} />)}
      </aside>
      </div>
      <Tray app={app} />
      <Notice app={app} />
    </div>
  )
}

function Notice({ app }: { app: App }) {
  const notice = useStore(app.store, (s) => s.notice)
  const timer = useRef(0)
  useEffect(() => {
    clearTimeout(timer.current)
    if (notice && !notice.bad) timer.current = window.setTimeout(() => app.store.set({ notice: null }), 6000)
  }, [notice, app])
  return (
    <div className="notice-area" role="status">
      {notice && (
        <div className={notice.bad ? 'notice bad' : 'notice'}>
          <p>{notice.text}</p>
          <button type="button" className="bare" aria-label="Close message" onClick={() => app.store.set({ notice: null })}>
            <Icon name="close" />
          </button>
        </div>
      )}
    </div>
  )
}
