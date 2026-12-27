const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const schema = fs.readFileSync(path.join(__dirname, '..', 'supabase-schema.sql'), 'utf8');

test('MFA settings are private and can only be changed from an AAL2 session', () => {
  assert.match(schema, /alter table public\.hatupotezi_mfa_settings enable row level security/i);
  assert.match(schema, /revoke all on public\.hatupotezi_mfa_settings from anon, authenticated/i);

  const setter = schema.match(/create or replace function public\.set_hatupotezi_mfa_enabled[\s\S]*?\$\$;/i)?.[0];
  assert.ok(setter, 'MFA setting update function should exist');
  assert.match(setter, /auth\.jwt\(\)->>'aal'[\s\S]*?aal2/i);
});

test('every workspace operation requires AAL2 when the user enabled MFA', () => {
  const policies = schema.match(/create policy "Users can [\s\S]*?;/gi) || [];
  assert.equal(policies.length, 4);

  for (const policy of policies) {
    assert.match(policy, /hatupotezi_mfa_required\(\)/i);
    assert.match(policy, /auth\.jwt\(\)->>'aal'[\s\S]*?aal2/i);
  }
});
