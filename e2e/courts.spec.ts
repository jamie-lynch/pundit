import { expect, test, type Page } from '@playwright/test'
import { button, colourAt, drag, goTo, isYellow, mode, onPitch, pick, plainFilePicker, project, ready, saved, start, tap, tool } from './helpers.ts'

test.beforeEach(async ({ page }) => {
  await plainFilePicker(page)
  await start(page)
})
const open = async (page: Page, name: RegExp) => {
  await page.locator('.clip').filter({ hasText: name }).click()
  await ready(page)
  await mode(page, 'Prepare')
}
/** Opens a clip as if it were someone's own, and waits for it to replace the one on screen. */
const own = async (page: Page, sport: string) => {
  await pick(page, button(page, 'Open your own video'), `public/clips/${sport}.mp4`)
  await expect(page.getByLabel('Clip name')).toHaveValue(sport)
  await ready(page)
}

test('a tennis court can be lined up from behind the baseline', async ({ page }) => {
  await own(page, 'tennis')
  await goTo(page, 50)
  await button(page, 'Line up the pitch').click()
  await page.getByLabel('Sport').selectOption('Tennis')
  await expect(page.getByLabel('Filmed from')).toHaveValue('end')
  await expect(page.getByLabel('Length, m')).toHaveCount(0)
  // Near is the end the camera is behind, which is x = 0. Right is y = 0.
  const spots: [string, [number, number]][] = [
    ['Near baseline, right doubles sideline', [0, 0]],
    ['Near baseline, left singles sideline', [0, 9.6]],
    ['Far baseline, left doubles sideline', [23.77, 10.97]],
    ['Far service line, right singles sideline', [18.285, 1.37]],
  ]
  const places = await onPitch(page, 'tennis', 50, spots.map((s) => s[1]))
  for (const [i, [label]] of spots.entries()) {
    await button(page, label).click()
    await tap(page, places[i]![0] + (i % 2 ? 3 : -3), places[i]![1] + 2)
  }
  await expect(page.getByText('Snapped to the lines it found.')).toBeVisible({ timeout: 20_000 })
  await button(page, 'Use this').click()
  const clip = (await saved(page)).clips.at(-1)
  expect(clip.sport).toBe('tennis')
  const { camera } = await (await page.request.get('/clips/tennis.json')).json()
  for (const p of [[2, 2], [20, 9], [12, 5]] as [number, number][]) {
    const [a, b] = [project(clip.lineups[0].h, p), project(camera[50], p)]
    expect(Math.hypot(a[0] - b[0], a[1] - b[1]), 'pixels away from the painted lines').toBeLessThan(4)
  }
  // There is no offside in tennis.
  const tools = page.getByRole('navigation', { name: 'Drawing tools' })
  await expect(tools.getByRole('button', { name: 'Trail' })).toBeVisible()
  await expect(tools.getByRole('button', { name: 'Offside' })).toHaveCount(0)
})

test('a trail shows where a player has been, behind them, and can be made longer', async ({ page }) => {
  await open(page, /Pulled wide/)
  await button(page, 'Clear').click()
  const frame = 108
  await goTo(page, frame)
  const { paths } = await (await page.request.get('/clips/tennis.json')).json()
  const near = paths.find((p: { start: number; points: number[] }) => p.start < 20 && p.points[(frame - p.start) * 5]! < 2)
  const was = (f: number): [number, number] => near.points.slice((f - near.start) * 5, (f - near.start) * 5 + 2)
  const [now, second, older] = (await onPitch(page, 'tennis', frame, [was(frame), was(frame - 25), was(20)])) as [number, number][]
  await tool(page, 'Trail')
  await tap(page, now![0], now![1] - 60)
  expect(isYellow(await colourAt(page, ...second!)), 'where they were a second ago').toBe(true)
  await page.locator('.items li').getByRole('button', { name: 'Trail', exact: true }).click()
  await page.getByRole('slider', { name: /^Last 4 seconds/ }).fill('1')
  expect(isYellow(await colourAt(page, ...older!))).toBe(false)
  await page.getByRole('slider', { name: /^Last 1 second/ }).fill('4')
  // Their shirt is white, and stays so.
  const chest = await colourAt(page, now![0], now![1] - 110)
  expect(Math.min(...chest)).toBeGreaterThan(120)
})

test('a trail says what it needs when nobody has been tracked', async ({ page }) => {
  await own(page, 'tennis')
  await tool(page, 'Trail')
  await tap(page, 900, 900)
  await expect(page.getByText('A trail needs the players tracked.')).toBeVisible()
})

/** Places each point a few pixels out, as a person would. */
async function lineUp(page: Page, sport: string, frame: number, spots: [string, [number, number]][]): Promise<void> {
  const places = await onPitch(page, sport, frame, spots.map((s) => s[1]))
  for (const [i, [label]] of spots.entries()) {
    await button(page, label).click()
    await tap(page, places[i]![0] + (i % 2 ? 1.5 : -1.5), places[i]![1] + (i % 3 ? 1 : -1))
  }
}
/** How many pixels of a 1920-wide picture a line-up is out by, at the worst of some places. */
async function outBy(page: Page, sport: string, frame: number, h: number[], places: [number, number][]): Promise<number> {
  const right = await onPitch(page, sport, frame, places)
  return Math.max(...places.map((p, i) => Math.hypot(project(h, p)[0] - right[i]![0], project(h, p)[1] - right[i]![1])))
}

test('a cricket strip can be lined up well enough to draw in the outfield', async ({ page }) => {
  await own(page, 'cricket')
  await goTo(page, 88)
  await button(page, 'Line up the pitch').click()
  await page.getByLabel('Sport').selectOption('Cricket')
  await expect(page.getByLabel('Filmed from')).toHaveValue('end')
  await lineUp(page, 'cricket', 88, [
    ['Near bowling crease, right return crease', [0, 0.205]],
    ['Near bowling crease, left return crease', [0, 2.845]],
    ['Near popping crease, left return crease', [1.22, 2.845]],
    ['Far popping crease, right return crease', [18.9, 0.205]],
    ['Far bowling crease, right return crease', [20.12, 0.205]],
    ['Far bowling crease, left return crease', [20.12, 2.845]],
  ])
  await expect(page.getByText('Snapped to the lines it found.')).toBeVisible({ timeout: 20_000 })
  await button(page, 'Use this').click()
  const clip = (await saved(page)).clips.at(-1)
  expect(clip.sport).toBe('cricket')
  // Cover, slip and mid-on, all well away from the strip.
  expect(await outBy(page, 'cricket', 88, clip.lineups[0].h, [[9, 20], [32, 5], [-2, -11]])).toBeLessThan(8)
})

test('a dressage arena can be lined up by its letters, and a circle set to an exact size', async ({ page }) => {
  await own(page, 'dressage')
  await goTo(page, 125)
  await button(page, 'Line up the pitch').click()
  await page.getByLabel('Sport').selectOption('Dressage')
  // The short arena has no V, P, R or S.
  await expect(button(page, 'V')).toBeVisible()
  await page.getByLabel('Size').selectOption('40 × 20 m')
  await expect(button(page, 'V')).toHaveCount(0)
  await page.getByLabel('Size').selectOption('60 × 20 m')
  await expect(page.getByLabel('Filmed from')).toHaveValue('side')
  // There is nothing painted to snap to.
  await expect(page.getByLabel('Snap to the painted lines')).toHaveCount(0)
  await lineUp(page, 'dressage', 125, [['V', [18, 20]], ['S', [42, 20]], ['B', [30, 0]], ['R', [42, 0]]])
  await expect(page.getByText('the foot of the boards')).toBeVisible()
  await button(page, 'Use this').click()
  const clip = (await saved(page)).clips.at(-1)
  expect(clip.sport).toBe('dressage')
  expect(await outBy(page, 'dressage', 125, clip.lineups[0].h, [[30, 10], [22, 14], [38, 5]])).toBeLessThan(10)

  await tool(page, 'Circle')
  const [middle, edge] = await onPitch(page, 'dressage', 125, [[30, 10], [37, 10]])
  await drag(page, middle!, edge!)
  await page.locator('.items li').getByRole('button', { name: 'Circle', exact: true }).click()
  const across = page.getByLabel('Distance across, m')
  expect(Math.abs(+(await across.inputValue()) - 14)).toBeLessThan(0.5)
  await across.fill('20')
  await across.press('Enter')
  const [a, b] = (await saved(page)).clips.at(-1).items.at(-1).points
  expect(2 * Math.hypot(a[0] - b[0], a[1] - b[1])).toBeCloseTo(20, 3)
  const [line, sand] = await onPitch(page, 'dressage', 125, [[a[0] + 10 * Math.cos(-0.9), a[1] + 10 * Math.sin(-0.9)], [a[0] + 8 * Math.cos(-0.9), a[1] + 8 * Math.sin(-0.9)]])
  await expect.poll(async () => isYellow(await colourAt(page, ...line!))).toBe(true)
  expect(isYellow(await colourAt(page, ...sand!))).toBe(false)
})

test('a horse is called a horse, and its trail is drawn on the sand behind it', async ({ page }) => {
  await open(page, /Is the circle round/)
  await button(page, 'Clear').click()
  await goTo(page, 200)
  const { paths } = await (await page.request.get('/clips/dressage.json')).json()
  expect(paths).toHaveLength(1)
  const at = (f: number): [number, number] => paths[0].points.slice((f - paths[0].start) * 5, (f - paths[0].start) * 5 + 2)
  const [now, before] = await onPitch(page, 'dressage', 200, [at(200), at(150)])
  await tool(page, 'Trail')
  await expect(page.locator('body')).not.toContainText(/Tap a player/)
  await tap(page, now![0], now![1] - 60)
  expect(isYellow(await colourAt(page, ...before!)), 'where it was two seconds ago').toBe(true)
})
