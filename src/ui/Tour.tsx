import { useEffect, useState } from 'react'
import type { App } from '../app.ts'
import { useStore } from '../store.ts'
import { steps } from '../tour.ts'
import { Icon } from './icons.tsx'

export function Tour({ app }: { app: App }) {
  const n = useStore(app.store, (s) => s.tour)
  return n === null ? null : <Card app={app} n={n} />
}

function Card({ app, n }: { app: App; n: number }) {
  const step = steps[n]!
  // Redraw whenever anything changes, because any of it could finish the step.
  useStore(app.store, (s) => s)
  useStore(app.player.store, (s) => s)
  const [finished, setFinished] = useState(-1)
  // Once done, a step stays done.
  const done = finished === n || (step.done?.(app, app.tourBefore) ?? false)
  useEffect(() => {
    if (done) setFinished(n)
  }, [done, n])
  useEffect(() => {
    document.querySelector(`[data-spot~='${step.spot}']`)?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [step])
  const last = n === steps.length - 1
  return (
    <section className="tour" aria-label="Tour">
      {step.spot && !done && <style>{`[data-spot~='${step.spot}'] { outline: 4px solid #fff !important; outline-offset: -4px !important; }`}</style>}
      <div aria-live="polite">
        <h2>{done && <Icon name="check" />}{step.title}</h2>
        <p>{done && step.after ? step.after : step.text}</p>
      </div>
      {n === 0 ? (
        <div className="row">
          <button type="button" className="main" onClick={() => void app.startTour()}>Start the tour</button>
          <button type="button" onClick={() => void app.endTour()}>No thanks</button>
        </div>
      ) : (
        <>
          <div className="row">
            <button type="button" disabled={n === 1} onClick={() => app.tourTo(n - 1)}>Back</button>
            {last ? <button type="button" className="main" onClick={() => void app.endTour()}>Finish</button>
              : <button type="button" className={done || !step.done ? 'main' : undefined} onClick={() => app.tourTo(n + 1)}>{done || !step.done ? 'Next' : 'Skip this step'}</button>}
          </div>
          <div className="row foot">
            <p className="aside">Step {n} of {steps.length - 1}</p>
            {!last && <button type="button" className="link" onClick={() => void app.endTour()}>End tour</button>}
          </div>
        </>
      )}
    </section>
  )
}
