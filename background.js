'use strict';
const PBKDF2_ITERS = 600_000; // NIST SP 800-132 recommendation for PBKDF2-SHA256

// ══════════════════════════════════════════
//  CRYPTO HELPERS
// ══════════════════════════════════════════
async function deriveKey(password, salt, iterations) {
  // `iterations` comes from the stored blob so old vaults (100k) still decrypt
  const iters = iterations || PBKDF2_ITERS;
  const enc = new TextEncoder();
  const km = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: iters, hash: 'SHA-256' },
    km, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
  );
}

async function encryptData(data, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv   = crypto.getRandomValues(new Uint8Array(12));
  const key  = await deriveKey(password, salt);
  const ct   = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key,
    new TextEncoder().encode(JSON.stringify(data)));
  return { salt: b64(salt), iv: b64(iv), ct: b64(new Uint8Array(ct)), iters: PBKDF2_ITERS, v: 1 };
}

async function decryptData(stored, password) {
  // Use the iteration count from the stored blob so old vaults (100k) still open
  const key   = await deriveKey(password, ub64(stored.salt), stored.iters);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: ub64(stored.iv) }, key, ub64(stored.ct)
  );
  return JSON.parse(new TextDecoder().decode(plain));
}

const b64  = buf => btoa(String.fromCharCode(...buf));
const ub64 = s   => Uint8Array.from(atob(s), c => c.charCodeAt(0));

// ══════════════════════════════════════════
//  MESSAGE HANDLER
// ══════════════════════════════════════════
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {

  // ── Unlock vault (inline from content or popup) ──
  if (msg.type === 'UNLOCK_VAULT') {
    chrome.storage.local.get('vaultkey_data', async result => {
      if (!result.vaultkey_data) { sendResponse({ ok: false, reason: 'no_vault' }); return; }
      try {
        const data = await decryptData(result.vaultkey_data, msg.password);
        await chrome.storage.session.set({
          unlockedEntries: data.entries,
          vaultMeta:       { name: data.name },
          masterPassword:  msg.password,
          unlockedAt:      Date.now()
        });
        sendResponse({ ok: true, entries: data.entries, vaultName: data.name });
      } catch {
        sendResponse({ ok: false, reason: 'wrong_password' });
      }
    });
    return true;
  }

  // ── Session helpers ──
  if (msg.type === 'VAULT_UNLOCKED') {
    chrome.storage.session.set({
      unlockedEntries: msg.entries,
      vaultMeta:       msg.meta,
      masterPassword:  msg.masterPassword,
      unlockedAt:      Date.now()
    }, () => sendResponse({ ok: true }));
    return true;
  }

  if (msg.type === 'VAULT_LOCKED') {
    chrome.storage.session.clear(() => sendResponse({ ok: true }));
    return true;
  }

  if (msg.type === 'IS_UNLOCKED') {
    chrome.storage.session.get('unlockedEntries', r =>
      sendResponse({ unlocked: !!r.unlockedEntries })
    );
    return true;
  }

  if (msg.type === 'HAS_VAULT') {
    chrome.storage.local.get('vaultkey_data', r =>
      sendResponse({ exists: !!r.vaultkey_data })
    );
    return true;
  }

  // ── Persist encrypted blob ──
  if (msg.type === 'SAVE_ENCRYPTED') {
    chrome.storage.local.set({ vaultkey_data: msg.data }, () =>
      sendResponse({ ok: true })
    );
    return true;
  }

  if (msg.type === 'GET_ENCRYPTED') {
    chrome.storage.local.get('vaultkey_data', r =>
      sendResponse({ data: r.vaultkey_data || null })
    );
    return true;
  }

  // ── Retrieve matched entries for current tab domain ──
  if (msg.type === 'GET_ENTRIES') {
    chrome.storage.session.get('unlockedEntries', result => {
      const entries = result.unlockedEntries;
      if (!entries) { sendResponse({ locked: true }); return; }

      const currentBase = getBaseDomain(msg.domain || '');
      const matches = entries.filter(e => {
        if (!e.url) return false;
        try {
          let u = e.url;
          if (!u.startsWith('http')) u = 'https://' + u;
          return getBaseDomain(new URL(u).hostname) === currentBase;
        } catch { return false; }
      });
      sendResponse({ locked: false, matches });
    });
    return true;
  }

  // ── Retrieve ALL entries (popup use only) ──
  if (msg.type === 'GET_ALL_ENTRIES') {
    chrome.storage.session.get(['unlockedEntries', 'vaultMeta'], result => {
      if (!result.unlockedEntries) { sendResponse({ locked: true }); return; }
      sendResponse({
        locked:  false,
        entries: result.unlockedEntries,
        meta:    result.vaultMeta || { name: 'My Vault' }
      });
    });
    return true;
  }

  // ── Save a new entry ──
  if (msg.type === 'SAVE_NEW_ENTRY') {
    chrome.storage.session.get(['unlockedEntries', 'vaultMeta', 'masterPassword'], async result => {
      if (!result.masterPassword || !result.unlockedEntries) {
        sendResponse({ ok: false, reason: 'locked' }); return;
      }
      const newEntry = {
        id:       crypto.randomUUID(),
        name:     msg.entry.name,
        username: msg.entry.username,
        password: msg.entry.password,
        url:      msg.entry.url,
        notes:    msg.entry.notes   || '',
        category: msg.entry.category || 'Login',
        created:  Date.now(),
        updated:  Date.now()
      };
      const updatedEntries = [newEntry, ...result.unlockedEntries];
      const vaultData = { ...(result.vaultMeta || { name: 'My Vault' }), entries: updatedEntries };
      try {
        const enc = await encryptData(vaultData, result.masterPassword);
        await chrome.storage.local.set({ vaultkey_data: enc });
        await chrome.storage.session.set({ unlockedEntries: updatedEntries });
        sendResponse({ ok: true, entry: newEntry });
      } catch (e) {
        sendResponse({ ok: false, reason: e.message });
      }
    });
    return true;
  }

  // ── Update an entry's password ──
  if (msg.type === 'UPDATE_ENTRY_PASSWORD') {
    chrome.storage.session.get(['unlockedEntries', 'vaultMeta', 'masterPassword'], async result => {
      if (!result.masterPassword) { sendResponse({ ok: false }); return; }
      const entries = result.unlockedEntries.map(e =>
        e.id === msg.id ? { ...e, password: msg.password, updated: Date.now() } : e
      );
      const vaultData = { ...(result.vaultMeta || {}), entries };
      const enc = await encryptData(vaultData, result.masterPassword);
      await chrome.storage.local.set({ vaultkey_data: enc });
      await chrome.storage.session.set({ unlockedEntries: entries });
      sendResponse({ ok: true });
    });
    return true;
  }

  // ── Update a full entry (name/username/password/url/notes/category) ──
  if (msg.type === 'UPDATE_ENTRY') {
    chrome.storage.session.get(['unlockedEntries', 'vaultMeta', 'masterPassword'], async result => {
      if (!result.masterPassword) { sendResponse({ ok: false }); return; }
      const entries = result.unlockedEntries.map(e =>
        e.id === msg.entry.id
          ? { ...e, ...msg.entry, updated: Date.now() }
          : e
      );
      const vaultData = { ...(result.vaultMeta || {}), entries };
      const enc = await encryptData(vaultData, result.masterPassword);
      await chrome.storage.local.set({ vaultkey_data: enc });
      await chrome.storage.session.set({ unlockedEntries: entries });
      sendResponse({ ok: true });
    });
    return true;
  }

  // ── Delete an entry ──
  if (msg.type === 'DELETE_ENTRY') {
    chrome.storage.session.get(['unlockedEntries', 'vaultMeta', 'masterPassword'], async result => {
      if (!result.masterPassword) { sendResponse({ ok: false }); return; }
      const entries = result.unlockedEntries.filter(e => e.id !== msg.id);
      const vaultData = { ...(result.vaultMeta || {}), entries };
      const enc = await encryptData(vaultData, result.masterPassword);
      await chrome.storage.local.set({ vaultkey_data: enc });
      await chrome.storage.session.set({ unlockedEntries: entries });
      sendResponse({ ok: true });
    });
    return true;
  }

  // ══════════════════════════════════════════
  //  EXPORT — returns the raw encrypted blob
  //  so the popup can trigger a download.
  //  The blob is already AES-256-GCM encrypted
  //  and safe to store/transmit.
  // ══════════════════════════════════════════
  if (msg.type === 'EXPORT_VAULT') {
    chrome.storage.local.get('vaultkey_data', r => {
      if (!r.vaultkey_data) { sendResponse({ ok: false, reason: 'no_vault' }); return; }
      sendResponse({ ok: true, data: r.vaultkey_data });
    });
    return true;
  }

  // ══════════════════════════════════════════
  //  IMPORT — decrypt the uploaded blob with
  //  the supplied password, then MERGE entries
  //  into the currently unlocked vault.
  //
  //  Merge strategy:
  //    • Existing entries are kept unchanged.
  //    • Imported entries with a matching
  //      (baseDomain + lowercase username) are
  //      skipped to avoid exact duplicates.
  //    • Everything else is inserted.
  //
  //  If no vault exists yet, the imported vault
  //  becomes the new vault (re-encrypted with
  //  the provided password as the master pw).
  // ══════════════════════════════════════════
  if (msg.type === 'IMPORT_VAULT') {
    chrome.storage.session.get(
      ['unlockedEntries', 'vaultMeta', 'masterPassword'],
      async sessionResult => {
        try {
          // 1. Decrypt the uploaded blob
          const imported = await decryptData(msg.blob, msg.password);
          const importedEntries = imported.entries || [];

          const hasExistingVault = !!sessionResult.masterPassword;

          if (!hasExistingVault) {
            // ── No vault yet: adopt the imported vault wholesale ──
            const enc = await encryptData(imported, msg.password);
            await chrome.storage.local.set({ vaultkey_data: enc });
            await chrome.storage.session.set({
              unlockedEntries: importedEntries,
              vaultMeta:       { name: imported.name || 'My Vault' },
              masterPassword:  msg.password,
              unlockedAt:      Date.now()
            });
            sendResponse({ ok: true, added: importedEntries.length, skipped: 0 });
            return;
          }

          // ── Merge into existing vault ──
          const existing   = sessionResult.unlockedEntries || [];
          const masterPw   = sessionResult.masterPassword;
          const vaultMeta  = sessionResult.vaultMeta || { name: 'My Vault' };

          // Build a set of "fingerprints" already in the vault
          const fingerprint = e => {
            let domain = '';
            try {
              let u = e.url || '';
              if (!u.startsWith('http')) u = 'https://' + u;
              domain = getBaseDomain(new URL(u).hostname);
            } catch { /* ignore */ }
            return `${domain}::${(e.username || '').toLowerCase()}`;
          };

          const existingPrints = new Set(existing.map(fingerprint));

          let added = 0, skipped = 0;
          const toAdd = [];
          for (const e of importedEntries) {
            if (existingPrints.has(fingerprint(e))) {
              skipped++;
            } else {
              // Give it a fresh id so there are no collisions
              toAdd.push({ ...e, id: crypto.randomUUID(), imported: Date.now() });
              added++;
            }
          }

          const merged   = [...existing, ...toAdd];
          const newVault = { ...vaultMeta, entries: merged };
          const enc      = await encryptData(newVault, masterPw);
          await chrome.storage.local.set({ vaultkey_data: enc });
          await chrome.storage.session.set({ unlockedEntries: merged });

          sendResponse({ ok: true, added, skipped });
        } catch (err) {
          // Most likely cause: wrong password for the imported file
          sendResponse({ ok: false, reason: err.message || 'decrypt_failed' });
        }
      }
    );
    return true;
  }
});

// ══════════════════════════════════════════
//  SHARED DOMAIN HELPER (mirrors content.js)
// ══════════════════════════════════════════
function getBaseDomain(hostname) {
  const h     = (hostname || '').replace(/^www\./, '').toLowerCase();
  const parts = h.split('.');
  if (parts.length <= 2) return h;
  const twoPartTLDs = new Set([
    'co.uk','co.nz','co.za','co.jp','co.in','co.kr','co.id',
    'com.au','com.br','com.ar','com.mx','com.sg','com.hk',
    'org.uk','net.au','gov.uk','ac.uk','me.uk',
  ]);
  return twoPartTLDs.has(parts.slice(-2).join('.'))
    ? parts.slice(-3).join('.')
    : parts.slice(-2).join('.');
}
