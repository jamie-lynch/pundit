import { useEffect } from 'react'
import type { App, Tool } from '../app.ts'
import { sports, type SportId } from '../pitch/sports.ts'

/** In the order they appear, so the number keys match. */
export const tools: { id: Tool; name: string; hint: string; key: string }[] = [
  { id: 'select', name: 'Select', hint: 'Tap a drawing to choose it. Drag it to move it.', key: 'v' },
  { id: 'arrow', name: 'Arrow', hint: 'Drag from start to finish.', key: '1' },
  { id: 'freeArrow', name: 'Run', hint: 'Draw the path of a run. The arrow goes on the end.', key: '2' },
  { id: 'line', name: 'Line', hint: 'Drag from one end to the other.', key: '3' },
  { id: 'curve', name: 'Curve', hint: 'Tap points along the curve. Tap the last one again to finish.', key: '4' },
  { id: 'pen', name: 'Pen', hint: 'Draw freely.', key: '5' },
  { id: 'area', name: 'Area', hint: 'Drag a box, or tap the corners and tap the first one again to finish.', key: '6' },
  { id: 'circle', name: 'Circle', hint: 'Drag from the centre to the edge. It shows how far across it is.', key: 'o' },
  { id: 'distance', name: 'Distance', hint: 'Drag between two places to measure them.', key: '7' },
  { id: 'offside', name: 'Offside', hint: 'Tap a player or the pitch. This is a guide, not a ruling.', key: '8' },
  { id: 'spot', name: 'Spotlight', hint: 'Tap a player. Tap again to take it off.', key: '9' },
  { id: 'ring', name: 'Ring', hint: 'Tap a player. Tap again to take it off.', key: '0' },
  { id: 'link', name: 'Link', hint: 'Tap each player in turn. Tap the last one again to finish.', key: 'l' },
  { id: 'trail', name: 'Trail', hint: 'Tap a player to show where they have just been. Tap again to take it off.', key: 'r' },
  { id: 'text', name: 'Label', hint: 'Tap where the words should go. Tap a player to label them.', key: 't' },
]

/** Most sports have no offside line, so that tool only shows up for those that do, or before anyone has said. */
export const toolsFor = (sport: SportId | null) => (sport && !sports[sport].offside ? tools.filter((t) => t.id !== 'offside') : tools)

export const shortcuts: [string, string][] = [
  ['Space', 'Play or pause'],
  ['← →', 'One frame. With Shift, ten'],
  ['N', 'Next drawing, in Present'],
  ['C', 'Clear the screen, in Present'],
  ['Enter', 'Finish a shape'],
  ['Ctrl Z', 'Undo'],
  ['Delete', 'Delete the chosen drawing'],
  ...tools.map((t): [string, string] => [t.key.toUpperCase(), t.name]),
]

export function useKeys(app: App): void {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (el.closest('input:not([type=range]):not([type=checkbox]), textarea, select, dialog')) return
      const s = app.store.get()
      const key = e.key.toLowerCase()
      if (e.ctrlKey || e.metaKey) {
        if (key === 'z' && !e.shiftKey) app.undo()
        else if (key === 'z' || key === 'y') app.redo()
        else return
        return e.preventDefault()
      }
      if (e.altKey) return
      // Buttons and sliders keep the keys that work them.
      const onControl = el.matches('button, a, summary, input')
      if (key === ' ' || key === 'enter') {
        if (onControl) return
        if (key === ' ') app.player.toggle()
        else app.finishDraft()
      } else if (key === 'arrowleft' || key === 'arrowright') {
        if (el.matches('input')) return
        app.player.step((key === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 10 : 1))
      } else if (key === 'escape') {
        if (s.lining) app.setLining({ active: null })
        else if (s.draft || s.typing) app.store.set({ draft: null, typing: null })
        else app.store.set({ selected: null })
      } else if (key === 'delete' || key === 'backspace') {
        if (!s.selected) return
        app.remove(s.selected)
      } else if (s.lining) return
      else if (key === 'n' && s.mode === 'present') app.next()
      else if (key === 'c' && s.mode === 'present') app.clear()
      else {
        const t = tools.find((x) => x.key === key)
        if (!t || !toolsFor(app.clip?.sport ?? null).includes(t)) return
        app.setTool(t.id)
      }
      e.preventDefault()
    }
    addEventListener('keydown', down)
    return () => removeEventListener('keydown', down)
  }, [app])
}
