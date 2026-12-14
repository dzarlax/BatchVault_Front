const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./helpers/workflow-ui.cjs');
const labels = require('../locales/en/common.json');

const local = { skip: !process.env.COSTING_QA_WEB_URL };
const api = 'http://127.0.0.1:18088/api';
const profitPath = '/api/dashboard/profit';
const metric = (page, title) => page.locator('.stat-card').filter({ has: page.getByText(title, { exact: true }) }).locator('.stat-value');
const button = (root, name) => root.getByRole('button', { name, exact: true });

test('profit errors, cached values, loss and empty results remain distinct', local, async () => {
  const qa = await setup({ route: '/', failures: [profitPath], viewport: { width: 390, height: 844 } });
  const { page, expect } = qa;
  try {
    await expect(metric(page, labels.totalOrders)).toHaveText('2');
    await expect(metric(page, labels.totalProfit)).toHaveCount(0);
    await expect(page.locator('.dashboard-page [role=alert]')).toContainText(labels.profitAnalytics);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    qa.failed.clear();
    await page.route(api + '/dashboard/profit', route => route.fulfill({ json: { total_profit: null } }), { times: 1 });
    const invalid = page.waitForResponse(response => response.url() === api + '/dashboard/profit');
    await button(page, labels.tryAgain).click();
    await invalid;
    await expect(metric(page, labels.totalProfit)).toHaveCount(0);
    await button(page, labels.tryAgain).click();
    await expect(metric(page, labels.totalProfit)).toHaveText('900.00 RSD');
    qa.failed.add(profitPath);
    await button(page, labels.refresh).click();
    await expect(page.locator('.dashboard-page [role=alert]')).toContainText(labels.dashboardStale);
    await expect(metric(page, labels.totalProfit)).toHaveText('900.00 RSD');
    const json = { order_count: 1, total_profit: -0.45, total_revenue: 0, total_costs: 0.45 };
    await page.route(api + '/dashboard/profit', route => route.fulfill({ json }));
    await button(page, labels.tryAgain).click();
    await expect(metric(page, labels.totalProfit)).toHaveText('-0.45 RSD');
    await expect(metric(page, labels.totalRevenue)).toHaveText('0.00 RSD');
    await expect(page.locator('.card').filter({ hasText: labels.revenueVsCosts }).locator('svg g path').last()).toBeAttached();
    Object.assign(json, { order_count: 0, total_costs: 0, total_profit: 0 });
    qa.failed.add('/api/orders');
    await button(page, labels.refresh).click();
    await expect(metric(page, labels.totalProfit)).toHaveText('0.00 RSD');
    await expect(metric(page, labels.profit + ' / ' + labels.order.toLowerCase())).toHaveText('—');
    await expect(metric(page, labels.totalOrders)).toHaveText('2');
    await expect(page.locator('.dashboard-page [role=alert]')).toContainText(labels.orders);
    assert.deepEqual(qa.errors, []);
  } finally { await qa.browser.close(); }
});

test('pending includes ready, finish, reopen and delete invalidate profit across navigation', local, async () => {
  const qa = await setup();
  const { page, expect } = qa;
  try {
    const orders = qa.data['/api/orders'];
    orders[0].status = 'ready';
    await page.route(api + '/dashboard', route => {
      const rows = qa.data['/api/orders'];
      return route.fulfill({ json: {
        total_orders: rows.length, total_recipes: 2, total_products: 1,
        pending_orders: rows.filter(row => !['finished', 'canceled'].includes(row.status)).length,
        recent_orders: rows.map(row => ({
          id: row.id, order_date: row.created_at, status: row.status, client_name: 'Synthetic', total_amount: 100,
        })),
        order_type_distribution: [],
      } });
    });
    await page.route(api + '/orders/1/status', route => {
      assert.equal(route.request().headers()['x-workspace-id'], '1');
      orders[0].status = route.request().postDataJSON().status;
      return route.fulfill({ json: orders[0] });
    });
    await page.route(api + '/dashboard/profit', route => {
      const count = qa.data['/api/orders'].filter(order => order.status === 'finished').length;
      return route.fulfill({ json: { order_count: count, total_profit: 40 * count, total_revenue: 100 * count, total_costs: 60 * count } });
    });
    await qa.goto('/');
    const profit = metric(page, labels.totalProfit);
    await expect(profit).toHaveText('40.00 RSD');
    const pending = page.locator('button[aria-pressed]').filter({ hasText: labels.pendingOrders });
    await expect(page.locator('tbody tr')).toHaveCount(2);
    await expect(pending).toContainText('1');
    await pending.click();
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(page.locator('tbody')).toContainText(labels.ready);
    const changeStatus = async (trigger, status) => {
      await trigger.click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('combobox').click();
      await page.getByRole('option', { name: status, exact: true }).click();
      await button(dialog, labels.saveChanges).click();
      await expect(dialog).toBeHidden();
    };
    const status = page.locator('tbody tr').filter({ hasText: '#1' }).getByTitle(labels.changeStatus);
    await changeStatus(status, labels.finished);
    await expect(profit).toHaveText('80.00 RSD');
    await expect(page.locator('tbody tr')).toHaveCount(0);
    await expect(pending).toContainText('0');
    await button(page, labels.viewAll).click();
    await changeStatus(page.locator('.orders-desktop-table').getByLabel(labels.changeStatus + ' #1'), labels.ready);
    await page.locator('.sidebar a[href="/"]').first().click();
    await expect(profit).toHaveText('40.00 RSD');
    await changeStatus(status, labels.finished);
    await expect(profit).toHaveText('80.00 RSD');
    await page.locator('tbody tr').filter({ hasText: '#1' }).getByTitle(labels.delete).click();
    await button(page.getByRole('dialog'), labels.delete).click();
    await expect(profit).toHaveText('40.00 RSD');
    assert.deepEqual(qa.errors, []);
  } finally { await qa.browser.close(); }
});

test('recipe edits and creation send decimal points and the local calculator scales comma quantities', local, async () => {
  const qa = await setup({ route: '/recipes' });
  const { page, expect } = qa;
  try {
    const recipe = qa.data['/api/recipes'][0];
    Object.assign(recipe.recipe_ingredients[0], { id: 1, quantity: '1,5', unit: 'kg' });
    recipe.recipe_ingredients[0].ingredient.type = 'base';
    await qa.goto('/recipes');
    await page.locator('.recipe-list-button').filter({ hasText: recipe.name }).click();
    const detail = page.locator('.recipe-detail-panel-desktop');
    const dialog = page.getByRole('dialog');
    await button(detail, labels.calculate).click();
    const weight = dialog.locator('input[inputmode="decimal"]');
    await weight.fill('3000');
    await expect(dialog).toContainText('3.00 kg');
    await weight.fill('0');
    await expect(dialog.locator('.list-group-item')).toHaveCount(0);
    await button(dialog, labels.close).last().click();
    const add = async () => {
      await dialog.getByRole('combobox', { name: labels.ingredient, exact: true }).click();
      await page.getByRole('option', { name: /Synthetic pepper/ }).click();
      await dialog.getByLabel(labels.quantity).fill('1,2.3');
      await button(dialog, labels.add).click();
      await expect(dialog).toContainText(labels.validQuantityRequired);
      await dialog.getByLabel(labels.quantity).fill('1,5');
      await button(dialog, labels.add).click();
    };
    await button(detail, labels.edit).click();
    await add();
    await expect(dialog.locator('.recipe-builder-list')).toContainText('1.5');
    await button(dialog, labels.done).click();
    await button(page, labels.addRecipe).click();
    await dialog.getByLabel(labels.recipeName).fill('Fractional recipe');
    await add();
    await button(dialog, labels.save).click();
    await expect(dialog).toBeHidden();
    assert.deepEqual(qa.writes.filter(write => write.endpoint.endsWith('/ingredients')).map(write => write.body.quantity), ['1.5', '1.5']);
    assert.deepEqual(qa.errors, []);
  } finally { await qa.browser.close(); }
});

test('a late profit result cannot replace the next workspace currency or data', local, async () => {
  const qa = await setup();
  const { page, expect } = qa;
  const workspaces = [{ id: 1, name: 'First', currency: 'RSD' }, { id: 2, name: 'Second', currency: 'EUR' }];
  let release;
  const delay = new Promise(resolve => { release = resolve; });
  try {
    await page.route(api + '/workspaces', route => route.fulfill({ json: workspaces }));
    await page.route(api + '/workspaces/current', route => route.fulfill({ json: workspaces[Number(route.request().headers()['x-workspace-id']) - 1] }));
    await page.route(api + '/dashboard/profit', async route => {
      const first = route.request().headers()['x-workspace-id'] === '1';
      if (first) await delay;
      const amount = first ? 800 : 22;
      return route.fulfill({ json: { total_revenue: amount, total_profit: amount, total_costs: 0, order_count: 1 } });
    });
    page.setDefaultTimeout(5000);
    const initial = page.waitForRequest(request => request.url() === api + '/dashboard/profit');
    await page.goto(process.env.COSTING_QA_WEB_URL + '/');
    await initial;
    await expect(metric(page, labels.totalProfit)).toHaveCount(0);
    await page.locator('.sidebar-workspace-select .react-select__control').click();
    await page.getByRole('option', { name: 'Second' }).click();
    await expect(metric(page, labels.totalProfit)).toHaveText('22.00 EUR');
    const late = page.waitForResponse(response => response.url() === api + '/dashboard/profit');
    release();
    await (await late).finished();
    await expect(metric(page, labels.totalProfit)).toHaveText('22.00 EUR');
    await expect(page.locator('.dashboard-page')).not.toContainText('RSD');
    assert.deepEqual(qa.errors, []);
  } finally { release(); await qa.browser.close(); }
});

test('confirmed edit refreshes profit despite failed detail read and never repeats the write', local, async () => {
  const qa = await setup({ route: '/', failures: ['GET /api/orders/1'] });
  const { page, expect } = qa;
  try {
    const reads = () => qa.requests.filter(request => request.endpoint === profitPath).length;
    const before = reads();
    await page.locator('tbody tr').filter({ hasText: '#1' }).getByTitle(labels.edit).click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('#commentTextarea').fill('Edit exactly once');
    await button(dialog, labels.saveChanges).click();
    await expect(dialog).toBeHidden();
    await expect.poll(reads).toBeGreaterThan(before);
    await expect(page.getByText(labels.costingSavedReadFailed)).toBeVisible();
    qa.failed.clear();
    await button(page, labels.tryAgain).click();
    await expect(page.getByText(labels.costingSavedReadFailed)).toBeHidden();
    assert.equal(qa.requests.filter(request => request.endpoint === '/api/orders/1' && request.method === 'GET').length, 2);
    await button(page, labels.refresh).click();
    await expect.poll(reads).toBeGreaterThan(before + 1);
    assert.deepEqual(qa.writes.map(({ method, endpoint }) => [method, endpoint]), [['PUT', '/api/orders/1']]);
    assert.deepEqual(qa.errors, []);
  } finally { await qa.browser.close(); }
});

test('statistics can fail independently and recover with products but no orders', local, async () => {
  const qa = await setup({ route: '/', failures: ['/api/dashboard'] });
  const { page, expect } = qa;
  try {
    await expect(metric(page, labels.totalOrders)).toHaveText('—');
    await expect(metric(page, labels.totalProfit)).toHaveText('900.00 RSD');
    await page.route(api + '/dashboard', route => route.fulfill({ json: {
      total_recipes: 2, total_products: 1, total_orders: 0, pending_orders: 0,
      recent_orders: [], order_type_distribution: [],
    } }));
    qa.data['/api/orders'] = [];
    await page.route(api + '/dashboard/profit', route => route.fulfill({ json: {
      total_revenue: 0, total_costs: 0, total_profit: 0, order_count: 0,
    } }));
    await button(page, labels.refresh).click();
    await expect(metric(page, labels.totalProducts)).toHaveText('1');
    await expect(metric(page, labels.totalOrders)).toHaveText('0');
    await expect(metric(page, labels.totalProfit)).toHaveText('0.00 RSD');
    await expect(page.locator('.dashboard-page [role=alert]')).toHaveCount(0);
    await expect(page.locator('.dashboard-page tbody tr')).toHaveCount(0);
    assert.deepEqual(qa.errors, []);
  } finally { await qa.browser.close(); }
});

test('archived order keeps its ID, saved line identity and explicit zero from the dashboard', local, async () => {
  const qa = await setup({ route: '/orders' });
  const { page, expect } = qa;
  try {
    const order = qa.data['/api/orders'][0];
    Object.assign(order, { client_id: 77, client_archived: true, client: {} });
    order.items[0].price = 0;
    await qa.goto('/');
    const row = page.locator('tbody tr').filter({ hasText: '#1' });
    await expect(row).toContainText(labels.archivedClient);
    await row.getByTitle(labels.edit).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(labels.keepArchivedClient);
    await expect(dialog).toContainText(labels.orderFreeLine);
    const cost = dialog.locator('input[type="number"][step="0.01"]:not([readonly])');
    await cost.fill('');
    await expect(button(dialog, labels.saveChanges)).toBeDisabled();
    await expect(dialog).not.toContainText('NaN');
    await cost.fill('120');
    await dialog.locator('#commentTextarea').fill('Keep history');
    await button(dialog, labels.saveChanges).click();
    await expect(dialog).toBeHidden();
    assert.equal(qa.writes.length, 1);
    const { body } = qa.writes[0];
    assert.equal(body.client_id, 77);
    assert.equal(body.items[0].price, 0);
    assert.equal(body.items[0].id, 1);
    assert.equal(body.items[0].cost_price, 120);
    assert.deepEqual(qa.errors, []);
  } finally { await qa.browser.close(); }
});

test('archived clients can be replaced explicitly while unknown references and missing prices block save', local, async () => {
  const qa = await setup({ route: '/', viewport: { width: 390, height: 844 } });
  const { page, expect } = qa;
  try {
    const orders = qa.data['/api/orders'];
    Object.assign(orders[0], { client_id: 77, client_archived: true, client: {} });
    Object.assign(orders[1], { client_id: 99, client: {} });
    delete orders[1].items[0].price;
    await qa.goto('/orders');
    const dialog = page.getByRole('dialog');
    const edit = id => page.locator('.orders-mobile-list').getByLabel(labels.edit + ' #' + id).click();
    await edit(2);
    await expect(dialog).toContainText(labels.missingOrderClient);
    await expect(dialog).toContainText(labels.orderPriceMissing);
    await expect(button(dialog, labels.saveChanges)).toBeDisabled();
    await button(dialog, labels.cancel).click();
    await edit(1);
    await expect(dialog).toContainText(labels.keepArchivedClient);
    const selector = dialog.getByRole('combobox', { name: labels.client });
    await selector.fill('Synthetic');
    await selector.press('Enter');
    await expect(dialog).not.toContainText(labels.keepArchivedClient);
    await button(dialog, labels.saveChanges).click();
    await expect(dialog).toBeHidden();
    assert.equal(qa.writes.length, 1);
    assert.equal(qa.writes[0].body.client_id, 1);
    assert.deepEqual(qa.errors, []);
  } finally { await qa.browser.close(); }
});

test('rejected client replacement keeps the draft and refreshes customer options without resaving', local, async () => {
  const qa = await setup({ route: '/orders' });
  const { page, expect } = qa;
  try {
    let attempts = 0;
    await page.route(api + '/orders/1', route => {
      if (route.request().method() !== 'PUT') return route.fallback();
      attempts++;
      qa.data['/api/clients'] = [];
      return route.fulfill({ status: 400, json: { error: 'Invalid client' } });
    });
    await page.locator('.orders-desktop-table').getByLabel(labels.edit + ' #1').click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('#commentTextarea').fill('Keep draft');
    await button(dialog, labels.saveChanges).click();
    await expect(dialog).toContainText(labels.failedToSaveOrder);
    await expect(dialog).toContainText(labels.missingOrderClient);
    await expect(dialog.locator('#commentTextarea')).toHaveValue('Keep draft');
    await expect(button(dialog, labels.saveChanges)).toBeDisabled();
    qa.data['/api/orders'][0].client_archived = true;
    await button(dialog, labels.tryAgain).click();
    await expect(dialog).toContainText(labels.keepArchivedClient);
    await expect(button(dialog, labels.saveChanges)).toBeEnabled();
    assert.equal(attempts, 1);
    assert.deepEqual(qa.errors, []);
  } finally { await qa.browser.close(); }
});
