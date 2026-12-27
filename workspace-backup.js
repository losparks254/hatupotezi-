(() => {
  const saveWorkspace = save;
  save = function () {
    if (workspaceLoadError) {
      toast('Saved data is locked until you restore a backup or open it with a compatible app version.');
      return false;
    }
    return saveWorkspace();
  };

  function displayBackupError(error) {
    return error?.message || String(error);
  }

  function safeBackupSnapshot(workspace) {
    return sanitizeBackup(JSON.parse(JSON.stringify(migrateWorkspace(workspace))));
  }

  function downloadJson(value, filename) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], {
      type: 'application/json'
    }));
    downloadUrl(url, filename);
  }

  function downloadText(value, filename) {
    const url = URL.createObjectURL(new Blob([value], { type: 'application/json' }));
    downloadUrl(url, filename);
  }

  function downloadUrl(url, filename) {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportJSON() {
    const previousBackupDate = db.settings.lastBackup;
    db.settings.lastBackup = new Date().toISOString();
    try {
      downloadJson(safeBackupSnapshot(db), 'hatupotezi-backup-' + today() + '.json');
    } catch (error) {
      db.settings.lastBackup = previousBackupDate;
      console.error('Could not create the Hatupotezi backup.', error);
      return toast('Could not create a backup: ' + displayBackupError(error));
    }
    if (!save()) {
      db.settings.lastBackup = previousBackupDate;
      return toast('Backup downloaded, but its date could not be saved on this device.');
    }
    toast('Backup downloaded. Keep the file somewhere safe.');
    if (page === 'overview' || page === 'settings') render();
  }

  function validateBackup(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)
      || !Object.prototype.hasOwnProperty.call(value, 'account')
      || !Array.isArray(value.businesses)
      || !Array.isArray(value.transactions)
      || (value.account !== null && (typeof value.account !== 'object' || Array.isArray(value.account)))) {
      throw new Error('This file is not a valid Hatupotezi backup.');
    }
  }

  async function readFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('Could not read the selected file.'));
      reader.readAsText(file);
    });
  }

  async function importJSON(input) {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const raw = JSON.parse(await readFile(file));
      validateBackup(raw);
      const candidate = migrateWorkspace(sanitizeBackup(raw));
      const cloudIdentity = await window.hatupoteziCloud?.getAccountIdentity?.();
      if (cloudIdentity) {
        const sameId = candidate.account?.id === cloudIdentity.id;
        const sameEmail = candidate.account?.email?.toLowerCase() === cloudIdentity.email?.toLowerCase();
        if (!sameId && !sameEmail) {
          throw new Error('Sign in to the account this backup belongs to before restoring it.');
        }
        candidate.account = Object.assign({}, candidate.account, {
          id: cloudIdentity.id,
          email: cloudIdentity.email,
          status: 'active'
        });
      } else if (candidate.account) {
        candidate.account.status = 'active';
      }

      const confirmed = await ask({
        title: 'Restore this backup?',
        message: workspaceLoadError
          ? 'Your saved data could not be opened. Restore this backup to replace it. Download the saved data first if you need to keep a copy.'
          : 'Everything on this device will be replaced. A backup of the current workspace will download first.',
        confirmText: 'Restore backup',
        danger: true
      });
      if (!confirmed) return;
      const recovering = Boolean(workspaceLoadError);
      if (!recovering) {
        downloadJson(safeBackupSnapshot(db), 'hatupotezi-before-restore-' + today() + '.json');
      }

      const previous = db;
      const previousScope = scope;
      const previousPage = page;
      const previousLoadError = workspaceLoadError;
      db = candidate;
      scope = 'all';
      page = 'overview';
      workspaceLoadError = null;
      if (!save()) {
        db = previous;
        scope = previousScope;
        page = previousPage;
        workspaceLoadError = previousLoadError;
        return;
      }
      window._entered = false;
      let cloudSyncMessage = '';
      if (cloudIdentity && !window.hatupoteziCloud.isSignedIn()) {
        try {
          cloudSyncMessage = await window.hatupoteziCloud.restoreLocalWorkspace()
            ? ' Cloud sync is resuming.'
            : ' Verify your authenticator to resume cloud sync.';
        } catch (error) {
          console.error('Backup was restored locally, but cloud sync could not resume.', error);
          toast('Backup restored on this device, but cloud sync could not resume. Check your connection and try syncing again.');
        }
      }
      render();
      const message = recovering
        ? 'Backup restored. Your saved data is available again.'
        : 'Backup restored. Your previous workspace was downloaded as a safety copy.';
      toast(message + cloudSyncMessage);
    } catch (error) {
      console.error('Could not restore the Hatupotezi backup.', error);
      toast('Could not restore backup: ' + displayBackupError(error));
    } finally {
      input.value = '';
    }
  }

  function downloadHatupoteziRecovery() {
    try {
      const saved = localStorage.getItem(STORE);
      if (saved === null) return toast('There is no saved workspace data to download.');
      downloadText(saved, 'hatupotezi-saved-data-recovery-' + today() + '.json');
      toast('Saved data downloaded. Keep this sensitive file private.');
    } catch (error) {
      console.error('Could not download saved workspace data.', error);
      toast('Could not download saved data: ' + displayBackupError(error));
    }
  }

  window.exportJSON = exportJSON;
  window.importJSON = importJSON;
  window.downloadHatupoteziRecovery = downloadHatupoteziRecovery;
})();
