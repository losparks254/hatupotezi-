const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const features = fs.readFileSync(path.join(__dirname, '..', 'features2.js'), 'utf8');
const standalone = fs.readFileSync(path.join(__dirname, '..', 'Hatupotezi-3-Standalone.html'), 'utf8');

function createContext() {
  const start = features.indexOf('function supportMail(');
  const end = features.indexOf('// ================= STAFF:', start);
  assert.ok(start >= 0 && end > start);

  const settings = {
    account: `<section class="settings-card"><button class="secondary" onclick="toast('Secure email changes require backend verification.')">Change email / verify</button></section>`,
    security: `<section class="settings-card"><h3>Security controls</h3><button>Configure</button><button>Review</button><button>Request reset</button></section>`,
    notifications: `<section class="settings-card"><div class="settingrow"><div><strong>Security alerts</strong><small>Notify on security events.</small></div><button class="toggle"></button></div><div class="settingrow"><div><strong>Notification sound</strong><small>Play a sound.</small></div><button class="toggle"></button></div><div class="settingrow"><div><strong>Calendar reminders</strong><small>Alert for reminders.</small></div><button class="toggle"></button></div></section>`,
    privacy: `<section class="settings-card"><p>Your records are saved only in this browser on this device. Download a backup regularly and keep it somewhere safe.</p><small>Access, correction and erasure request workflow.</small><button class="secondary" onclick="toast('Verified privacy requests require backend integration.')">Request copy</button></section>`,
    permissions: `<section class="settings-card"><p>Apply least privilege and scope records by business and location.</p></section>`,
    lifecycle: `<section class="settings-card"><button onclick="deactivate()">Deactivate account</button><button onclick="deleteAccount()">Delete account and workspace</button></section>`
  };
  const context = {
    help: () => `<div class="grid two"><article>Existing help</article></div><button class="primary" onclick="tour()">Start guided tour</button>`,
    team: () => '',
    saveTeam: () => {},
    settingsContent: () => settings[context.settingsTab] || '',
    settingsTab: 'security',
    db: { team: [] },
    head: (section, title, description) => `<header>${title}: ${description}</header>`,
    esc: value => String(value),
    window: {},
    closeModal() {},
    toast() {},
    ic: () => '',
    signOut() {},
    usernameFix: value => value
  };

  vm.runInNewContext(`${features.slice(start, end)}\nglobalThis.api = { help, team, saveTeam, settingsContent, supportCenter };`, context);
  return context;
}

test('Help includes usable support links and concise guidance for planner and stock', () => {
  const context = createContext();
  const html = context.api.help();

  assert.match(html, /mailto:losparks254@gmail\.com/);
  assert.match(html, /tel:\+254795411081/);
  assert.match(html, /tel:\+254707665466/);
  assert.match(html, /Email losparks254@gmail\.com/);
  assert.match(html, /Plan a change before spending/);
  assert.match(html, /Stock suggestions follow your business category/);
  assert.match(html, /Never send your password or sign-in verification codes/);
});

test('Team drafts are clearly unsent and cannot be saved as invitations', () => {
  const context = createContext();
  context.db.team.push({ name: 'Amina', email: 'amina@example.com', role: 'Finance' });
  const html = context.api.team();
  let prevented = false;

  assert.match(html, /Not sent — draft only/);
  assert.doesNotMatch(html, /Invitation pending|Invite member/);
  context.api.saveTeam({ preventDefault() { prevented = true; } });

  assert.equal(prevented, true);
  assert.equal(context.db.team.length, 1);
});

test('Settings expose real reset/support actions and remove unsupported controls', () => {
  const context = createContext();

  let html = context.api.settingsContent();
  assert.match(html, /onclick="forgotPw\(\)"/);
  assert.doesNotMatch(html, /Configure|Active sessions|onclick="toast\('Password reset/);

  context.settingsTab = 'account';
  html = context.api.settingsContent();
  assert.match(html, /mailto:losparks254@gmail\.com/);
  assert.doesNotMatch(html, /Change email \/ verify/);

  context.settingsTab = 'privacy';
  html = context.api.settingsContent();
  assert.match(html, /mailto:losparks254@gmail\.com/);
  assert.match(html, /Account verification may be required/);
  assert.doesNotMatch(html, /Request copy|Verified privacy requests require backend/);

  context.settingsTab = 'notifications';
  html = context.api.settingsContent();
  assert.doesNotMatch(html, /Security alerts|Notification sound/);
  assert.match(html, /Calendar reminders/);

  context.settingsTab = 'lifecycle';
  html = context.api.settingsContent();
  assert.match(html, /Erase workspace data/);
  assert.doesNotMatch(html, /Delete account permanently|Deactivate account/);
});

test('standalone build includes the same support links and honest team-draft status', () => {
  const start = standalone.indexOf('function supportMail(');
  const end = standalone.indexOf('// ================= STAFF:', start);
  assert.ok(start >= 0 && end > start);
  new vm.Script(standalone.slice(start, end));
  assert.match(standalone, /function supportCenter\(\)/);
  assert.match(standalone, /mailto:losparks254@gmail\.com/);
  assert.match(standalone, /tel:\+254795411081/);
  assert.match(standalone, /tel:\+254707665466/);
  assert.match(standalone, /Not sent — draft only/);
});
