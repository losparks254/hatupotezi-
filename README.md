# Hatupotezi

Hatupotezi is a browser-based business records app. By default, it keeps data in
the browser. The hosted `index.html` app can also sync the complete workspace
with Supabase, including invoices, transactions, settings, and saved profile and
staff photos. The standalone HTML file remains local-only.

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

4. Host and open `index.html` from your site over HTTPS. Add that site URL to
   the Supabase Auth URL configuration. If email confirmation is enabled,
   users must confirm their address before signing in.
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
browser storage.
