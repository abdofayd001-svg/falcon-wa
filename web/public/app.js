// language: JavaScript, file: web/public/app.js
(() => {
  const page = document.body.dataset.page || 'home';
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const t = (key, vars) => (window.FalconI18n ? window.FalconI18n.t(key, vars) : key);
  const isArabic = () => !window.FalconI18n || window.FalconI18n.lang === 'ar';
  let toastTimer = null;
  let lastAccounts = [];
  let rootBusy = false;
  let rootLast = null;
  const THEME_KEY = 'falcon_theme';

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem(THEME_KEY, theme); } catch {}
    const btn = $('#btnTheme');
    if (btn) btn.innerHTML = theme === 'dark'
      ? '<svg viewBox="0 0 24 24" width="20" height="20"><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'
      : '<svg viewBox="0 0 24 24" width="20" height="20"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/></svg>';
  }

  function initTheme() {
    let theme = 'light';
    try { theme = localStorage.getItem(THEME_KEY) || 'light'; } catch {}
    applyTheme(theme === 'dark' ? 'dark' : 'light');
    $('#btnTheme')?.addEventListener('click', () => {
      applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    });
  }

  function toast(message, type = '') {
    const el = $('#toast');
    if (!el) return;
    el.textContent = message;
    el.className = `toast show ${type}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = `toast ${type}`; }, 3800);
  }

  async function api(path, options = {}) {
    const res = await fetch(path, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
    });
    let data = {};
    try { data = await res.json(); } catch {}
    if (!res.ok) {
      const err = new Error(data.error || `${t('status.error')} ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function fmtDuration(ms) {
    const total = Math.max(0, Math.floor((ms || 0) / 1000));
    const d = Math.floor(total / 86400);
    const h = Math.floor((total % 86400) / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const u = isArabic() ? { d: 'ي', h: 'س', m: 'د', s: 'ث' } : { d: 'd', h: 'h', m: 'm', s: 's' };
    const p = [];
    if (d) p.push(`${d} ${u.d}`);
    if (h) p.push(`${h} ${u.h}`);
    if (m) p.push(`${m} ${u.m}`);
    if (!d && !h && (s || !p.length)) p.push(`${s} ${u.s}`);
    return p.join(' ');
  }

  function fmtDate(ts) {
    if (!ts) return '—';
    try {
      return new Date(ts).toLocaleString(isArabic() ? 'ar-EG' : 'en-US', { dateStyle: 'short', timeStyle: 'short' });
    } catch {
      return new Date(ts).toISOString();
    }
  }

  function statusInfo(status) {
    const map = {
      connected: [t('status.connected'), 'ok'],
      pairing: [t('status.pairing'), 'wait'],
      starting: [t('status.starting'), 'info'],
      connecting: [t('status.connecting'), 'info'],
      disconnected: [t('status.disconnected'), 'mute'],
      error: [t('status.error'), 'bad'],
      logged_out: [t('status.loggedOut'), 'bad'],
      removing: [t('status.removing'), 'mute'],
    };
    return map[status] || [status || t('status.unknown'), 'mute'];
  }

  function accountRow(a, compact = false) {
    const [label, cls] = statusInfo(a.status);
    const phone = a.phone ? `+${esc(a.phone)}` : '—';
    const modeLabel = a.resolvedMode === 'smb' || a.accountMode === 'smb'
      ? t('mode.business')
      : a.resolvedMode === 'personal' || a.accountMode === 'personal'
        ? t('mode.personal')
        : t('mode.auto');
    const name = esc(a.name || t('acc.unnamed'));
    const codeHtml = a.code
      ? `<div class="code-box">
           <div class="lbl">${esc(t('acc.pairingLabel'))}</div>
           <div class="code-value"><code>${esc(a.code)}</code><button class="btn small primary" data-action="copy" data-code="${esc(a.code)}">${esc(t('acc.copy'))}</button></div>
           <div class="hint">${esc(t('acc.pairingHint'))}</div>
         </div>`
      : '';
    const errorHtml = a.error && !a.code ? `<div class="hint" style="color:#ffb3c0">⚠️ ${esc(a.error)}</div>` : '';
    const actions = [];
    if (!compact) {
      if (!a.code && ['error', 'disconnected', 'starting', 'connecting'].includes(a.status)) {
        actions.push(`<button class="btn small" data-action="code" data-id="${esc(a.id)}">${esc(t('acc.requestCode'))}</button>`);
      }
      if (a.status === 'disconnected' || a.status === 'error') {
        actions.push(`<button class="btn small" data-action="reconnect" data-id="${esc(a.id)}">${esc(t('acc.reconnect'))}</button>`);
      }
      if (!['connected', 'logged_out', 'removing'].includes(a.status)) {
        const mode = a.accountMode || 'auto';
        actions.push(`<select class="input mode-select" data-action="mode" data-id="${esc(a.id)}" title="${esc(t('acc.modeTitle'))}">
          <option value="auto"${mode === 'auto' ? ' selected' : ''}>${esc(t('mode.auto'))}</option>
          <option value="personal"${mode === 'personal' ? ' selected' : ''}>${esc(t('mode.personal'))}</option>
          <option value="smb"${mode === 'smb' ? ' selected' : ''}>${esc(t('mode.business'))}</option>
        </select>`);
      }
      actions.push(`<button class="btn small danger" data-action="unlink" data-id="${esc(a.id)}" data-phone="${phone}">${esc(t('acc.unlink'))}</button>`);
    }
    return `<div class="account-row">
      <div class="acc-main"><div class="avatar">${avatarOf(a)}</div><div style="min-width:0"><div class="acc-name">${name}</div><div class="acc-phone">${phone} · ${modeLabel}</div></div></div>
      <div class="acc-actions"><span class="badge ${cls}">${esc(label)}</span>${actions.join('')}</div>
      ${codeHtml}${errorHtml}
    </div>`;
  }

  function avatarOf(a) {
    const name = (a.name || '').trim();
    return name ? esc([...name][0] || 'F') : 'F';
  }

  function renderAccounts(accounts, target, compact = false) {
    const el = $(target);
    if (!el) return;
    if (!accounts.length) {
      el.innerHTML = `<div class="empty-state"><div class="big">🦅</div><b>${esc(t('empty.noAccounts'))}</b><div style="font-size:12px;margin-top:5px">${esc(t('empty.startHint'))}</div></div>`;
      return;
    }
    el.innerHTML = accounts.map((a) => accountRow(a, compact)).join('');
  }

  function renderRoot(root) {
    const card = $('#rootCard');
    const dot = $('#rootDot');
    const text = $('#rootText');
    const badge = $('#rootBadge');
    const checked = $('#rootChecked');
    if (!card || !dot || !text) return;
    const active = Boolean(root?.active);
    dot.className = `dot ${active ? 'on' : 'off'}`;
    text.textContent = active ? t('root.active') : t('root.off');
    if (badge) {
      badge.className = `badge ${active ? 'ok' : 'bad'}`;
      badge.textContent = active ? 'ROOT ACTIVE' : 'ROOT OFF';
    }
    if (checked) checked.textContent = `${t('root.lastCheck')}: ${fmtDate(root?.checkedAt || Date.now())}`;
    card.classList.toggle('root-ok', active);
    card.classList.toggle('root-bad', !active);
    if (rootLast !== null && rootLast !== active) {
      toast(active ? t('root.toastOn') : t('root.toastOff'), active ? 'good' : 'bad');
    }
    rootLast = active;
  }

  async function loadRoot() {
    if (rootBusy) return;
    rootBusy = true;
    try {
      const data = await api('/api/root');
      renderRoot(data.root);
    } catch (err) {
      renderRoot({ active: false, error: err.message, checkedAt: Date.now() });
    } finally {
      rootBusy = false;
    }
  }

  function updateConn(status) {
    const dot = $('#connDot');
    const text = $('#connText');
    if (!dot || !text) return;
    const total = status?.stats?.total ?? status?.accounts?.length ?? 0;
    const connected = status?.stats?.connected ?? 0;
    if (connected > 0) {
      dot.className = 'dot on';
      text.textContent = `${t('status.onlineShort')} · ${connected}/${total}`;
    } else if (total > 0) {
      dot.className = 'dot off';
      text.textContent = t('status.offline');
    } else {
      dot.className = 'dot';
      text.textContent = t('status.noNumbers');
    }
  }

  async function loadCommands() {
    const el = $('#homeCommands');
    if (!el) return;
    try {
      const data = await api('/api/commands');
      const cat = {
        account: t('cat.account'),
        media: t('cat.media'),
        messages: t('cat.messages'),
        send: t('cat.send'),
        admin: t('cat.admin'),
        tool: t('cat.tool'),
      };
      el.innerHTML = data.commands.map((c) => `<div class="cmd"><b>${esc(c.name)} <span style="color:#6f85a3;font-weight:400">· ${esc(cat[c.category] || '')}</span></b><small>${esc(c.description)}</small></div>`).join('');
    } catch {
      el.innerHTML = `<div class="empty-state">${esc(t('empty.commandsError'))}</div>`;
    }
  }

  async function loadHome() {
    try {
      const status = await api('/api/status');
      lastAccounts = status.accounts || [];
      updateConn(status);
      $('#statAccounts').textContent = status.stats.total;
      $('#statConnected').textContent = status.stats.connected;
      $('#statMessages').textContent = status.stats.messagesSeen;
      $('#statCommands').textContent = status.stats.commandsRun;
      renderAccounts(status.accounts.slice(0, 5), '#homeAccounts', true);
      const sys = $('#systemList');
      if (sys) {
        sys.innerHTML = `
          <div class="sys-row"><span>${esc(t('sys.toolName'))}</span><b>🦅 ${esc(status.bot.name)}</b></div>
          <div class="sys-row"><span>${esc(t('sys.version'))}</span><b>${esc(status.bot.version)}</b></div>
          <div class="sys-row"><span>${esc(t('sys.uptime'))}</span><b>${fmtDuration(status.bot.uptimeMs)}</b></div>
          <div class="sys-row"><span>${esc(t('sys.total'))}</span><b>${status.stats.total}</b></div>
          <div class="sys-row"><span>${esc(t('sys.online'))}</span><b style="color:#9df5cf">${status.stats.connected}</b></div>
          <div class="sys-row"><span>${esc(t('sys.seen'))}</span><b>${status.stats.messagesSeen}</b></div>
          <div class="sys-row"><span>${esc(t('sys.executed'))}</span><b>${status.stats.commandsRun}</b></div>
          <div class="sys-row"><span>${esc(t('sys.lastCommand'))}</span><b>${fmtDate(status.stats.lastCommandAt)}</b></div>`;
      }
      loadCommands();
    } catch (err) {
      toast(err.message, 'bad');
    }
  }

  async function loadNumbers({ silent = false } = {}) {
    try {
      const data = await api('/api/status');
      lastAccounts = data.accounts || [];
      updateConn(data);
      renderAccounts(data.accounts, '#accountsList');
      const notice = $('#newAccountNotice');
      if (notice) {
        const pairing = data.accounts.find((a) => a.status === 'pairing' && a.code);
        if (pairing) {
          const phone = pairing.phone ? `+${esc(pairing.phone)}` : '';
          notice.innerHTML = `<div class="notice">${esc(t('notice.codeReady', { phone }))}</div>`;
        } else {
          notice.innerHTML = '';
        }
      }
    } catch (err) {
      if (!silent) toast(err.message, 'bad');
    }
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast(t('toast.copied'), 'good');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); toast(t('toast.copied'), 'good'); }
      catch { toast(t('toast.copyFail'), 'bad'); }
      ta.remove();
    }
  }

  async function requestCode(id) {
    try {
      await api(`/api/accounts/${encodeURIComponent(id)}/code`, { method: 'POST', body: '{}' });
      toast(t('toast.codeRequested'), 'good');
      await loadNumbers();
    } catch (err) {
      toast(err.message, 'bad');
    }
  }

  async function reconnect(id) {
    try {
      await api(`/api/accounts/${encodeURIComponent(id)}/reconnect`, { method: 'POST', body: '{}' });
      toast(t('toast.reconnecting'));
      await loadNumbers();
    } catch (err) {
      toast(err.message, 'bad');
    }
  }

  async function unlink(id, phone) {
    if (!confirm(t('confirm.unlink', { phone: phone || t('acc.unnamed') }))) return;
    try {
      await api(`/api/accounts/${encodeURIComponent(id)}`, { method: 'DELETE' });
      toast(t('toast.unlinked'), 'good');
      await loadNumbers();
    } catch (err) {
      toast(err.message, 'bad');
    }
  }

  async function unlinkAll() {
    if (!lastAccounts.length) return toast(t('toast.noAccounts'));
    if (!confirm(t('confirm.unlinkAll', { count: lastAccounts.length }))) return;
    try {
      await api('/api/accounts', { method: 'DELETE' });
      toast(t('toast.unlinkedAll'), 'good');
      await loadNumbers();
    } catch (err) {
      toast(err.message, 'bad');
    }
  }

  function bindEvents() {
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;
      if (action === 'copy') copyText(btn.dataset.code || '');
      if (action === 'code') requestCode(btn.dataset.id);
      if (action === 'reconnect') reconnect(btn.dataset.id);
      if (action === 'unlink') unlink(btn.dataset.id, btn.dataset.phone);
    });

    document.addEventListener('change', async (e) => {
      const sel = e.target.closest('select[data-action="mode"]');
      if (!sel) return;
      const id = sel.dataset.id;
      const accountMode = sel.value;
      sel.disabled = true;
      try {
        await api(`/api/accounts/${encodeURIComponent(id)}/mode`, { method: 'POST', body: JSON.stringify({ accountMode }) });
        toast(t('toast.modeChanged'), 'good');
        await loadNumbers();
        setTimeout(() => loadNumbers({ silent: true }), 1800);
        setTimeout(() => loadNumbers({ silent: true }), 3500);
      } catch (err) {
        toast(err.message, 'bad');
        await loadNumbers();
      }
    });

    const form = $('#addForm');
    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const phone = $('#phoneInput')?.value.trim();
        const accountMode = $('#accountModeInput')?.value || 'auto';
        const btn = $('#addBtn');
        if (!phone) return toast(t('toast.enterPhone'), 'bad');
        btn.disabled = true;
        btn.textContent = t('toast.creating');
        try {
          const data = await api('/api/accounts', { method: 'POST', body: JSON.stringify({ phone, accountMode }) });
          $('#phoneInput').value = '';
          const modeSel = $('#accountModeInput');
          if (modeSel) modeSel.value = 'auto';
          toast(t('toast.created'), 'good');
          const notice = $('#newAccountNotice');
          if (notice) {
            const added = data.account?.phone ? `+${esc(data.account.phone)}` : (isArabic() ? 'الرقم' : 'The number');
            notice.innerHTML = `<div class="notice">${esc(t('notice.added', { phone: added }))}</div>`;
          }
          await loadNumbers();
          setTimeout(() => loadNumbers({ silent: true }), 1800);
          setTimeout(() => loadNumbers({ silent: true }), 4000);
        } catch (err) {
          toast(err.message, 'bad');
        } finally {
          btn.disabled = false;
          btn.textContent = t('numbers.addBtn');
        }
      });
    }

    $('#linkNumberBtn')?.addEventListener('click', (e) => { e.preventDefault(); location.href = '/numbers'; });
    $('#makerBtn')?.addEventListener('click', (e) => { e.preventDefault(); location.href = '/maker'; });
    $('#unlinkAllBtn')?.addEventListener('click', unlinkAll);
    $('#refreshBtn')?.addEventListener('click', () => loadNumbers());
  }

  function init() {
    initTheme();
    bindEvents();
    if (page === 'numbers') {
      loadNumbers();
      loadRoot();
      setInterval(() => loadNumbers({ silent: true }), 2500);
      setInterval(loadRoot, 2000);
    } else if (page === 'home') {
      loadHome();
      loadRoot();
      setInterval(loadHome, 5000);
      setInterval(loadRoot, 2000);
    } else {
      api('/api/status').then(updateConn).catch(() => {});
    }
  }

  init();
})();
