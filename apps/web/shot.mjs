import { chromium } from '@playwright/test';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });

await page.goto('http://localhost:3131/play/local', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(500);
await page.screenshot({ path: '/tmp/board-empty.png' });

// Play a short legal sequence so the screenshot shows real state:
// 0.1 -> 1.0 -> 0.4 -> 4.0 -> 0.7 (X takes board 0 down the middle column)
const seq = [[0,1],[1,0],[0,4],[4,0],[0,7]];
for (const [b,c] of seq) {
  await page.click(`[data-board="${b}"] [data-cell="${c}"]`);
  await page.waitForTimeout(420);
}
await page.waitForTimeout(700);
await page.screenshot({ path: '/tmp/board-played.png' });

await page.goto('http://localhost:3131/', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(400);
await page.screenshot({ path: '/tmp/home.png' });

await browser.close();
console.log('screenshots done');
