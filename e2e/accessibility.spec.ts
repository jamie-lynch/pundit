import axe from 'axe-core'
import { expect, test, type Page } from '@playwright/test'
import { button, mode, start } from './helpers.ts'

const check = async (page: Page) => {
  await page.evaluate(axe.source)
  const { violations } = await page.evaluate(() => (window as unknown as { axe: typeof axe }).axe.run())
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([])
}
test('every screen passes the automatic accessibility checks', async ({ page }) => {
  await start(page)
  await check(page)
  await mode(page, 'Prepare')
  await page.locator('.items .pick').first().click()
  await check(page)
  await button(page, /Correct it here|Line up again here/).click()
  await check(page)
  await button(page, 'Cancel').click()
  await mode(page, 'Make')
  await check(page)
  await button(page, 'Project').click()
  await check(page)
})
test('the tour, Help and the guide pass them too', async ({ page }) => {
  await start(page)
  await button(page, 'Help').click()
  await check(page)
  await button(page, 'Take the tour').click()
  await expect(page.getByRole('region', { name: 'Tour' })).toBeVisible()
  await check(page)
  await button(page, 'End tour').click()
  await page.goto('/guide/')
  await check(page)
})
