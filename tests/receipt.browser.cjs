const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const web = process.env.RECEIPT_WEB || 'http://127.0.0.1:31247';
const api = process.env.RECEIPT_FIXTURE || 'http://127.0.0.1:18089';
const liveFixture = Boolean(process.env.RECEIPT_FIXTURE);
for (const value of [web, api]) assert.equal(new URL(value).hostname, '127.0.0.1');
const workspace = { id: 1, name: 'Receipt test', role: 'owner', currency: 'RSD' };
const ingredient = { ingredient_id: 1, ingredient: { id: 1, name: 'Test flour', type: 'base' }, active: true, allowed_units: ['kg','g'] };
const receipt = { merchant: 'Test store', fiscal_time: '2026-01-02T09:00:00Z', total_minor: 360000 };
const summary = { ...receipt, import_id: 8, total_minor: 280000,
  prices: [{ ingredient_id: 1, name: 'Test flour', quantity: '4000', unit: 'g', total_minor: 280000, latest: true }] };

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.RECEIPT_CHROME });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US' });
  const errors = [];
  const keys = [];
  const allocations = [];
  let duplicate = false;
  let pending = !liveFixture;
  page.setDefaultTimeout(12000);
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia() { throw new Error('denied'); } } });
    const token = ['eyJhbGciOiJIUzI1NiJ9', btoa(JSON.stringify({ userID: 1, exp: Math.floor(Date.now()/1000)+3600 })), 'fixture'].join('.');
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify({ id: 1, username: 'receipt-test' }));
    localStorage.setItem('workspace:selected:1', '1');
    sessionStorage.setItem('workspace:validated-user-id', '1');
  });
  await page.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === web && url.pathname === '/config.js') return route.fulfill({
      contentType: 'application/javascript', body: 'window.__RUNTIME_CONFIG__={API_URL:"'+api+'"};'
    });
    if (url.origin !== api) return url.origin === web ? route.continue() : route.abort();
    const path = url.pathname;
    if (path === '/api/workspaces') return route.fulfill({ json: [workspace] });
    if (path === '/api/workspaces/current') return route.fulfill({ json: workspace });
    if (path.startsWith('/api/receipt-imports/')) {
      assert.equal(req.headers()['x-workspace-id'], '1');
      if (path.endsWith('/confirm')) keys.push(req.headers()['idempotency-key']);
      if (path.endsWith('/quote')) allocations.push(req.postDataJSON().selections);
    }
    if (liveFixture && /^\/api\/(receipt-imports\/|workspace-ingredients$|prices$)/.test(path)) {
      const response = await route.fetch({ maxRedirects: 0 });
      if (!response.ok()) console.log(path, response.status(), await response.text());
      return route.fulfill({ status: response.status(), body: await response.body(), contentType: 'application/json' });
    }
    if (path === '/api/workspace-ingredients') return route.fulfill({ json: [ingredient] });
    if (path.endsWith('/capabilities')) return route.fulfill({ json: { version: 1, enabled: true, currency: 'RSD' } });
    if (path.endsWith('/preview')) {
      if (pending) {
        assert.equal(req.postDataJSON().verification_url, 'https://suf.purs.gov.rs/v/?vl=Zml4dHVyZQ==');
        pending = false;
        return route.fulfill({ status: 202, json: { code: 'pending' } });
      }
      if (duplicate) return route.fulfill({ json: { import_id: 8 } });
      return route.fulfill({ json: { ...receipt, preview_id: 'preview', groups: [
        { id: '1', name: 'Flour', quantity: '5', unit: 'kg', unit_price: '700', total_minor: 350000 },
        { id: '2', name: 'Home', quantity: '1', unit: 'pcs', unit_price: '100', total_minor: 10000 },
      ] } });
    }
    if (path.endsWith('/quote')) return route.fulfill({ json: { ...summary, quote_id: 'quote', excluded_minor: 80000 } });
    if (path.endsWith('/confirm') && keys.length === 1) return route.abort();
    if (path.endsWith('/confirm') || path.endsWith('/8')) return route.fulfill({ json: summary });
    return route.fulfill({ json: [] });
  });
  const click = name => page.getByRole('button', { name, exact: true }).click();
  async function open() {
    await click('Import receipt');
    if (!liveFixture && !duplicate) {
      await click('Scan QR');
      await page.getByText(/Camera unavailable/).waitFor();
      // Synthetic fixture with two codes. Only the fiscal link may reach preview.
      const image = await page.evaluate(([loyalty, fiscal, size]) => {
        const canvas = document.createElement('canvas');
        canvas.width = 400;
        canvas.height = 700;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, 400, 700);
        ctx.fillStyle = 'black';
        for (const [offset, rows, scale] of [[40, loyalty, size], [340, fiscal, 10]]) {
          rows.forEach((bits, y) => {
            for (let x = 0; x < rows.length; x++) {
              if (bits & (1 << (rows.length - x - 1))) ctx.fillRect(50 + x * scale, offset + y * scale, scale, scale);
            }
          });
        }
        return canvas.toDataURL().split(',')[1];
      }, [[2086271,1066561,1530461,1530717,1528669,1068609,2086271,768,1989789,593657,1863879,438842,1492859,7676,2082552,1065391,1525806,1528802,1531788,1069761,2086244], [532916351,273468481,390144605,391232605,391708509,272828481,534074751,414464,418015768,25797558,265595008,96016168,91989601,127954899,326576396,421397237,130190860,413268983,443720409,320951152,291604983,1351960,534473564,274622225,390120442,390962605,390394750,273794157,534076508], pending ? 6 : 10]);
      await page.locator('input[type=file]').setInputFiles({ name: 'fixture.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64') });
      return;
    }
    await page.locator('#receipt-link').fill('https://suf.purs.gov.rs/v/?vl=' + Buffer.from('fixture-'+Date.now()).toString('base64'));
    await click('Read receipt');
  }
  try {
    await page.goto(web+'/prices', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await open();
    if (!liveFixture) await click('Retry');
    const item = page.getByRole('checkbox', { name: /Flour/i });
    await item.waitFor();
    if (!await item.isChecked()) await item.check();
    await click('Continue');
    const dialog = page.getByRole('dialog');
    if (await dialog.getByText('Choose Ingredient').count()) {
      const select = dialog.getByRole('combobox').first();
      await select.fill('Test flour');
      await select.press('Enter');
    }
    await dialog.locator('input[inputmode=decimal]').first().fill('4');
    if (process.env.RECEIPT_SCREENSHOT) await page.screenshot({ path: process.env.RECEIPT_SCREENSHOT });
    await click('Review purchase');
    await click('Save');
    if (!liveFixture) await click('Retry');
    await dialog.getByText('Prices saved').waitFor();
    assert.equal(allocations.length, 1);
    assert.equal(allocations[0].length, 1);
    assert.equal(allocations[0][0].selected_quantity, '4');
    assert.equal(allocations[0][0].ingredient_id, 1);
    assert.equal(allocations[0][0].pack_unit, 'kg');
    assert.ok(keys[0]);
    if (!liveFixture) {
      assert.equal(keys.length, 2);
      assert.equal(keys[0], keys[1]);
      duplicate = true;
      await dialog.getByText('Close', { exact: true }).click();
      await page.setViewportSize({ width: 1280, height: 900 });
      await open();
      await dialog.getByText('Already imported').waitFor();
      await dialog.getByText('Close', { exact: true }).click();
      duplicate = false;
      await open();
      await page.getByRole('checkbox', { name: /Home/ }).check();
      await click('Continue');
      await click('+ Add Ingredient');
      await dialog.getByLabel('Ingredient Name').fill('Bottle');
      const type = dialog.getByRole('combobox').nth(1);
      await type.fill('Sauce');
      await type.press('Enter');
      await dialog.locator('input[inputmode=decimal]').last().fill('500');
      assert.equal(await dialog.getByText('Review purchase').isDisabled(), true);
      await dialog.getByRole('checkbox', { name: /shared catalog/ }).check();
      await click('Review purchase');
      await dialog.getByText('Save', { exact: true }).waitFor();
      assert.equal(allocations[1][0].pack_unit, 'ml');
      assert.deepEqual(allocations[1][0].new_ingredient, { name: 'Bottle', type: 'sauce' });
      const cancel = page.waitForRequest(req => req.url().endsWith('/receipt-imports/cancel'));
      await dialog.getByRole('button', { name: 'Close' }).click();
      await cancel;
      assert.equal(keys.length, 2);
    }
    assert.deepEqual(errors, []);
    console.log('Receipt UI passed', liveFixture ? 'with local backend fixture' : 'with mocked pending, lost response and duplicate');
  } catch (error) {
    console.log(errors, (await page.locator('body').innerText()).slice(-750));
    throw error;
  } finally { await browser.close(); }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
