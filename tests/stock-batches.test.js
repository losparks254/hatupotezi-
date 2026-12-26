const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'features2.js'), 'utf8');
const start = source.indexOf('function adjustStockBatches(');
const end = source.indexOf('function recordStockChange(', start);
const invoiceSource = fs.readFileSync(path.join(__dirname, '..', 'features.js'), 'utf8');
const applyStockStart = invoiceSource.indexOf('function applyStock(inv,sign,track=true){');
const applyStockEnd = invoiceSource.indexOf('\nfunction saveInvoice(', applyStockStart);

if (start < 0 || end < 0 || applyStockStart < 0 || applyStockEnd < 0) {
  throw new Error('Could not find the stock-batch or invoice stock implementation.');
}

const context = {};
new vm.Script(`${source.slice(start, end)}\nglobalThis.adjustStockBatches = adjustStockBatches;`)
  .runInNewContext(context);

const { adjustStockBatches } = context;
const item = { id: 'item-1', businessId: 'business-1', locationId: 'shop-1', name: 'Milk' };
const invoiceDb = {
  items: [{ ...item, qty: 2 }],
  stockBatches: [{ ...item, id: 'batch-1', qty: 2, expiresAt: '2027-01-05', receivedAt: '2026-12-10' }]
};
const invoiceContext = {
  db: invoiceDb,
  recordStockChange(stockItem, before, type, note, expiresAt, owner, track, batchesAlreadyAdjusted, restoreAllocations) {
    const result = adjustStockBatches(
      invoiceDb.stockBatches, stockItem, before, stockItem.qty, expiresAt, '2026-12-26', type, () => 'new-batch', restoreAllocations
    );
    invoiceDb.stockBatches = result.batches;
    if (stockItem.qty < before && owner) {
      owner.stockBatchAllocations = [
        ...(owner.stockBatchAllocations || []).filter(batch => batch.itemId !== stockItem.id),
        ...result.consumed
      ];
    }
  }
};
new vm.Script(`${source.slice(start, end)}\n${invoiceSource.slice(applyStockStart, applyStockEnd)}\nglobalThis.applyInvoiceStock = applyStock;`)
  .runInNewContext(invoiceContext);

test('tracks separate expiry dates for each received stock batch', () => {
  let nextId = 0;
  const makeId = () => `batch-${++nextId}`;
  let batches = adjustStockBatches([], item, 0, 5, '2027-01-10', '2026-12-26', 'restock', makeId).batches;
  batches = adjustStockBatches(batches, item, 5, 8, '2027-02-20', '2026-12-27', 'restock', makeId).batches;

  const itemBatches = batches.filter(batch => batch.itemId === item.id);
  assert.equal(itemBatches.length, 2);
  assert.deepEqual(itemBatches.map(batch => [batch.qty, batch.expiresAt]), [
    [5, '2027-01-10'],
    [3, '2027-02-20']
  ]);
});

test('sales consume the earliest-expiring batch first', () => {
  const batches = [
    { id: 'later', itemId: item.id, qty: 4, expiresAt: '2027-03-01', receivedAt: '2026-12-01' },
    { id: 'sooner', itemId: item.id, qty: 3, expiresAt: '2027-01-05', receivedAt: '2026-12-10' }
  ];

  const updated = adjustStockBatches(batches, item, 7, 5, '', '2026-12-26', 'sale', () => 'new-batch').batches;

  assert.equal(updated.find(batch => batch.id === 'sooner').qty, 1);
  assert.equal(updated.find(batch => batch.id === 'later').qty, 4);
});

test('legacy stock remains untracked while newly received stock keeps its expiry', () => {
  const batches = adjustStockBatches([], item, 10, 12, '2027-01-10', '2026-12-26', 'restock', () => 'new-batch').batches;

  assert.deepEqual(batches.map(batch => [batch.qty, batch.expiresAt, batch.source]), [
    [10, '', 'untracked-opening-stock'],
    [2, '2027-01-10', 'restock']
  ]);
});

test('voiding a sale restores its original batch and expiry date', () => {
  const original = [
    { id: 'soon', itemId: item.id, qty: 4, expiresAt: '2027-01-05', receivedAt: '2026-12-10' },
    { id: 'later', itemId: item.id, qty: 4, expiresAt: '2027-03-01', receivedAt: '2026-12-01' }
  ];
  const sale = adjustStockBatches(original, item, 8, 5, '', '2026-12-26', 'sale', () => 'new-batch');
  const restored = adjustStockBatches(sale.batches, item, 5, 8, '', '2026-12-26', 'return', () => 'new-batch', sale.consumed).batches;

  assert.equal(restored.find(batch => batch.id === 'soon').qty, 4);
  assert.equal(restored.find(batch => batch.id === 'later').qty, 4);
});

test('partially stocked invoice void restores only what it deducted from the original batch', () => {
  const invoice = {
    type: 'invoice',
    no: 'INV-1',
    lines: [{ itemId: item.id, qty: 5 }],
    stockBatchTrackedItemIds: []
  };
  const stockItem = invoiceContext.db.items[0];

  invoiceContext.applyInvoiceStock(invoice, 1, false);
  assert.equal(stockItem.qty, 0);
  assert.equal(invoice.stockBatchAllocations.reduce((total, batch) => total + batch.qty, 0), 2);

  invoiceContext.applyInvoiceStock(invoice, -1, false);
  assert.equal(stockItem.qty, 2);
  assert.equal(invoiceContext.db.stockBatches.find(batch => batch.id === 'batch-1').qty, 2);
});
