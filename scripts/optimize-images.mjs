#!/usr/bin/env node
// Shrink the images that ship to guests.
//
// The photos come straight from phones and cameras, so the originals are
// several thousand pixels wide and up to 8 MB. They render in cards and grid
// tiles only a few hundred pixels wide, so shipping the originals is almost all
// waste. This script writes WebP copies next to each source and recompresses the
// public hero.
//
// Usage:
//   npm run img:optimize
//
// Re-runnable: every output is regenerated from its source file.

import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { repoPath } from './lib/env.mjs';

// Two sets with different ceilings: the mosaic tiles are rendered slightly
// smaller than the detail/hotel cards. Both stay well above 2x on the widths
// they are actually displayed at.
const GALLERY_SET = {
  dir: 'img/random_pics',
  maxWidth: 1280,
  files: [
    'IMG-20260107-WA0004.jpg',
    'IMG-20260122-WA0126.jpg',
    'IMG-20260123-WA0023.jpg',
    'IMG-20260123-WA0192.jpg',
    'IMG-20260624-WA0001.jpg',
    'IMG20250526152626.jpg',
    'IMG20250527152142.jpg',
    'IMG20250527154554.jpg',
    'IMG20250527215633.jpg',
    'IMG20250530111309.jpg',
    'IMG20250601132859.jpg'
  ]
};

const CARD_SET = {
  dir: 'img',
  maxWidth: 1100,
  files: [
    'ceremony.jpg',
    'reception.jpg',
    'venue.jpg',
    'hotel1.jpg',
    'hotel2.jpg',
    'gallery1.jpg',
    'gallery2.jpg',
    'gallery3.jpg',
    'gallery4.jpg',
    'gallery5.jpg',
    'gallery6.jpg'
  ]
};

const WEBP_QUALITY = 75;

// Hero: full viewport on desktop, so keep more pixels, then let mozjpeg take
// care of the bytes. The full-size source lives in img/hero.jpg and the output
// keeps the public name, so the landing page, CSS and og:image need no changes.
const HERO_SOURCE = 'img/hero.jpg';
const HERO_TARGET = 'public/hero.jpg';
const HERO_MAX_WIDTH = 1920;
const HERO_QUALITY = 78;

const kb = (bytes) => `${(bytes / 1024).toFixed(0)} KB`;
const mb = (bytes) => `${(bytes / 1048576).toFixed(2)} MB`;

async function optimizeSet({ dir, maxWidth, files, label }) {
  let before = 0;
  let after = 0;

  for (const name of files) {
    const source = repoPath(dir, name);
    if (!fs.existsSync(source)) throw new Error(`Missing ${label} source: ${source}`);

    const target = source.replace(/\.jpe?g$/i, '.webp');
    const input = fs.statSync(source).size;

    const info = await sharp(source)
      // rotate() without arguments applies the EXIF orientation, which phone
      // photos rely on. Not passing withMetadata also drops EXIF/ICC bloat.
      .rotate()
      .resize({ width: maxWidth, withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY, effort: 5 })
      .toFile(target);

    before += input;
    after += info.size;
    console.log(
      `${path.basename(target).padEnd(28)} ${kb(input).padStart(8)} -> ${kb(info.size).padStart(7)}`
    );
  }

  console.log(`${label}: ${mb(before)} -> ${mb(after)} (${files.length} files)`);
}

async function optimizeHero() {
  const source = repoPath(HERO_SOURCE);
  const target = repoPath(HERO_TARGET);
  if (!fs.existsSync(source)) throw new Error(`Missing hero source: ${source}`);

  const before = fs.existsSync(target) ? fs.statSync(target).size : 0;
  const input = fs.readFileSync(source);
  const output = await sharp(input)
    .rotate()
    .resize({ width: HERO_MAX_WIDTH, withoutEnlargement: true })
    .jpeg({ quality: HERO_QUALITY, mozjpeg: true, progressive: true })
    .toBuffer();

  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, output);
  console.log(`hero: ${kb(before)} -> ${kb(output.length)}`);
}

await optimizeSet({ ...GALLERY_SET, label: 'gallery' });
await optimizeSet({ ...CARD_SET, label: 'cards' });
await optimizeHero();
