import fs from 'node:fs';
import { chromium } from 'playwright';

const token = fs.readFileSync('/tmp/ui-token.txt', 'utf8');
const imgA = fs.readFileSync('/tmp/mobile-a.jpg').toString('base64');
const imgB = fs.readFileSync('/tmp/mobile-b.jpg').toString('base64');
const widths = [390, 320];
const browser = await chromium.launch({ channel: 'chrome', headless: true });

const base64ToBlob = async (page, b64, name, type) =>
  page.evaluate(
    async ({ b64, name, type }) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      return { blob: new Blob([bytes], { type }), name };
    },
    { b64, name, type }
  );

for (const width of widths) {
  const height = width === 390 ? 844 : 568;
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2
  });
  await context.addCookies([{ name: 'wedding_auth', value: token, domain: '127.0.0.1', path: '/' }]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));

  // Seed the local gallery once per context.
  if (width === widths[0]) {
    await page.goto('http://127.0.0.1:8787/', { waitUntil: 'domcontentloaded' });
    const result = await page.evaluate(
      async ({ a, b }) => {
        const mk = (b64, name) => {
          const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
          return new File([bytes], name, { type: 'image/jpeg' });
        };
        const form = new FormData();
        form.append('files', mk(a, 'mobile-a.jpg'));
        form.append('files', mk(b, 'mobile-b.jpg'));
        const res = await fetch('/api/upload', { method: 'POST', body: form });
        return { status: res.status, body: await res.text() };
      },
      { a: imgA, b: imgB }
    );
    console.log('UPLOAD', result.status, result.body.slice(0, 160));
  }

  await page.goto('http://127.0.0.1:8787/', { waitUntil: 'domcontentloaded' });
  await page.locator('#share-photos').waitFor({ timeout: 20000 });
  const thanks = page.locator('.thanks-modal-close');
  if (await thanks.count()) {
    await thanks.click();
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(900);

  const audit = await page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const visible = (el) => {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return (
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        Number(style.opacity) > 0 &&
        rect.width > 0 &&
        rect.height > 0
      );
    };
    const describe = (el) => {
      const text = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 36);
      const cls = String(el.className || '')
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .join('.');
      return `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${cls ? '.' + cls : ''} "${text}"`;
    };
    const overflow = [];
    for (const el of document.querySelectorAll('body *')) {
      if (!visible(el)) continue;
      if (el.closest('.nav-menu, .nav-backdrop, dialog:not([open]), .sr-only, .skip-link, .hero__floral')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.right > vw + 2 || rect.left < -2) {
        overflow.push({ el: describe(el), left: Math.round(rect.left), right: Math.round(rect.right) });
      }
    }
    const smallTargets = [];
    for (const el of document.querySelectorAll('a[href], button, input, select, textarea, [role="button"]')) {
      if (!visible(el)) continue;
      if (el.closest('dialog:not([open])')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 44 || rect.height < 44) {
        smallTargets.push({ el: describe(el), w: Math.round(rect.width), h: Math.round(rect.height) });
      }
    }
    const fields = Array.from(document.querySelectorAll('input, textarea, select')).map((el) => ({
      el: describe(el).slice(0, 50),
      fontSize: getComputedStyle(el).fontSize
    }));
    const hero = document.querySelector('.hero');
    const header = document.querySelector('.site-header');
    const wrap = document.querySelector('.nav-wrap');
    const brand = document.querySelector('.brand');
    const actions = document.querySelector('.nav-actions');
    const toggle = document.querySelector('.nav-toggle');
    const rect = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        left: Math.round(r.left),
        right: Math.round(r.right),
        top: Math.round(r.top),
        width: Math.round(r.width),
        height: Math.round(r.height)
      };
    };
    return {
      viewport: { w: vw, h: vh },
      docScrollWidth: document.documentElement.scrollWidth,
      horizontalOverflow: overflow.slice(0, 10),
      smallTargets: smallTargets.slice(0, 25),
      fields,
      header: rect(header),
      wrap: rect(wrap),
      brand: rect(brand),
      actions: rect(actions),
      toggle: rect(toggle),
      hero: hero
        ? { height: Math.round(hero.getBoundingClientRect().height), vh, minHeight: getComputedStyle(hero).minHeight }
        : null,
      footerLinks: Array.from(document.querySelectorAll('.footer-nav a')).map((a) => {
        const r = a.getBoundingClientRect();
        return { text: a.textContent.trim(), w: Math.round(r.width), h: Math.round(r.height) };
      })
    };
  });

  console.log(`\n===== ${width}x${height} =====`);
  console.log(JSON.stringify(audit, null, 2));

  // Open the nav and inspect the backdrop + mobile language controls.
  await page.locator('.nav-toggle').click();
  await page.waitForTimeout(420);
  const nav = await page.evaluate(() => {
    const menu = document.querySelector('.nav-menu');
    const backdrop = document.querySelector('.nav-backdrop');
    const bs = backdrop ? getComputedStyle(backdrop) : null;
    const lang = menu.querySelector('.lang-switch');
    const rect = (el) => {
      const r = el.getBoundingClientRect();
      return { left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width), height: Math.round(r.height) };
    };
    return {
      open: menu.classList.contains('open'),
      menu: rect(menu),
      backdrop: bs
        ? { display: bs.display, opacity: bs.opacity, visibility: bs.visibility, pointerEvents: bs.pointerEvents }
        : null,
      hasLanguageInMenu: !!lang,
      languageButtons: lang
        ? Array.from(lang.querySelectorAll('button')).map((b) => ({ text: b.textContent, ...rect(b) }))
        : [],
      links: Array.from(menu.querySelectorAll('a')).map((a) => ({
        text: a.textContent.trim().slice(0, 22),
        ...rect(a)
      }))
    };
  });
  console.log('NAV', JSON.stringify(nav, null, 2));
  // Close via the backdrop if it is actually clickable, else the toggle.
  if (nav.backdrop && nav.backdrop.visibility === 'visible') {
    await page.mouse.click(8, Math.round(height / 2));
  } else {
    await page.locator('.nav-toggle').click();
  }
  await page.waitForTimeout(350);

  const dialogs = [];
  const measure = async (name, trigger, wait = 500) => {
    try {
      await trigger.click();
    } catch (error) {
      dialogs.push({ name, error: String(error).slice(0, 120) });
      return;
    }
    await page.waitForTimeout(wait);
    const info = await page.evaluate(() => {
      const d = document.querySelector('dialog[open]');
      if (!d) return null;
      const r = d.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const buttons = Array.from(d.querySelectorAll('.btn-ec')).map((b) => {
        const br = b.getBoundingClientRect();
        return {
          text: b.textContent.trim().slice(0, 18),
          w: Math.round(br.width),
          h: Math.round(br.height)
        };
      });
      const fields = Array.from(d.querySelectorAll('input, textarea')).map((el) => ({
        el: el.tagName.toLowerCase(),
        fontSize: getComputedStyle(el).fontSize
      }));
      return {
        className: d.className,
        left: Math.round(r.left),
        right: Math.round(r.right),
        top: Math.round(r.top),
        bottom: Math.round(r.bottom),
        width: Math.round(r.width),
        height: Math.round(r.height),
        vw,
        vh,
        fitsWidth: r.left >= -1 && r.right <= vw + 1,
        fitsHeight: r.top >= -1 && r.bottom <= vh + 1,
        scrollHeight: d.scrollHeight,
        clientHeight: d.clientHeight,
        overflowY: getComputedStyle(d).overflowY,
        buttons,
        fields
      };
    });
    dialogs.push({ name, info });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
  };

  await measure('rsvp', page.locator('#rsvp .rsvp-actions button'));
  await measure('itinerary', page.locator('#details .detail-actions button').first());
  await measure('gift', page.locator('#gifts .gift-actions button'));
  await measure('upload', page.locator('#share-photos .upload-actions button'));
  await measure('preview', page.locator('.guest-photo').first());

  console.log('DIALOGS', JSON.stringify(dialogs, null, 2));

  const gallery = await page.evaluate(() => {
    const grid = document.querySelector('.guest-photos');
    const photos = Array.from(document.querySelectorAll('.guest-photo img'));
    return {
      columns: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : null,
      tile: photos.length
        ? (() => {
            const r = photos[0].closest('.guest-photo').getBoundingClientRect();
            return { w: Math.round(r.width), h: Math.round(r.height) };
          })()
        : null,
      count: photos.length,
      srcs: photos.slice(0, 3).map((img) => img.getAttribute('src')),
      loadMore: document.querySelector('.guest-photos-more button')
        ? document.querySelector('.guest-photos-more button').getBoundingClientRect().height
        : null
    };
  });
  console.log('GALLERY', JSON.stringify(gallery, null, 2));

  if (errors.length) console.log('PAGE ERRORS', errors);
  await context.close();
}

await browser.close();
