const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const source = fs.readFileSync(path.join(__dirname, '../src/utils/receiptImports.ts'), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;
const requests = [];
const loaded = { exports: {} };
new Function('require', 'module', 'exports', compiled)(
  name => name === './fetcher' ? { __esModule: true, default: (url, opts) => requests.push({ url, ...opts }) } : require(name),
  loaded, loaded.exports
);
const { asSelection, fiscalURL, initialDraft, receiptAPI, validAllocation } = loaded.exports;
const testGroup = { id: 'ABC', unit: 'pcs', quantity: '6', mapping: { ingredient_id: 3, pack_size: '500', pack_unit: 'ml' } };
test('only a fiscal QR with one valid payload can be sent for preview', () => {
  const url = 'https://suf.purs.gov.rs/v/?vl=Zml4dHVyZQ%3D%3D';
  assert.equal(fiscalURL(' '+url+' '), url);
  for (const invalid of [url+'#fragment', url+'&second=1', url.replace('/v/', '/x/'), url.replace('https:', 'http:'),
      url.replace('suf.', 'fake.'), url.replace('vl=', 'vl=!'), url.replace('vl=', 'vl=%FF'), url + 'a'.repeat(4100)]) {
    assert.equal(fiscalURL(invalid), '');
  }
});
test('inactive and missing links never preselect, saved pack survives a partial purchase', () => {
  assert.equal(initialDraft(testGroup, new Set()).selected, false);
  assert.equal(initialDraft({ ...testGroup, mapping: undefined }, new Set([3])).selected, false);
  const suggested = initialDraft({ ...testGroup, mapping: { ...testGroup.mapping, suggested: true } }, new Set([3]));
  assert.equal(suggested.selected, false);
  assert.equal(suggested.ingredient_id, 3);
  const draft = initialDraft(testGroup, new Set([3]));
  assert.equal(draft.selected, true);
  assert.equal(validAllocation(testGroup, { ...draft, selected_quantity: '1,5' }), false);
  assert.equal(validAllocation(testGroup, { ...draft, selected_quantity: '7' }), false);
  assert.equal(validAllocation(testGroup, { ...draft, pack_size: '' }), false);
  assert.deepEqual(JSON.parse(JSON.stringify(asSelection({ ...draft, selected_quantity: '4' }))), {
    group_id: 'ABC', ingredient_id: 3, selected_quantity: '4', pack_size: '500', pack_unit: 'ml', mapping_action: 'keep'
  });
});
test('native weight uses unit multiplier and allows partial localized kilograms', () => {
  const group = { ...testGroup, unit: 'kg' };
  const draft = { ...initialDraft(group, new Set([3])), selected_quantity: '1,25' };
  assert.equal(validAllocation(group, draft), true);
  assert.equal(asSelection(draft).selected_quantity, '1.25');
  assert.equal(draft.pack_unit, 'kg');
  assert.equal(draft.pack_size, '1');
});
test('requests bind workspace and send only the quote token on confirm', () => {
  const signal = new AbortController().signal;
  receiptAPI('42', signal).confirm('quote1','attempt1');
  const request = requests.at(-1);
  assert.equal(request.url, '/api/receipt-imports/confirm');
  assert.equal(request.headers['X-Workspace-ID'], '42');
  assert.equal(request.headers['Idempotency-Key'], 'attempt1');
  assert.equal(request.signal, signal);
  assert.deepEqual(JSON.parse(request.body), { quote_id: 'quote1' });
});
