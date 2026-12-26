const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const features = fs.readFileSync(path.join(__dirname, '..', 'features.js'), 'utf8');
const sumSource = features.split(/\r?\n/).find(line => line.startsWith('const sum='));
const invoiceCalculationSource = features.split(/\r?\n/).find(line => line.startsWith('function invCalc(inv){'));

if (!sumSource || !invoiceCalculationSource) {
  throw new Error('Could not find the invoice calculation implementation.');
}

const calculationContext = {};
new vm.Script(`${sumSource}\n${invoiceCalculationSource}\nglobalThis.calculateInvoice = invCalc;`)
  .runInNewContext(calculationContext);

test('calculates mixed taxable, zero-rated, exempt, and partly paid invoices', () => {
  const result = calculationContext.calculateInvoice({
    lines: [
      { qty: 2, price: 125, vat: '16' },
      { qty: 1, price: 50, vat: '0' },
      { qty: 1, price: 25, vat: 'ex' }
    ],
    payments: [{ amount: 100 }, { amount: '50' }]
  });

  assert.equal(result.sub, 325);
  assert.equal(result.vat, 40);
  assert.equal(result.total, 365);
  assert.equal(result.paid, 150);
  assert.equal(result.bal, 215);
});

test('clamps an overpaid invoice balance to zero', () => {
  const result = calculationContext.calculateInvoice({
    lines: [{ qty: 1, price: 100, vat: 'ex' }],
    payments: [{ amount: 125 }]
  });

  assert.equal(result.total, 100);
  assert.equal(result.paid, 125);
  assert.equal(result.bal, 0);
});

test('treats a missing line and payment list as zero totals', () => {
  const result = calculationContext.calculateInvoice({});

  assert.equal(result.sub, 0);
  assert.equal(result.vat, 0);
  assert.equal(result.total, 0);
  assert.equal(result.paid, 0);
  assert.equal(result.bal, 0);
});
