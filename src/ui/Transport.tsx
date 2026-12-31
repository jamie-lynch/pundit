import { clipOf, type App } from '../app.ts'
import { useStore } from '../store.ts'
import { lengthOf } from '../timeline.ts'
import { Icon } from './icons.tsx'

export const clock = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`
const speeds = [0.25, 0.5, 1]

export function Transport({ app }: { app: App }) {
  const clip = useStore(app.store, clipOf)!
  const make = useStore(app.store, (s) => s.mode === 'make')
  const p = useStore(app.player.store, (s) => s)
  const { player } = app
  const total = make ? lengthOf(clip) : (clip.last - clip.first + 1) / clip.fps
  const now = make ? p.time : (p.frame - clip.first) / clip.fps
  const rest = () => player.jog(0)
  return (
    <div className="transport" data-spot="transport" role="group" aria-label="Playback">
      <div className="scrub">
        <input type="range" aria-label="Position in the clip" min={0} max={make ? Math.round(total * clip.fps) - 1 : clip.last - clip.first} value={Math.round(now * clip.fps)}
          aria-valuetext={`${now.toFixed(1)} seconds`}
          onPointerDown={() => player.pause()}
          onChange={(e) => (make ? player.seekTime(+e.target.value / clip.fps) : player.seek(clip.first + +e.target.value))} />
        <output className="clock">{clock(now)} <span>/ {clock(total)}</span></output>
      </div>
      <div className="buttons">
        <button type="button" className="big" aria-label="Back one frame" title="Back one frame (←)" onClick={() => player.step(-1)}><Icon name="back" /></button>
        <button type="button" className="big play" data-spot="play" aria-label={p.playing ? 'Pause' : 'Play'} title="Play or pause (space)" onClick={() => player.toggle()}><Icon name={p.playing ? 'pause' : 'play'} /></button>
        <button type="button" className="big" aria-label="Forward one frame" title="Forward one frame (→)" onClick={() => player.step(1)}><Icon name="forward" /></button>
      </div>
      {!make && (
        <>
          <div className="speeds" role="group" aria-label="Speed">
            {speeds.map((v) => (
              <button key={v} type="button" aria-pressed={p.speed === v} onClick={() => player.store.set({ speed: v })}>{v === 1 ? 'Full' : v === 0.5 ? '½' : '¼'}<span className="sr">{v === 1 ? ' speed' : v === 0.5 ? ' half speed' : ' quarter speed'}</span></button>
            ))}
          </div>
          <label className="jog">
            <span>Jog</span>
            <input type="range" min={-10} max={10} step={0.1} value={p.jog} onChange={(e) => player.jog(+e.target.value)}
              onPointerUp={rest} onPointerCancel={rest} onLostPointerCapture={rest} onKeyUp={rest} onBlur={rest} />
          </label>
        </>
      )}
    </div>
  )
}
