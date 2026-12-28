// All APIs and device positions are fixtures; this script never writes production data.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const live = process.env.TEST_LIVE === '1';
const root = process.env.TEST_DIST || path.join(__dirname, '../dist');
const mini = process.env.TEST_MINI === '1';
const origin = 'https://climbing.example.org';
const shanghai = { latitude: 31.23, longitude: 121.47 };
const beijing = { latitude: 39.9, longitude: 116.4 };
const gyms = [
  { id: 'map-fixture-shanghai', name: '附近测试岩馆', city: '上海', latitude: 31.236, longitude: 121.477 },
  { id: 'map-fixture-beijing', name: '远处测试岩馆', city: '北京', latitude: 39.906, longitude: 116.407 },
];

async function openCase(browser, item) {
  const context = await browser.newContext({
    viewport: { width: item.width || 390, height: 844 },
    userAgent: item.mini ? 'Mozilla/5.0 (Linux; Android 14) MicroMessenger/8.0.60 miniProgram' : 'Mozilla/5.0 Chrome/140 Safari/537.36',
  });
  await context.addInitScript(({ item, shanghai, beijing }) => {
    window.__gpsCalls = [];
    window.__gpsOutcome = item.outcome || 'success';
    window.__gpsPosition = shanghai;
    if (item.mini) window.__wxjs_environment = 'miniprogram';
    if (item.cached) localStorage.setItem('icw_user_position_v2', JSON.stringify({ ...beijing, cachedAt: Date.now() }));
    Object.defineProperty(navigator.geolocation, 'getCurrentPosition', { value: (ok, fail, options) => {
      window.__gpsCalls.push({ path: location.pathname, search: location.search, options });
      const outcome = window.__gpsOutcome;
      const coords = { ...window.__gpsPosition };
      setTimeout(() => {
        if (outcome === 'success') ok({ coords });
        else fail({ code: outcome === 'timeout' ? 3 : 1, PERMISSION_DENIED: 1, TIMEOUT: 3 });
      }, 80);
    } });
    Object.defineProperty(navigator.geolocation, 'watchPosition', { value: () => {
      throw new Error('Continuous location must never start');
    } });
  }, { item, shanghai, beijing });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.includes('/api/')) {
      if (url.pathname.endsWith('/auth/me')) return route.fulfill({ status: 401, json: { detail: 'fixture unauthenticated' } });
      let json = [];
      if (url.pathname === '/api/gyms/map/pins') json = gyms;
      else if (url.pathname.startsWith('/api/geo/regions/')) json = { type: 'FeatureCollection', features: [] };
      else if (url.pathname.includes('nearby')) json = { items: [], total: 0 };
      else if (/routes\/search|guestbook|messages|feed|plans/.test(url.pathname)) json = { items: [], total: 0, page: 1, page_size: 20 };
      return route.fulfill({ json });
    }
    if (url.origin !== origin) return route.fulfill({ body: '' });
    if (live) return route.continue();
    const asset = url.pathname.startsWith('/assets/') || url.pathname.startsWith('/geo/') || url.pathname === '/party-entry-bridge.js';
    const file = asset ? path.join(root, url.pathname) : path.join(root, 'index.html');
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    const contentType = file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : file.endsWith('.json') ? 'application/json' : 'text/html';
    return route.fulfill({ path: file, contentType });
  });
  await page.goto(origin + item.path, { waitUntil: 'load' });
  return { context, page, errors };
}

async function calls(page) { return page.evaluate(() => window.__gpsCalls); }
async function locationSettled(page, count) {
  await page.waitForFunction(count => window.__gpsCalls.length === count, count);
  await page.waitForFunction(() => !document.querySelector('button[aria-label="定位到我的位置"]')?.disabled);
  await page.waitForTimeout(300);
  assert.equal((await calls(page)).length, count, 'no duplicate or background acquisition');
}
async function assertCentered(page, coords, gym) {
  await page.waitForFunction(() => !!document.querySelector('g[aria-label="我的位置"] circle'));
  await page.waitForFunction(() => {
    const circle = document.querySelector('g[aria-label="我的位置"] circle');
    const marker = circle.getBoundingClientRect();
    const wrapper = circle.closest('svg').parentElement.parentElement.getBoundingClientRect();
    return Math.abs(marker.x + marker.width / 2 - wrapper.x - wrapper.width / 2) < 2 && Math.abs(marker.y + marker.height / 2 - wrapper.y - wrapper.height / 2) < 2;
  }, null, { timeout: 5000 });
  const actual = await page.locator('g[aria-label="我的位置"] circle').first().evaluate(circle => {
    const marker = circle.getBoundingClientRect();
    const wrapper = circle.closest('svg').parentElement.parentElement.getBoundingClientRect();
    return { x: +circle.getAttribute('cx'), y: +circle.getAttribute('cy'), dx: marker.x + marker.width / 2 - wrapper.x - wrapper.width / 2, dy: marker.y + marker.height / 2 - wrapper.y - wrapper.height / 2, wrapper: { x: wrapper.x, y: wrapper.y, width: wrapper.width, height: wrapper.height }, transform: circle.closest('svg').parentElement.style.transform };
  });
  assert.ok(Math.abs(actual.x - (coords.longitude - 73) / 63 * 1100) < 0.001, 'current longitude replaces cached longitude');
  assert.ok(Math.abs(actual.y - (54 - coords.latitude) / 37 * 900) < 0.001, 'current latitude replaces cached latitude');
  assert.ok(Math.abs(actual.dx) < 2 && Math.abs(actual.dy) < 2, 'current position is centered: ' + JSON.stringify(actual));
  await page.locator(`circle[aria-label="${gym}"]`).waitFor();
}

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined });
  const results = [];
  try {
    for (const item of [
      { path: '/gyms?view=map&partyMap=embedded', cached: true },
      { path: '/nearby-gyms?view=map&partyMap=standalone', width: 1280 },
      ...(mini ? [{ path: '/gyms?view=map&partyMap=embedded&mp_shell=2', mini: true }] : []),
    ]) {
      const { context, page, errors } = await openCase(browser, item);
      try {
        await page.getByRole('button', { name: '定位到我的位置', exact: true }).waitFor();
        await locationSettled(page, 1);
        assert.equal((await calls(page))[0].options.maximumAge, 0);
        await assertCentered(page, shanghai, '附近测试岩馆');
        await page.evaluate(position => { window.__gpsPosition = position; }, beijing);
        await page.getByRole('button', { name: '定位到我的位置', exact: true }).click();
        await locationSettled(page, 2);
        await assertCentered(page, beijing, '远处测试岩馆');
        const surface = page.locator('svg[aria-label="岩馆离线地图"]');
        const box = await surface.locator('..').locator('..').boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 + 60, { steps: 8 }); await page.mouse.up();
        await page.getByRole('button', { name: '定位到我的位置', exact: true }).click();
        await locationSettled(page, 3);
        await assertCentered(page, beijing, '远处测试岩馆');
        await page.getByRole('tab', { name: '列表', exact: true }).click();
        await page.waitForTimeout(250); assert.equal((await calls(page)).length, 3);
        await page.getByRole('tab', { name: '地图', exact: true }).click();
        await locationSettled(page, 4);
        await page.reload({ waitUntil: 'load' }); await locationSettled(page, 1);
        assert.deepEqual(errors, []);
        results.push({ ...item, passed: 'auto entry, fresh coordinates, repeated recenter, list toggle, map reentry, reload' });
        console.log('PASS ' + JSON.stringify(results.at(-1)));
      } finally { await context.close(); }
    }
    for (const outcome of ['denied', 'timeout']) {
      const { context, page, errors } = await openCase(browser, { path: '/gyms?view=map&partyMap=embedded', outcome, mini });
      try {
        await locationSettled(page, 1);
        await page.getByRole('alert').filter({ hasText: outcome === 'timeout' ? '定位超时' : '定位权限未开启' }).waitFor();
        await page.waitForTimeout(400); assert.equal((await calls(page)).length, 1, 'failure never retries automatically');
        await page.evaluate(() => { window.__gpsOutcome = 'success'; });
        await page.getByRole('button', { name: '定位到我的位置', exact: true }).click();
        await locationSettled(page, 2); await assertCentered(page, shanghai, '附近测试岩馆');
        assert.deepEqual(errors, []); results.push({ outcome, passed: 'visible error, no automatic retry, successful manual retry' });
        console.log('PASS ' + JSON.stringify(results.at(-1)));
      } finally { await context.close(); }
    }
    for (const pathname of ['/', '/gyms?view=map', '/gyms?view=list&partyMap=embedded', '/routes', '/plans', '/messages', ...(mini ? ['/party/', '/party/uno', '/mp-bootstrap'] : [])]) {
      const { context, page, errors } = await openCase(browser, { path: pathname, mini });
      try {
        await page.waitForTimeout(900); assert.deepEqual(await calls(page), [], 'no location on ' + pathname);
        await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(500); assert.deepEqual(await calls(page), []);
        assert.deepEqual(errors, []); results.push({ path: pathname, passed: 'zero acquisition on entry and reload' });
        console.log('PASS ' + JSON.stringify(results.at(-1)));
      } finally { await context.close(); }
    }
    console.log(JSON.stringify({ live, mini, cases: results.length, results, api: 'all mocked; no production writes' }));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
