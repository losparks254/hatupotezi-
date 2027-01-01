# Hatupotezi

Hatupotezi is a browser-based business records app. By default, it keeps data in
the browser. The hosted `index.html` app can also sync the complete workspace
with Supabase, including invoices, transactions, settings, and saved profile and
staff photos. The standalone HTML file remains local-only.

The standalone HTML build includes the same manual M-Pesa matching, daily
cash/M-Pesa close, and expiry-batch tracking workflows as the hosted app.
These records stay in that browser's local workspace; the standalone file does
not sync them to Supabase. Existing stock with no delivery date stays
untracked until new deliveries are recorded.

## Help and support

Open **Help & guidance** in Hatupotezi for quick instructions and contact links.
For support, email [losparks254@gmail.com](mailto:losparks254@gmail.com) or call
**0795411081** / **+254 707 665466**. Never send your password or sign-in
verification codes.

## Install Hatupotezi as an app

The hosted `index.html` app is a Progressive Web App (PWA). Deploy it over
HTTPS, open it in a supported browser, then choose **Install app** or **Add to
Home Screen** from the browser menu. On iPhone or iPad, open the site in Safari,
tap **Share**, then **Add to Home Screen**. The standalone HTML file opened from
disk is not installable as a PWA.

After the first successful load, the app screen can open offline. Signing in
and cloud sync still require internet access; offline edits remain on that
device until synced. Offline access is not a backup, so keep regular backups or
use configured cloud sync.

## Enable Supabase cloud storage

1. Create a Supabase project and enable **Email** sign-in under
   **Authentication → Providers**. Keep email confirmation enabled.
2. To offer Google sign-in, enable the **Google** provider in Supabase and add
   its OAuth client ID and secret. In Google Cloud, add the Supabase callback
   URL as an authorized redirect URI (for this repository's configured project:
   `https://kzsqazbchtgcqreiwiiq.supabase.co/auth/v1/callback`). Add your
   deployed app URL to Supabase **Authentication → URL Configuration**. A
   Google `redirect_uri_mismatch` error means the callback URI in Google Cloud
   does not exactly match the one shown in the Supabase Google provider settings.
3. In the Supabase SQL Editor, run [`supabase-schema.sql`](./supabase-schema.sql).
   This creates the private workspace table, row-level security policies, and
   optional per-account MFA enforcement. Re-run this updated script on existing
   projects before deploying the MFA-enabled app. The setup script can be
   rerun safely and does not delete workspace data.
4. Copy your project URL and **publishable/anon key** from the Supabase project
   API settings into [`supabase-config.js`](./supabase-config.js):

   ```js
   window.HATUPOTEZI_SUPABASE = {
     url: 'https://YOUR_PROJECT.supabase.co',
     anonKey: 'YOUR_PUBLISHABLE_OR_ANON_KEY'
   };
   ```

5. Deploy the repository root to **Cloudflare Pages** with no build command.
   The root `_headers` file adds browser security headers; GitHub Pages does
   not apply that file. In Cloudflare, enable HTTPS redirects and use a
   production domain you control. Add the exact production URL (and any
   intentional preview URLs) to Supabase **Authentication → URL
   Configuration**. Never allow arbitrary redirect URLs.
6. Create an account or sign in. Email sign-up requires confirming the address
   before Hatupotezi opens the workspace. Google sign-in is available when the
   Google provider is configured. Existing local accounts can migrate their
   records by signing in with their current local email and password. Signed-in
   users can enable authenticator-app MFA in **Settings → Security & sessions**.
   Keep a secure backup of the authenticator; the app does not currently issue
   MFA recovery codes.

Email sign-up can accept an address before its mailbox is verified. Hatupotezi
cannot check whether a Gmail inbox exists in advance; the account is usable only
after the user opens Supabase's confirmation link sent to that address.

## Backups and workspace upgrades

In **Settings → Data & privacy**, choose **Download backup** to export a
versioned JSON copy or **Choose file** to restore one. Restoring a backup
downloads the current workspace first, validates the selected file, and
upgrades older unversioned backups before saving. Password hashes and salts
aren't included in normal backups. Keep downloaded files private because they
contain business and customer records.

Workspace schema changes should be added as explicit migrations in
[`app.js`](./app.js), with a new schema version and tests for older data.
Unknown newer versions are blocked rather than silently downgraded. Cloud
workspaces are upgraded on load and the migrated data is synced back using the
existing conflict check.

Only the public publishable/anon key belongs in the browser. **Never** put a
Supabase `service_role` key in this project. The SQL policies restrict each
signed-in user to their own workspace. Keep regular backup downloads as an
additional recovery option. Supabase sign-in and initial workspace loading
require an internet connection. After the workspace has loaded, offline edits
stay in the browser and are queued for sync when the connection returns.
Concurrent edits from another device are detected rather than silently
overwritten; choose whether to load the cloud copy or replace it with this
device in **Settings → Backup & privacy**.

If the Supabase URL or key is not configured, the app continues using local
browser storage. On this device, creating another local account keeps the
previous account's workspace saved separately; choose **Use another account
saved on this device** on the sign-in screen to return to it. These saved
workspaces remain only in this browser and are not a substitute for an
off-device backup.

## Run automated checks

With Node.js 18 or newer, run `node --test` from the repository root. The tests
cover invoice totals, local workspace retention, offline app-shell behavior,
M-Pesa matching suggestions, daily-close calculations, versioned workspace
upgrades, backup export/restore, and expiry-aware stock batches in both app
builds without requiring a package install.

## Small-business pilot

Before using real business records, ask 3–5 owners to try these tasks in a test
workspace without coaching: record a sale and expense, create an invoice and
record a partial payment, review an M-Pesa statement against existing records,
receive two stock batches with different expiry dates, close a test day, then
sign out and switch accounts. Note where they hesitate or expect something
different. Ask whether the VAT and invitation notices make the app's current
limitations clear. Do not collect their real customer or financial data during
the test.

## Production security checklist

- In Supabase **Authentication → Providers**, keep email confirmation enabled
  and configure a trusted SMTP provider before opening registration publicly.
- In **Authentication → Rate Limits**, retain conservative limits. CAPTCHA
  requires adding its token flow to the app before enabling it in Supabase;
  enabling dashboard enforcement alone will block the current forms.
- Set the minimum password length to at least 8 characters and enable leaked
  password protection if available. This app enforces the same 8-character
  minimum in its sign-up and password-reset flows.
- Keep **Row Level Security** enabled on `hatupotezi_workspaces` and
  `hatupotezi_mfa_settings`. Run the updated `supabase-schema.sql` in the
  intended Supabase project, then verify that an unauthenticated request
  cannot read rows, one authenticated account cannot access another account's
  workspace, and an account with MFA enabled cannot access its workspace at
  assurance level `aal1`.
- In Cloudflare Pages, confirm that response headers are present on the
  production site. Configure **Always Use HTTPS**. Enable HSTS only after
  confirming the entire domain (including any subdomains covered by the rule)
  is HTTPS-only.
- Protect GitHub, Cloudflare, Supabase, and email accounts with unique
  passwords and MFA. Do not enable global mandatory Supabase MFA; users can
  enable MFA per account in Hatupotezi after running the updated schema.
- Review access logs, keep offline backups encrypted and private, and test
  account recovery before storing real customer or financial records.

The browser app currently uses inline event handlers, so its Content Security
Policy allows inline scripts. The policy and other controls reduce risk, but
this is not equivalent to a strict nonce-based CSP; removing that allowance
requires refactoring those handlers. Cloudflare hosting, CSP, and RLS cannot
prevent phishing, compromised devices, stolen sessions, or vulnerabilities
that have not yet been found.
