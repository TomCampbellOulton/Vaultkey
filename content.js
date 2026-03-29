// VaultKey Content Script
(function () {
  'use strict';
  if (window.__vaultKeyLoaded) return;
  window.__vaultKeyLoaded = true;

  // ══════════════════════════════════════════
  //  DOMAIN HELPERS
  // ══════════════════════════════════════════
  function getBaseDomain(hostname) {
    const h = (hostname || '').replace(/^www\./, '').toLowerCase();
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

  function entryMatchesCurrentSite(e) {
    if (!e.url) return false;
    try {
      let u = e.url;
      if (!u.startsWith('http')) u = 'https://' + u;
      return getBaseDomain(new URL(u).hostname) === getBaseDomain(location.hostname);
    } catch { return false; }
  }

  // ── Shadow DOM ──
  const host = document.createElement('div');
  host.id = '__vaultkey_root__';
  Object.assign(host.style, { all:'unset', position:'fixed', zIndex:'2147483647', pointerEvents:'none', top:'0', left:'0' });
  const shadow = host.attachShadow({ mode:'closed' });
  document.documentElement.appendChild(host);

  const style = document.createElement('style');
  style.textContent = `
    *, *::before, *::after { box-sizing:border-box; margin:0; padding:0; }

    .vk-dropdown {
      position:fixed; background:#111520;
      border:1px solid #2a3550; border-radius:10px;
      box-shadow:0 8px 40px rgba(0,0,0,0.7), 0 0 0 0.5px rgba(0,229,195,0.12);
      overflow:hidden; pointer-events:auto;
      min-width:240px; max-width:340px;
      font-family:-apple-system,'Segoe UI',Arial,sans-serif;
      animation:vk-drop 0.13s ease-out;
    }
    @keyframes vk-drop { from{opacity:0;transform:translateY(-5px)} to{opacity:1;transform:translateY(0)} }

    .vk-header {
      display:flex; align-items:center; gap:7px;
      padding:9px 12px 7px; border-bottom:1px solid #1f2740;
      background:#0e1220;
    }
    .vk-logo { font-size:14px; }
    .vk-title { font-size:11px; font-weight:700; letter-spacing:0.5px; color:#8a9bbf; flex:1; }
    .vk-hint  { font-size:10px; color:#3a4870; }

    .vk-item {
      display:flex; align-items:center; gap:10px;
      padding:10px 12px; cursor:pointer; transition:background 0.08s;
      border-bottom:1px solid #181e2e;
    }
    .vk-item:last-child { border-bottom:none; }
    .vk-item:hover, .vk-item.active { background:#1a2035; }

    .vk-avatar {
      width:34px; height:34px; border-radius:8px; flex-shrink:0;
      background:rgba(0,229,195,0.08); border:1px solid rgba(0,229,195,0.15);
      display:flex; align-items:center; justify-content:center; font-size:15px;
    }
    .vk-item-info { flex:1; min-width:0; }
    .vk-item-name { font-size:13px; font-weight:600; color:#e8edf8; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .vk-item-user { font-size:11px; color:#00e5c3; font-family:'Courier New',monospace; margin-top:2px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .vk-item-pw   { font-size:11px; color:#3a4870; margin-top:1px; }
    .vk-arrow { font-size:11px; color:#3a4870; flex-shrink:0; }
    .vk-item:hover .vk-arrow, .vk-item.active .vk-arrow { color:#00e5c3; }

    .vk-sep   { height:1px; background:#1f2740; }
    .vk-cat   { font-size:9px; color:#3a4870; text-transform:uppercase; letter-spacing:1px; padding:6px 12px 3px; }
    .vk-empty { padding:14px 12px; font-size:12px; color:#56678f; text-align:center; line-height:1.5; }

    .vk-unlock { padding:14px 14px 12px; }
    .vk-unlock-title {
      font-size:13px; font-weight:700; color:#e8edf8;
      margin-bottom:4px; display:flex; align-items:center; gap:6px;
    }
    .vk-unlock-sub { font-size:11px; color:#8a9bbf; margin-bottom:11px; line-height:1.5; }
    .vk-pw-row { position:relative; }
    .vk-pw-input {
      width:100%; background:#0e1220; border:1.5px solid #2a3550; border-radius:7px;
      color:#e8edf8; font-family:'Courier New',monospace; font-size:13px;
      padding:8px 36px 8px 10px; outline:none; transition:border-color 0.15s;
    }
    .vk-pw-input:focus { border-color:#00e5c3; }
    .vk-pw-input::placeholder { color:#3a4870; font-family:-apple-system,'Segoe UI',Arial,sans-serif; font-size:12px; }
    .vk-pw-eye {
      position:absolute; right:8px; top:50%; transform:translateY(-50%);
      background:none; border:none; cursor:pointer; color:#56678f; font-size:14px; padding:0;
      transition:color 0.15s;
    }
    .vk-pw-eye:hover { color:#8a9bbf; }
    .vk-unlock-actions { display:flex; gap:7px; margin-top:9px; }
    .vk-btn-unlock {
      flex:1; background:#00e5c3; color:#000; border:none; border-radius:7px;
      font-size:13px; font-weight:700; padding:8px; cursor:pointer; font-family:inherit;
      transition:background 0.15s;
    }
    .vk-btn-unlock:hover { background:#00c9aa; }
    .vk-btn-unlock:disabled { background:#1a4a43; color:#3a8a7a; cursor:not-allowed; }
    .vk-unlock-err { font-size:11px; color:#ff4d6d; margin-top:6px; min-height:14px; }
    .vk-no-vault {
      padding:14px 12px; font-size:12px; color:#8a9bbf; text-align:center; line-height:1.6;
    }
    .vk-no-vault b { color:#e8edf8; display:block; margin-bottom:3px; font-size:13px; }

    .vk-banner {
      position:fixed; top:14px; left:50%; transform:translateX(-50%);
      background:#111520; border:1px solid #2a3550; border-top:2.5px solid #f5a623;
      border-radius:12px; box-shadow:0 16px 56px rgba(0,0,0,0.75);
      pointer-events:auto; display:flex; align-items:center; gap:12px;
      padding:13px 16px; min-width:320px; max-width:480px;
      font-family:-apple-system,'Segoe UI',Arial,sans-serif;
      animation:vk-slide 0.22s cubic-bezier(0.34,1.56,0.64,1);
    }
    @keyframes vk-slide { from{opacity:0;transform:translateX(-50%) translateY(-18px)} to{opacity:1;transform:translateX(-50%) translateY(0)} }
    .vk-b-icon { font-size:22px; flex-shrink:0; }
    .vk-b-body { flex:1; min-width:0; }
    .vk-b-title { font-size:13px; font-weight:700; color:#e8edf8; margin-bottom:2px; }
    .vk-b-sub   { font-size:12px; color:#8a9bbf; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .vk-b-sub b { color:#00e5c3; font-family:'Courier New',monospace; font-weight:500; }
    .vk-b-acts  { display:flex; gap:7px; flex-shrink:0; }
    .vk-btn-save {
      background:#00e5c3; color:#000; border:none; border-radius:7px;
      font-size:12px; font-weight:700; padding:7px 14px; cursor:pointer; font-family:inherit; white-space:nowrap;
    }
    .vk-btn-save:hover { background:#00c9aa; }
    .vk-btn-no {
      background:none; color:#8a9bbf; border:1px solid #2a3550; border-radius:7px;
      font-size:12px; padding:7px 11px; cursor:pointer; font-family:inherit;
    }
    .vk-btn-no:hover { color:#e8edf8; }

    .vk-feedback {
      position:fixed; top:14px; left:50%; transform:translateX(-50%);
      background:#111520; border:1px solid rgba(0,229,195,0.35); border-radius:8px;
      padding:9px 18px; font-size:13px; color:#00e5c3; pointer-events:none;
      font-family:-apple-system,'Segoe UI',Arial,sans-serif;
      animation:vk-slide 0.2s cubic-bezier(0.34,1.56,0.64,1);
    }
  `;
  shadow.appendChild(style);

  // ── State ──
  let activeDropdown = null;
  let activeBanner   = null;
  let overDropdown   = false;
  let currentField   = null;
  let blurTimer      = null;
  const processedSubmits = new WeakSet();

  const esc      = s => String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const catEmoji = c => ({Login:'🌐',Email:'📧',Banking:'🏦',Social:'💬',Work:'💼',Other:'📦'}[c]||'🌐');

  // Visible: has non-zero dimensions AND is not explicitly hidden.
  // Deliberately more lenient than before — some sites render the password
  // field at opacity:0 or off-screen until the username is typed.
  const isVisible = el => {
    if (!el) return false;
    const s = window.getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  // Exists anywhere in the DOM and isn't display:none
  const isInDOM = el => {
    if (!el) return false;
    const s = window.getComputedStyle(el);
    return s.display !== 'none';
  };

  function closeDropdown() {
    if (activeDropdown) { activeDropdown.remove(); activeDropdown = null; }
  }

  function positionDropdown(field, dd) {
    const r  = field.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    const w  = Math.max(240, Math.min(340, r.width));
    let left = r.left;
    if (left + w > vw - 8) left = vw - w - 8;
    if (left < 8) left = 8;
    let top = r.bottom + 3;
    if (top + 280 > vh) top = Math.max(8, r.top - 280);
    dd.style.left     = left + 'px';
    dd.style.top      = top  + 'px';
    dd.style.minWidth = w    + 'px';
  }

  // ══════════════════════════════════════════
  //  FILL — scans the whole document so one
  //  click always fills both fields at once.
  //
  //  Handles three cases:
  //   1. Both fields visible → fill immediately
  //   2. Only username visible (multi-step form,
  //      e.g. Google / LinkedIn) → fill username,
  //      then watch for the password field to
  //      appear in the DOM and fill it then
  //   3. Framework inputs (React/Vue/Angular) →
  //      use the native prototype setter + a real
  //      InputEvent so the framework's onChange
  //      fires correctly
  // ══════════════════════════════════════════
  const USER_SELECTORS = [
    'input[type="email"]',
    'input[autocomplete*="username"]',
    'input[autocomplete*="email"]',
    'input[name*="user"]',
    'input[name*="email"]',
    'input[name*="login"]',
    'input[id*="user"]',
    'input[id*="email"]',
    'input[type="text"]',
  ];

  /**
   * Set a value on an input in a way that React, Vue, and Angular all notice.
   * Plain `el.value = x` bypasses the framework's internal state tracker;
   * using the native prototype setter + a real InputEvent fixes that.
   */
  function setNative(el, value) {
    // Use the native setter so React's synthetic event system notices the change
    const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
    if (nativeSetter && nativeSetter.set) {
      nativeSetter.set.call(el, value);
    } else {
      el.value = value;
    }

    // Fire the full sequence of events frameworks listen for:
    // focus → input (with inputType so React/Vue picks it up) → change → blur
    el.dispatchEvent(new FocusEvent('focus',  { bubbles: true }));
    el.dispatchEvent(new InputEvent('input',  { bubbles: true, cancelable: true, inputType: 'insertText', data: value }));
    el.dispatchEvent(new Event('change',      { bubbles: true }));
    el.dispatchEvent(new FocusEvent('blur',   { bubbles: true }));
  }

  /** Find the best visible username field on the page */
  function findUserField(exclude) {
    for (const sel of USER_SELECTORS) {
      const match = [...document.querySelectorAll(sel)]
        .find(f => f !== exclude && isVisible(f));
      if (match) return match;
    }
    return null;
  }

  /** Find the password field — prefer visible, fall back to any in DOM */
  function findPwField() {
    const all = [...document.querySelectorAll('input[type="password"]')];
    return all.find(isVisible) || all.find(isInDOM) || null;
  }

  function fillCredentials(entry) {
    const pwField   = findPwField();
    const userField = findUserField(pwField);

    // Fill whatever is available right now
    if (userField && entry.username) setNative(userField, entry.username);
    if (pwField   && entry.password) setNative(pwField,   entry.password);

    // If there was no password field yet (multi-step login flow),
    // watch the DOM for one to appear and fill it when it does.
    if (!pwField && entry.password) {
      let filled = false;
      const observer = new MutationObserver(() => {
        if (filled) return;
        const pw = findPwField();
        if (!pw) return;
        filled = true;
        observer.disconnect();
        // Small delay so the site's own JS has time to attach its listeners
        setTimeout(() => {
          setNative(pw, entry.password);
          pw.focus();
        }, 80);
      });
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['type', 'style', 'class', 'hidden'] });
      // Stop watching after 10 s to avoid a memory leak
      setTimeout(() => { filled = true; observer.disconnect(); }, 10_000);
    } else if (pwField) {
      // Move focus to the password field so the user can just hit Enter
      pwField.focus();
    }
  }

  // ══════════════════════════════════════════
  //  DROPDOWN
  // ══════════════════════════════════════════
  function showDropdown(field) {
    closeDropdown();
    currentField = field;

    chrome.runtime.sendMessage({ type:'HAS_VAULT' }, hasRes => {
      if (chrome.runtime.lastError || currentField !== field) return;
      if (!hasRes.exists) { buildDropdown(field, 'no_vault', null); return; }

      chrome.runtime.sendMessage({ type:'GET_ENTRIES', domain: location.hostname }, res => {
        if (chrome.runtime.lastError || currentField !== field) return;
        if (res.locked) buildDropdown(field, 'locked', null);
        else            buildDropdown(field, 'unlocked', res);
      });
    });
  }

  function buildDropdown(field, state, res) {
    const dd = document.createElement('div');
    dd.className = 'vk-dropdown';

    dd.addEventListener('mouseenter', () => { overDropdown = true; });
    dd.addEventListener('mouseleave', () => {
      overDropdown = false;
      if (document.activeElement !== field && !dd.contains(shadow.activeElement))
        setTimeout(closeDropdown, 80);
    });

    if (state === 'no_vault') {
      dd.innerHTML = `
        <div class="vk-header"><span class="vk-logo">🔐</span><span class="vk-title">VaultKey</span></div>
        <div class="vk-no-vault"><b>No vault yet</b>Click the 🔐 icon in your toolbar to create your password vault.</div>`;

    } else if (state === 'locked') {
      dd.innerHTML = `
        <div class="vk-header"><span class="vk-logo">🔐</span><span class="vk-title">VaultKey</span><span class="vk-hint">locked</span></div>
        <div class="vk-unlock">
          <div class="vk-unlock-title">🔒 Unlock to autofill</div>
          <div class="vk-unlock-sub">Enter your master password to fill this form.</div>
          <div class="vk-pw-row">
            <input class="vk-pw-input" type="password" placeholder="Master password…" id="vk-master-input" autocomplete="current-password">
            <button class="vk-pw-eye" id="vk-eye">👁</button>
          </div>
          <div class="vk-unlock-err" id="vk-err"></div>
          <div class="vk-unlock-actions">
            <button class="vk-btn-unlock" id="vk-unlock-btn">Unlock &amp; Fill</button>
          </div>
        </div>`;

      positionDropdown(field, dd);
      shadow.appendChild(dd);
      activeDropdown = dd;

      const input  = dd.querySelector('#vk-master-input');
      const btn    = dd.querySelector('#vk-unlock-btn');
      const errEl  = dd.querySelector('#vk-err');
      const eyeBtn = dd.querySelector('#vk-eye');

      input.addEventListener('mousedown', ev => ev.stopPropagation());
      input.addEventListener('click',     ev => ev.stopPropagation());
      eyeBtn.addEventListener('mousedown', ev => { ev.preventDefault(); ev.stopPropagation(); });
      eyeBtn.addEventListener('click', () => { input.type = input.type === 'password' ? 'text' : 'password'; input.focus(); });
      requestAnimationFrame(() => input.focus());

      const doUnlock = () => {
        const pw = input.value;
        if (!pw) { errEl.textContent = 'Enter your master password.'; return; }
        btn.disabled = true; btn.textContent = 'Unlocking…'; errEl.textContent = '';
        chrome.runtime.sendMessage({ type:'UNLOCK_VAULT', password:pw }, unlockRes => {
          if (chrome.runtime.lastError) {
            btn.disabled = false; btn.textContent = 'Unlock & Fill'; errEl.textContent = 'Extension error.'; return;
          }
          if (!unlockRes.ok) {
            btn.disabled = false; btn.textContent = 'Unlock & Fill';
            errEl.textContent = unlockRes.reason === 'no_vault' ? 'No vault found.' : '✕ Wrong password';
            input.value = ''; input.focus(); return;
          }
          closeDropdown();
          currentField = field;
          const matches = unlockRes.entries.filter(entryMatchesCurrentSite);
          buildDropdown(field, 'unlocked', { matches });
        });
      };

      btn.addEventListener('mousedown', ev => { ev.preventDefault(); ev.stopPropagation(); });
      btn.addEventListener('click', doUnlock);
      input.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); doUnlock(); } });
      input.addEventListener('focusin',  () => { overDropdown = true; });
      input.addEventListener('focusout', () => { setTimeout(() => { if (!overDropdown) closeDropdown(); }, 200); });
      return;

    } else {
      const matches = res.matches || [];
      const entryMap = {};
      let html = `<div class="vk-header"><span class="vk-logo">🔐</span><span class="vk-title">VaultKey</span><span class="vk-hint">click to fill</span></div>`;

      if (matches.length > 0) {
        matches.forEach(e => {
          entryMap[e.id] = e;
          html += `<div class="vk-item" data-id="${e.id}">
            <div class="vk-avatar">${catEmoji(e.category)}</div>
            <div class="vk-item-info">
              <div class="vk-item-name">${esc(e.name)}</div>
              <div class="vk-item-user">${esc(e.username||'—')}</div>
              <div class="vk-item-pw">••••••••</div>
            </div>
            <div class="vk-arrow">▸</div>
          </div>`;
        });
      } else {
        html += `<div class="vk-empty">No saved logins for this site.<br>Add one via the 🔐 toolbar icon.</div>`;
      }

      dd.innerHTML = html;

      dd.querySelectorAll('.vk-item[data-id]').forEach(item => {
        item.addEventListener('mousedown', ev => {
          ev.preventDefault(); ev.stopPropagation();
          const entry = entryMap[item.dataset.id];
          if (entry) fillCredentials(entry);
          overDropdown = false;
          closeDropdown();
        });
      });
    }

    positionDropdown(field, dd);
    shadow.appendChild(dd);
    activeDropdown = dd;
  }

  // ── Decide which fields should trigger the dropdown ──
  function isLoginField(el) {
    if (!el || el.tagName.toLowerCase() !== 'input') return false;
    const type = (el.type || 'text').toLowerCase();
    if (type === 'password' || type === 'email') return true;
    if (type === 'text') {
      const hay = [el.name, el.id, el.placeholder, el.autocomplete, el.getAttribute('aria-label')].join(' ').toLowerCase();
      return /user|email|login|account|phone|mobile/.test(hay);
    }
    return false;
  }

  document.addEventListener('focusin', e => {
    clearTimeout(blurTimer);
    const el = e.target;
    if (!isLoginField(el) || !isVisible(el)) return;
    if (activeDropdown && currentField === el) return;
    showDropdown(el);
  }, true);

  document.addEventListener('focusout', () => {
    if (!activeDropdown) return;
    clearTimeout(blurTimer);
    blurTimer = setTimeout(() => { if (!overDropdown) closeDropdown(); }, 220);
  }, true);

  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDropdown(); }, true);

  window.addEventListener('scroll', () => { if (activeDropdown && currentField) positionDropdown(currentField, activeDropdown); }, { passive:true });
  window.addEventListener('resize', () => { if (activeDropdown && currentField) positionDropdown(currentField, activeDropdown); }, { passive:true });

  // ══════════════════════════════════════════
  //  CREDENTIAL CAPTURE & AUTO-SAVE
  //  New logins → saved automatically with a toast
  //  Changed passwords → prompt the user first
  // ══════════════════════════════════════════
  function extractCreds(root) {
    const qs = s => root.querySelector ? root.querySelector(s) : document.querySelector(s);
    const pw = qs('input[type="password"]');
    if (!pw || !pw.value) return null;
    let userField = null;
    for (const sel of USER_SELECTORS) {
      const f = qs(sel);
      if (f && f !== pw && f.value) { userField = f; break; }
    }
    // Store just the origin (not the full path) as the canonical URL
    return { username: userField ? userField.value.trim() : '', password: pw.value, url: location.origin };
  }

  function getSiteName() {
    const og = document.querySelector('meta[property="og:site_name"]');
    if (og && og.content) return og.content;
    return (document.title||'').split(/[|–—\-]/)[0].trim() || location.hostname.replace(/^www\./, '');
  }

  function showFeedback(msg) {
    const fb = document.createElement('div');
    fb.className = 'vk-feedback'; fb.textContent = msg;
    shadow.appendChild(fb);
    setTimeout(() => fb.remove(), 3000);
  }

  function showUpdateBanner(creds, existingEntry) {
    if (activeBanner) activeBanner.remove();
    const banner = document.createElement('div');
    banner.className = 'vk-banner';
    banner.innerHTML = `
      <div class="vk-b-icon">🔄</div>
      <div class="vk-b-body">
        <div class="vk-b-title">Password changed?</div>
        <div class="vk-b-sub">Update <b>${esc(existingEntry.username||existingEntry.name)}</b> in VaultKey?</div>
      </div>
      <div class="vk-b-acts">
        <button class="vk-btn-save" id="vk-do">Update</button>
        <button class="vk-btn-no"   id="vk-no">Not now</button>
      </div>`;
    shadow.appendChild(banner);
    activeBanner = banner;
    banner.querySelector('#vk-do').addEventListener('click', () => {
      chrome.runtime.sendMessage({ type:'UPDATE_ENTRY_PASSWORD', id:existingEntry.id, password:creds.password }, () => {
        banner.remove(); activeBanner = null;
        showFeedback('✅ Password updated in VaultKey');
      });
    });
    banner.querySelector('#vk-no').addEventListener('click', () => { banner.remove(); activeBanner = null; });
    setTimeout(() => { if (activeBanner === banner) { banner.remove(); activeBanner = null; } }, 25000);
  }

  function handleSubmit(container) {
    setTimeout(() => {
      const creds = extractCreds(container);
      if (!creds || !creds.password) return;

      chrome.runtime.sendMessage({ type:'GET_ENTRIES', domain: location.hostname }, res => {
        if (chrome.runtime.lastError || !res || res.locked) return;

        const existing = (res.matches || []).find(e =>
          e.username && e.username.toLowerCase() === creds.username.toLowerCase()
        );

        if (existing) {
          // Already in vault — only ask if the password looks different
          if (existing.password !== creds.password) showUpdateBanner(creds, existing);
        } else {
          // New login — save silently and confirm with a brief toast
          chrome.runtime.sendMessage({ type:'SAVE_NEW_ENTRY', entry:{ ...creds, name: getSiteName() } }, saveRes => {
            if (saveRes && saveRes.ok) showFeedback('🔐 Login saved to VaultKey');
          });
        }
      });
    }, 500);
  }

  document.addEventListener('submit', e => {
    const form = e.target;
    if (processedSubmits.has(form) || !form.querySelector('input[type="password"]')) return;
    processedSubmits.add(form);
    handleSubmit(form);
  }, true);

  document.addEventListener('click', e => {
    const btn = e.target.closest('button,[type="submit"],[role="button"]');
    if (!btn) return;
    const text = (btn.textContent + btn.value + (btn.ariaLabel||'')).toLowerCase();
    if (!/sign.?in|log.?in|login|continue|next|submit|enter/.test(text)) return;
    const form = btn.closest('form') || document.body;
    const pw = form.querySelector ? form.querySelector('input[type="password"]') : document.querySelector('input[type="password"]');
    if (!pw || !pw.value || processedSubmits.has(btn)) return;
    processedSubmits.add(btn);
    handleSubmit(form.querySelector ? form : { querySelector: s => document.querySelector(s) });
  }, true);

})();
