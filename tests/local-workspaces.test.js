const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'features2.js'), 'utf8');
const start = source.indexOf('function localWorkspaceKey(account){');
const end = source.indexOf('function chooseSavedAccount()', start);

if (start < 0 || end < 0) {
  throw new Error('Could not find the local workspace storage implementation.');
}

const helpers = source.slice(start, end);

function createWorkspaceStore(setItem = () => {}) {
  const values = new Map();
  const errors = [];
  const context = {
    LOCAL_WORKSPACES: 'hatupotezi_local_workspaces',
    db: { account: null },
    localStorage: {
      getItem: key => values.get(key) || null,
      setItem: (key, value) => {
        setItem(key, value);
        values.set(key, String(value));
      },
      removeItem: key => values.delete(key)
    },
    toast: message => errors.push(message),
    console: { error: () => {} }
  };

  new vm.Script(`${helpers}\nglobalThis.workspaceApi = { cacheLocalWorkspace, forgetLocalWorkspace, savedLocalAccounts };`)
    .runInNewContext(context);

  return { context, errors, values, api: context.workspaceApi };
}

test('keeps each saved workspace separate with its records intact', () => {
  const { api } = createWorkspaceStore();
  const first = {
    account: { id: 'first-id', name: 'First Shop', email: 'first@example.test' },
    transactions: [{ id: 'first-sale', amount: 100 }]
  };
  const second = {
    account: { id: 'second-id', name: 'Second Shop', email: 'second@example.test' },
    transactions: [{ id: 'second-sale', amount: 200 }]
  };

  assert.equal(api.cacheLocalWorkspace(first.account, first), true);
  assert.equal(api.cacheLocalWorkspace(second.account, second), true);

  const saved = api.savedLocalAccounts();
  assert.equal(saved.length, 2);
  assert.equal(saved.find(item => item.account.email === 'first@example.test').workspace.transactions[0].id, 'first-sale');
});

test('removing one workspace leaves other saved accounts intact', () => {
  const { api } = createWorkspaceStore();
  const first = { account: { id: 'first-id', email: 'first@example.test' }, transactions: [] };
  const second = { account: { id: 'second-id', email: 'second@example.test' }, transactions: [] };

  api.cacheLocalWorkspace(first.account, first);
  api.cacheLocalWorkspace(second.account, second);

  assert.equal(api.forgetLocalWorkspace(first.account), true);
  assert.equal(api.savedLocalAccounts().map(item => item.account.email).join(','), 'second@example.test');
});

test('reports storage failures instead of discarding the current workspace', () => {
  const { api, errors } = createWorkspaceStore(() => {
    throw new Error('quota exceeded');
  });
  const account = { id: 'first-id', email: 'first@example.test' };

  assert.equal(api.cacheLocalWorkspace(account, { account, transactions: [] }), false);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /Free up storage/);
});
