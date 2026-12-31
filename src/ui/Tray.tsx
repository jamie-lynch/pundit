import { useState, type DragEvent } from 'react'
import { count, type App } from '../app.ts'
import { useStore } from '../store.ts'
import { lengthOf } from '../timeline.ts'
import { choose, videos } from './files.ts'
import { Icon } from './icons.tsx'

export function VideoButton({ app, className, label, replace = false }: { app: App; className?: string; label: string; replace?: boolean }) {
  return (
    <button type="button" className={className} onClick={async () => {
      const f = await choose(videos, 'Video', true)
      if (f) await (replace ? app.replaceVideo(f.file, f.handle) : app.addVideo(f.file, f.handle))
    }}>
      <Icon name="plus" />
      <span>{label}</span>
    </button>
  )
}

export function Tray({ app }: { app: App }) {
  const project = useStore(app.store, (s) => s.project)
  const current = useStore(app.store, (s) => s.current)
  const list = useStore(app.store, (s) => s.list)
  const [over, setOver] = useState(false)
  const drop = (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    const file = e.dataTransfer.files[0]
    if (!file) return
    if (file.name.endsWith('.pundit')) void app.openFile(file)
    else void app.addVideo(file)
  }
  return (
    <footer className="tray" data-over={over} onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={drop}>
      <h2 className="sr">Clips</h2>
      <ul>
        {project.clips.map((c) => (
          <li key={c.id}>
            <button type="button" className="clip" aria-current={c.id === current} onClick={() => c.id !== current && void app.openClip(c.id)}>
              {c.thumb ? <img src={c.thumb} alt="" /> : <span className="blank" />}
              <span className="name">{c.name}</span>
              <span className="facts">{lengthOf(c).toFixed(0)}s, {count(c.items.length, 'drawing')}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="add" data-spot="open">
        <VideoButton app={app} label={list ? 'Open the recording' : 'Open your own video'} className={list ? 'main' : undefined} />
        <p>{list ? `${count(list.clips.length, 'clip')} from Touchline waiting.` : 'It stays on this computer.'}</p>
        {list && <button type="button" className="link" onClick={() => app.store.set({ list: null })}>Cancel</button>}
      </div>
    </footer>
  )
}
