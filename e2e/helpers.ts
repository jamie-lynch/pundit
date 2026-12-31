import { expect, type Locator, type Page } from '@playwright/test'

export async function start(page: Page): Promise<void> {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await ready(page)
  expect(errors).toEqual([])
}
export const stage = (page: Page): Locator => page.locator('.stage canvas').first()
export const ready = (page: Page) => expect(stage(page)).toHaveAttribute('data-ready', 'true', { timeout: 20_000 })
export const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
export const mode = (page: Page, name: string) => page.getByRole('group', { name: 'What you’re doing' }).getByRole('button', { name }).click()
export const tool = (page: Page, name: string) => page.getByRole('navigation', { name: 'Drawing tools' }).getByRole('button', { name, exact: true }).click()

/** Goes to a frame of the clip, counted from 0. */
export async function goTo(page: Page, frame: number): Promise<void> {
  await page.getByRole('slider', { name: 'Position in the clip' }).fill(String(frame))
  await ready(page)
}

/** A place in the picture, given in pixels of the 1920 × 1080 video. */
export async function at(page: Page, x: number, y: number): Promise<[number, number]> {
  const b = (await stage(page).boundingBox())!
  return [b.x + (x / 1920) * b.width, b.y + (y / 1080) * b.height]
}
export async function tap(page: Page, x: number, y: number): Promise<void> {
  await page.mouse.click(...(await at(page, x, y)))
}
export async function drag(page: Page, ...points: [number, number][]): Promise<void> {
  const [first, ...rest] = points
  await page.mouse.move(...(await at(page, ...first!)))
  await page.mouse.down()
  for (const p of rest) await page.mouse.move(...(await at(page, ...p)), { steps: 5 })
  await page.mouse.up()
}

/** Average colour of a small square of what is on screen, in video pixels. */
export function colourAt(page: Page, x: number, y: number, size = 4): Promise<number[]> {
  return page.evaluate(
    async ([x, y, size]) => {
      const from = document.querySelector<HTMLCanvasElement>('.stage canvas')!
      // Give the picture two refreshes to catch up.
      await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))
      const c = new OffscreenCanvas(size!, size!).getContext('2d')!
      c.drawImage(from, x! - size! / 2, y! - size! / 2, size!, size!, 0, 0, size!, size!)
      const d = c.getImageData(0, 0, size!, size!).data
      return [0, 1, 2].map((k) => Math.round(d.reduce((s, v, i) => (i % 4 === k ? s + v : s), 0) / (size! * size!)))
    },
    [x, y, size],
  )
}
export const isYellow = ([r, g, b]: number[]) => r! > 170 && g! > 150 && b! < 110
/** Picture position of a place on the pitch, from the tracking that comes with a demo clip. */
export async function onPitch(page: Page, sport: string, frame: number, points: [number, number][]): Promise<[number, number][]> {
  const { camera } = await (await page.request.get(`/clips/${sport}.json`)).json()
  const h = camera[frame] as number[]
  return points.map(([x, y]) => {
    const w = h[6]! * x + h[7]! * y + h[8]!
    return [((h[0]! * x + h[1]! * y + h[2]!) / w) * 1920, ((h[3]! * x + h[4]! * y + h[5]!) / w) * 1920]
  })
}

/** Chooses a file in place of the browser's own window. Call before `start`. */
export async function plainFilePicker(page: Page): Promise<void> {
  await page.addInitScript(() => Reflect.deleteProperty(window, 'showOpenFilePicker'))
}
type Upload = string | { name: string; mimeType: string; buffer: Buffer }
export async function pick(page: Page, by: Locator, file: Upload): Promise<void> {
  const chooser = page.waitForEvent('filechooser')
  await by.click()
  await (await chooser).setFiles(file)
}
/** The saved project, as it is kept in the browser. */
export async function saved(page: Page): Promise<any> {
  await page.waitForTimeout(600)
  return page.evaluate(
    () =>
      new Promise((ok) => {
        const r = indexedDB.open('pundit')
        r.onsuccess = () => {
          const q = r.result.transaction('project').objectStore('project').get('current')
          q.onsuccess = () => {
            r.result.close()
            ok(q.result)
          }
        }
      }),
  )
}
export const project = (h: number[], [x, y]: [number, number]): [number, number] => {
  const w = h[6]! * x + h[7]! * y + h[8]!
  return [((h[0]! * x + h[1]! * y + h[2]!) / w) * 1920, ((h[3]! * x + h[4]! * y + h[5]!) / w) * 1920]
}
