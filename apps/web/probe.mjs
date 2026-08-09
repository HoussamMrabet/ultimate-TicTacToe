import { chromium } from '@playwright/test';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto('http://localhost:3131/play/local', { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);
console.log('boards:', await page.locator('[data-board]').count());
console.log('cells :', await page.locator('[data-cell]').count());
console.log('b0 cells:', await page.locator('[data-board="0"] [data-cell]').count());
const first = page.locator('[data-board="0"] [data-cell="1"]');
console.log('b0c1 count:', await first.count());
if (await first.count()) {
  console.log('disabled:', await first.isDisabled(), 'visible:', await first.isVisible());
  const box = await first.boundingBox();
  console.log('box:', JSON.stringify(box));
}
await browser.close();
