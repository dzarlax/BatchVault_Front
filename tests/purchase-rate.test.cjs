const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

// Use the project's TypeScript compiler; the application does not load this test-only hook.
require.extensions['.ts'] = (module, filename) => {
  const js = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  module._compile(js, filename);
};
const { purchaseRate } = require('../src/utils/purchaseRate.ts');

test('rates use the ingredient profile while retaining calculation precision', () => {
  const chicken = purchaseRate(4808.38, 6018, 'g', 'mass');
  assert.equal(chicken.unit, 'kg');
  assert.equal(chicken.amount.toFixed(chicken.digits), '799.00');
  assert.deepEqual(purchaseRate(876, 1, 'kg', 'fine_mass'), {amount: 87.6, unit: 'g', basis: 100, digits: 2});
  assert.deepEqual(purchaseRate(219, 250, 'g', 'fine_mass'), purchaseRate(876, 1, 'kg', 'fine_mass'));
  assert.equal(purchaseRate(44, 1000, 'g', 'fine_mass').amount.toFixed(2), '4.40');
  assert.deepEqual(purchaseRate(250, 500, 'ml', 'volume'), {amount: 500, unit: 'l', basis: 1, digits: 0});
  assert.equal(purchaseRate(1, 1, 'kg', 'volume').unit, 'kg');
  assert.equal(purchaseRate(1, 0, 'g', 'mass'), null);
});
