'use strict';

// ══════════════════════════════════════════
//  CONSTANTS & HELPERS
// ══════════════════════════════════════════
const $ = id => document.getElementById(id);
const app = () => document.getElementById('app');

const catEmoji = c => ({ Login:'🌐', Email:'📧', Banking:'🏦', Social:'💬', Work:'💼', Other:'📦' }[c] || '🌐');
const esc = s => String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

// ── Auto-lock: lock vault after this many ms of inactivity ──
const AUTO_LOCK_MS = 5 * 60 * 1000; // 5 minutes
let _autoLockTimer = null;

function resetAutoLock() {
  clearTimeout(_autoLockTimer);
  _autoLockTimer = setTimeout(async () => {
    await send({ type: 'VAULT_LOCKED' });
    render({ view: 'unlock' });
    showToast('🔒 Vault auto-locked after 5 min of inactivity', 4000);
  }, AUTO_LOCK_MS);
}

// Reset the timer on any user interaction inside the popup
document.addEventListener('click',   resetAutoLock, true);
document.addEventListener('keydown', resetAutoLock, true);

// ── Clipboard clear: wipe after CLIP_CLEAR_MS ──
const CLIP_CLEAR_MS = 30_000; // 30 seconds
let _clipTimer   = null;
let _clipToastEl = null;
let _clipCountdownId = null;

function showToast(msg, duration = 2800) {
  const old = document.querySelector('.vk-toast:not(.vk-toast-clip)');
  if (old) old.remove();
  const t = document.createElement('div');
  t.className = 'vk-toast'; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), duration);
}

/**
 * Copy text to clipboard, then automatically clear after CLIP_CLEAR_MS.
 * Shows a live countdown toast so the user knows when it will clear.
 */
function copyText(text) {
  navigator.clipboard.writeText(text).then(() => {
    // Cancel any previous clip-clear cycle
    clearTimeout(_clipTimer);
    clearInterval(_clipCountdownId);
    if (_clipToastEl) _clipToastEl.remove();

    // Build countdown toast
    const toast = document.createElement('div');
    toast.className = 'vk-toast vk-toast-clip';
    document.body.appendChild(toast);
    _clipToastEl = toast;

    let secondsLeft = Math.round(CLIP_CLEAR_MS / 1000);

    const updateLabel = () => {
      toast.textContent = `📋 Copied — clipboard clears in ${secondsLeft}s`;
    };
    updateLabel();

    _clipCountdownId = setInterval(() => {
      secondsLeft--;
      if (secondsLeft > 0) { updateLabel(); return; }
      clearInterval(_clipCountdownId);
    }, 1000);

    // After CLIP_CLEAR_MS, overwrite clipboard with an empty string
    _clipTimer = setTimeout(() => {
      navigator.clipboard.writeText('').catch(() => {});
      clearInterval(_clipCountdownId);
      if (_clipToastEl) {
        _clipToastEl.textContent = '🧹 Clipboard cleared';
        setTimeout(() => { if (_clipToastEl) { _clipToastEl.remove(); _clipToastEl = null; } }, 1800);
      }
    }, CLIP_CLEAR_MS);
  });
}

/** Password strength 0–4 */
function pwStrength(pw) {
  if (!pw) return 0;
  let score = 0;
  if (pw.length >= 8)  score++;
  if (pw.length >= 14) score++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  return Math.min(score, 4);
}
const strengthColor = s => ['#ff4d6d','#f5a623','#f5d923','#00c9aa','#00e5c3'][s] || '#3a4870';
const strengthLabel = s => ['','Weak','Fair','Good','Strong'][s] || '';

/** Simple strong password generator */
function generatePassword(len = 18) {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*-_=+?';
  const arr = new Uint8Array(len);
  crypto.getRandomValues(arr);
  return Array.from(arr, b => chars[b % chars.length]).join('');
}

function send(msg) {
  return new Promise(res => chrome.runtime.sendMessage(msg, res));
}

// ══════════════════════════════════════════
//  ROUTER — simple view stack
// ══════════════════════════════════════════
let _state = { view: 'loading', entries: [], meta: {}, activeEntry: null };

function render(patch = {}) {
  Object.assign(_state, patch);
  const { view } = _state;
  if      (view === 'loading')   renderLoading();
  else if (view === 'setup')     renderSetup();
  else if (view === 'unlock')    renderUnlock();
  else if (view === 'list')      renderList();
  else if (view === 'detail')    renderDetail(_state.activeEntry);
  else if (view === 'add')       renderAddEntry();
  else if (view === 'io')        renderIO();
}

// ══════════════════════════════════════════
//  BOOT
// ══════════════════════════════════════════
(async function boot() {
  const [hasRes, unlockedRes] = await Promise.all([
    send({ type: 'HAS_VAULT' }),
    send({ type: 'IS_UNLOCKED' })
  ]);

  if (!hasRes.exists) {
    render({ view: 'setup' });
  } else if (unlockedRes.unlocked) {
    const all = await send({ type: 'GET_ALL_ENTRIES' });
    render({ view: 'list', entries: all.entries || [], meta: all.meta || {} });
  } else {
    render({ view: 'unlock' });
  }
})();

// ══════════════════════════════════════════
//  LOADING
// ══════════════════════════════════════════
function renderLoading() {
  app().innerHTML = `
    <div style="flex:1;display:flex;align-items:center;justify-content:center;color:var(--dim);font-size:12px;">
      Loading…
    </div>`;
}

// ══════════════════════════════════════════
//  SETUP — create a new vault
// ══════════════════════════════════════════
function renderSetup() {
  app().innerHTML = `
    <div class="vk-header">
      <span class="vk-logo">🔐</span>
      <span class="vk-brand">Vault<span>Key</span></span>
    </div>
    <div class="vk-form-wrap">
      <div class="vk-form-title">Create your vault</div>
      <div class="vk-form-sub">Set a strong master password — it encrypts all your data locally. <b>It cannot be recovered if lost.</b></div>

      <div class="vk-field">
        <label class="vk-label">Vault name</label>
        <input class="vk-input" id="s-name" type="text" placeholder="My Vault" maxlength="40" autocomplete="off">
      </div>
      <div class="vk-field">
        <label class="vk-label">Master password</label>
        <div class="vk-input-wrap">
          <input class="vk-input vk-input-pw" id="s-pw" type="password" placeholder="Enter master password…" autocomplete="new-password">
          <button class="vk-eye" id="s-eye">👁</button>
        </div>
        <div class="vk-strength-bar"><div class="vk-strength-fill" id="s-bar" style="width:0%"></div></div>
        <div style="font-size:10px;color:var(--faint);margin-top:4px;" id="s-str"></div>
      </div>
      <div class="vk-field">
        <label class="vk-label">Confirm password</label>
        <div class="vk-input-wrap">
          <input class="vk-input vk-input-pw" id="s-pw2" type="password" placeholder="Confirm…" autocomplete="new-password">
        </div>
      </div>
      <div class="vk-err" id="s-err"></div>

      <div class="vk-form-actions">
        <button class="vk-btn vk-btn-primary" id="s-create">Create Vault</button>
      </div>

      <div style="margin-top:18px;text-align:center;">
        <span style="font-size:11px;color:var(--dim);">Already have a vault file?</span>
        <button id="s-import-link" style="background:none;border:none;color:var(--accent);font-size:11px;cursor:pointer;margin-left:4px;font-family:inherit;">Import it →</button>
      </div>
    </div>`;

  const pwIn = $('s-pw'), bar = $('s-bar'), strEl = $('s-str'), errEl = $('s-err');

  $('s-eye').addEventListener('click', () => {
    pwIn.type = pwIn.type === 'password' ? 'text' : 'password';
  });

  pwIn.addEventListener('input', () => {
    const s = pwStrength(pwIn.value);
    bar.style.width     = (s / 4 * 100) + '%';
    bar.style.background = strengthColor(s);
    strEl.textContent   = strengthLabel(s);
    strEl.style.color   = strengthColor(s);
  });

  $('s-import-link').addEventListener('click', () => importVaultFile(false));

  $('s-create').addEventListener('click', async () => {
    const name = ($('s-name').value.trim()) || 'My Vault';
    const pw   = pwIn.value;
    const pw2  = $('s-pw2').value;
    errEl.textContent = '';

    if (!pw)          { errEl.textContent = 'Enter a master password.'; return; }
    if (pw.length < 8) { errEl.textContent = 'Use at least 8 characters.'; return; }
    if (pw !== pw2)   { errEl.textContent = 'Passwords do not match.'; return; }

    $('s-create').disabled = true; $('s-create').textContent = 'Creating…';

    const vaultData = { name, entries: [] };
    const enc = await encryptAndSave(vaultData, pw);
    if (!enc) { errEl.textContent = 'Error creating vault.'; $('s-create').disabled = false; $('s-create').textContent = 'Create Vault'; return; }

    await send({ type: 'VAULT_UNLOCKED', entries: [], meta: { name }, masterPassword: pw });
    render({ view: 'list', entries: [], meta: { name } });
  });
}

// ══════════════════════════════════════════
//  UNLOCK
// ══════════════════════════════════════════
function renderUnlock() {
  app().innerHTML = `
    <div class="vk-header">
      <span class="vk-logo">🔐</span>
      <span class="vk-brand">Vault<span>Key</span></span>
    </div>
    <div class="vk-form-wrap">
      <div class="vk-form-title">🔒 Unlock vault</div>
      <div class="vk-form-sub">Enter your master password to access your logins.</div>

      <div class="vk-field">
        <label class="vk-label">Master password</label>
        <div class="vk-input-wrap">
          <input class="vk-input vk-input-pw" id="u-pw" type="password" placeholder="Master password…" autocomplete="current-password">
          <button class="vk-eye" id="u-eye">👁</button>
        </div>
      </div>
      <div class="vk-err" id="u-err"></div>

      <div class="vk-form-actions">
        <button class="vk-btn vk-btn-primary" id="u-unlock">Unlock</button>
      </div>

      <div style="margin-top:16px;text-align:center;">
        <button id="u-import-link" style="background:none;border:none;color:var(--dim);font-size:11px;cursor:pointer;font-family:inherit;">Import vault from file →</button>
      </div>
    </div>`;

  const pwIn = $('u-pw'), errEl = $('u-err');

  $('u-eye').addEventListener('click', () => { pwIn.type = pwIn.type === 'password' ? 'text' : 'password'; });
  $('u-import-link').addEventListener('click', () => importVaultFile(false));

  const doUnlock = async () => {
    const pw = pwIn.value;
    if (!pw) { errEl.textContent = 'Enter your master password.'; return; }
    $('u-unlock').disabled = true; $('u-unlock').textContent = 'Unlocking…'; errEl.textContent = '';

    const res = await send({ type: 'UNLOCK_VAULT', password: pw });
    if (!res.ok) {
      errEl.textContent = res.reason === 'no_vault' ? 'No vault found.' : '✕ Wrong password';
      $('u-unlock').disabled = false; $('u-unlock').textContent = 'Unlock'; pwIn.value = ''; pwIn.focus();
      return;
    }
    render({ view: 'list', entries: res.entries || [], meta: { name: res.vaultName || 'My Vault' } });
  };

  $('u-unlock').addEventListener('click', doUnlock);
  pwIn.addEventListener('keydown', e => { if (e.key === 'Enter') doUnlock(); });
  requestAnimationFrame(() => pwIn.focus());
}

// ══════════════════════════════════════════
//  ENTRY LIST
// ══════════════════════════════════════════
function renderList(searchQuery = '') {
  const { entries, meta } = _state;
  const q = searchQuery.toLowerCase();
  const filtered = entries.filter(e =>
    !q ||
    (e.name     || '').toLowerCase().includes(q) ||
    (e.username || '').toLowerCase().includes(q) ||
    (e.url      || '').toLowerCase().includes(q)
  );

  // Group by first letter of name
  const sorted = [...filtered].sort((a, b) => (a.name || '').localeCompare(b.name || ''));

  let html = `
    <div class="vk-header">
      <span class="vk-logo">🔐</span>
      <span class="vk-brand">Vault<span>Key</span></span>
      <button class="vk-lock-btn" id="l-lock">🔒 Lock</button>
    </div>
    <div class="vk-search-wrap">
      <input class="vk-search" id="l-search" type="text" placeholder="🔍  Search logins…" value="${esc(searchQuery)}" autocomplete="off">
    </div>
    <div class="vk-list" id="l-list">`;

  if (sorted.length === 0) {
    html += `<div class="vk-empty-state"><b>${entries.length === 0 ? 'Vault is empty' : 'No results'}</b>${
      entries.length === 0
        ? 'Click <b>+ Add</b> below to save your first login, or browse to a site and log in — VaultKey will offer to save it automatically.'
        : 'Try a different search term.'
    }</div>`;
  } else {
    let lastLetter = '';
    sorted.forEach(e => {
      const letter = (e.name || '?')[0].toUpperCase();
      if (letter !== lastLetter) {
        lastLetter = letter;
        html += `<div class="vk-section-label">${esc(letter)}</div>`;
      }
      const domain = (() => { try { return new URL(e.url.startsWith('http') ? e.url : 'https://'+e.url).hostname.replace(/^www\./,''); } catch { return ''; } })();
      html += `
        <div class="vk-entry" data-id="${esc(e.id)}">
          <div class="vk-avatar">${catEmoji(e.category)}</div>
          <div class="vk-entry-info">
            <div class="vk-entry-name">${esc(e.name)}</div>
            <div class="vk-entry-user">${esc(e.username || '—')}</div>
            <div class="vk-entry-meta">${esc(domain)}</div>
          </div>
          <div class="vk-entry-arrow">▸</div>
        </div>`;
    });
  }

  html += `</div>
    <div class="vk-footer">
      <button class="vk-btn vk-btn-secondary" id="l-io" style="max-width:44px;" title="Import / Export">⇅</button>
      <button class="vk-btn vk-btn-primary" id="l-add">＋ Add Login</button>
    </div>`;

  app().innerHTML = html;

  // Start / reset the inactivity auto-lock timer
  resetAutoLock();

  $('l-lock').addEventListener('click', async () => {
    clearTimeout(_autoLockTimer);
    clearInterval(_clipCountdownId);
    if (_clipToastEl) { _clipToastEl.remove(); _clipToastEl = null; }
    navigator.clipboard.writeText('').catch(() => {}); // clear clipboard on manual lock too
    await send({ type: 'VAULT_LOCKED' });
    render({ view: 'unlock' });
  });

  $('l-search').addEventListener('input', e => renderList(e.target.value));
  $('l-add').addEventListener('click', () => render({ view: 'add' }));
  $('l-io').addEventListener('click', () => render({ view: 'io' }));

  document.querySelectorAll('.vk-entry[data-id]').forEach(el => {
    el.addEventListener('click', () => {
      const entry = entries.find(e => e.id === el.dataset.id);
      if (entry) render({ view: 'detail', activeEntry: entry });
    });
  });
}

// ══════════════════════════════════════════
//  ENTRY DETAIL
// ══════════════════════════════════════════
function renderDetail(entry) {
  const domain = (() => { try { return new URL(entry.url.startsWith('http') ? entry.url : 'https://'+entry.url).hostname.replace(/^www\./,''); } catch { return entry.url || ''; } })();

  app().innerHTML = `
    <div class="vk-detail">
      <div class="vk-detail-header">
        <button class="vk-back" id="d-back">‹</button>
        <div class="vk-avatar" style="width:30px;height:30px;font-size:14px;">${catEmoji(entry.category)}</div>
        <div class="vk-detail-title">${esc(entry.name)}</div>
        <span class="vk-pill">${esc(entry.category || 'Login')}</span>
      </div>
      <div class="vk-detail-body">

        <div class="vk-copy-field">
          <div class="vk-label">Username / Email</div>
          <div class="vk-copy-row">
            <div class="vk-copy-value">${esc(entry.username || '—')}</div>
            <button class="vk-copy-btn" data-copy="username">Copy</button>
          </div>
        </div>

        <div class="vk-copy-field">
          <div class="vk-label">Password</div>
          <div class="vk-copy-row">
            <div class="vk-copy-value masked" id="d-pw-val">••••••••••••</div>
            <button class="vk-copy-btn" id="d-reveal">Show</button>
            <button class="vk-copy-btn" data-copy="password">Copy</button>
          </div>
        </div>

        <div class="vk-copy-field">
          <div class="vk-label">Website</div>
          <div class="vk-copy-row">
            <div class="vk-copy-value">${esc(domain)}</div>
            <button class="vk-copy-btn" data-copy="url">Copy</button>
          </div>
        </div>

        ${entry.notes ? `
        <div class="vk-copy-field">
          <div class="vk-label">Notes</div>
          <div style="background:var(--surface);border:1.5px solid var(--border2);border-radius:var(--radius);padding:9px 12px;font-size:12px;color:var(--muted);line-height:1.5;white-space:pre-wrap;">${esc(entry.notes)}</div>
        </div>` : ''}

        <div style="font-size:10px;color:var(--faint);margin-top:6px;">
          Last updated: ${new Date(entry.updated || entry.created || 0).toLocaleDateString()}
        </div>
      </div>
      <div class="vk-detail-actions">
        <button class="vk-btn vk-btn-secondary" id="d-edit">✏️ Edit</button>
        <button class="vk-btn vk-btn-danger" id="d-delete">🗑 Delete</button>
      </div>
    </div>`;

  $('d-back').addEventListener('click', () => render({ view: 'list' }));

  let revealed = false;
  $('d-reveal').addEventListener('click', () => {
    revealed = !revealed;
    $('d-pw-val').textContent = revealed ? entry.password : '••••••••••••';
    $('d-pw-val').className   = 'vk-copy-value' + (revealed ? '' : ' masked');
    $('d-reveal').textContent = revealed ? 'Hide' : 'Show';
  });

  document.querySelectorAll('[data-copy]').forEach(btn => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.copy;
      copyText(entry[key] || '');
    });
  });

  $('d-edit').addEventListener('click', () => render({ view: 'add', activeEntry: entry }));

  $('d-delete').addEventListener('click', async () => {
    if (!confirm(`Delete "${entry.name}"? This cannot be undone.`)) return;
    const res = await send({ type: 'DELETE_ENTRY', id: entry.id });
    if (res.ok) {
      const entries = _state.entries.filter(e => e.id !== entry.id);
      render({ view: 'list', entries });
      showToast('🗑 Entry deleted');
    }
  });
}

// ══════════════════════════════════════════
//  ADD / EDIT ENTRY
// ══════════════════════════════════════════
function renderAddEntry() {
  const editing = _state.activeEntry;

  app().innerHTML = `
    <div class="vk-header">
      <button class="vk-back" id="a-back" style="font-size:20px;background:none;border:none;color:var(--accent);cursor:pointer;padding-right:6px;">‹</button>
      <span class="vk-brand">Vault<span>Key</span></span>
    </div>
    <div class="vk-form-wrap" style="padding-top:14px;">
      <div class="vk-form-title">${editing ? '✏️ Edit Login' : '＋ Add Login'}</div>

      <div class="vk-field">
        <label class="vk-label">Site name</label>
        <input class="vk-input" id="a-name" type="text" placeholder="e.g. GitHub" value="${esc(editing?.name||'')}" maxlength="60" autocomplete="off">
      </div>
      <div class="vk-field">
        <label class="vk-label">Website URL</label>
        <input class="vk-input" id="a-url" type="text" placeholder="e.g. github.com" value="${esc(editing?.url||'')}" autocomplete="off">
      </div>
      <div class="vk-field">
        <label class="vk-label">Username / Email</label>
        <input class="vk-input" id="a-user" type="text" placeholder="user@example.com" value="${esc(editing?.username||'')}" autocomplete="off">
      </div>
      <div class="vk-field">
        <label class="vk-label">Password</label>
        <div class="vk-input-wrap">
          <input class="vk-input vk-input-pw" id="a-pw" type="password" placeholder="Password…" value="${esc(editing?.password||'')}" autocomplete="new-password">
          <button class="vk-eye" id="a-eye">👁</button>
        </div>
        <div class="vk-strength-bar"><div class="vk-strength-fill" id="a-bar" style="width:0%"></div></div>
        <button class="vk-gen-btn" id="a-gen">⚡ Generate strong password</button>
      </div>
      <div class="vk-field">
        <label class="vk-label">Category</label>
        <select class="vk-input" id="a-cat" style="cursor:pointer;">
          ${['Login','Email','Banking','Social','Work','Other'].map(c =>
            `<option value="${c}" ${(editing?.category||'Login')===c?'selected':''}>${c}</option>`
          ).join('')}
        </select>
      </div>
      <div class="vk-field">
        <label class="vk-label">Notes (optional)</label>
        <textarea class="vk-input" id="a-notes" rows="2" style="resize:vertical;font-family:inherit;" placeholder="Any extra info…">${esc(editing?.notes||'')}</textarea>
      </div>
      <div class="vk-err" id="a-err"></div>
      <div class="vk-form-actions">
        <button class="vk-btn vk-btn-secondary" id="a-cancel">Cancel</button>
        <button class="vk-btn vk-btn-primary" id="a-save">${editing ? 'Save changes' : 'Save login'}</button>
      </div>
    </div>`;

  $('a-back').addEventListener('click', () => render({ view: 'list', activeEntry: null }));
  $('a-cancel').addEventListener('click', () => render({ view: 'list', activeEntry: null }));

  const pwIn = $('a-pw'), bar = $('a-bar');
  const updateBar = () => {
    const s = pwStrength(pwIn.value);
    bar.style.width = (s/4*100)+'%'; bar.style.background = strengthColor(s);
  };
  pwIn.addEventListener('input', updateBar);
  updateBar();

  $('a-eye').addEventListener('click', () => { pwIn.type = pwIn.type === 'password' ? 'text' : 'password'; });
  $('a-gen').addEventListener('click', () => {
    const pw = generatePassword();
    pwIn.type = 'text'; pwIn.value = pw; updateBar();
    showToast('⚡ Password generated');
  });

  // Auto-fill URL from active tab if empty
  if (!editing) {
    chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
      const tab = tabs[0];
      if (!tab) return;
      const urlIn = $('a-url'), nameIn = $('a-name');
      if (!urlIn.value && tab.url && !tab.url.startsWith('chrome')) {
        try {
          const u = new URL(tab.url);
          urlIn.value  = u.origin;
          if (!nameIn.value) nameIn.value = (tab.title || '').split(/[|–—\-]/)[0].trim() || u.hostname.replace(/^www\./,'');
        } catch { /* ignore */ }
      }
    });
  }

  $('a-save').addEventListener('click', async () => {
    const name = $('a-name').value.trim();
    const url  = $('a-url').value.trim();
    const user = $('a-user').value.trim();
    const pw   = pwIn.value;
    const cat  = $('a-cat').value;
    const notes = $('a-notes').value.trim();
    const errEl = $('a-err');

    if (!name) { errEl.textContent = 'Enter a site name.'; return; }
    if (!pw)   { errEl.textContent = 'Enter a password.'; return; }

    $('a-save').disabled = true; $('a-save').textContent = 'Saving…'; errEl.textContent = '';

    let res;
    if (editing) {
      res = await send({ type: 'UPDATE_ENTRY', entry: { ...editing, name, url, username: user, password: pw, category: cat, notes } });
    } else {
      res = await send({ type: 'SAVE_NEW_ENTRY', entry: { name, url, username: user, password: pw, category: cat, notes } });
    }

    if (!res || !res.ok) {
      $('a-err').textContent = res?.reason || 'Failed to save.';
      $('a-save').disabled = false; $('a-save').textContent = editing ? 'Save changes' : 'Save login';
      return;
    }

    // Refresh entries from session
    const all = await send({ type: 'GET_ALL_ENTRIES' });
    render({ view: 'list', entries: all.entries || [], meta: all.meta || {}, activeEntry: null });
    showToast(editing ? '✅ Login updated' : '🔐 Login saved');
  });
}

// ══════════════════════════════════════════
//  IMPORT / EXPORT
// ══════════════════════════════════════════
function renderIO() {
  app().innerHTML = `
    <div class="vk-header">
      <button class="vk-back" id="io-back" style="font-size:20px;background:none;border:none;color:var(--accent);cursor:pointer;padding-right:6px;">‹</button>
      <span class="vk-brand">Vault<span>Key</span> <span style="color:var(--muted);font-weight:400;font-size:12px;">Backup</span></span>
    </div>
    <div class="vk-io-panel">

      <!-- EXPORT -->
      <div class="vk-io-card">
        <div class="vk-io-card-title">📤 Export vault</div>
        <div class="vk-io-card-sub">
          Downloads your vault as an encrypted <code style="color:var(--accent)">.vaultkey</code> file.
          All data stays AES-256 encrypted — your master password is <b>never stored</b> in the file.
          Use this backup to restore on another device.
        </div>
        <button class="vk-btn vk-btn-primary" id="io-export" style="width:100%;">⬇ Download backup</button>
        <div class="vk-io-result" id="io-export-result"></div>
      </div>

      <!-- IMPORT -->
      <div class="vk-io-card">
        <div class="vk-io-card-title">📥 Import vault</div>
        <div class="vk-io-card-sub">
          Load a <code style="color:var(--accent)">.vaultkey</code> backup from another device.
          Entries are <b>merged</b> into your current vault — existing logins are never overwritten.
          You need the password that was used to <em>create</em> the backup file.
        </div>

        <div class="vk-field" style="margin-bottom:10px;">
          <label class="vk-label">Backup file password</label>
          <div class="vk-input-wrap">
            <input class="vk-input vk-input-pw" id="io-imp-pw" type="password" placeholder="Password for the backup file…" autocomplete="off">
            <button class="vk-eye" id="io-imp-eye">👁</button>
          </div>
        </div>

        <button class="vk-btn vk-btn-secondary" id="io-import" style="width:100%;">📂 Choose .vaultkey file…</button>
        <div class="vk-io-result" id="io-import-result"></div>
      </div>

      <div style="font-size:10px;color:var(--faint);line-height:1.6;text-align:center;padding:0 4px 8px;">
        VaultKey never uploads your data. All encryption and decryption happens locally in your browser.
      </div>
    </div>`;

  $('io-back').addEventListener('click', () => render({ view: 'list' }));

  $('io-imp-eye').addEventListener('click', () => {
    const inp = $('io-imp-pw');
    inp.type = inp.type === 'password' ? 'text' : 'password';
  });

  // ── EXPORT ──
  $('io-export').addEventListener('click', async () => {
    const res = await send({ type: 'EXPORT_VAULT' });
    const resultEl = $('io-export-result');
    if (!res.ok) {
      resultEl.textContent = 'No vault to export.';
      resultEl.className = 'vk-io-result err';
      return;
    }
    const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    const date = new Date().toISOString().slice(0,10);
    a.href = url; a.download = `vaultkey-backup-${date}.vaultkey`;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
    resultEl.textContent = '✅ Backup downloaded successfully!';
    resultEl.className = 'vk-io-result ok';
  });

  // ── IMPORT ──
  $('io-import').addEventListener('click', () => {
    const pw = $('io-imp-pw').value;
    const resultEl = $('io-import-result');
    if (!pw) {
      resultEl.textContent = 'Enter the backup file\'s password first.';
      resultEl.className = 'vk-io-result err';
      return;
    }
    importVaultFile(true, pw, resultEl);
  });
}

// ── File picker + import logic ──
function importVaultFile(isMerge, password, resultEl) {
  const input = $('import-file-input');
  input.value = '';
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;

    let blob;
    try {
      const text = await file.text();
      blob = JSON.parse(text);
    } catch {
      if (resultEl) { resultEl.textContent = '✕ Could not read file — is it a valid .vaultkey backup?'; resultEl.className = 'vk-io-result err'; }
      else showToast('✕ Invalid file');
      return;
    }

    if (!blob.ct || !blob.salt || !blob.iv) {
      if (resultEl) { resultEl.textContent = '✕ File format not recognised.'; resultEl.className = 'vk-io-result err'; }
      else showToast('✕ Invalid file format');
      return;
    }

    if (isMerge) {
      // Merge into current vault
      const res = await send({ type: 'IMPORT_VAULT', blob, password });
      if (!res.ok) {
        if (resultEl) { resultEl.textContent = '✕ Wrong password or corrupted file.'; resultEl.className = 'vk-io-result err'; }
        return;
      }
      if (resultEl) {
        resultEl.textContent = `✅ Import complete — ${res.added} new login${res.added!==1?'s':''} added, ${res.skipped} already existed.`;
        resultEl.className = 'vk-io-result ok';
      }
      // Refresh state
      const all = await send({ type: 'GET_ALL_ENTRIES' });
      _state.entries = all.entries || [];
    } else {
      // First-time setup: import as new vault
      // Show the unlock screen with the imported vault loaded
      const pw = password || prompt('Enter the password for this backup file:');
      if (!pw) return;
      const res = await send({ type: 'IMPORT_VAULT', blob, password: pw });
      if (!res.ok) {
        showToast('✕ Wrong password or corrupted file'); return;
      }
      const all = await send({ type: 'GET_ALL_ENTRIES' });
      render({ view: 'list', entries: all.entries || [], meta: all.meta || {} });
      showToast(`✅ Vault imported — ${res.added} login${res.added!==1?'s':''} loaded`);
    }
  };
  input.click();
}

// ══════════════════════════════════════════
//  CRYPTO (popup-side, only used for setup)
// ══════════════════════════════════════════
const PBKDF2_ITERS = 600_000; // NIST SP 800-132 recommendation for PBKDF2-SHA256
const b64  = buf => btoa(String.fromCharCode(...buf));

async function deriveKey(password, salt) {
  const enc = new TextEncoder();
  const km  = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name:'PBKDF2', salt, iterations: PBKDF2_ITERS, hash:'SHA-256' },
    km, { name:'AES-GCM', length:256 }, false, ['encrypt','decrypt']
  );
}

async function encryptAndSave(data, password) {
  try {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv   = crypto.getRandomValues(new Uint8Array(12));
    const key  = await deriveKey(password, salt);
    const ct   = await crypto.subtle.encrypt({ name:'AES-GCM', iv }, key,
      new TextEncoder().encode(JSON.stringify(data)));
    const enc  = { salt:b64(salt), iv:b64(iv), ct:b64(new Uint8Array(ct)), iters:PBKDF2_ITERS, v:1 };
    const res  = await send({ type:'SAVE_ENCRYPTED', data: enc });
    return res.ok ? enc : null;
  } catch { return null; }
}
