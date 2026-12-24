const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./helpers/workflow-ui.cjs');

const local = { skip: !process.env.COSTING_QA_WEB_URL };
const api = 'http://127.0.0.1:18088/api/profile/mcp-tokens';
const row = { id: 1, name: 'Old laptop', workspace_id: 1, workspace_name: 'Synthetic workspace', created_at: '2026-01-01T12:00:00Z', expires_at: '2026-02-01T12:00:00Z', last_used_at: null };

test('the token section is hidden when the server does not offer MCP', local, async () => {
  const qa = await setup({ route: '/profile', failures: ['/api/profile/mcp-tokens'] });
  try {
    await qa.expect(qa.page.locator('#currentPassword')).toBeVisible();
    await qa.expect(qa.page.locator('.mcp-tokens')).toHaveCount(0);
    await qa.page.route(api, route => route.fulfill({ json: { enabled: false, tokens: [] } }));
    await qa.goto('/profile');
    await qa.expect(qa.page.locator('#currentPassword')).toBeVisible();
    await qa.expect(qa.page.locator('.mcp-tokens')).toHaveCount(0);
    assert.deepEqual(qa.errors, []);
  } finally { await qa.browser.close(); }
});

for (const [locale, width] of [['en', 1280], ['ru', 390], ['rs', 390]]) {
  test(`create, copy and revoke a token (${locale}, ${width}px)`, local, async () => {
    const labels = require(`../locales/${locale}/common.json`);
    const qa = await setup({ route: '/orders', locale, viewport: { width, height: 844 } });
    const { page, expect } = qa;
    const calls = [];
    try {
      await qa.context.grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.route(`${api}**`, route => {
        const method = route.request().method();
        if (method === 'GET') return route.fulfill({ json: { enabled: true, tokens: [row] } });
        calls.push([method, method === 'POST' ? route.request().postDataJSON() : route.request().url()]);
        if (method === 'POST') return route.fulfill({ status: 201, json: { ...row, id: 2, name: 'Gateway', expires_at: null, token: 'bvmcp_synthetic' } });
        return route.fulfill({ json: { message: 'Token revoked' } });
      });
      await page.route(`${api}/*`, route => { calls.push(['DELETE', route.request().url()]); return route.fulfill({ json: {} }); });
      await qa.goto('/profile');
      const card = page.locator('.mcp-tokens');
      const button = name => card.getByRole('button', { name, exact: true });
      await expect(card).toContainText('Old laptop');
      await expect(card).toContainText(labels.mcpTokenNeverUsed);
      await expect(button(labels.mcpTokenCreate)).toBeDisabled();
      await card.getByLabel(labels.mcpTokenName).fill(' Gateway ');
      if (process.env.COSTING_QA_SCREENSHOTS) await card.screenshot({ path: `${process.env.COSTING_QA_SCREENSHOTS}/mcp-${locale}.png` });
      await button(labels.mcpTokenCreate).click();
      await expect(card.locator('#mcp-token-secret')).toHaveValue('bvmcp_synthetic');
      assert.deepEqual(calls[0], ['POST', { name: 'Gateway', workspace_id: 1, expires_in_days: 90 }]);
      await button(labels.mcpTokenCopy).click();
      await expect(button(labels.mcpTokenCopied)).toBeVisible();
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'bvmcp_synthetic');
      if (process.env.COSTING_QA_SCREENSHOTS) await card.screenshot({ path: `${process.env.COSTING_QA_SCREENSHOTS}/mcp-created-${locale}.png` });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      await button(labels.close).click();
      await expect(page.getByText('bvmcp_synthetic')).toHaveCount(0);
      await expect(card.locator('#mcp-token-secret')).toHaveCount(0);

      page.once('dialog', dialog => dialog.dismiss());
      await button(`${labels.mcpTokenRevoke}: Old laptop`).click();
      assert.equal(calls.length, 1);
      page.once('dialog', dialog => dialog.accept());
      await button(`${labels.mcpTokenRevoke}: Old laptop`).click();
      await expect(card).not.toContainText('Old laptop');
      await expect(card).toContainText('Gateway');
      assert.deepEqual(calls[1], ['DELETE', `${api}/1`]);
      assert.deepEqual(qa.errors, []);
    } finally { await qa.browser.close(); }
  });
}
