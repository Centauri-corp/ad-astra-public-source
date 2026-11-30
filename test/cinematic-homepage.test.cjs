'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'public/cinematic-refresh.css'), 'utf8');

test('homepage hero uses responsive cinematic stills without a mismatched video swap', () => {
  const hero = html.match(/<section class="hero"[\s\S]*?<\/section>/)?.[0] || '';
  assert.match(hero, /<picture class="hero-picture">/);
  assert.match(hero, /astra-lumen-neural-brain-portrait\.jpg/);
  assert.match(hero, /astra-lumen-neural-brain-960\.jpg 960w/);
  assert.match(hero, /astra-lumen-neural-brain-1600\.jpg 1600w/);
  assert.doesNotMatch(hero, /<video\b/);
  assert.match(html, /media="\(max-width: 640px\)" fetchpriority="high"/);
  assert.match(html, /media="\(min-width: 641px\)" fetchpriority="high"/);
});

test('responsive hero assets stay within a bounded mobile-friendly budget', () => {
  for (const name of [
    'astra-lumen-neural-brain-960.jpg',
    'astra-lumen-neural-brain-1600.jpg',
    'astra-lumen-neural-brain-portrait.jpg'
  ]) {
    const bytes = fs.statSync(path.join(root, 'public/assets', name)).size;
    assert.ok(bytes > 20_000, `${name} should contain the authored artwork`);
    assert.ok(bytes < 300_000, `${name} should remain below 300 KB, found ${bytes}`);
  }
});

test('motion studies keep matching stills and preserve reduced-motion styling', () => {
  assert.match(html, /poster="assets\/ad-astra-runway-orbital-poster\.jpg"[\s\S]*?ad-astra-runway-orbital-motion\.mp4/);
  assert.match(html, /poster="assets\/ad-astra-runway-horizon-poster\.jpg"[\s\S]*?ad-astra-horizon-motion\.mp4/);
  assert.match(html, /id="orbital-study"/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /@media \(max-width: 640px\)/);
});

