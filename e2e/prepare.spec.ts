import { expect, test, type Page } from '@playwright/test'
import { button, colourAt, drag, goTo, isYellow, mode, onPitch, pick, plainFilePicker, project, ready, saved, start, tap, tool } from './helpers.ts'

const video = 'public/clips/football.mp4'
const name = (page: Page) => page.getByLabel('Clip name')

test.beforeEach(async ({ page }) => {
  await plainFilePicker(page)
  await start(page)
})

async function openOwn(page: Page) {
  await pick(page, button(page, 'Open your own video'), video)
  await expect(name(page)).toHaveValue('football')
  await ready(page)
}
async function lineUp(page: Page, frame: number, wobble: number) {
  await goTo(page, frame)
  await button(page, 'Line up the pitch').click()
  await button(page, 'Right end').click()
  // Football, 105 × 68: penalty area, goal area and spot.
  const spots: [RegExp, [number, number]][] = [
    [/^Right penalty area, front, near/, [88.5, 13.84]],
    [/^Right penalty area, front, far/, [88.5, 54.16]],
    [/^Right goal area, front, near/, [99.5, 24.84]],
    [/^Right goal area, front, far/, [99.5, 43.16]],
    [/^Right penalty area, goal line, far/, [105, 54.16]],
  ]
  const places = await onPitch(page, 'football', 140 + frame, spots.map((s) => s[1]))
  for (const [i, [label]] of spots.entries()) {
    await button(page, label).click()
    await tap(page, places[i]![0] + (i % 2 ? wobble : -wobble), places[i]![1] + (i % 3 ? wobble : -wobble))
  }
  return places
}

test('lining up by hand, then tracking, keeps drawings on the pitch and players in front', async ({ page }) => {
  test.setTimeout(240_000)
  await openOwn(page)
  await expect(page.getByText('drawings will lie flat')).toBeVisible()
  // Frames 140 to 180 only, to keep this quick.
  await page.getByLabel(/^Ends at/).fill('180')
  await page.getByLabel(/^Starts at/).fill('140')
  const frame = 160
  await lineUp(page, frame - 140, 3)
  await expect(page.getByText('Snapped to the lines it found.')).toBeVisible({ timeout: 20_000 })
  await button(page, 'Use this').click()
  const { h } = (await saved(page)).clips.at(-1).lineups[0]
  const { camera, paths } = await (await page.request.get('/clips/football.json')).json()
  for (const p of [[85, 20], [100, 50], [90, 34]] as [number, number][]) {
    const [a, b] = [project(h, p), project(camera[frame], p)]
    expect(Math.hypot(a[0] - b[0], a[1] - b[1]), 'pixels away from the painted lines').toBeLessThan(4)
  }

  await button(page, 'Track this clip').click()
  await expect(page.getByText('Following the camera')).toBeVisible()
  await expect(page.getByText('The whole clip is tracked.')).toBeVisible({ timeout: 200_000 })
  await expect(page.getByText('found by colour')).toHaveCount(0)
  const { tracking } = (await saved(page)).clips.at(-1)
  expect(tracking.paths.length).toBeGreaterThan(12)

  // A filled box round a red player: the grass is tinted and the player isn't.
  const player = paths.find((p: { start: number; colour: number[]; points: number[] }) => p.start === 0 && p.colour[0]! > 110 && p.colour[1]! < 60 && p.points[160 * 5]! > 80 && p.points[160 * 5]! < 100)
  const [x, y, tall] = player.points.slice(160 * 5, 160 * 5 + 3)
  const [feet] = await onPitch(page, 'football', 160, [[x, y]])
  const chest: [number, number] = [feet![0], feet![1] - tall * 1920 * 0.68]
  const [grass] = await onPitch(page, 'football', 160, [[x - 3, y - 1]])
  await goTo(page, 20)
  const before = [await colourAt(page, ...chest), await colourAt(page, ...grass!)]
  await tool(page, 'Area')
  await drag(page, ...(await onPitch(page, 'football', 160, [[x - 5, y - 5], [x + 5, y + 6]])) as [number, number][])
  const after = [await colourAt(page, ...chest), await colourAt(page, ...grass!)]
  const change = (k: number) => Math.max(...before[k]!.map((v, i) => Math.abs(v - after[k]![i]!)))
  expect(change(1), 'grass').toBeGreaterThan(25)
  expect(change(0), 'player').toBeLessThan(12)
})

test('drawings can be moved, recoloured, relabelled, deleted and undone', async ({ page }) => {
  await mode(page, 'Prepare')
  await goTo(page, 155)
  const [a, b, a2] = await onPitch(page, 'football', 155, [[76, 14], [76, 26], [72, 14]])
  await drag(page, a!, b!)
  await tool(page, 'Select')
  const items = page.locator('.items li')
  await expect(items).toHaveCount(5)
  const mid: [number, number] = [(a![0] + b![0]) / 2, (a![1] + b![1]) / 2]
  await tap(page, ...mid)
  await expect(page.getByRole('heading', { name: 'Arrow' })).toBeVisible()
  await drag(page, a!, a2!)
  let item = (await saved(page)).clips[0].items.at(-1)
  expect(item.points[0][0]).toBeCloseTo(72, 0)
  expect(item.points[1][0]).toBeCloseTo(76, 0)
  await page.getByRole('group', { name: 'Colour of this drawing' }).getByRole('button', { name: 'White' }).click()
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  item = (await saved(page)).clips[0].items.at(-1)
  expect(item.points[0][0]).toBeCloseTo(76, 0)
  await tap(page, ...mid)
  await page.keyboard.press('Delete')
  await expect(items).toHaveCount(4)
})

test('a drawing on the wrong player can be dragged to the right one, from there on', async ({ page }) => {
  await mode(page, 'Prepare')
  await goTo(page, 155)
  await name(page).fill('Edited')
  await button(page, 'Ring').last().click()
  const first = (await saved(page)).clips[0].items[3].follow[0].anchors
  await goTo(page, 180)
  const { paths } = await (await page.request.get('/clips/football.json')).json()
  const spot = (id: number, f: number) => {
    const p = paths.find((q: { id: number }) => q.id === id)
    return p.points.slice((f - p.start) * 5, (f - p.start) * 5 + 3) as [number, number, number]
  }
  const from = spot(first[0].path, 180)
  const other = paths.find((p: { id: number; start: number; points: number[] }) => {
    if (p.start || p.points.length < 1250 || p.id === first[0].path) return false
    const q = p.points.slice(900, 903)
    return p.points[904] && Math.hypot(q[0]! - from[0], q[1]! - from[1]) > 5 && q[0]! > 78 && q[1]! > 10
  })
  const [a, b] = await onPitch(page, 'football', 180, [[from[0], from[1]], [other.points[900], other.points[901]]])
  await drag(page, a!, [b![0], b![1] - other.points[902] * 1920 * 0.5])
  const { anchors } = (await saved(page)).clips[0].items[3].follow[0]
  expect(anchors[0]).toEqual(first[0])
  expect(anchors.at(-1)).toMatchObject({ frame: 180, path: other.id })
})

test('work is still there after a reload, including your own video', async ({ page }) => {
  await openOwn(page)
  await name(page).fill('My clip')
  await drag(page, [500, 500], [900, 600])
  await expect(page.locator('.items li')).toHaveCount(1)
  await page.waitForTimeout(600)
  await page.reload()
  await ready(page)
  await button(page, /My clip/).click()
  await ready(page)
  await mode(page, 'Prepare')
  await expect(page.locator('.items li')).toHaveCount(1)
  expect(isYellow(await colourAt(page, 700, 550))).toBe(true)
})

test('a project file carries the video to another computer', async ({ page, browser }) => {
  await openOwn(page)
  await name(page).fill('Travelling clip')
  await button(page, 'Project').click()
  const download = page.waitForEvent('download')
  await button(page, 'Save a project file').click()
  const file = await (await download).path()
  const other = await (await browser.newContext()).newPage()
  await plainFilePicker(other)
  await start(other)
  await button(other, 'Project').click()
  await pick(other, button(other, 'Open a project file'), file)
  await button(other, /Travelling clip/).click()
  await ready(other)
  await other.context().close()
})

test('a file that isn’t a video says so, and nothing is added', async ({ page }) => {
  await pick(page, button(page, 'Open your own video'), { name: 'notes.mp4', mimeType: 'video/mp4', buffer: Buffer.from('not a video') })
  await expect(page.getByRole('status').getByText('can’t read this file')).toBeVisible()
  await expect(page.locator('.clip')).toHaveCount(4)
})

test('a Touchline clip list becomes clips in the recording', async ({ page }) => {
  const csv = '\uFEFFRecording,In,Out,Moment,Minute,Clock,Period,Team,Action,Number,Player,Home score,Away score,Highlight,Note\r\nMain,00:00:01:00,00:00:04:00,00:00:02:00,12,11:42,First half,Harbour,Goal,9,Sam Reed,1,0,Yes,Good run\r\nMain,00:00:05:00,00:00:09:25,00:00:07:00,31,30:10,First half,Northgate,Corner,,,1,0,,\r\nMain,01:00:05:00,01:00:09:00,01:00:07:00,60,59:10,Second half,Harbour,Corner,,,1,0,,\r\n'
  await button(page, 'Project').click()
  await pick(page, button(page, 'Import a clip list'), { name: 'clips.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await pick(page, button(page, 'Open the recording'), video)
  await expect(page.getByText('Added 2 clips. 1 clip fell outside this recording.')).toBeVisible()
  await expect(name(page)).toHaveValue('12′ Harbour goal Sam Reed')
  const [a, b] = (await saved(page)).clips.slice(-2)
  expect([a.first, a.last, b.first]).toEqual([25, 100, 125])
})
