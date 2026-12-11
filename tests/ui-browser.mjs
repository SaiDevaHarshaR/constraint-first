/* Optional real-browser smoke check. No provider requests or API keys are used.
   Run: npm install --no-save playwright && npx playwright install chromium
        node tests/ui-browser.mjs
   The script starts its own local static server, mocks port 8000, and writes
   screenshots to the system temporary folder (or UI_QA_OUTPUT if set). */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); }
catch {
  try { playwright = require('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'); }
  catch { console.error('Playwright is not installed. See the two setup commands at the top of this file.'); process.exit(2); }
}
const out = process.env.UI_QA_OUTPUT || path.join(os.tmpdir(), 'constraint-v9-ui-qa');
await fs.mkdir(out, { recursive: true });
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer(async (req, res) => {
  try {
    const rel = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const target = path.resolve(root, '.' + (rel === '/' ? '/index.html' : rel));
    if (!target.startsWith(root + path.sep)) throw Error('Outside static root');
    const data = await fs.readFile(target);
    res.writeHead(200, { 'Content-Type': types[path.extname(target)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  } catch { res.writeHead(404); res.end('Not found'); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await playwright.chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1376, height: 900 }, reducedMotion: 'reduce' });
  const apiRequests = [];
  const datasets = [];
  const freeModels = [
    { id: 'qa/one:free', name: 'QA One', provider: 'QA', input_price_per_million: 0, output_price_per_million: 0, context_window: 32000, quality_score: null, ttft_ms: null, output_tokens_per_second: null, open_weights: null, executable: true, free_to_run: true },
    { id: 'qa/two:free', name: 'QA Two', provider: 'QA', input_price_per_million: 0, output_price_per_million: 0, context_window: 64000, quality_score: null, ttft_ms: null, output_tokens_per_second: null, open_weights: null, executable: true, free_to_run: true }
  ];
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === base) return route.continue();
    if (url.origin !== 'http://localhost:8000') return route.abort();
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const body = route.request().postDataJSON();
    apiRequests.push({ path: url.pathname, body });
    let data, status = 200;
    if (url.pathname === '/health') data = { status: 'running', key_configured: true, free_only: true, judge_model: 'qa/judge:free' };
    else if (url.pathname === '/models') data = { count: freeModels.length, models: freeModels, stale: false };
    else if (url.pathname === '/datasets' && route.request().method() === 'GET') data = datasets;
    else if (url.pathname === '/datasets' && route.request().method() === 'POST') {
      data = { ...body, id: 'qa-dataset-' + (datasets.length + 1) }; datasets.push(data); status = 201;
    } else { data = { detail: { code: 'qa_blocked', message: 'Unmocked request intentionally blocked by UI smoke test.' } }; status = 400; }
    await route.fulfill({ status, json: data, headers: cors });
  });
  const page = await context.newPage();
  const runtimeErrors = [];
  page.on('pageerror', error => runtimeErrors.push(error.message));
  await page.goto(base);
  await page.locator('#welcome-dismiss').click();
  await page.locator('#candidate-rows tr').first().waitFor();
  assert.equal(await page.locator('#candidate-rows tr').count(), 4, 'four example candidates');
  assert.match(await page.locator('#recommendation-content').innerText(), /Atlas/, 'Atlas wins the default sample scenario');
  await page.screenshot({ path: path.join(out, 'desktop-dark.png'), fullPage: true });
  await page.click('#theme-toggle');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  await page.screenshot({ path: path.join(out, 'desktop-light.png'), fullPage: true });
  await page.reload();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light', 'theme persists');
  await page.fill('#budget', '1');
  await page.locator('#budget').dispatchEvent('change');
  await page.waitForTimeout(450);
  assert.doesNotMatch(await page.locator('#recommendation-content').innerText(), /Atlas fits|Recommended[\s\S]*Atlas/i, 'impossible budget does not retain the old recommendation');
  await page.fill('#budget', '100');
  await page.locator('#budget').dispatchEvent('change');
  await page.waitForTimeout(450);
  for (const mode of ['latency-quality', 'cost-latency', '3d', 'cost-quality']) {
    await page.click(`[data-mode="${mode}"]`);
    assert.equal(await page.locator(`[data-mode="${mode}"]`).getAttribute('aria-selected'), 'true');
    assert(await page.locator('#chart-host svg').count(), 'chart remains rendered');
  }
  await page.click('#add-model');
  await page.fill('#model-name', 'QA custom model');
  for (const [id, value] of Object.entries({ 'model-input-price': '1', 'model-output-price': '2', 'model-quality': '99', 'model-ttft': '50', 'model-speed': '100', 'model-context': '128000' })) await page.fill('#' + id, value);
  await page.selectOption('#model-open', 'true');
  await page.locator('#model-form button[type=submit]').click();
  await page.waitForTimeout(250);
  assert.equal(await page.locator('#candidate-rows tr').count(), 5, 'custom model is added');
  assert.match(await page.locator('#recommendation-content').innerText(), /QA custom model/);
  await page.reload();
  await page.locator('#candidate-rows tr').first().waitFor();
  assert.match(await page.locator('#candidate-rows').innerText(), /QA custom model/, 'custom model persists');
  for (const view of ['compare', 'playground', 'evaluations', 'select']) {
    await page.click(`[data-view="${view}"]`);
    assert.equal(await page.locator('#' + view + '-view').isVisible(), true, `${view} navigation`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  for (const theme of ['light', 'dark']) {
    const current = await page.locator('html').getAttribute('data-theme');
    if (current !== theme) await page.click('#theme-toggle');
    for (const view of ['select', 'compare', 'playground', 'evaluations']) {
      await page.click(`[data-view="${view}"]`);
      await page.waitForTimeout(100);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert(overflow <= 1, `${theme} ${view} has page-level horizontal overflow: ${overflow}px`);
    }
    await page.click('[data-view="select"]');
    await page.screenshot({ path: path.join(out, `mobile-${theme}.png`), fullPage: true });
  }
  assert.deepEqual(runtimeErrors, [], 'no unhandled browser errors');
  assert.equal(apiRequests.some(request => request.path.startsWith('/jobs')), false, 'no inference starts automatically');
  console.log('PASS: default calculation, both themes, theme persistence, constraint updates, four chart modes, model save persistence, navigation and mobile overflow.');
  console.log('Screenshots:', out);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
