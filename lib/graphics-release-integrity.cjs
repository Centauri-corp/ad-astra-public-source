'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SCHEMA = 'ad-astra/graphics-artifacts/v1';
const PRIVATE_MANIFEST = 'config/graphics-artifacts.json';
const PUBLIC_MANIFEST = '/assets/visual-manifest.json';
const MAX_BYTES = 128 * 1024 * 1024;
const EXTENSIONS = Object.freeze({
  image: ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.svg', '.ico', '.apng', '.bmp', '.tif', '.tiff', '.heic', '.heif'],
  video: ['.mp4', '.webm', '.mov', '.m4v', '.ogv', '.avi', '.mkv'],
  audio: ['.mp3', '.wav', '.ogg', '.flac', '.aac', '.m4a', '.opus'],
  caption: ['.vtt', '.srt'],
  model: ['.glb', '.gltf', '.obj', '.fbx', '.usdz', '.stl'],
  font: ['.woff', '.woff2', '.ttf', '.otf', '.eot'],
  document: ['.pdf']
});

class GraphicsIntegrityError extends Error {
  constructor(code, resource) {
    super(resource ? `${code}: ${resource}` : code);
    this.name = 'GraphicsIntegrityError';
    this.code = code;
    if (resource) this.resource = resource;
  }
}
const fail = (code, resource) => { throw new GraphicsIntegrityError(code, resource); };
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const keys = (value, expected) => object(value) && Object.keys(value).sort().join('|') === [...expected].sort().join('|');
const text = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max && !value.includes('\0');
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const id = value => typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 120;

function safePublicPath(value) {
  return typeof value === 'string' && value.length <= 512 && /^\/(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+$/.test(value)
    && value.slice(1).split('/').every(part => part !== '.' && part !== '..');
}

function regular(root, relative, limit = MAX_BYTES) {
  const parts = relative.split('/');
  let current = root;
  for (let index = 0; index < parts.length; index++) {
    current = path.join(current, parts[index]);
    let stat;
    try { stat = fs.lstatSync(current); } catch { fail('GRAPHICS_RESOURCE_MISSING', relative); }
    if (stat.isSymbolicLink()) fail('GRAPHICS_SYMLINK_FORBIDDEN', relative);
    if (index < parts.length - 1 && !stat.isDirectory()) fail('GRAPHICS_DIRECTORY_REQUIRED', relative);
    if (index === parts.length - 1 && (!stat.isFile() || stat.size > limit)) fail('GRAPHICS_RESOURCE_INVALID', relative);
  }
  try { return fs.readFileSync(current); } catch { fail('GRAPHICS_RESOURCE_UNREADABLE', relative); }
}

function parse(bytes, code) {
  try { return JSON.parse(bytes.toString('utf8')); } catch { fail(code); }
}

function kindForExtension(name) {
  const extension = path.extname(name).toLowerCase();
  return Object.keys(EXTENSIONS).find(kind => EXTENSIONS[kind].includes(extension)) || null;
}

function mediaSignature(bytes) {
  const starts = value => bytes.subarray(0, value.length).equals(value);
  if (starts(Buffer.from('89504e470d0a1a0a', 'hex')) || starts(Buffer.from('ffd8ff', 'hex'))
      || /^GIF8[79]a/.test(bytes.subarray(0, 6).toString('ascii'))
      || starts(Buffer.from('424d', 'hex')) || starts(Buffer.from('49492a00', 'hex'))
      || starts(Buffer.from('4d4d002a', 'hex')) || starts(Buffer.from('00000100', 'hex'))) return true;
  const first = bytes.subarray(0, 16).toString('latin1');
  if (first.startsWith('RIFF') || first.slice(4, 8) === 'ftyp' || first.startsWith('OggS')
      || first.startsWith('fLaC') || first.startsWith('ID3') || first.startsWith('glTF')
      || first.startsWith('wOFF') || first.startsWith('wOF2') || first.startsWith('OTTO')
      || first.startsWith('%PDF-') || starts(Buffer.from('1a45dfa3', 'hex'))) return true;
  // Inspect complete text so leading whitespace/comments cannot disguise SVG or glTF.
  let decoded;
  try { decoded = new TextDecoder('utf-8', {fatal: true}).decode(bytes); } catch { return true; }
  if (bytes.includes(0)) return true;
  if (/^\uFEFF?WEBVTT(?:\s|$)/.test(decoded)
      || /^\s*(?:(?:<\?xml[^>]*\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>]*>)\s*)*<svg(?:\s|>)/i.test(decoded)) return true;
  if (/^\s*\d+\s*\r?\n\d{2}:\d{2}:\d{2},\d{3}\s+-->\s+\d{2}:\d{2}:\d{2},\d{3}/.test(decoded)) return true;
  if (/^\s*\{/.test(decoded)) {
    try {
      const data = JSON.parse(decoded);
      if (object(data.asset) && typeof data.asset.version === 'string' && /^[12]\.\d+$/.test(data.asset.version)
          && ['scenes', 'nodes', 'meshes', 'buffers'].some(key => Array.isArray(data[key]))) return true;
    } catch { /* Ordinary script/text files are not glTF documents. */ }
  }
  return false;
}

function publicResources(root) {
  const resources = new Map(), output = [];
  function walk(relative) {
    let entries;
    try { entries = fs.readdirSync(path.join(root, relative), {withFileTypes: true}); }
    catch { fail('GRAPHICS_PUBLIC_DIRECTORY_UNAVAILABLE'); }
    for (const entry of entries) {
      const child = `${relative}/${entry.name}`;
      const publicPath = '/' + child.slice('public/'.length);
      if (!safePublicPath(publicPath)) fail('GRAPHICS_PATH_INVALID', publicPath);
      if (entry.isSymbolicLink()) fail('GRAPHICS_SYMLINK_FORBIDDEN', publicPath);
      if (entry.isDirectory()) { walk(child); continue; }
      if (!entry.isFile()) fail('GRAPHICS_RESOURCE_INVALID', publicPath);
      const bytes = regular(root, child);
      output.push({path: publicPath, bytes: bytes.length, sha256: sha256(bytes)});
      if (publicPath !== PUBLIC_MANIFEST && (kindForExtension(publicPath) || publicPath.startsWith('/assets/') || mediaSignature(bytes))) {
        resources.set(publicPath, bytes);
      }
    }
  }
  let stat;
  try { stat = fs.lstatSync(path.join(root, 'public')); } catch { fail('GRAPHICS_PUBLIC_DIRECTORY_UNAVAILABLE'); }
  if (stat.isSymbolicLink()) fail('GRAPHICS_SYMLINK_FORBIDDEN', 'public');
  if (!stat.isDirectory()) fail('GRAPHICS_PUBLIC_DIRECTORY_UNAVAILABLE');
  walk('public');
  return {resources, output};
}

function validatePublicManifest(value, assets) {
  if (!keys(value, ['version', 'purpose', 'publicSafe', 'assets', 'withheld'])
      || value.version !== 1 || value.publicSafe !== true || !text(value.purpose, 1000)
      || !Array.isArray(value.assets) || value.assets.length === 0 || value.assets.length > 4096
      || !Array.isArray(value.withheld) || value.withheld.some(item => !text(item, 1000))) {
    fail('GRAPHICS_PUBLIC_MANIFEST_INVALID');
  }
  const ids = new Set(), paths = new Set();
  for (const item of value.assets) {
    if (!keys(item, ['id', 'path', 'role', 'alt']) || !id(item.id) || !safePublicPath(item.path)
        || !text(item.role, 500) || !text(item.alt, 2000)) fail('GRAPHICS_PUBLIC_MANIFEST_INVALID');
    if (ids.has(item.id) || paths.has(item.path.toLowerCase())) fail('GRAPHICS_PUBLIC_MANIFEST_DUPLICATE');
    ids.add(item.id); paths.add(item.path.toLowerCase());
    const artifact = assets.find(asset => asset.path === item.path);
    if (!artifact || artifact.kind !== 'image' || artifact.publicManifestId !== item.id) {
      fail('GRAPHICS_PUBLIC_MANIFEST_MISMATCH', item.path);
    }
  }
  for (const artifact of assets) {
    if (artifact.kind === 'image' && !value.assets.some(item => item.path === artifact.path && item.id === artifact.publicManifestId)
        || artifact.kind !== 'image' && artifact.publicManifestId !== null) {
      fail('GRAPHICS_PUBLIC_MANIFEST_MISMATCH', artifact.path);
    }
  }
}

/** Verify shipped bytes only. No manifest flag can supply independent rights or release acceptance. */
function validateGraphicsArtifacts({root = path.resolve(__dirname, '..'), requireProductionAcceptance = false} = {}) {
  if (typeof root !== 'string' || !path.isAbsolute(root) || typeof requireProductionAcceptance !== 'boolean') fail('GRAPHICS_OPTIONS_INVALID');
  let rootStat;
  try { rootStat = fs.lstatSync(root); } catch { fail('GRAPHICS_ROOT_INVALID'); }
  if (rootStat.isSymbolicLink()) fail('GRAPHICS_SYMLINK_FORBIDDEN', 'root');
  if (!rootStat.isDirectory()) fail('GRAPHICS_ROOT_INVALID');
  const manifest = parse(regular(root, PRIVATE_MANIFEST, 2 * 1024 * 1024), 'GRAPHICS_MANIFEST_INVALID');
  if (!keys(manifest, ['schema', 'inventorySourceCommit', 'scope', 'publicVisualManifest', 'assets'])
      || manifest.schema !== SCHEMA || typeof manifest.inventorySourceCommit !== 'string' || !/^[a-f0-9]{40}$/.test(manifest.inventorySourceCommit)
      || manifest.scope !== 'public-visual-resources'
      || !keys(manifest.publicVisualManifest, ['path', 'sha256'])
      || manifest.publicVisualManifest.path !== PUBLIC_MANIFEST || !digest(manifest.publicVisualManifest.sha256)
      || !Array.isArray(manifest.assets) || manifest.assets.length === 0 || manifest.assets.length > 4096) fail('GRAPHICS_MANIFEST_INVALID');
  const ids = new Set(), paths = new Set();
  for (const asset of manifest.assets) {
    if (!keys(asset, ['id', 'path', 'kind', 'bytes', 'sha256', 'publicManifestId', 'provenance', 'acceptance'])
        || !id(asset.id) || !safePublicPath(asset.path) || !Object.hasOwn(EXTENSIONS, asset.kind)
        || kindForExtension(asset.path) !== asset.kind || !Number.isSafeInteger(asset.bytes) || asset.bytes <= 0 || asset.bytes > MAX_BYTES
        || !digest(asset.sha256) || !(asset.publicManifestId === null || id(asset.publicManifestId))) fail('GRAPHICS_ARTIFACT_INVALID');
    if (ids.has(asset.id) || paths.has(asset.path.toLowerCase())) fail('GRAPHICS_ARTIFACT_DUPLICATE', asset.path);
    ids.add(asset.id); paths.add(asset.path.toLowerCase());
    // Evidence remains unknown until an independent verifier integration exists.
    // Reject source-edited approvals rather than treating them as genuine receipts.
    if (!keys(asset.provenance, ['status', 'source', 'rights']) || asset.provenance.status !== 'unverified'
        || asset.provenance.source !== null || asset.provenance.rights !== null
        || !keys(asset.acceptance, ['status', 'receipt']) || asset.acceptance.status !== 'unverified' || asset.acceptance.receipt !== null) {
      fail('GRAPHICS_SELF_ATTESTED_EVIDENCE_FORBIDDEN', asset.path);
    }
  }
  const publicBytes = regular(root, 'public' + PUBLIC_MANIFEST, 2 * 1024 * 1024);
  if (sha256(publicBytes) !== manifest.publicVisualManifest.sha256) fail('GRAPHICS_PUBLIC_MANIFEST_HASH_MISMATCH');
  validatePublicManifest(parse(publicBytes, 'GRAPHICS_PUBLIC_MANIFEST_INVALID'), manifest.assets);
  const {resources, output} = publicResources(root);
  for (const asset of manifest.assets) {
    const bytes = resources.get(asset.path);
    if (!bytes) fail('GRAPHICS_RESOURCE_MISSING', asset.path);
    if (bytes.length !== asset.bytes || sha256(bytes) !== asset.sha256) fail('GRAPHICS_ARTIFACT_HASH_MISMATCH', asset.path);
  }
  for (const resource of resources.keys()) {
    if (!manifest.assets.some(asset => asset.path === resource)) fail('GRAPHICS_RESOURCE_UNLISTED', resource);
  }
  const canonical = manifest.assets.map(({path, bytes, sha256}) => ({path, bytes, sha256})).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const report = Object.freeze({
    schema: 'ad-astra/graphics-integrity-result/v1', integrity: 'VERIFIED', provenance: 'UNVERIFIED',
    productionAccepted: false, inventorySourceCommit: manifest.inventorySourceCommit,
    assetCount: canonical.length, publicManifestImageCount: manifest.assets.filter(asset => asset.kind === 'image').length,
    artifactDigest: sha256(JSON.stringify({assets: canonical, publicVisualManifest: manifest.publicVisualManifest})),
    // Procedural graphics and visual behavior also depend on HTML, CSS and JS.
    // Bind every served file separately; media integrity alone is not a full candidate identity.
    publicOutputDigest: sha256(JSON.stringify(output.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0))),
    unverifiedAssets: Object.freeze(canonical.map(asset => asset.path))
  });
  if (requireProductionAcceptance) fail('GRAPHICS_PRODUCTION_ACCEPTANCE_UNVERIFIED');
  return report;
}

module.exports = {validateGraphicsArtifacts, GraphicsIntegrityError};
