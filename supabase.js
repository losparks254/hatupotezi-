(() => {
  const config = window.HATUPOTEZI_SUPABASE || {};
  let createClient = window.supabase?.createClient;
  const originalLoginScreen = loginScreen;
  const originalOnboard = onboard;
  const configured = Boolean(config.url && config.anonKey);
  const TABLE = 'hatupotezi_workspaces';
  let client = null;
  let cloudUser = null;
  let queuedData = null;
  let writeTimer = null;
  let activeWrite = null;
  let remoteUpdatedAt = null;
  let remoteVersionUserId = null;
  let pendingUserId = null;
  let pendingBaseVersion = null;
  let lastSync = null;
  let syncError = '';
  let syncConflict = false;
  let passwordRecoveryPending = false;
  const VERSION_KEY = 'hatupotezi_cloud_version';
  const PENDING_KEY = 'hatupotezi_cloud_pending';

  function displayError(error) {
    return error?.message || String(error);
  }

  async function requestPasswordReset() {
    const email = db.account?.email || $('#root input[name="email"]')?.value?.trim();
    if (!email) return toast('Enter the email address for your Hatupotezi account first.');
    const { error } = await client.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin + window.location.pathname
    });
    if (error) return toast('Could not send a password reset email: ' + displayError(error));
    modal('Check your email', `<p>A password reset link was sent to <strong>${esc(email)}</strong>.</p><button class="primary" onclick="closeModal()">Close</button>`);
  }

  function showPasswordRecovery() {
    modal('Choose a new password', `<form class="formgrid" onsubmit="submitSupabasePasswordReset(event)"><div class="field full"><label>New password</label><input name="password" id="new-password" type="password" autocomplete="new-password" minlength="12" required><label class="field full" style="flex-direction:row;align-items:center;gap:10px;font-weight:600"><input type="checkbox" style="width:20px;min-height:20px" onchange="$('#new-password').type=this.checked?'text':'password'"> Show password</label></div><div class="field full"><label>Confirm new password</label><input name="confirmPassword" id="confirm-new-password" type="password" autocomplete="new-password" minlength="12" required><label class="field full" style="flex-direction:row;align-items:center;gap:10px;font-weight:600"><input type="checkbox" style="width:20px;min-height:20px" onchange="$('#confirm-new-password').type=this.checked?'text':'password'"> Show password</label></div><div class="formend"><button class="primary">Update password</button></div></form>`);
  }

  async function submitPasswordRecovery(e) {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(e.target));
    if (String(fields.password || '').length < 12) return toast('Password must be at least 12 characters.');
    if (fields.password !== fields.confirmPassword) return toast('The passwords do not match.');
    const { error } = await client.auth.updateUser({ password: fields.password });
    if (error) return toast('Could not update your password: ' + displayError(error));
    passwordRecoveryPending = false;
    closeModal();
    toast('Your password was updated.');
  }

  function getPendingChange(user) {
    try {
      const pending = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null');
      return pending?.userId === user.id ? pending : null;
    } catch (error) {
      console.error('Could not read saved sync status.', error);
      toast('Could not read your saved sync status. Reload and try again.');
      return null;
    }
  }

  function markPendingChange(user) {
    if (pendingUserId !== user.id) {
      pendingUserId = user.id;
      pendingBaseVersion = remoteVersionUserId === user.id ? remoteUpdatedAt : null;
    }
    try {
      localStorage.setItem(PENDING_KEY, JSON.stringify({
        userId: pendingUserId,
        expectedUpdatedAt: pendingBaseVersion
      }));
    } catch (error) {
      console.error('Could not save pending sync status.', error);
      toast('Could not save your sync status on this device.');
    }
  }

  function clearPendingChange(user) {
    if (pendingUserId === user.id) {
      pendingUserId = null;
      pendingBaseVersion = null;
    }
    try {
      const pending = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null');
      if (pending?.userId === user.id) localStorage.removeItem(PENDING_KEY);
    } catch (error) {
      console.error('Cloud data synced, but the local sync status could not be cleared.', error);
      toast('Your workspace synced, but its saved sync status could not be cleared.');
    }
  }

  function safeWorkspace() {
    const data = JSON.parse(JSON.stringify(db));
    if (data.account) {
      delete data.account.pwHash;
      delete data.account.salt;
    }
    return data;
  }

  function setRemoteVersion(user, updatedAt) {
    remoteVersionUserId = user.id;
    remoteUpdatedAt = updatedAt;
    try {
      localStorage.setItem(VERSION_KEY, JSON.stringify({ userId: user.id, updatedAt }));
    } catch (error) {
      toast('Cloud sync is working, but the local sync marker could not be saved: ' + displayError(error));
    }
  }

  function getRemoteVersion(user) {
    try {
      const version = JSON.parse(localStorage.getItem(VERSION_KEY) || 'null');
      if (version?.userId === user.id) {
        remoteVersionUserId = user.id;
        remoteUpdatedAt = version.updatedAt || null;
      }
    } catch (error) {
      toast('Could not read the local cloud sync marker: ' + displayError(error));
    }
  }

  async function readWorkspace(user) {
    const { data, error } = await client
      .from(TABLE)
      .select('data, updated_at')
      .eq('user_id', user.id)
      .maybeSingle();
    if (error) throw error;
    if (data && (!data.data || typeof data.data !== 'object' || Array.isArray(data.data))) {
      throw new Error('The saved workspace has an invalid format.');
    }
    return data ? { data: data.data, updatedAt: data.updated_at } : null;
  }

  function accountFor(user, previous) {
    const metadata = user.user_metadata || {};
    return {
      ...(previous || {}),
      id: user.id,
      name: previous?.name || metadata.full_name || user.email,
      email: user.email,
      phone: previous?.phone || metadata.phone || '',
      createdAt: previous?.createdAt || user.created_at || new Date().toISOString(),
      status: previous?.status || 'active'
    };
  }

  async function openWorkspace(user) {
    queuedData = null;
    clearTimeout(writeTimer);
    getRemoteVersion(user);
    const pending = getPendingChange(user);
    const remote = await readWorkspace(user);
    const hasLocalPending = pending && db.account?.id === user.id;
    if (!pending) {
      pendingUserId = null;
      pendingBaseVersion = null;
    }
    syncConflict = false;
    syncError = '';
    if (hasLocalPending) {
      pendingUserId = pending.userId;
      pendingBaseVersion = pending.expectedUpdatedAt || null;
      db = Object.assign(emptyDB(), db);
      setRemoteVersion(user, pendingBaseVersion);
      queuedData = safeWorkspace();
      if ((remote?.updatedAt || null) !== pendingBaseVersion) {
        syncConflict = true;
        syncError = 'This workspace changed on another device. Load the latest online copy or explicitly replace it with this device.';
      }
    } else if (remote) {
      db = Object.assign(emptyDB(), remote.data);
      setRemoteVersion(user, remote.updatedAt);
    } else if (db.account?.email?.toLowerCase() === user.email?.toLowerCase()) {
      db = Object.assign(emptyDB(), db);
      setRemoteVersion(user, null);
    } else {
      db = emptyDB();
      setRemoteVersion(user, null);
    }

    db.account = accountFor(user, db.account);
    delete db.account.pwHash;
    delete db.account.salt;
    cloudUser = user;
    setSession(true);
    db.invoices = db.invoices || [];
    db.stockLog = db.stockLog || [];
    db.scenarios = db.scenarios || [];
    localSave();
    render();
    if (hasLocalPending && queuedData && !syncConflict) {
      clearTimeout(writeTimer);
      writeTimer = setTimeout(flushCloudSave, 500);
    } else if (!hasLocalPending && !remote) {
      queueCloudSave();
    }
  }

  async function flushCloudSave() {
    if (!cloudUser) return false;
    if (activeWrite) {
      const succeeded = await activeWrite;
      if (!succeeded) return false;
      return queuedData ? flushCloudSave() : true;
    }
    if (!queuedData) return true;
    clearTimeout(writeTimer);
    const user = cloudUser;
    const data = queuedData;
    queuedData = null;
    activeWrite = (async () => {
      try {
        const { data: updatedAt, error } = await client.rpc('save_hatupotezi_workspace', {
          p_data: data,
          p_expected_updated_at: remoteVersionUserId === user.id ? remoteUpdatedAt : null
        });
        if (error) throw error;
        if (cloudUser?.id === user.id) {
          setRemoteVersion(user, updatedAt);
          lastSync = new Date();
          syncError = '';
          syncConflict = false;
          if (queuedData) {
            pendingBaseVersion = updatedAt;
            markPendingChange(user);
          } else {
            clearPendingChange(user);
          }
        }
        return true;
      } catch (error) {
        if (cloudUser?.id === user.id) {
          queuedData = queuedData || data;
          syncConflict = String(error?.message || '').includes('workspace_conflict');
          syncError = syncConflict
            ? 'This workspace changed on another device. Load the latest online copy or explicitly replace it with this device.'
            : 'Your latest changes could not sync. Check your connection and try again.';
          if (!syncConflict) console.error('Hatupotezi workspace sync failed.', error);
          toast(syncConflict
            ? syncError
            : 'Cloud save failed. Your latest changes remain on this device: ' + syncError);
        }
        return false;
      }
    })();
    const succeeded = await activeWrite;
    activeWrite = null;
    if (succeeded && cloudUser && queuedData) return flushCloudSave();
    return succeeded;
  }

  function queueCloudSave() {
    if (!cloudUser) return;
    try {
      queuedData = safeWorkspace();
      markPendingChange(cloudUser);
    } catch (error) {
      syncError = displayError(error);
      toast('Could not prepare your cloud backup: ' + syncError);
      return;
    }
    clearTimeout(writeTimer);
    writeTimer = setTimeout(flushCloudSave, 500);
  }

  const localSave = save;
  save = function () {
    const saved = localSave();
    queueCloudSave();
    return saved;
  };

  async function register(e) {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(e.target));
    const name = String(fields.name || '').trim();
    const email = String(fields.email || '').trim().toLowerCase();
    const password = String(fields.password || '');
    if (name.length < 2) return toast('Please enter your full name.');
    if (password.length < 12) return toast('Password must be at least 12 characters.');

    const { data, error } = await client.auth.signUp({
      email,
      password,
      options: { data: { full_name: name, phone: fields.phone || '' } }
    });
    if (error) {
      console.error('Hatupotezi account creation failed.', error);
      return toast('Could not create your account. Check your details and try again.');
    }
    if (!data.session || !data.user) {
      if (data.user) {
        db.account = accountFor(data.user, { name, email, phone: fields.phone || '' });
        save();
        setSession(false);
        render();
      }
      return toast('Check your email to confirm your Hatupotezi account, then sign in.');
    }
    try {
      await openWorkspace(data.user);
    } catch (loadError) {
      console.error('Signed in, but the online workspace could not be loaded.', loadError);
      toast('You are signed in, but your workspace could not be loaded. Try again.');
    }
  }

  async function signIn(e) {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(e.target));
    const email = String(fields.email || '').trim().toLowerCase();
    const password = String(fields.password || '');
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (!error && data.user) {
      try {
        await openWorkspace(data.user);
      } catch (loadError) {
        console.error('Signed in, but the online workspace could not be loaded.', loadError);
        loginErr('You are signed in, but your workspace could not be loaded. Try again.');
      }
      return;
    }

    const localAccount = db.account;
    if (!localAccount?.pwHash || localAccount.email?.toLowerCase() !== email) {
      return loginErr('Sign-in failed. Check your email and password, then try again.');
    }
    if (await hashPw(password, localAccount.salt) !== localAccount.pwHash) {
      return loginErr('Sign-in failed. Check your email and password, then try again.');
    }

    const { data: registered, error: registerError } = await client.auth.signUp({
      email,
      password,
      options: { data: { full_name: localAccount.name, phone: localAccount.phone || '' } }
    });
    if (registerError) {
      console.error('Could not set up online sign-in for the existing account.', registerError);
      return loginErr('Your password is correct, but online sign-in could not be set up. Try again later.');
    }
    if (!registered.session || !registered.user) {
      return loginErr('Check your email to confirm your account, then return and sign in again.');
    }
    try {
      await openWorkspace(registered.user);
      toast('Your existing records were added to your online workspace.');
    } catch (loadError) {
      console.error('Online sign-in succeeded, but the workspace could not be loaded.', loadError);
      loginErr('You are signed in, but your workspace could not be loaded. Try again.');
    }
  }

  async function signOutCloud() {
    if (!await ask({
      title: 'Sign out?',
      message: 'Your records stay saved on this device and sync to your online workspace.',
      confirmText: 'Sign out'
    })) return;
    if (!await flushCloudSave()) {
      return toast('Your latest changes are not synced yet. Reconnect and sync before signing out.');
    }
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) return toast('Could not sign out: ' + displayError(error));
    cloudUser = null;
    queuedData = null;
    clearTimeout(writeTimer);
    syncConflict = false;
    syncError = '';
    setSession(false);
    window._entered = false;
    closeNav?.();
    page = 'overview';
    render();
    toast('You are signed out.');
  }

  async function deactivateCloud() {
    if (!await ask({
      title: 'Deactivate your account?',
      message: 'You will be signed out. Your records remain in your online workspace.',
      confirmText: 'Deactivate account',
      danger: true
    })) return;
    db.account.status = 'deactivated';
    save();
    if (!await flushCloudSave()) {
      return toast('Could not sync the account change. You are still signed in.');
    }
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) return toast('Your account was marked inactive, but sign-out failed: ' + displayError(error));
    cloudUser = null;
    setSession(false);
    render();
  }

  async function eraseCloudWorkspace(title) {
    if (!await ask({
      title: title || 'Delete everything?',
      message: 'This permanently removes your workspace from this device and online storage. Your Hatupotezi sign-in account will not be deleted.',
      confirmText: 'Yes, delete everything',
      danger: true,
      typed: 'DELETE'
    })) return;
    clearTimeout(writeTimer);
    queuedData = null;
    if (activeWrite) await activeWrite;
    if (db.account && !forgetLocalWorkspace(db.account)) {
      return toast('Could not clear the saved copy on this device. Nothing was deleted online.');
    }
    if (cloudUser) {
      const { error } = await client.from(TABLE).delete().eq('user_id', cloudUser.id);
      if (error) {
        console.error('Could not delete the online workspace.', error);
        return toast('Could not delete your online workspace. Try again later.');
      }
      const { error: signOutError } = await client.auth.signOut({ scope: 'local' });
      if (signOutError) return toast('Workspace deleted, but sign-out failed: ' + displayError(signOutError));
    }
    cloudUser = null;
    queuedData = null;
    clearTimeout(writeTimer);
    try {
      [STORE, SESS, 'hatupotezi_pre_currency', VERSION_KEY, PENDING_KEY].forEach(key => localStorage.removeItem(key));
      pendingUserId = null;
      pendingBaseVersion = null;
    } catch (error) {
      console.error('The online workspace was deleted, but local data could not be cleared.', error);
      toast('Your online workspace was deleted, but saved data could not be cleared from this device.');
    }
    db = emptyDB();
    db.invoices = [];
    db.stockLog = [];
    db.scenarios = [];
    scope = 'all';
    page = 'overview';
    window._entered = false;
    render();
    toast('Everything was deleted from your workspace.');
  }

  async function loadLatestCloudCopy() {
    if (!cloudUser) return;
    if (queuedData && !await ask({
      title: 'Load the latest cloud copy?',
      message: 'This replaces the unsynced changes saved on this device.',
      confirmText: 'Replace local copy',
      danger: true
    })) return;
    try {
      const remote = await readWorkspace(cloudUser);
      db = remote ? Object.assign(emptyDB(), remote.data) : emptyDB();
      db.account = accountFor(cloudUser, db.account);
      delete db.account.pwHash;
      delete db.account.salt;
      setRemoteVersion(cloudUser, remote?.updatedAt || null);
      db.invoices = db.invoices || [];
      db.stockLog = db.stockLog || [];
      db.scenarios = db.scenarios || [];
      queuedData = null;
      clearTimeout(writeTimer);
      clearPendingChange(cloudUser);
      syncConflict = false;
      syncError = '';
      localSave();
      render();
      toast('Loaded the latest cloud workspace.');
    } catch (error) {
      toast('Could not load the latest cloud copy: ' + displayError(error));
    }
  }

  async function replaceCloudWithLocal() {
    if (!cloudUser || !await ask({
      title: 'Replace the cloud workspace?',
      message: 'This overwrites the newer online workspace with all records currently on this device.',
      confirmText: 'Replace cloud data',
      danger: true
    })) return;
    try {
      const remote = await readWorkspace(cloudUser);
      setRemoteVersion(cloudUser, remote?.updatedAt || null);
      pendingUserId = null;
      pendingBaseVersion = null;
      queuedData = safeWorkspace();
      markPendingChange(cloudUser);
      syncConflict = false;
      syncError = '';
      if (await flushCloudSave()) toast('Online workspace replaced with this device.');
    } catch (error) {
      console.error('Could not replace the online workspace.', error);
      toast('Could not replace your online workspace. Try again later.');
    }
  }

  function loginScreenCloud() {
    if (!db.account) {
      $('#root').innerHTML = `<main class="onboard">${obAside()}<div class="ob-main"><section class="onboardbox"><div class="eyebrow">WELCOME BACK</div><h1>Sign in to Hatupotezi</h1><p>Sign in to your Hatupotezi account to access your online workspace.</p><form class="formgrid" onsubmit="doLogin(event)"><div class="field full"><label>Email address</label><input name="email" type="email" autocomplete="username" inputmode="email" required></div><div class="field full"><label>Password</label><input name="password" id="cloud-login-password" type="password" autocomplete="current-password" required autofocus><label class="field full" style="flex-direction:row;align-items:center;gap:10px;font-weight:600"><input type="checkbox" style="width:20px;min-height:20px" onchange="$('#cloud-login-password').type=this.checked?'text':'password'"> Show password</label></div><div id="loginerr" class="notice danger-note full hidden" role="alert"></div><div class="formend" style="justify-content:space-between"><button type="button" class="rowbtn" onclick="forgotPw()">Forgot password?</button><button class="primary">Sign in →</button></div></form><div class="or-new"><span>New to Hatupotezi?</span><button type="button" class="secondary" onclick="onboard()">Create an account</button></div></section></div></main>`;
      if (savedLocalAccounts().length) {
        $('#root .onboardbox')?.insertAdjacentHTML('beforeend', '<button type="button" class="rowbtn" onclick="chooseSavedAccount()">Use another account saved on this device</button>');
      }
      return;
    }
    originalLoginScreen();
    const intro = $('#root .onboardbox > p');
    if (intro) intro.textContent = 'Sign in to your Hatupotezi account to access your online workspace.';
    const label = $('#root .onboardbox form .field.full:nth-child(2) label');
    if (label) label.textContent = 'Password';
  }

  function onboardCloud() {
    originalOnboard();
    const intro = $('#root .onboardbox > p');
    if (intro) {
      intro.textContent = db.account
        ? 'Your business workspace syncs online so you can access it on other devices.'
        : 'Create your Hatupotezi account to save your business records and access them on other devices.';
    }
    const notice = $('#root .onboardbox .notice.warn');
    if (notice) notice.textContent = 'A copy is kept on this device for offline use. Download regular backups from Settings.';
    const passwordHint = $('#root input[name="password"]')?.nextElementSibling;
    if (passwordHint) passwordHint.textContent = 'Used to sign in to your Hatupotezi account.';
    if (!db.account) {
      const prompt = document.createElement('div');
      prompt.className = 'or-new';
      prompt.innerHTML = '<span>Already have a Hatupotezi account?</span><button type="button" class="secondary">Sign in</button>';
      prompt.querySelector('button').onclick = loginScreenCloud;
      $('#root .onboardbox')?.append(prompt);
    }
  }

  function showCloudError(error) {
    console.error('Could not connect to the Hatupotezi workspace.', error);
    $('#root').innerHTML = `<main class="onboard"><section class="onboardbox"><div class="eyebrow">WORKSPACE CONNECTION</div><h1>Could not connect to your workspace.</h1><p>Your records were not replaced. Check your internet connection and try again. If the problem continues, contact support.</p><button class="primary" onclick="location.reload()">Try again</button></section></main>`;
  }

  async function bootCloud() {
    if (!configured) return;
    document.querySelector('#root').innerHTML = '<main class="onboard"><section class="onboardbox"><h1>Connecting to your workspace…</h1></section></main>';
    if (!createClient) {
      if (window.supabase?.createClient) createClient = window.supabase.createClient;
      else {
        showCloudError(new Error('The bundled Supabase client library is unavailable.'));
        return;
      }
    }
    client = createClient(config.url, config.anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    client.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' && cloudUser) {
        cloudUser = null;
        queuedData = null;
        clearTimeout(writeTimer);
        setSession(false);
        render();
      } else if (event === 'TOKEN_REFRESHED' && session?.user) {
        cloudUser = session.user;
      } else if (event === 'PASSWORD_RECOVERY') {
        passwordRecoveryPending = true;
        if (cloudUser) showPasswordRecovery();
      }
    });
    try {
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      if (data.session?.user) {
        try {
          await openWorkspace(data.session.user);
          if (passwordRecoveryPending) showPasswordRecovery();
        } catch (loadError) {
          if (db.account?.email?.toLowerCase() !== data.session.user.email?.toLowerCase()) throw loadError;
          cloudUser = data.session.user;
          const pending = getPendingChange(data.session.user);
          if (pending && db.account?.id === data.session.user.id) {
            pendingUserId = pending.userId;
            pendingBaseVersion = pending.expectedUpdatedAt || null;
            queuedData = safeWorkspace();
          }
          setSession(true);
          delete db.account.pwHash;
          delete db.account.salt;
          syncError = 'Could not load the cloud copy. Your local workspace is available: ' + displayError(loadError);
          render();
          toast(syncError);
        }
      } else {
        cloudUser = null;
        setSession(false);
        render();
      }
    } catch (error) {
      showCloudError(error);
    }
  }

  window.addEventListener('online', () => {
    if (cloudUser && queuedData) flushCloudSave();
  });

  window.createAccount = configured ? register : window.createAccount;
  window.doLogin = configured ? signIn : window.doLogin;
  window.signOut = configured ? signOutCloud : window.signOut;
  window.deactivate = configured ? deactivateCloud : window.deactivate;
  window.eraseEverything = configured ? eraseCloudWorkspace : window.eraseEverything;
  window.deleteAccount = configured ? () => eraseCloudWorkspace('Delete account and workspace') : window.deleteAccount;
  window.loginScreen = configured ? loginScreenCloud : window.loginScreen;
  window.onboard = configured ? onboardCloud : window.onboard;
  window.forgotPw = configured ? requestPasswordReset : window.forgotPw;
  window.submitSupabasePasswordReset = submitPasswordRecovery;
  window.hatupoteziCloud = {
    isConfigured: () => configured,
    isSignedIn: () => Boolean(cloudUser),
    syncNow: async () => {
      if (!cloudUser) return toast('Sign in to sync your workspace.');
      queueCloudSave();
      await flushCloudSave();
      if (!syncError && lastSync) toast('Cloud backup updated.');
    },
    loadLatest: loadLatestCloudCopy,
    replaceCloud: replaceCloudWithLocal,
    settingsCard: () => `<section class="settings-card"><h3>Online storage & sync</h3><p>Your complete workspace syncs online when you are connected. A copy is kept on this device for offline use.</p><div class="statline"><span>Signed in</span><strong>${esc(cloudUser?.email || 'No')}</strong></div><div class="statline"><span>Last successful sync</span><strong>${lastSync ? esc(lastSync.toLocaleString()) : 'Not synced yet'}</strong></div>${syncError ? `<div class="notice danger-note">${esc(syncError)}</div>` : ''}<div class="actions"><button class="secondary" onclick="hatupoteziCloud.syncNow()">Sync now</button>${syncConflict ? `<button class="secondary" onclick="hatupoteziCloud.loadLatest()">Load latest online copy</button><button class="danger" onclick="hatupoteziCloud.replaceCloud()">Replace online copy with this device</button>` : ''}</div></section>`
  };

  if (configured) {
    window.loginScreen = loginScreenCloud;
    bootCloud();
  }
})();
