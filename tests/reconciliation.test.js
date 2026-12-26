const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'features.js'), 'utf8');
const start = source.indexOf('function findMpesaMatch(');
const end = source.indexOf('let mpRows=', start);

if (start < 0 || end < 0) {
  throw new Error('Could not find the reconciliation helpers.');
}

const helpers = source.slice(start, end);
const context = {};
new vm.Script(`${helpers}\nglobalThis.reconciliationApi = { findMpesaMatch, suggestMpesaMatches, cashCloseMovement, prepareMpesaImport };`)
  .runInNewContext(context);

const { findMpesaMatch, suggestMpesaMatches, cashCloseMovement, prepareMpesaImport } = context.reconciliationApi;
const sampleSale = {
  id: 'sale-1',
  businessId: 'business-1',
  locationId: 'shop-1',
  date: '2026-12-26',
  paymentMethod: 'M-Pesa',
  kind: 'sale',
  amount: 1500
};

test('suggests only one exact same-shop, same-day M-Pesa match', () => {
  const row = { dir: 'in', amount: 1500, date: '2026-12-26' };

  assert.equal(findMpesaMatch({
    ...row,
    businessId: 'business-1',
    locationId: 'shop-1'
  }, [sampleSale]), sampleSale);

  assert.equal(findMpesaMatch({
    ...row,
    businessId: 'business-1',
    locationId: 'shop-2'
  }, [sampleSale]), null);
});

test('does not guess when matching records are ambiguous or already imported', () => {
  const row = {
    dir: 'in',
    amount: 1500,
    date: '2026-12-26',
    businessId: 'business-1',
    locationId: 'shop-1'
  };

  assert.equal(findMpesaMatch(row, [sampleSale, { ...sampleSale, id: 'sale-2' }]), null);
  assert.equal(findMpesaMatch(row, [{ ...sampleSale, source: 'mpesa-import' }]), null);
  assert.equal(findMpesaMatch(row, [{ ...sampleSale, mpesaCode: 'AB12345678' }]), null);
});

test('never suggests the same ledger record for two statement rows', () => {
  const rows = [
    { dir: 'in', amount: 1500, date: '2026-12-26' },
    { dir: 'in', amount: 1500, date: '2026-12-26' }
  ];

  const matches = Array.from(
    suggestMpesaMatches(rows, [sampleSale], 'business-1', 'shop-1'),
    transaction => transaction?.id || null
  );
  assert.deepEqual(matches, ['sale-1', null]);
});

test('matching a statement row links the existing sale instead of planning a duplicate', () => {
  const plan = prepareMpesaImport([{
    row: { code: 'AB12345678', dir: 'in', amount: 1500, date: '2026-12-26' },
    direction: 'in',
    action: 'match',
    category: 'Sales'
  }], [sampleSale], 'business-1', 'shop-1', new Set());

  assert.equal(plan.error, '');
  assert.equal(plan.actions.length, 1);
  assert.equal(plan.actions[0].action, 'match');
  assert.equal(plan.actions[0].match.id, sampleSale.id);
});

test('rejects a stale or ambiguous selected match before importing anything', () => {
  const plan = prepareMpesaImport([{
    row: { code: 'AB12345678', dir: 'in', amount: 1500, date: '2026-12-26' },
    direction: 'in',
    action: 'match',
    category: 'Sales'
  }], [sampleSale, { ...sampleSale, id: 'sale-2' }], 'business-1', 'shop-1', new Set());

  assert.match(plan.error, /no longer unique/);
  assert.equal(plan.actions.length, 0);
});

test('daily close movements include only non-voided records for the selected shop, date and method', () => {
  const transactions = [
    sampleSale,
    { ...sampleSale, id: 'cash-sale', paymentMethod: 'Cash', amount: 500 },
    { ...sampleSale, id: 'mpesa-expense', kind: 'expense', amount: 100 },
    { ...sampleSale, id: 'void-sale', amount: 800, voided: true },
    { ...sampleSale, id: 'other-shop', locationId: 'shop-2', amount: 300 },
    { ...sampleSale, id: 'other-day', date: '2026-12-25', amount: 400 }
  ];

  assert.equal(cashCloseMovement(transactions, 'business-1', 'shop-1', '2026-12-26', 'M-Pesa'), 1400);
  assert.equal(cashCloseMovement(transactions, 'business-1', 'shop-1', '2026-12-26', 'cash'), 500);
});
