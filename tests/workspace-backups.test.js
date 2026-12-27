const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const appSource = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const backupSource = fs.readFileSync(path.join(root, 'workspace-backup.js'), 'utf8');
const featuresSource = fs.readFileSync(path.join(root, 'features2.js'), 'utf8');
const migrationStart = appSource.indexOf('function emptyDB(){');
const migrationEnd = appSource.indexOf('\nfunction load()', migrationStart);
const sanitizerStart = featuresSource.indexOf('function sanitizeBackup(value){');
const sanitizerEnd = featuresSource.indexOf('\nfunction importJSON(i)', sanitizerStart);

if ([migrationStart, migrationEnd, sanitizerStart, sanitizerEnd].some(index => index < 0)) {
  throw new Error('Could not find the workspace migration or backup sanitization helpers.');
}

const helpers = `${appSource.slice(migrationStart, migrationEnd)}\n${featuresSource.slice(sanitizerStart, sanitizerEnd)}`;

function createBackupHarness({
  saveResult = true,
  cloudIdentity = undefined,
  cloudSignedIn = true
} = {}) {
  const calls = { blobs: [], saves: 0, renders: 0, toasts: [], cloudRestores: 0 };
  const context = {
    WORKSPACE_SCHEMA_VERSION: 1,
    STORE: 'hatupotezi_v1',
    workspaceLoadError: null,
    db: null,
    page: 'settings',
    scope: 'all',
    today: () => '2026-12-27',
    ask: async () => true,
    save: () => {
      calls.saves++;
      return saveResult;
    },
    render: () => { calls.renders++; },
    toast: message => calls.toasts.push(message),
    localStorage: { getItem: () => null },
    document: {
      body: { append() {} },
      createElement: () => ({ click() {}, remove() {} })
    },
    URL: {
      createObjectURL: blob => {
        calls.blobs.push(blob);
        return `blob:${calls.blobs.length}`;
      },
      revokeObjectURL() {}
    },
    Blob: class {
      constructor(parts, options) {
        this.parts = parts;
        this.type = options.type;
      }
    },
    FileReader: class {
      readAsText(file) {
        this.result = file.content;
        this.onload();
      }
    },
    setTimeout() {},
    console: { error() {} },
    window: {
      hatupoteziCloud: cloudIdentity === undefined ? undefined : {
        getAccountIdentity: async () => cloudIdentity,
        isSignedIn: () => cloudSignedIn,
        restoreLocalWorkspace: async () => {
          calls.cloudRestores++;
          return true;
        }
      }
    }
  };
  vm.runInNewContext(`${helpers}\n${backupSource}`, context);
  return { calls, context };
}

function legacyBackup() {
  return {
    account: {
      id: 'shop-id',
      name: 'Amina Shop',
      email: 'amina@example.test',
      pwHash: 'should-not-be-restored'
    },
    businesses: [{ id: 'business-1' }],
    transactions: [{ id: 'sale-1', amount: 250 }],
    settings: { currency: 'KES' }
  };
}

test('upgrades unversioned workspaces and merges newly introduced settings', () => {
  const { context } = createBackupHarness();
  const workspace = context.migrateWorkspace(legacyBackup());

  assert.equal(workspace.schemaVersion, 1);
  assert.equal(workspace.transactions[0].id, 'sale-1');
  assert.equal(workspace.settings.currency, 'KES');
  assert.equal(workspace.settings.language, 'en');
});

test('rejects a workspace from a newer schema without changing it', () => {
  const { context } = createBackupHarness();
  const workspace = { ...legacyBackup(), schemaVersion: 99 };

  assert.throws(() => context.migrateWorkspace(workspace), /newer version/);
  assert.equal(workspace.schemaVersion, 99);
});

test('rejects malformed workspace collections instead of opening corrupt data', () => {
  const { context } = createBackupHarness();
  const workspace = { ...legacyBackup(), items: {} };

  assert.throws(() => context.migrateWorkspace(workspace), /collection "items" is not a list/);
});

test('restores legacy backups through migration and keeps a pre-restore backup', async () => {
  const { calls, context } = createBackupHarness();
  const current = context.emptyDB();
  current.account = { id: 'old-id', email: 'old@example.test' };
  context.db = current;
  const input = { value: 'selected', files: [{ content: JSON.stringify(legacyBackup()) }] };

  await context.window.importJSON(input);

  assert.equal(context.db.schemaVersion, 1);
  assert.equal(context.db.account.status, 'active');
  assert.equal(context.db.transactions[0].id, 'sale-1');
  assert.equal(context.db.account.pwHash, undefined);
  assert.equal(calls.blobs.length, 1);
  assert.equal(calls.saves, 1);
  assert.equal(input.value, '');
});

test('leaves the current workspace intact when saving a restore fails', async () => {
  const { calls, context } = createBackupHarness({ saveResult: false });
  const current = context.emptyDB();
  current.account = { id: 'old-id', email: 'old@example.test' };
  context.db = current;

  await context.window.importJSON({
    value: 'selected',
    files: [{ content: JSON.stringify(legacyBackup()) }]
  });

  assert.equal(context.db.account.id, 'old-id');
  assert.equal(context.db.schemaVersion, 1);
  assert.equal(calls.saves, 1);
  assert.equal(calls.renders, 0);
});

test('restores cloud backups only into the matching signed-in account', async () => {
  const { calls, context } = createBackupHarness({
    cloudIdentity: { id: 'cloud-id', email: 'amina@example.test' }
  });
  context.db = context.emptyDB();

  await context.window.importJSON({
    value: 'selected',
    files: [{ content: JSON.stringify(legacyBackup()) }]
  });

  assert.equal(context.db.account.id, 'cloud-id');
  assert.equal(context.db.account.email, 'amina@example.test');
  assert.equal(calls.saves, 1);
});

test('rejects a cloud backup for another account before replacing local data', async () => {
  const { calls, context } = createBackupHarness({
    cloudIdentity: { id: 'different-id', email: 'other@example.test' }
  });
  const current = context.emptyDB();
  current.account = { id: 'old-id', email: 'old@example.test' };
  context.db = current;

  await context.window.importJSON({
    value: 'selected',
    files: [{ content: JSON.stringify(legacyBackup()) }]
  });

  assert.equal(context.db.account.id, 'old-id');
  assert.equal(calls.saves, 0);
  assert.equal(calls.blobs.length, 0);
});

test('exports a versioned backup without saved password credentials', () => {
  const { calls, context } = createBackupHarness();
  context.db = context.emptyDB();
  context.db.account = {
    id: 'shop-id',
    email: 'amina@example.test',
    pwHash: 'private-hash',
    salt: 'private-salt'
  };

  context.window.exportJSON();

  const backup = JSON.parse(calls.blobs[0].parts[0]);
  assert.equal(backup.schemaVersion, 1);
  assert.equal(backup.account.pwHash, undefined);
  assert.equal(backup.account.salt, undefined);
  assert.equal(calls.saves, 1);
});
