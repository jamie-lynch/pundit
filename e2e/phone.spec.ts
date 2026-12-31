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
