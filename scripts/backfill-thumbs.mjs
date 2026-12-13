#!/usr/bin/env node
// Generate grid thumbnails for photos uploaded before thumbnails existed.
//
// New uploads carry a 480px JPEG next to the original. Older photos only have
// the full image, so this script walks the album, downloads each original,
// resizes it locally with sharp, and uploads the thumb through the Worker's
// protected backfill route.
//
// Usage (run after the Worker with /api/photos/admin/thumb is deployed):
//   npm run photos:thumbs
//   npm run photos:thumbs -- --dry-run
//
// Needs, in .env.local: TOKEN_SECRET, VITE_SITE_URL, GIFT_ADMIN_SECRET.
// This is a one-off maintenance tool; `npm run dev` and the build never use it.

import path from 'node:path';
import sharp from 'sharp';
import { loadEnvFile, requireSiteUrl, requireTokenSecret } from './lib/env.mjs';
import { signToken } from './lib/token.mjs';

const ADMIN_HEADER = 'x-gift-admin-key';
const THUMB_WIDTH = 480;
const THUMB_QUALITY = 72;
const PAGE_SIZE = 100;
const CONCURRENCY = 4;

const dryRun = process.argv.includes('--dry-run');

function requireAdminSecret() {
  const env = loadEnvFile();
  const secret = process.env.GIFT_ADMIN_SECRET || env.GIFT_ADMIN_SECRET;
  if (!secret) {
    throw new Error(
      'Missing GIFT_ADMIN_SECRET in .env.local. It is the same secret the gift uploader uses.'
    );
  }
  return secret;
}

async function listPhotos(siteUrl, token) {
  const photos = [];
  let cursor = null;

  do {
    const url = new URL(`${siteUrl}/api/gallery`);
    url.searchParams.set('limit', String(PAGE_SIZE));
    if (cursor) url.searchParams.set('cursor', cursor);

    const response = await fetch(url, {
      headers: { cookie: `wedding_auth=${token}` }
    });
    if (!response.ok) throw new Error(`Gallery failed (${response.status})`);

    const data = await response.json();
    photos.push(...(data.photos ?? []));
    cursor = data.truncated ? data.cursor : null;
  } while (cursor);

  return photos;
}

// The photo route serves the thumb when it exists and the original otherwise,
// and says which one in a header. HEAD keeps this check to a few hundred bytes.
async function servedVariant(siteUrl, token, key) {
  const response = await fetch(`${siteUrl}/api/photo/${encodeURIComponent(key)}?size=thumb`, {
    method: 'HEAD',
    headers: { cookie: `wedding_auth=${token}` }
  });
  if (!response.ok) throw new Error(`Photo check failed (${response.status})`);
  return response.headers.get('x-photo-variant');
}

async function downloadPhoto(siteUrl, token, key) {
  const response = await fetch(`${siteUrl}/api/photo/${encodeURIComponent(key)}`, {
    headers: { cookie: `wedding_auth=${token}` }
  });
  if (!response.ok) throw new Error(`Download failed (${response.status})`);
  return Buffer.from(await response.arrayBuffer());
}

async function uploadThumb(siteUrl, adminSecret, key, thumb) {
  const url = `${siteUrl}/api/photos/admin/thumb?key=${encodeURIComponent(key)}`;
  const response = await fetch(url, {
    method: 'PUT',
    headers: {
      'content-type': 'image/jpeg',
      [ADMIN_HEADER]: adminSecret
    },
    body: thumb
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 120);
    throw new Error(`Thumb upload failed (${response.status}) ${detail}`);
  }
}

async function runPool(items, limit, task) {
  let index = 0;
  let done = 0;
  const failures = [];

  async function worker() {
    while (index < items.length) {
      const item = items[index];
      index += 1;
      try {
        await task(item);
      } catch (error) {
        failures.push({ item, error });
        console.error(`  ! ${item.key}: ${error.message}`);
      } finally {
        done += 1;
        if (done % 10 === 0 || done === items.length) {
          console.log(`  ${done}/${items.length}`);
        }
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return failures;
}

async function main() {
  const siteUrl = requireSiteUrl();
  const token = signToken(requireTokenSecret(), { v: 'vows', n: 'Thumb backfill' });
  const adminSecret = requireAdminSecret();

  console.log(`Reading album from ${siteUrl} ...`);
  const all = await listPhotos(siteUrl, token);
  console.log(`${all.length} photos in the album`);

  if (all.length === 0) return;

  if (dryRun) {
    let missing = 0;
    await runPool(all, CONCURRENCY, async (photo) => {
      if ((await servedVariant(siteUrl, token, photo.key)) !== 'thumb') missing += 1;
    });
    console.log(`${missing} photos without a thumbnail`);
    return;
  }

  let uploaded = 0;
  let skipped = 0;

  const failures = await runPool(all, CONCURRENCY, async (photo) => {
    if ((await servedVariant(siteUrl, token, photo.key)) === 'thumb') {
      skipped += 1;
      return;
    }

    const original = await downloadPhoto(siteUrl, token, photo.key);
    const thumb = await sharp(original)
      .rotate()
      .resize({ width: THUMB_WIDTH, withoutEnlargement: true })
      .jpeg({ quality: THUMB_QUALITY, mozjpeg: true })
      .toBuffer();

    if (thumb.length > 512 * 1024) {
      throw new Error(`Thumb is ${(thumb.length / 1024).toFixed(0)} KB, over the 512 KB limit`);
    }
    await uploadThumb(siteUrl, adminSecret, photo.key, thumb);
    uploaded += 1;
  });

  if (failures.length > 0) {
    console.error(`${failures.length} of ${all.length} photos failed`);
    for (const { item } of failures) console.error(`  ${path.basename(item.key)}`);
    process.exitCode = 1;
    return;
  }
  console.log(`Done: ${uploaded} thumbnails uploaded, ${skipped} already had one`);
}

await main();
