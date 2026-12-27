const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'supabase.js'), 'utf8');
const start = source.indexOf('  async function register(e) {');
const end = source.indexOf('\n  async function signInWithGoogle()', start);

if (start < 0 || end < 0) {
  throw new Error('Could not find the cloud account registration implementation.');
}

const registerSource = source.slice(start, end);

function createRegistrationHarness(response) {
  const calls = { signUp: 0, saved: 0, session: 0, rendered: 0, modal: null, toasts: [] };
  const context = {
    client: {
      auth: {
        signUp: async () => {
          calls.signUp++;
          return response;
        }
      }
    },
    db: { account: null },
    FormData: class {
      constructor(form) {
        return Object.entries(form.fields);
      }
    },
    save: () => { calls.saved++; },
    setSession: () => { calls.session++; },
    render: () => { calls.rendered++; },
    toast: message => calls.toasts.push(message),
    modal: (...args) => { calls.modal = args; },
    esc: value => String(value)
  };
  const register = new vm.Script(`${registerSource}\nregister;`).runInNewContext(context);
  return { calls, context, register };
}

function submit(fields) {
  return { preventDefault() {}, target: { fields } };
}

test('rejects mismatched passwords before contacting Supabase', async () => {
  const { calls, register } = createRegistrationHarness({ data: {}, error: null });

  await register(submit({
    name: 'Amina Shop',
    email: 'amina@example.test',
    password: 'correct-password-12',
    confirmPassword: 'different-password-12'
  }));

  assert.equal(calls.signUp, 0);
  assert.deepEqual(calls.toasts, ['The passwords do not match.']);
});

test('does not open a workspace before email confirmation', async () => {
  const { calls, context, register } = createRegistrationHarness({
    data: { user: { id: 'pending-user', email: 'amina@example.test' }, session: null },
    error: null
  });

  await register(submit({
    name: 'Amina Shop',
    email: 'amina@example.test',
    password: 'correct-password-12',
    confirmPassword: 'correct-password-12'
  }));

  assert.equal(context.db.account, null);
  assert.equal(calls.saved, 0);
  assert.equal(calls.session, 0);
  assert.equal(calls.rendered, 0);
  assert.match(calls.modal[0], /Confirm your email/);
});
