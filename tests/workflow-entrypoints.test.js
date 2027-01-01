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
  assert.match(html, /No recent transaction history found/);
  context.calcSim();
  assert.match(results.innerHTML, /class="panel simdecision ok"/);
  assert.match(results.innerHTML, /Before and after/);
  assert.match(results.innerHTML, /Profit over the next 12 months/);
  assert.match(results.innerHTML, /Downside: sales 15% lower and costs 10% higher/);
  assert.doesNotMatch(results.innerHTML, /class="panel simverdict/);

  const positive = context.simAdvice({ R0: 100000, C0: 70000, P0: 30000, P1: 36000 });
  assert.equal(positive.title, 'Worth testing on a small scale');
  assert.match(positive.next, /short period/);
  const loss = context.simAdvice({ R0: 100000, C0: 90000, P0: 10000, P1: -5000 });
  assert.equal(loss.title, 'Pause and revise this idea');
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

test('category dashboards use selected-business and selected-location records', () => {
  const start = features.indexOf('function categoryDashboard(');
  const end = features.indexOf('\nfunction expiryLabel(', start);
  assert.ok(start >= 0 && end > start);

  const selectedBusiness = { id: 'business-1', category: 'Farm or agribusiness' };
  const db = {
    activeBusiness: selectedBusiness.id,
    procurements: [
      { businessId: selectedBusiness.id, locationId: 'shop-1', status: 'ordered' },
      { businessId: selectedBusiness.id, locationId: 'shop-1', status: 'received' },
      { businessId: selectedBusiness.id, locationId: 'shop-2', status: 'ordered' }
    ],
    productionOrders: [
      { businessId: selectedBusiness.id, locationId: 'shop-1', status: 'In progress', cost: 275 },
      { businessId: selectedBusiness.id, locationId: 'shop-1', status: 'Completed', cost: 50 },
      { businessId: selectedBusiness.id, locationId: 'shop-1', status: 'Cancelled', cost: 0 },
      { businessId: selectedBusiness.id, locationId: 'shop-2', status: 'In progress', cost: 500 }
    ],
    suppliers: [
      { businessId: selectedBusiness.id, locationId: 'shop-1', balance: 80 },
      { businessId: selectedBusiness.id, locationId: 'shop-2', balance: 1000 }
    ],
    staff: [{ businessId: selectedBusiness.id, locationId: 'shop-1' }],
    customers: [{ businessId: selectedBusiness.id, locationId: 'shop-1' }],
    reminders: [{ businessId: selectedBusiness.id, locationId: 'shop-1', date: '2026-06-20' }]
  };
  const transactions = [
    { businessId: selectedBusiness.id, locationId: 'shop-1', date: '2026-06-12', kind: 'sale', amount: 420, paymentMethod: 'Cash' },
    { businessId: selectedBusiness.id, locationId: 'shop-1', date: '2026-06-12', kind: 'sale', amount: 150, paymentMethod: 'M-Pesa' },
    { businessId: selectedBusiness.id, locationId: 'shop-1', date: '2026-06-12', kind: 'sale', amount: 80, paymentMethod: 'Bank transfer' },
    { businessId: selectedBusiness.id, locationId: 'shop-1', date: '2026-06-12', kind: 'expense', amount: 70 },
    { businessId: selectedBusiness.id, locationId: 'shop-1', date: '2026-06-11', kind: 'sale', amount: 300 },
    { businessId: 'business-2', locationId: 'shop-1', date: '2026-06-12', kind: 'sale', amount: 900 }
  ];
  const items = [
    { businessId: selectedBusiness.id, locationId: 'shop-1', qty: 2, reorder: 3, cost: 10 },
    { businessId: selectedBusiness.id, locationId: 'shop-1', qty: 5, reorder: 0, cost: 20 },
    { businessId: selectedBusiness.id, locationId: 'shop-2', qty: 1, reorder: 5, cost: 100 }
  ];
  const rowsInScope = rows => rows.filter(row => row.businessId === selectedBusiness.id && row.locationId === 'shop-1');
  const context = evaluate(
    `${features.slice(start, end)}\nglobalThis.categoryDashboard = categoryDashboard; globalThis.renderCategoryOverview = overview;`,
    {
      business: () => selectedBusiness,
      businessRows: pool => rowsInScope(db[pool] || []),
      cash: value => `KES ${Number(value) || 0}`,
      db,
      esc: value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'),
      ic: name => name,
      inventory: () => rowsInScope(items),
      invCalc: invoice => ({ bal: invoice.balance }),
      metric: (title, value, foot) => `<div class="metric"><span>${title}</span><strong>${value}</strong><small>${foot}</small></div>`,
      overview: () => '<div class="hero"></div><div class="toolbar"><h2>How you are doing</h2></div>',
      receivables: () => [{ balance: 125 }],
      scope: 'shop-1',
      stockExpiryRows: () => [{ id: 'tracked-expiry' }],
      sum: (rows, getValue) => rows.reduce((total, row) => total + (Number(getValue(row)) || 0), 0),
      today: () => '2026-06-12',
      transactions: () => rowsInScope(transactions)
    }
  );
  const farm = context.categoryDashboard(selectedBusiness);

  assert.match(farm, /Farm work &amp; costs/);
  assert.match(farm, /Work in progress<\/span><strong>1<\/strong>/);
  assert.match(farm, /Recorded work costs<\/span><strong>KES 325<\/strong>/);
  assert.match(farm, /KES 80/);

  const freshShop = context.categoryDashboard({ ...selectedBusiness, category: 'Shop / kiosk / mama mboga' });
  assert.match(freshShop, /Fresh shop &amp; daily trading/);
  assert.match(freshShop, /Sales today<\/span><strong>KES 650<\/strong>/);
  assert.match(freshShop, /Running low<\/span><strong>1<\/strong>/);
  assert.match(freshShop, /Expiry watch<\/span><strong>1<\/strong>/);

  const hotel = context.categoryDashboard({ ...selectedBusiness, category: 'Restaurant, hotel or food' });
  assert.match(hotel, /Room occupancy and bookings are not tracked/);

  const warehouse = context.categoryDashboard({ ...selectedBusiness, category: 'Warehouse' });
  assert.match(warehouse, /Wholesale &amp; warehouse snapshot/);
  assert.match(warehouse, /Open supplier orders<\/span><strong>1<\/strong>/);
  assert.doesNotMatch(warehouse, /KES 1000/);

  const categories = [
    ['Supermarket or minimart', 'Shop floor snapshot'],
    ['Wholesale & distribution', 'Wholesale &amp; warehouse snapshot'],
    ['Farm or agribusiness', 'Farm work &amp; costs'],
    ['Restaurant, hotel or food', 'Hospitality &amp; food snapshot'],
    ['Manufacturing & production', 'Production floor snapshot'],
    ['Professional services', 'Client work &amp; collections'],
    ['Transport & logistics', 'Transport &amp; logistics snapshot'],
    ['Building, hardware & property', 'Hardware &amp; property snapshot'],
    ['Health, pharmacy & wellness', 'Health &amp; pharmacy stock watch'],
    ['Salon, barber & beauty', 'Salon &amp; beauty snapshot'],
    ['M-Pesa, cyber & mobile services', 'M-Pesa, cyber &amp; mobile snapshot'],
    ['Education & training', 'Education &amp; training overview'],
    ['Other business', 'Your business today']
  ];
  for (const [category, heading] of categories) {
    assert.ok(context.categoryDashboard({ ...selectedBusiness, category }).includes(`<h3>${heading}</h3>`), category);
  }
  assert.match(context.renderCategoryOverview(), /category-dashboard[\s\S]*<div class="toolbar"><h2>How you are doing/);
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
