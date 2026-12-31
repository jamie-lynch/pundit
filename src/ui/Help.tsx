import { useRef } from 'react'
import type { App } from '../app.ts'
import { Icon } from './icons.tsx'
import { shortcuts } from './keys.ts'

export function Help({ app }: { app: App }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const close = () => dialog.current?.close()
  return (
    <>
      <button type="button" className="quiet" onClick={() => dialog.current?.showModal()}>
        <Icon name="help" />
        <span>Help</span>
      </button>
      <dialog ref={dialog} aria-label="Help" onClick={(e) => e.target === dialog.current && close()}>
        <div className="sheet">
          <button type="button" className="bare close" aria-label="Close" onClick={close}><Icon name="close" /></button>
          <h2>Help</h2>
          <p>The tour takes about two minutes. It uses the demo, and your own work comes back when it ends.</p>
          <div className="row">
            <button type="button" className="main" onClick={() => { close(); void app.startTour() }}>Take the tour</button>
            <a className="button" href="./guide/" target="_blank" rel="noopener">Read the guide</a>
          </div>
          <h3>Keyboard shortcuts</h3>
          <dl className="keys">
            {shortcuts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
        </div>
      </dialog>
    </>
  )
}
