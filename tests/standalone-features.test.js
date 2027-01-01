const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'Hatupotezi-3-Standalone.html'), 'utf8');
const marker = html.lastIndexOf('/* Hatupotezi standalone feature parity */');
const scriptStart = html.lastIndexOf('<script>', marker);
const scriptEnd = html.indexOf('</script>', marker);

if (marker < 0 || scriptStart < 0 || scriptEnd < 0) {
  throw new Error('Could not find the standalone feature parity layer.');
}

const featureScript = html.slice(scriptStart + '<script>'.length, scriptEnd);
new vm.Script(featureScript);

function extractFunctions(startMarker, endMarker) {
  const start = featureScript.indexOf(startMarker);
  const end = featureScript.indexOf(endMarker, start);
  if (start < 0 || end < 0) throw new Error(`Could not find ${startMarker}.`);
  return featureScript.slice(start, end);
}

test('standalone feature layer is valid JavaScript', () => {
  assert.ok(featureScript.includes('function dailyClose('));
  assert.ok(featureScript.includes('function stockExpiryRows('));
  assert.ok(featureScript.includes('function categoryDashboard('));
  assert.ok(featureScript.includes('overviewWithCategoryDashboard'));
});

test('standalone category dashboard uses recorded business-specific sales', () => {
  const business = { id: 'business-1', category: 'M-Pesa, cyber & mobile services' };
  const context = {
    business: () => business,
    businessRows: () => [],
    cash: value => `KES ${Number(value) || 0}`,
    db: {},
    esc: value => String(value ?? '').replace(/&/g, '&amp;'),
    ic: name => name,
    inventory: () => [],
    invCalc: () => ({ bal: 0 }),
    metric: (title, value, foot) => `<div><span>${title}</span><strong>${value}</strong><small>${foot}</small></div>`,
    receivables: () => [],
    stockExpiryRows: () => [],
    sum: (rows, getValue) => rows.reduce((total, row) => total + (Number(getValue(row)) || 0), 0),
    today: () => '2026-06-12',
    transactions: () => [{ date: '2026-06-12', kind: 'sale', amount: 1250, paymentMethod: 'M-Pesa' }]
  };
  new vm.Script(`${extractFunctions('function categoryDashboard(', '\nfunction expiryLabel(')}\nglobalThis.renderCategoryDashboard = categoryDashboard;`)
    .runInNewContext(context);
  const html = context.renderCategoryDashboard();

  assert.match(html, /M-Pesa, cyber &amp; mobile snapshot/);
  assert.match(html, /M-Pesa sales<\/span><strong>KES 1250<\/strong>/);
  assert.match(html, /M-Pesa import/);
});

test('standalone suggests only a unique same-shop, same-day M-Pesa match', () => {
  const context = {};
  new vm.Script(`${extractFunctions('function findMpesaMatch(', 'function importedMpesaCodes()')}\nglobalThis.api = { findMpesaMatch, suggestMpesaMatches };`)
    .runInNewContext(context);
  const { findMpesaMatch, suggestMpesaMatches } = context.api;
  const sale = {
    id: 'sale-1',
    businessId: 'business-1',
    locationId: 'shop-1',
    date: '2026-12-26',
    paymentMethod: 'M-Pesa',
    kind: 'sale',
    amount: 1500
  };
  const row = { dir: 'in', amount: 1500, date: '2026-12-26', businessId: 'business-1', locationId: 'shop-1' };

  assert.equal(findMpesaMatch(row, [sale]), sale);
  assert.equal(findMpesaMatch({ ...row, locationId: 'shop-2' }, [sale]), null);
  assert.equal(findMpesaMatch(row, [sale, { ...sale, id: 'sale-2' }]), null);
  assert.deepEqual(Array.from(suggestMpesaMatches([row, row], [sale], 'business-1', 'shop-1'), match => match?.id || null), ['sale-1', null]);
});

test('standalone batch tracking consumes FEFO stock and restores the original lot', () => {
  const context = {};
  new vm.Script(`${extractFunctions('function adjustStockBatches(', 'function recordStockChange(')}\nglobalThis.adjustStockBatches = adjustStockBatches;`)
    .runInNewContext(context);
  const item = { id: 'item-1', businessId: 'business-1', locationId: 'shop-1', name: 'Milk' };
  const batches = [
    { id: 'later', itemId: item.id, qty: 4, expiresAt: '2027-03-01', receivedAt: '2026-12-01' },
    { id: 'sooner', itemId: item.id, qty: 3, expiresAt: '2027-01-05', receivedAt: '2026-12-10' }
  ];
  const sale = context.adjustStockBatches(batches, item, 7, 5, '', '2026-12-26', 'sale', () => 'new-batch');
  const restored = context.adjustStockBatches(sale.batches, item, 5, 7, '', '2026-12-26', 'return', () => 'new-batch', sale.consumed);

  assert.equal(sale.batches.find(batch => batch.id === 'sooner').qty, 1);
  assert.equal(restored.batches.find(batch => batch.id === 'sooner').qty, 3);
  assert.equal(restored.batches.find(batch => batch.id === 'later').qty, 4);
});

test('standalone invoice cancellation restores only the quantity actually deducted', () => {
  const item = { id: 'item-1', businessId: 'business-1', locationId: 'shop-1', name: 'Milk', qty: 2 };
  const db = {
    items: [item],
    stockBatches: [{ ...item, id: 'batch-1', qty: 2, expiresAt: '2027-01-05', receivedAt: '2026-12-10' }]
  };
  const context = {
    db,
    recordStockChange(stockItem, before, type, note, expiresAt, owner, track, batchesAlreadyAdjusted, restoreAllocations) {
      const result = context.adjustStockBatches(
        db.stockBatches, stockItem, before, stockItem.qty, expiresAt, '2026-12-26', type, () => 'new-batch', restoreAllocations
      );
      db.stockBatches = result.batches;
      if (stockItem.qty < before && owner) owner.stockBatchAllocations = result.consumed;
    }
  };
  new vm.Script(`${extractFunctions('function adjustStockBatches(', 'function recordStockChange(')}${extractFunctions('function applyStock(', 'saveInvoice=')}\nglobalThis.runInvoiceStock = applyStock;`)
    .runInNewContext(context);
  const invoice = { type: 'invoice', no: 'INV-1', lines: [{ itemId: item.id, qty: 5 }] };

  context.runInvoiceStock(invoice, 1, false);
  assert.equal(item.qty, 0);
  assert.equal(invoice.stockBatchAllocations.reduce((total, batch) => total + batch.qty, 0), 2);
  context.runInvoiceStock(invoice, -1, false);

  assert.equal(item.qty, 2);
  assert.equal(db.stockBatches.find(batch => batch.id === 'batch-1').qty, 2);
});

test('standalone daily close records both cash and M-Pesa variances', () => {
  assert.match(featureScript, /cashVariance:countedCash-expected\.cash/);
  assert.match(featureScript, /mpesaVariance:countedMpesa-expected\.mpesa/);
});
