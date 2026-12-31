/** The tour for new users. Each step asks for one thing and notices when it has been done. Any step can be skipped. */
import type { App } from './app.ts'

/** How things were when a step began. */
export interface Before {
  frame: number
  live: number
}
export interface Step {
  title: string
  text: string
  /** Shown once it has been done, in place of `text`. */
  after?: string
  /** What to point at: a `data-spot` on the screen. */
  spot?: string
  /** Sets the scene, so a step works even if the ones before it were skipped. */
  enter?: (app: App) => void
  done?: (app: App, before: Before) => boolean
}

function present(app: App): void {
  if (app.store.get().mode !== 'present') app.setMode('present')
}
/** Paused on the frame the demo's drawings were made for. */
function atDrawings(app: App): void {
  present(app)
  app.player.pause()
  app.player.seek(app.clip?.items[0]?.frame ?? 0)
}
const onScreen = (app: App) => app.store.get().shown.length + app.store.get().live.length

export const steps: readonly Step[] = [
  {
    title: 'New to Pundit?',
    text: 'Take a two-minute tour on the demo clip. You can skip any step, and nothing you do in it is kept.',
  },
  {
    title: 'Play the clip',
    text: 'Press Play to watch the move.',
    after: 'You can also slow it down, step one frame at a time, or push Jog left and right.',
    spot: 'play',
    enter: (app) => {
      present(app)
      app.player.pause()
      app.player.seek(app.clip?.first ?? 0)
    },
    done: (app) => app.player.store.get().playing,
  },
  {
    title: 'Bring on a drawing',
    text: 'This clip has drawings ready. Press Next drawing to bring one on.',
    after: 'Each press brings on the next one. You can also tap any drawing in the list to show or hide it.',
    spot: 'next',
    enter: atDrawings,
    done: (app) => app.store.get().shown.length > 0,
  },
  {
    title: 'Draw an arrow',
    text: 'Arrow is chosen. Drag across the grass to draw one.',
    after: 'It lies on the pitch, and players run over it.',
    spot: 'stage',
    enter: (app) => {
      atDrawings(app)
      app.setTool('arrow')
    },
    done: (app, before) => app.store.get().live.length > before.live,
  },
  {
    title: 'Watch it stay put',
    text: 'Press Play again, or drag Jog.',
    after: 'The camera moves, but the drawings stay in their place on the pitch.',
    spot: 'transport',
    enter: (app) => {
      atDrawings(app)
      if (!onScreen(app)) app.next()
    },
    done: (app, before) => Math.abs(app.player.store.get().frame - before.frame) >= 15,
  },
  {
    title: 'Follow a player',
    text: 'Spotlight is chosen. Tap a player to put it on them.',
    after: 'It follows them when the clip plays. Tap them again to take it off.',
    spot: 'stage',
    enter: (app) => {
      atDrawings(app)
      app.setTool('spot')
    },
    done: (app, before) => app.store.get().live.length > before.live && app.store.get().live.some((i) => i.kind === 'spot' && i.follow.some((f) => f.anchors.some((a) => a.path !== null))),
  },
  {
    title: 'Clear the screen',
    text: 'Press Clear to take everything off.',
    after: 'Drawings made live are gone. Prepared ones can come back on.',
    spot: 'clear',
    enter: (app) => {
      present(app)
      if (!onScreen(app)) app.next()
    },
    done: (app) => onScreen(app) === 0,
  },
  {
    title: 'What viewers see',
    text: 'Output window opens a second window with only the picture and drawings. Put it on the screen your viewers see.',
    spot: 'output',
    enter: present,
  },
  {
    title: 'Get a clip ready',
    text: 'Open Prepare.',
    after: 'Work down this panel for each new clip: line up the pitch, track the clip, then draw. The demo clips are already done.',
    spot: 'mode-prepare',
    enter: present,
    done: (app) => app.store.get().mode === 'prepare',
  },
  {
    title: 'Save a finished video',
    text: 'Open Make a clip.',
    after: 'Freeze the picture, drag the bars to set when each drawing shows, then press Save as a video.',
    spot: 'mode-make',
    enter: (app) => {
      if (app.store.get().mode === 'make') app.setMode('prepare')
    },
    done: (app) => app.store.get().mode === 'make',
  },
  {
    title: 'That’s the tour',
    text: 'Keep trying things on the demo, or open your own video. You can take this tour again from Help.',
    spot: 'open',
    enter: present,
  },
]
