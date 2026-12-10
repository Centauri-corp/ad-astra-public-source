'use strict';

// Run with Playwright available in the validation environment. This deliberately
// stays separate from the dependency-free Vercel build and never contacts a backend.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const crypto = require('node:crypto');
const { chromium } = require('playwright');

const publicRoot = path.resolve(process.env.AD_ASTRA_PUBLIC_ROOT || path.join(__dirname, '../public'));
const outputRoot = path.resolve(process.env.AD_ASTRA_BROWSER_EVIDENCE || path.join(process.cwd(), 'intelligence-fallback-evidence'));
const requests = [];
const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.vtt': 'text/vtt' };
const server = http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  requests.push({ method: req.method, pathname });
  const filename = path.resolve(publicRoot, '.' + (pathname.endsWith('/') ? pathname + 'index.html' : pathname));
  if (!filename.startsWith(publicRoot + path.sep) || req.method !== 'GET' || pathname.startsWith('/api/')) {
    res.writeHead(403); res.end(); return;
  }
  fs.readFile(filename, (error, bytes) => {
    if (error) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': types[path.extname(filename)] || 'application/octet-stream' });
    res.end(bytes);
  });
});

async function main() {
  fs.mkdirSync(outputRoot, { recursive: true });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  const receipt = {
    schema: 'ad-astra-local-intelligence-fallback-browser/v1',
    startedAt: new Date().toISOString(),
    browser: 'Chromium ' + browser.version(),
    playwrightVersion: require('playwright/package.json').version,
    sourceCommit: process.env.GITHUB_SHA || null,
    workflowRunId: process.env.GITHUB_RUN_ID || null,
    workflowRunAttempt: process.env.GITHUB_RUN_ATTEMPT || null,
    appSha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(publicRoot, 'app.js'))).digest('hex'),
    scope: 'Local static source with explicit renderer fault injection; no hosted, GPU, signed-in, model, billing or release acceptance.',
    cases: []
  };
  try {
    for (const width of [1440, 390]) {
      for (const failure of ['webgl-unavailable', 'shader-compile-failed', 'shader-link-failed']) {
        const context = await browser.newContext({ viewport: { width, height: 1000 }, reducedMotion: 'reduce' });
        const page = await context.newPage();
        const errors = [], backendRequests = [], blockedExternalAssets = [];
        await context.route('**/*', route => {
          const request = route.request(), url = new URL(request.url());
          if (url.pathname.startsWith('/api/') || request.method() !== 'GET' || ['fetch', 'xhr', 'websocket'].includes(request.resourceType())) {
            backendRequests.push({ method: request.method(), origin: url.origin, path: url.pathname, resourceType: request.resourceType() });
            return route.abort();
          }
          if (url.origin !== origin) {
            blockedExternalAssets.push({ origin: url.origin, path: url.pathname, resourceType: request.resourceType() });
            return route.fulfill({ status: 204, body: '' });
          }
          return route.continue();
        });
        page.on('pageerror', error => errors.push(error.message));
        await page.addInitScript(({ failure }) => {
          const original = HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext = function(type, ...args) {
            if (this.id !== 'neural-field-canvas' || type !== 'webgl') return original.call(this, type, ...args);
            if (failure === 'webgl-unavailable') return null;
            return {
              VERTEX_SHADER: 35633, FRAGMENT_SHADER: 35632, COMPILE_STATUS: 35713, LINK_STATUS: 35714,
              createShader: () => ({}), shaderSource() {}, compileShader() {}, deleteShader() {},
              getShaderParameter: () => failure !== 'shader-compile-failed',
              createProgram: () => ({}), attachShader() {}, linkProgram() {}, getProgramParameter: () => false
            };
          };
        }, { failure });
        const result = { width, failure, status: 'FAIL' };
        try {
          await page.goto(origin + '/', { waitUntil: 'load' });
          const startUrl = page.url();
          const documentCount = requests.filter(request => request.pathname === '/').length;
          const asi = page.locator('.intelligence-tab[data-tier="3"]');
          await asi.click();
          result.selectedAfterClick = await asi.getAttribute('aria-selected');
          result.readoutAfterClick = await page.locator('#intelligence-readout-label').textContent();
          await page.locator('#intelligence-input').fill('Local fallback regression probe');
          await page.locator('#intelligence-prompt button[type="submit"]').click();
          await page.waitForLoadState('load');
          result.urlUnchanged = page.url() === startUrl;
          result.documentRequestsAfterSubmit = requests.filter(request => request.pathname === '/').length - documentCount;
          result.inputPreserved = await page.locator('#intelligence-input').inputValue() === 'Local fallback regression probe';
          result.selectedAfterSubmit = await asi.getAttribute('aria-selected');
          result.activity = await page.locator('#intelligence-activity').textContent();
          result.canvasHidden = await page.locator('#neural-field-canvas').evaluate(element => element.hidden);
          result.tier = await page.locator('#intelligence-layer').getAttribute('data-tier');
          await page.locator('[role="tab"][data-mode="research"]').click();
          result.selectedAfterOtherTablist = await asi.getAttribute('aria-selected');
          await page.locator('[role="tab"][data-mode="research"]').press('ArrowRight');
          result.selectedAfterOtherKeyboard = await asi.getAttribute('aria-selected');
          result.backendRequests = backendRequests;
          result.blockedExternalAssets = blockedExternalAssets;
          result.pageErrors = errors;
          await page.locator('#intelligence-layer').screenshot({ path: path.join(outputRoot, failure + '-' + width + '.png'), animations: 'disabled' });
          assert.equal(result.selectedAfterClick, 'true');
          assert.equal(result.readoutAfterClick, 'ASI / HYPOTHETICAL HORIZON');
          assert.equal(result.tier, '3');
          assert.equal(result.selectedAfterSubmit, 'true');
          assert.equal(result.selectedAfterOtherTablist, 'true');
          assert.equal(result.selectedAfterOtherKeyboard, 'true');
          assert.equal(result.urlUnchanged, true);
          assert.equal(result.documentRequestsAfterSubmit, 0);
          assert.equal(result.inputPreserved, true);
          assert.equal(result.canvasHidden, true);
          assert.match(result.activity, /STATIC FALLBACK/);
          assert.match(result.activity, failure === 'webgl-unavailable' ? /WEBGL UNAVAILABLE/ : /SHADER UNAVAILABLE/);
          assert.match(result.activity, /NO RIPPLE RENDERED/);
          assert.match(result.activity, /NO PROMPT IS SENT/);
          assert.deepEqual(backendRequests, []);
          assert.deepEqual(errors, []);
          result.status = 'PASS';
        } catch (error) {
          result.error = error.message;
        } finally {
          receipt.cases.push(result);
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
    receipt.completedAt = new Date().toISOString();
    receipt.passed = receipt.cases.filter(item => item.status === 'PASS').length;
    receipt.failed = receipt.cases.filter(item => item.status !== 'PASS').length;
    fs.writeFileSync(path.join(outputRoot, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
    console.log(JSON.stringify({ passed: receipt.passed, failed: receipt.failed, receipt: path.join(outputRoot, 'receipt.json') }));
    if (receipt.failed) process.exitCode = 1;
  }
}
main().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
