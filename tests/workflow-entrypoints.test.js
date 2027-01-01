const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const features = fs.readFileSync(path.join(__dirname, '..', 'features2.js'), 'utf8');

function evaluate(source, context) {
  vm.runInNewContext(source, context);
  return context;
}

test('the what-if planner renders its assumptions and results entry points', () => {
  const start = features.indexOf('let sim={');
  const end = features.indexOf('// ================= GRAPHS & TRENDS =================', start);
  assert.ok(start >= 0 && end > start);

  const results = { innerHTML: '' };
  const context = evaluate(`${features.slice(start, end)}\nglobalThis.renderPlanner = simulator;`, {
    db: { scenarios: [], settings: { currency: 'KES' }, activeBusiness: 'business-1' },
    transactions: () => [],
    monthKey: date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`,
    totals: () => ({ sales: 0, cost: 0 }),
    head: (eyebrow, title) => `<header><h1>${title}</h1></header>`,
    esc: value => String(value),
    ic: () => '+',
    cash: value => String(value),
    empty: title => `<p>${title}</p>`,
    face: () => '<svg></svg>',
    lbChart: () => '<svg></svg>',
    moodLabel: { good: 'Positive', ok: 'Average', bad: 'Negative' },
    $: selector => selector === '#simout' ? results : null,
    setTimeout() {}
  });
  const html = context.renderPlanner();

  assert.match(html, /<h1>What-if planner<\/h1>/);
  assert.match(html, /Your usual month/);
  assert.match(html, /id="simout"/);
  context.calcSim();
  assert.match(results.innerHTML, /Before and after/);
  assert.match(results.innerHTML, /Profit over the next 12 months/);
});

test('stock suggestions cover each business category and cyber essentials', () => {
  const start = features.indexOf('function stockSuggestions(');
  const end = features.indexOf('\nfunction restock(', start);
  assert.ok(start >= 0 && end > start);

  const context = evaluate(`${features.slice(start, end)}\nglobalThis.stockSuggestions = stockSuggestions;`, {});
  const categories = [
    'Shop / kiosk / mama mboga',
    'Supermarket or minimart',
    'Wholesale & distribution',
    'Farm or agribusiness',
    'Restaurant, hotel or food',
    'Manufacturing & production',
    'Professional services',
    'Transport & logistics',
    'Building, hardware & property',
    'Health, pharmacy & wellness',
    'Salon, barber & beauty',
    'M-Pesa, cyber & mobile services',
    'Education & training',
    'Other business'
  ];

  for (const category of categories) {
    assert.ok(context.stockSuggestions(category).length > 0, `Expected suggestions for ${category}`);
  }
  assert.ok(context.stockSuggestions('M-Pesa, cyber & mobile services').includes('Exercise books'));
  assert.ok(context.stockSuggestions('M-Pesa, cyber & mobile services').includes('Pens'));
});

test('adding stock shows business-specific dropdown suggestions and allows new names', () => {
  const suggestionStart = features.indexOf('function stockSuggestions(');
  const restockStart = features.indexOf("\nfunction restock(id='')", suggestionStart);
  const restockEnd = features.indexOf('\nfunction rsPick(', restockStart);
  assert.ok(suggestionStart >= 0 && restockStart > suggestionStart && restockEnd > restockStart);

  let formHtml = '';
  const category = 'M-Pesa, cyber & mobile services';
  const context = evaluate(
    `${features.slice(suggestionStart, restockStart)}${features.slice(restockStart, restockEnd)}\nglobalThis.openRestock = restock;`,
    {
      db: { items: [], activeBusiness: 'business-1', settings: { currency: 'KES' } },
      business: () => ({ category }),
      stockLoc: () => 'shop-1',
      modal: (title, html) => { formHtml = html; },
      esc: value => String(value),
      rsPick() {}
    }
  );
  context.openRestock();

  assert.match(formHtml, /list="rsitems"/);
  assert.match(formHtml, /<datalist id="rsitems">/);
  assert.match(formHtml, /option value="Exercise books"/);
  assert.match(formHtml, /type your own/);
});

test('clearing the sale quantity no longer repopulates it with one', () => {
  const start = features.indexOf('function soldPick(');
  const end = features.indexOf('\nconst _saveTx2', start);
  assert.ok(start >= 0 && end > start);

  const quantity = { value: '' };
  const preview = { textContent: '' };
  const form = {
    soldItem: { value: 'item-1' },
    soldQty: quantity,
    amount: { value: '', dataset: {} },
    description: { value: '', dataset: {} }
  };
  const context = evaluate(`${features.slice(start, end)}\nglobalThis.soldPick = soldPick;`, {
    $: selector => selector === '#modalhost form' ? form : preview,
    db: { items: [{ id: 'item-1', qty: 9, price: 100, name: 'Exercise books' }] }
  });
  context.soldPick();

  assert.equal(quantity.value, '');
  assert.match(preview.textContent, /Enter how many were sold/);
});

test('a sale linked to stock cannot be saved without a quantity', () => {
  const start = features.indexOf('const _saveTx2=saveTransaction;');
  const end = features.indexOf('\nfunction voidTx(', start);
  assert.ok(start >= 0 && end > start);

  let saveCalls = 0;
  const fields = {
    '[name=soldItem]': { value: 'item-1' },
    '[name=soldQty]': { value: '' },
    '[name=kind]:checked': { value: 'sale' }
  };
  const toasts = [];
  const context = evaluate(`${features.slice(start, end)}\nglobalThis.saveTransaction = saveTransaction;`, {
    openModal() {},
    saveTransaction() { saveCalls++; },
    $() { return null; },
    inventory: () => [],
    db: { transactions: [], items: [] },
    toast: message => toasts.push(message)
  });
  let prevented = false;
  context.saveTransaction({
    target: { querySelector: selector => fields[selector] || null },
    preventDefault() { prevented = true; }
  });

  assert.equal(prevented, true);
  assert.equal(saveCalls, 0);
  assert.deepEqual(toasts, ['Enter a whole number for the quantity sold.']);
});
