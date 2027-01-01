import { expect, test, type Page } from '@playwright/test'
import { button, colourAt, goTo, isYellow, mode, onPitch, pick, plainFilePicker, project, ready, saved, start, tap, tool } from './helpers.ts'

test.beforeEach(async ({ page }) => {
  await plainFilePicker(page)
  await start(page)
})
const open = async (page: Page, name: RegExp) => {
  await page.locator('.clip').filter({ hasText: name }).click()
  await ready(page)
  await mode(page, 'Prepare')
}

test('a tennis court can be lined up from behind the baseline', async ({ page }) => {
  await pick(page, button(page, 'Open your own video'), 'public/clips/tennis.mp4')
  await ready(page)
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
  await pick(page, button(page, 'Open your own video'), 'public/clips/tennis.mp4')
  await ready(page)
  await tool(page, 'Trail')
  await tap(page, 900, 900)
  await expect(page.getByText('A trail needs the players tracked.')).toBeVisible()
})
