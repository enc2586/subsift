import type { Page } from '@playwright/test'

/**
 * From the summary into the deck with every channel in it: the plan screen's "전부 넘기기"
 * (tests written before plans expect all cards; the suggested plan has its own test).
 */
export async function startAll(page: Page): Promise<void> {
  await page.getByRole('button', { name: '시작하기' }).click()
  await page.getByRole('radio', { name: '전부 넘기기' }).click()
  await page.getByRole('button', { name: /^카드 \d+장 넘기기$/ }).click()
}
