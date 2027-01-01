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
const googleStart = source.indexOf('  async function signInWithGoogle() {');
const googleEnd = source.indexOf('\n  async function signIn(e)', googleStart);
const onboardingStart = source.indexOf('  function onboardCloud() {');
const onboardingEnd = source.indexOf('\n  function showCloudError', onboardingStart);

function createRegistrationHarness(response) {
  const calls = { signUp: 0, signOut: 0, opened: 0, saved: 0, session: 0, rendered: 0, modal: null, toasts: [] };
  const context = {
    client: {
      auth: {
        signUp: async () => {
          calls.signUp++;
          return response;
        },
        signOut: async () => {
          calls.signOut++;
          return { error: null };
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
    emailConfirmed: user => Boolean(user.email_confirmed_at || user.confirmed_at),
    openWorkspace: async () => { calls.opened++; },
    setSession: () => { calls.session++; },
    render: () => { calls.rendered++; },
    toast: message => calls.toasts.push(message),
    modal: (...args) => { calls.modal = args; },
    esc: value => String(value)
  };
  const register = new vm.Script(`${registerSource}\nregister;`).runInNewContext(context);
  return { calls, context, register };
}

function createOnboardingHarness() {
  let confirmation = null;
  let confirmationPassword = null;
  let googleOption = null;
  const passwordHint = {};
  const password = { type: 'password', nextElementSibling: passwordHint };
  const showPassword = { checked: false, onchange: null };
  const form = {
    after: element => { googleOption = element; },
    querySelector: selector => {
      if (selector === 'input[name="password"]') return password;
      if (selector === 'input[name="confirmPassword"]') return confirmationPassword;
      if (selector === 'input[type="checkbox"]') return showPassword;
      if (selector === '.formend') {
        return {
          before: element => {
            confirmation = element;
            confirmationPassword = { id: 'confirm-signup-password', type: 'password' };
          }
        };
      }
      return null;
    }
  };
  const box = {
    append() {},
    querySelector: () => ({ onclick: null })
  };
  const context = {
    db: { account: null },
    originalOnboard() {},
    document: {
      createElement: () => ({
        querySelector: () => ({ onclick: null })
      })
    },
    $: selector => {
      if (selector === '#root .onboardbox form') return form;
      if (selector === '#root input[name="password"]') return password;
      if (selector === '#root .onboardbox > p' || selector === '#root .onboardbox .notice.warn') return {};
      if (selector === '#root .onboardbox') return box;
      return null;
    },
    loginScreenCloud() {}
  };
  const onboardCloud = new vm.Script(`${source.slice(onboardingStart, onboardingEnd)}\nonboardCloud;`).runInNewContext(context);
  onboardCloud();
  return { confirmation, confirmationPassword, googleOption, password, showPassword };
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

test('rejects passwords shorter than 8 characters before contacting Supabase', async () => {
  const { calls, register } = createRegistrationHarness({ data: {}, error: null });

  await register(submit({
    name: 'Amina Shop',
    email: 'amina@example.test',
    password: '1234567',
    confirmPassword: '1234567'
  }));

  assert.equal(calls.signUp, 0);
  assert.deepEqual(calls.toasts, ['Password must be at least 8 characters.']);
});

test('accepts passwords with exactly 8 characters', async () => {
  const { calls, register } = createRegistrationHarness({
    data: {
      user: {
        id: 'confirmed-user',
        email: 'amina@example.test',
        email_confirmed_at: '2026-12-28T12:00:00.000Z'
      },
      session: { access_token: 'confirmed-session' }
    },
    error: null
  });

  await register(submit({
    name: 'Amina Shop',
    email: 'amina@example.test',
    password: '12345678',
    confirmPassword: '12345678'
  }));

  assert.equal(calls.signUp, 1);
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

test('signs out an unconfirmed signup session instead of opening the workspace', async () => {
  const { calls, register } = createRegistrationHarness({
    data: {
      user: { id: 'pending-user', email: 'amina@example.test' },
      session: { access_token: 'unconfirmed-session' }
    },
    error: null
  });

  await register(submit({
    name: 'Amina Shop',
    email: 'amina@example.test',
    password: 'correct-password-12',
    confirmPassword: 'correct-password-12'
  }));

  assert.equal(calls.signOut, 1);
  assert.equal(calls.opened, 0);
  assert.match(calls.modal[0], /Confirm your email/);
});

test('opens the workspace for a confirmed signup session', async () => {
  const { calls, register } = createRegistrationHarness({
    data: {
      user: {
        id: 'confirmed-user',
        email: 'amina@example.test',
        email_confirmed_at: '2026-12-28T12:00:00.000Z'
      },
      session: { access_token: 'confirmed-session' }
    },
    error: null
  });

  await register(submit({
    name: 'Amina Shop',
    email: 'amina@example.test',
    password: 'correct-password-12',
    confirmPassword: 'correct-password-12'
  }));

  assert.equal(calls.signOut, 0);
  assert.equal(calls.opened, 1);
});

test('cloud signup screen includes password confirmation and Google sign-in', () => {
  const { confirmation, googleOption } = createOnboardingHarness();

  assert.match(confirmation.innerHTML, /name="confirmPassword"[^>]*required/);
  assert.match(googleOption.innerHTML, /signInWithGoogle\(\)/);
  assert.match(googleOption.innerHTML, /Continue with Google/);
});

test('signup show-password toggle reveals and hides both password fields', () => {
  const { confirmationPassword, password, showPassword } = createOnboardingHarness();

  showPassword.checked = true;
  showPassword.onchange();
  assert.equal(password.type, 'text');
  assert.equal(confirmationPassword.type, 'text');

  showPassword.checked = false;
  showPassword.onchange();
  assert.equal(password.type, 'password');
  assert.equal(confirmationPassword.type, 'password');
});

test('Google sign-in uses the app URL as its OAuth redirect', async () => {
  const calls = [];
  const signInWithGoogle = new vm.Script(`${source.slice(googleStart, googleEnd)}\nsignInWithGoogle;`).runInNewContext({
    client: { auth: { signInWithOAuth: async options => { calls.push(options); return { error: null }; } } },
    window: { location: { origin: 'https://hatupotezi.example', pathname: '/index.html' } },
    displayError: error => error?.message || String(error),
    console: { error() {} },
    toast() {}
  });

  await signInWithGoogle();

  assert.equal(calls.length, 1);
  assert.equal(calls[0].provider, 'google');
  assert.equal(calls[0].options.redirectTo, 'https://hatupotezi.example/index.html');
});

test('Google sign-in shows the Supabase error message', async () => {
  const toasts = [];
  const signInWithGoogle = new vm.Script(`${source.slice(googleStart, googleEnd)}\nsignInWithGoogle;`).runInNewContext({
    client: { auth: { signInWithOAuth: async () => ({ error: new Error('Google provider is disabled') }) } },
    window: { location: { origin: 'https://hatupotezi.example', pathname: '/' } },
    displayError: error => error?.message || String(error),
    console: { error() {} },
    toast: message => toasts.push(message)
  });

  await signInWithGoogle();

  assert.deepEqual(toasts, ['Could not continue with Google: Google provider is disabled']);
});
