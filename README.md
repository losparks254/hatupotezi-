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
   **Authentication → Providers**.
2. In the Supabase SQL Editor, run [`supabase-schema.sql`](./supabase-schema.sql).
   This creates the private workspace table and row-level security policies.
   The setup script can be rerun safely and does not delete workspace data.
3. Copy your project URL and **publishable/anon key** from the Supabase project
   API settings into [`supabase-config.js`](./supabase-config.js):

   ```js
   window.HATUPOTEZI_SUPABASE = {
     url: 'https://YOUR_PROJECT.supabase.co',
     anonKey: 'YOUR_PUBLISHABLE_OR_ANON_KEY'
   };
   ```

4. Deploy the repository root to **Cloudflare Pages** with no build command.
   The root `_headers` file adds browser security headers; GitHub Pages does
   not apply that file. In Cloudflare, enable HTTPS redirects and use a
   production domain you control. Add the exact production URL (and any
   intentional preview URLs) to Supabase **Authentication → URL
   Configuration**. Never allow arbitrary redirect URLs.
5. Create an account or sign in. Existing local accounts can migrate their
   records by signing in with their current local email and password.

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
M-Pesa matching suggestions, daily-close calculations, and expiry-aware stock
batches in both app builds without requiring a package install.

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
- Set the minimum password length to at least 12 characters and enable leaked
  password protection if available. This app enforces the same 12-character
  minimum in its sign-up and password-reset flows.
- Keep **Row Level Security** enabled on `hatupotezi_workspaces`. Run
  `supabase-schema.sql` in the intended Supabase project, then verify that an
  unauthenticated request cannot read rows and one authenticated account
  cannot read or modify another account's workspace.
- In Cloudflare Pages, confirm that response headers are present on the
  production site. Configure **Always Use HTTPS**. Enable HSTS only after
  confirming the entire domain (including any subdomains covered by the rule)
  is HTTPS-only.
- Protect GitHub, Cloudflare, Supabase, and email accounts with unique
  passwords and MFA. Do not enable mandatory Supabase MFA until the app has a
  tested MFA enrollment and sign-in flow.
- Review access logs, keep offline backups encrypted and private, and test
  account recovery before storing real customer or financial records.

The browser app currently uses inline event handlers, so its Content Security
Policy allows inline scripts. The policy and other controls reduce risk, but
this is not equivalent to a strict nonce-based CSP; removing that allowance
requires refactoring those handlers. Cloudflare hosting, CSP, and RLS cannot
prevent phishing, compromised devices, stolen sessions, or vulnerabilities
that have not yet been found.
