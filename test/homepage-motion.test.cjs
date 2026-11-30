'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');

// Run the actual homepage controller with static page surfaces. Graphics are
// absent so these checks exercise the visitor's motion authority and control.
function homepage(reduced = false) {
  const element = () => ({
    dataset: {}, style: {}, attrs: {}, events: {}, hidden: false,
    classList: {toggle() {}, add() {}, remove() {}},
    setAttribute(name, value) {this.attrs[name] = value;},
    addEventListener(name, listener) {this.events[name] = listener;}
  });
  const button = element(), video = element();
  let plays = 0, pauses = 0;
  video.play = () => {plays++; return Promise.resolve();};
  video.pause = () => {pauses++;};
  const media = {...element(), matches: reduced};
  const scene = {...element(), id: 'top', dataset: {scene: 'arrival', sceneIndex: '01'}, getBoundingClientRect: () => ({top: 0})};
  const nodes = new Map();
  const node = id => {if (!nodes.has(id)) nodes.set(id, element()); return nodes.get(id);};
  const document = {
    ...element(), hidden: false, body: element(), documentElement: {scrollHeight: 2000},
    querySelector(selector) {
      if (selector === '.motion') return button;
      if (selector === '.neural-brain-visual') return null;
      return node(selector);
    },
    querySelectorAll(selector) {
      if (selector === '.motion-video') return [video];
      if (selector === '[data-scene]') return [scene];
      return [];
    },
    getElementById(id) {return ['film-dialog', 'intelligence-layer'].includes(id) ? null : node(id);}
  };
  vm.runInNewContext(source, {
    document, window: element(), location: {hash: ''}, innerHeight: 900, scrollY: 0,
    matchMedia: query => query.includes('prefers-reduced-motion') ? media : {...element(), matches: false},
    requestAnimationFrame() {}, cancelAnimationFrame() {}, console
  });
  return {
    button, plays: () => plays, pauses: () => pauses,
    click: () => button.events.click(),
    preference(value) {media.matches = value; media.events.change({matches: value});}
  };
}

test('reduced-motion preference disables and accurately labels homepage motion', () => {
  const page = homepage(true);
  assert.equal(page.button.disabled, true);
  assert.equal(page.button.innerHTML, 'Reduced motion enabled');
  assert.equal(page.button.attrs['aria-pressed'], 'true');
  page.click(); // Even synthetic activation cannot override the preference.
  assert.equal(page.plays(), 0);
  assert.equal(page.button.innerHTML, 'Reduced motion enabled');
  page.preference(false);
  assert.equal(page.button.disabled, false);
  assert.match(page.button.innerHTML, /^Play motion/);
  assert.equal(page.plays(), 0);
  page.click();
  assert.equal(page.plays(), 1);
  assert.match(page.button.innerHTML, /^Pause motion/);
});

test('enabling reduced motion stops opted-in playback and requires a fresh opt-in afterward', () => {
  const page = homepage();
  assert.equal(page.plays(), 0);
  assert.match(page.button.innerHTML, /^Play motion/);
  page.click();
  assert.equal(page.plays(), 1);
  const before = page.pauses();
  page.preference(true);
  assert.ok(page.pauses() > before);
  assert.equal(page.button.disabled, true);
  assert.equal(page.button.innerHTML, 'Reduced motion enabled');
  page.preference(false);
  assert.equal(page.button.attrs['aria-pressed'], 'true');
  assert.match(page.button.innerHTML, /^Play motion/);
  assert.equal(page.plays(), 1);
});
