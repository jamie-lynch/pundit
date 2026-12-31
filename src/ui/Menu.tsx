import { useRef, useState } from 'react'
import type { App } from '../app.ts'
import { useStore } from '../store.ts'
import { readClipList } from '../touchline.ts'
import { choose } from './files.ts'
import { Icon } from './icons.tsx'
import { tools } from './keys.ts'

export function Menu({ app }: { app: App }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const project = useStore(app.store, (s) => s.project)
  const [withVideos, setWith] = useState(true)
  const [sure, setSure] = useState<'new' | 'reset' | null>(null)
  const own = project.clips.some((c) => c.source.kind === 'file')
  const close = () => {
    setSure(null)
    dialog.current?.close()
  }
  const open = async () => {
    const f = await choose({ 'application/octet-stream': ['.pundit'] }, 'Pundit project', false)
    if (!f) return
    close()
    await app.openFile(f.file)
  }
  const list = async () => {
    const f = await choose({ 'text/csv': ['.csv'], 'application/json': ['.json'] }, 'Touchline clip list', false)
    if (!f) return
    close()
    try {
      const found = readClipList(await f.file.text())
      if (!found.clips.length) return app.say('There are no clips with places in the video in that list.', true)
      app.store.set({ list: found })
      app.say('Now open the recording those clips come from, at the bottom of the screen.')
    } catch (e) {
      app.say((e as Error).message, true)
    }
  }
  return (
    <>
      <button type="button" className="quiet" onClick={() => dialog.current?.showModal()}>
        <Icon name="menu" />
        <span>Project</span>
      </button>
      <dialog ref={dialog} aria-label="Project" onClick={(e) => e.target === dialog.current && close()} onClose={() => setSure(null)}>
        <div className="sheet">
          <button type="button" className="bare close" aria-label="Close" onClick={close}><Icon name="close" /></button>
          <h2>Project</h2>
          <label className="field">Name
            <input value={project.name} maxLength={80} onChange={(e) => app.edit((p) => ({ ...p, name: e.target.value }), 'name')} onBlur={() => app.settle()} />
          </label>
          <fieldset className="colours">
            <legend>Drawing colours</legend>
            {(['main', 'second'] as const).map((k) => (
              <label key={k}><input type="color" value={project.look[k]} onChange={(e) => app.edit((p) => ({ ...p, look: { ...p.look, [k]: e.target.value } }), `look-${k}`)} onBlur={() => app.settle()} />{k === 'main' ? 'Main' : 'Second'}</label>
            ))}
          </fieldset>
          <h3>Save and open</h3>
          <p>Your work is saved in this browser as you go. Save a file to move it to another computer or keep a copy.</p>
          {own && <label className="check"><input type="checkbox" checked={withVideos} onChange={(e) => setWith(e.target.checked)} />Include the videos</label>}
          <div className="row">
            <button type="button" className="main" onClick={() => void app.saveFile(own && withVideos)}>Save a project file</button>
            <button type="button" onClick={open}>Open a project file</button>
          </div>
          <h3>Touchline</h3>
          <p>Bring in the clips you marked in Touchline, then open the same recording here.</p>
          <div className="row"><button type="button" onClick={list}>Import a clip list</button></div>
          <h3>Start again</h3>
          {sure ? (
            <>
              <p>This replaces everything here, including your clips and drawings. It can’t be undone.</p>
              <div className="row">
                <button type="button" className="danger" onClick={() => { const w = sure; close(); if (w === 'new') app.newProject(); else void app.reset() }}>{sure === 'new' ? 'Start an empty project' : 'Bring back the demo'}</button>
                <button type="button" onClick={() => setSure(null)}>Cancel</button>
              </div>
            </>
          ) : (
            <div className="row">
              <button type="button" onClick={() => setSure('new')}>Empty project…</button>
              <button type="button" onClick={() => setSure('reset')}>Demo clips…</button>
            </div>
          )}
          <details>
            <summary>Keyboard shortcuts</summary>
            <dl className="keys">
              {[['Space', 'Play or pause'], ['← →', 'One frame. With Shift, ten'], ['N', 'Next drawing, in Present'], ['C', 'Clear the screen, in Present'], ['Enter', 'Finish a shape'], ['Ctrl Z', 'Undo'], ['Delete', 'Delete the chosen drawing'], ...tools.map((t) => [t.key.toUpperCase(), t.name])].map(([k, v]) => (
                <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
              ))}
            </dl>
          </details>
        </div>
      </dialog>
    </>
  )
}
