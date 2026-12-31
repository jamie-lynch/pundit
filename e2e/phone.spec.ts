import { expect, test } from '@playwright/test'
import { button, stage, start, tool } from './helpers.ts'

test('it fits a phone and can be drawn on by touch', async ({ page }) => {
  await start(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  const b = (await stage(page).boundingBox())!
  expect(b.width).toBeGreaterThan(350)
  await tool(page, 'Ring')
  await stage(page).tap({ position: { x: b.width * 0.4, y: b.height * 0.7 } })
  await expect(button(page, 'Keep with this clip')).toBeVisible()
})

test('the tour and guide fit a phone', async ({ page }) => {
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  await page.goto('/?tour')
  const card = page.getByRole('region', { name: 'Tour' })
  const spots = ['play', 'next', 'stage', 'transport', 'stage', 'clear', 'output', 'mode-prepare', 'mode-make']
  for (let i = 1; i < 10; i++) {
    await expect(card).toContainText(`Step ${i} of 10`)
    expect(await wide()).toBeLessThanOrEqual(0)
    // Whatever the step points at has to be in reach, with nothing on top of it.
    const reach = () => page.locator(`[data-spot~='${spots[i - 1]}']`).evaluate((el) => {
      const b = el.getBoundingClientRect()
      const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)
      return !!top && el.contains(top)
    })
    await expect.poll(reach, spots[i - 1]).toBe(true)
    await card.getByRole('button', { name: /Skip this step|Next/ }).tap()
  }
  await button(page, 'Finish').tap()
  await page.goto('/guide/')
  expect(await wide()).toBeLessThanOrEqual(0)
})
