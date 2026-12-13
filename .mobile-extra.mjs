import fs from 'node:fs';
import { chromium } from 'playwright';

const token = fs.readFileSync('/tmp/ui-token.txt', 'utf8');
const sizes = [
  { w: 320, h: 568, name: 'SE' },
  { w: 360, h: 800, name: 'Android' },
  { w: 768, h: 1024, name: 'Tablet' },
  { w: 844, h: 390, name: 'Landscape' }
];
const browser = await chromium.launch({ channel: 'chrome', headless: true });

for (const { w, h, name } of sizes) {
  const context = await browser.newContext({
    viewport: { width: w, height: h },
    isMobile: w < 768 ? true : false,
    hasTouch: w < 900,
    deviceScaleFactor: 2
  });
  await context.addCookies([{ name: 'wedding_auth', value: token, domain: '127.0.0.1', path: '/' }]);
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:8787/', { waitUntil: 'domcontentloaded' });
  await page.locator('.thanks-modal').waitFor({ timeout: 20000 });
  await page.waitForTimeout(500);

  const out = await page.evaluate(() => {
    const rect = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        left: Math.round(r.left),
        right: Math.round(r.right),
        top: Math.round(r.top),
        bottom: Math.round(r.bottom),
        width: Math.round(r.width),
        height: Math.round(r.height)
      };
    };
    const modal = document.querySelector('.thanks-modal');
    const close = document.querySelector('.thanks-modal-close');
    const cta = document.querySelector('.thanks-modal-cta');
    const backdrop = document.querySelector('.thanks-backdrop');
    const bs = getComputedStyle(backdrop);
    return {
      vw: innerWidth,
      vh: innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      header: rect(document.querySelector('.site-header')),
      brand: rect(document.querySelector('.brand')),
      toggle: rect(document.querySelector('.nav-toggle')),
      actions: rect(document.querySelector('.nav-actions')),
      modal: rect(modal),
      modalScrollHeight: modal.scrollHeight,
      modalClientHeight: modal.clientHeight,
      backdrop: { overflowY: bs.overflowY, scrollHeight: backdrop.scrollHeight, clientHeight: backdrop.clientHeight },
      close: rect(close),
      cta: rect(cta),
      menuDisplay: getComputedStyle(document.querySelector('.nav-menu')).position
    };
  });

  console.log(`\n===== ${name} ${w}x${h} =====`);
  console.log(JSON.stringify(out, null, 2));
  await context.close();
}

await browser.close();
