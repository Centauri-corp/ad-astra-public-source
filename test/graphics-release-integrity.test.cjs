'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {validateGraphicsArtifacts, GraphicsIntegrityError} = require('../lib/graphics-release-integrity.cjs');

const sha = value => createHash('sha256').update(value).digest('hex');
const png = Buffer.from('89504e470d0a1a0a0000000049454e44ae426082', 'hex');
const json = value => JSON.stringify(value, null, 2) + '\n';
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'astra-graphics-integrity-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  fs.mkdirSync(path.join(root, 'public/assets'), {recursive: true});
  fs.mkdirSync(path.join(root, 'config'));
  const assets = [
    {id: 'hero', path: '/assets/hero.png', kind: 'image', bytes: png.length, sha256: sha(png), publicManifestId: 'hero'},
    {id: 'motion', path: '/assets/motion.mp4', kind: 'video', bytes: 12, sha256: sha(Buffer.from('0000000c6674797069736f6d', 'hex')), publicManifestId: null},
    {id: 'captions', path: '/assets/motion.vtt', kind: 'caption', bytes: 7, sha256: sha('WEBVTT\n'), publicManifestId: null}
  ].map(asset => ({...asset, provenance: {status: 'unverified', source: null, rights: null}, acceptance: {status: 'unverified', receipt: null}}));
  const visual = {version: 1, purpose: 'Synthetic local image inventory', publicSafe: true,
    assets: [{id: 'hero', path: '/assets/hero.png', role: 'hero', alt: 'Synthetic test image'}], withheld: []};
  const manifest = {schema: 'ad-astra/graphics-artifacts/v1', inventorySourceCommit: 'a'.repeat(40), scope: 'public-visual-resources',
    publicVisualManifest: {path: '/assets/visual-manifest.json', sha256: sha(json(visual))}, assets};
  fs.writeFileSync(path.join(root, 'public/assets/hero.png'), png);
  fs.writeFileSync(path.join(root, 'public/assets/motion.mp4'), Buffer.from('0000000c6674797069736f6d', 'hex'));
  fs.writeFileSync(path.join(root, 'public/assets/motion.vtt'), 'WEBVTT\n');
  fs.writeFileSync(path.join(root, 'public/index.html'), '<!doctype html><html><body><svg></svg></body></html>');
  const save = () => fs.writeFileSync(path.join(root, 'config/graphics-artifacts.json'), json(manifest));
  const saveVisual = () => {
    const bytes = json(visual);
    fs.writeFileSync(path.join(root, 'public/assets/visual-manifest.json'), bytes);
    manifest.publicVisualManifest.sha256 = sha(bytes); save();
  };
  saveVisual();
  return {root, assets, visual, manifest, save, saveVisual};
}
function rejects(code, run) {
  assert.throws(run, error => error instanceof GraphicsIntegrityError && error.code === code);
}

test('repository ships exactly 18 hashed graphics resources without claiming provenance or production acceptance', () => {
  const result = validateGraphicsArtifacts();
  assert.equal(result.assetCount, 18);
  assert.equal(result.publicManifestImageCount, 14);
  assert.equal(result.integrity, 'VERIFIED');
  assert.equal(result.provenance, 'UNVERIFIED');
  assert.equal(result.productionAccepted, false);
  assert.equal(result.unverifiedAssets.length, 18);
  assert.match(result.artifactDigest, /^[a-f0-9]{64}$/);
  assert.match(result.publicOutputDigest, /^[a-f0-9]{64}$/);
  rejects('GRAPHICS_PRODUCTION_ACCEPTANCE_UNVERIFIED', () => validateGraphicsArtifacts({requireProductionAcceptance: true}));
});

test('canonical digest is independent of inventory order and changes when shipped bytes change', t => {
  const f = fixture(t), first = validateGraphicsArtifacts({root: f.root});
  f.manifest.assets.reverse(); f.save();
  assert.equal(validateGraphicsArtifacts({root: f.root}).artifactDigest, first.artifactDigest);
  const bytes = Buffer.concat([png, Buffer.from('changed')]);
  fs.writeFileSync(path.join(f.root, 'public/assets/hero.png'), bytes);
  const hero = f.assets.find(asset => asset.id === 'hero'); hero.bytes = bytes.length; hero.sha256 = sha(bytes); f.save();
  const next = validateGraphicsArtifacts({root: f.root});
  assert.notEqual(next.artifactDigest, first.artifactDigest);
  assert.equal(next.productionAccepted, false);
});

test('the complete public output digest binds procedural renderers, HTML and styles to the candidate', t => {
  const f = fixture(t);
  let previous = validateGraphicsArtifacts({root: f.root});
  for (const [name, contents] of [['app.js', 'drawDifferentScene();'], ['style.css', 'body { color: red; }'], ['index.html', '<html><body>Changed scene</body></html>']]) {
    fs.writeFileSync(path.join(f.root, 'public', name), contents);
    const next = validateGraphicsArtifacts({root: f.root});
    assert.equal(next.artifactDigest, previous.artifactDigest);
    assert.notEqual(next.publicOutputDigest, previous.publicOutputDigest);
    assert.equal(next.productionAccepted, false);
    previous = next;
  }
});

test('missing and malformed private inventories fail closed', t => {
  const f = fixture(t), filename = path.join(f.root, 'config/graphics-artifacts.json');
  for (const bytes of ['', '{', '{}', '[]', json({...f.manifest, assets: []}), json({...f.manifest, sourceApproved: true}),
    json({...f.manifest, inventorySourceCommit: ['a'.repeat(40)]})]) {
    fs.writeFileSync(filename, bytes);
    rejects('GRAPHICS_MANIFEST_INVALID', () => validateGraphicsArtifacts({root: f.root}));
  }
  fs.unlinkSync(filename);
  rejects('GRAPHICS_RESOURCE_MISSING', () => validateGraphicsArtifacts({root: f.root}));
});

test('duplicate ids, duplicate paths and case collisions cannot hide resources', t => {
  const f = fixture(t), original = structuredClone(f.manifest.assets);
  for (const duplicate of [original[0], {...original[0], id: 'different'}, {...original[0], id: 'different', path: '/assets/HERO.PNG'}]) {
    f.manifest.assets = [...original, duplicate]; f.save();
    rejects('GRAPHICS_ARTIFACT_DUPLICATE', () => validateGraphicsArtifacts({root: f.root}));
  }
});

test('traversal, encoded paths, backslashes, query strings and empty artifact hashes are rejected', t => {
  const f = fixture(t), original = structuredClone(f.manifest.assets[0]);
  for (const route of ['/../hero.png', '/assets/../hero.png', '/assets/%2e%2e/hero.png', '/assets\\hero.png', '//assets/hero.png', '/assets/hero.png?x=1', 'assets/hero.png']) {
    f.manifest.assets[0] = {...original, path: route}; f.save();
    rejects('GRAPHICS_ARTIFACT_INVALID', () => validateGraphicsArtifacts({root: f.root}));
  }
  f.manifest.assets[0] = {...original, sha256: ''}; f.save();
  rejects('GRAPHICS_ARTIFACT_INVALID', () => validateGraphicsArtifacts({root: f.root}));
});

test('tampered or missing bytes never produce a passing integrity result', t => {
  const f = fixture(t), filename = path.join(f.root, 'public/assets/hero.png');
  const changed = Buffer.from(png); changed[changed.length - 1] ^= 1;
  fs.writeFileSync(filename, changed);
  rejects('GRAPHICS_ARTIFACT_HASH_MISMATCH', () => validateGraphicsArtifacts({root: f.root}));
  fs.unlinkSync(filename);
  rejects('GRAPHICS_RESOURCE_MISSING', () => validateGraphicsArtifacts({root: f.root}));
});

test('unlisted graphics anywhere in public, changed extensions, nested files and uppercase media fail closed', t => {
  const f = fixture(t);
  for (const [route, bytes] of [
    ['nested/IMAGE.JPEG', Buffer.from('ffd8ffe0', 'hex')],
    ['hidden/renamed.txt', png], ['other/vector.data', Buffer.from('<?xml version="1.0"?><!--synthetic--><svg></svg>')],
    ['other/padded-vector.txt', Buffer.from(' '.repeat(20000) + '<svg></svg>')],
    ['other/captions.data', Buffer.from('WEBVTT\n')], ['other/video.bin', Buffer.from('0000000c6674797069736f6d', 'hex')],
    ['other/scene.txt', Buffer.from('{"asset":{"version":"2.0"},"scenes":[]}')],
    ['other/subtitles.txt', Buffer.from('1\n00:00:00,000 --> 00:00:01,000\nSynthetic subtitles\n')],
    ['assets/unlisted.json', Buffer.from('{}')]
  ]) {
    const filename = path.join(f.root, 'public', route); fs.mkdirSync(path.dirname(filename), {recursive: true}); fs.writeFileSync(filename, bytes);
    rejects('GRAPHICS_RESOURCE_UNLISTED', () => validateGraphicsArtifacts({root: f.root}));
    fs.unlinkSync(filename);
  }
});

test('symlink files and directories are rejected even if they resolve inside the public root', t => {
  const f = fixture(t);
  for (const [link, target, type] of [['extra.png', 'assets/hero.png', 'file'], ['extra', 'assets', 'dir']]) {
    const filename = path.join(f.root, 'public', link); fs.symlinkSync(target, filename, type);
    rejects('GRAPHICS_SYMLINK_FORBIDDEN', () => validateGraphicsArtifacts({root: f.root})); fs.unlinkSync(filename);
  }
  const rootLink = f.root + '-link'; fs.symlinkSync(f.root, rootLink, 'dir'); t.after(() => fs.unlinkSync(rootLink));
  rejects('GRAPHICS_SYMLINK_FORBIDDEN', () => validateGraphicsArtifacts({root: rootLink}));
  fs.renameSync(path.join(f.root, 'public'), path.join(f.root, 'real-public'));
  fs.symlinkSync('real-public', path.join(f.root, 'public'), 'dir');
  rejects('GRAPHICS_SYMLINK_FORBIDDEN', () => validateGraphicsArtifacts({root: f.root}));
});

test('private manifest directory symlinks cannot substitute trusted inventory', t => {
  const f = fixture(t);
  fs.renameSync(path.join(f.root, 'config'), path.join(f.root, 'actual-config'));
  fs.symlinkSync('actual-config', path.join(f.root, 'config'), 'dir');
  rejects('GRAPHICS_SYMLINK_FORBIDDEN', () => validateGraphicsArtifacts({root: f.root}));
});

test('public visual inventory hash, structure, uniqueness and image crosswalk are enforced', t => {
  const f = fixture(t), filename = path.join(f.root, 'public/assets/visual-manifest.json');
  fs.writeFileSync(filename, '{}');
  rejects('GRAPHICS_PUBLIC_MANIFEST_HASH_MISMATCH', () => validateGraphicsArtifacts({root: f.root}));
  f.manifest.publicVisualManifest.sha256 = sha('{}'); f.save();
  rejects('GRAPHICS_PUBLIC_MANIFEST_INVALID', () => validateGraphicsArtifacts({root: f.root}));
  f.visual.assets.push({...f.visual.assets[0]}); f.saveVisual();
  rejects('GRAPHICS_PUBLIC_MANIFEST_DUPLICATE', () => validateGraphicsArtifacts({root: f.root}));
  f.visual.assets.pop(); f.visual.assets[0].id = 'different'; f.saveVisual();
  rejects('GRAPHICS_PUBLIC_MANIFEST_MISMATCH', () => validateGraphicsArtifacts({root: f.root}));
  f.visual.assets = []; f.saveVisual();
  rejects('GRAPHICS_PUBLIC_MANIFEST_INVALID', () => validateGraphicsArtifacts({root: f.root}));
});

test('inventory edits cannot self-certify rights, source provenance or release acceptance', t => {
  const f = fixture(t), original = structuredClone(f.manifest.assets[0]);
  for (const patch of [
    {provenance: {status: 'verified', source: 'invented', rights: 'approved'}},
    {provenance: {status: 'unverified', source: null, rights: {approved: true}}},
    {acceptance: {status: 'approved', receipt: {pass: true}}},
    {acceptance: {status: 'unverified', receipt: 'made-up-receipt'}}
  ]) {
    f.manifest.assets[0] = {...original, ...patch}; f.save();
    rejects('GRAPHICS_SELF_ATTESTED_EVIDENCE_FORBIDDEN', () => validateGraphicsArtifacts({root: f.root}));
  }
});
