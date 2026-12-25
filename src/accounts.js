// language: JavaScript (ESM), file: src/accounts.js, runtime: Node.js 22+
// إدارة عدة حسابات واتساب مرتبطة (كل حساب له جلسة مستقلة) + تشغيل الأوامر لكل حساب.
import fs from 'node:fs';
import path from 'node:path';
import pino from 'pino';
import {
  makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestWaWebVersion,
  normalizeMessageContent,
  jidNormalizedUser,
  Browsers,
} from '@whiskeysockets/baileys';

import {
  AUTH_DIR,
  DATA_DIR,
  DEFAULT_COUNTRY_CODE,
  EXTRA_OWNERS,
  ROOT_DIR,
} from './config.js';
import {
  parsePhone,
  parseCommand,
  extractMessageText,
  extractReplyInfo,
  isBroadcastJid,
  jidToDigits,
} from './util.js';
import { rememberName, rememberViewOnce, preloadViewOnce } from './store.js';
import { commands } from './commands/index.js';
import { makeFlowKey, handlePendingInput } from './sendflow.js';
import { rememberMessage, handleMessageUpdate } from './history.js';
import { runtime, markConnected, markDisconnected, markMessage, markCommand } from './runtime.js';
import { detectAccountMode, detectAccountModeForPhone } from './whatsapp-apps.js';
import { localizePayload, localizeText, toEnglish, tr } from './i18n.js';

const ACCOUNTS_DIR = path.join(DATA_DIR, 'accounts');
const ACCOUNTS_FILE = path.join(DATA_DIR, 'accounts.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const PAIR_MODE = (process.env.WA_PAIR_MODE || 'code').toLowerCase();
const SENT_TTL_MS = 10 * 60 * 1000;
const SENT_MAX = 200000;
const RECONNECT_BASE = 2500;
const RECONNECT_MAX = 20000;
const STARTUP_TIMEOUT_MS = 45000;
const PAIR_TIMEOUT_MS = 25000;
const WATCHDOG_MS = 30000;

fs.mkdirSync(ACCOUNTS_DIR, { recursive: true });

function phoneLabel(a) {
  return a.phone ? `+${a.phone}` : a.id;
}

function freshRuntime(meta, authDir) {
  return {
    ...meta,
    authDir,
    sock: null,
    state: null,
    saveCreds: null,
    status: 'starting',
    pairCode: null,
    codeAt: null,
    pairRequested: false,
    pairPending: false,
    pairAttempted: false,
    lastError: null,
    reconnectDelay: RECONNECT_BASE,
    reconnectCount: 0,
    reconnectTimer: null,
    autoPairTimer: null,
    autoPairPaused: false,
    pairTriedModes: [],
    modeOverride: null,
    starting: false,
    startingAt: 0,
    removed: false,
    sentIds: new Map(),
  };
}

function loadSettings() {
  try {
    if (fs.existsSync(SETTINGS_FILE)) return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
  } catch {}
  return {};
}

function loadMeta() {
  try {
    if (fs.existsSync(ACCOUNTS_FILE)) {
      const data = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, 'utf8'));
      if (Array.isArray(data?.accounts)) return data.accounts;
    }
  } catch (err) {
    console.warn(`[accounts] Failed to read accounts.json: ${err?.message || err}`);
  }
  return [];
}

function saveMeta(accounts) {
  try {
    const tmp = ACCOUNTS_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ accounts }, null, 2));
    fs.renameSync(tmp, ACCOUNTS_FILE);
  } catch (err) {
    console.warn(`[accounts] Failed to save accounts.json: ${err?.message || err}`);
  }
}

function randomId() {
  return `acc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function accountModeOf(value) {
  const v = String(value || '').toLowerCase();
  if (v === 'smb' || v === 'personal') return v;
  return 'auto';
}

function browserFor(mode) {
  if (process.env.WA_BROWSER === 'web') return Browsers.macOS('Chrome');
  return mode === 'smb' ? ['Chrome', 'SMB_ANDROID', '15'] : ['Chrome', 'Android', '15'];
}

function browserLabelFor(mode) {
  if (process.env.WA_BROWSER === 'web') return 'Web';
  return mode === 'smb' ? 'Android Business (SMB)' : 'Android';
}

function unwrapContent(message) {
  let content = message;
  for (let i = 0; i < 5 && content; i++) {
    if (content.deviceSentMessage?.message) {
      content = content.deviceSentMessage.message;
      continue;
    }
    if (content.ephemeralMessage?.message) {
      content = content.ephemeralMessage.message;
      continue;
    }
    break;
  }
  try {
    return normalizeMessageContent(content);
  } catch {
    return content;
  }
}

function publicAccount(a) {
  return {
    id: a.id,
    phone: a.phone || null,
    name: a.name || null,
    label: a.label || null,
    accountMode: a.accountMode,
    resolvedMode: a.resolvedMode || null,
    status: a.status,
    code: a.pairCode || null,
    codeAt: a.codeAt || null,
    error: a.lastError ? localizeText(a.lastError) : null,
    createdAt: a.createdAt,
    connectedAt: a.connectedAt || null,
    reconnectCount: a.reconnectCount || 0,
  };
}

class AccountManager {
  constructor() {
    this.accounts = new Map();
    this.versionPromise = null;
    this.initialized = false;
    this.watchdog = null;
  }

  async getVersion() {
    if (!this.versionPromise) {
      this.versionPromise = (async () => {
        try {
          const res = await Promise.race([
            fetchLatestWaWebVersion().catch(() => null),
            new Promise((resolve) => {
              const timer = setTimeout(() => resolve(null), 4000);
              if (timer.unref) timer.unref();
            }),
          ]);
          if (res?.version && !res.error) return res.version;
        } catch {}
        return null;
      })();
    }
    return this.versionPromise;
  }

  updateRuntimeCounts() {
    runtime.accountsTotal = this.accounts.size;
    runtime.accountsConnected = [...this.accounts.values()].filter((a) => a.status === 'connected').length;
  }

  async init() {
    if (this.initialized) return;
    this.initialized = true;

    const stored = loadMeta();
    for (const meta of stored) {
      const authDir = path.resolve(ROOT_DIR, meta.authDir || path.join('data', 'accounts', meta.id));
      this.accounts.set(meta.id, freshRuntime(meta, authDir));
    }

    // ترحيل الجلسة القديمة auth_info لو مفيش accounts.json
    if (!this.accounts.size && fs.existsSync(path.join(AUTH_DIR, 'creds.json'))) {
      const settings = loadSettings();
      const phone = parsePhone(process.env.WA_PHONE || settings.phone || '', DEFAULT_COUNTRY_CODE);
      const id = 'main';
      const meta = {
        id,
        phone: phone || null,
        name: null,
        label: 'الحساب الأساسي',
        authDir: path.relative(ROOT_DIR, AUTH_DIR),
        accountMode: accountModeOf(process.env.WA_ACCOUNT),
        createdAt: Date.now(),
      };
      this.accounts.set(id, freshRuntime(meta, AUTH_DIR));
    }

    // لو مفيش جلسة ولا حسابات وعندنا WA_PHONE، نضيف حساب جديد تلقائياً
    if (!this.accounts.size && process.env.WA_PHONE) {
      const phone = parsePhone(process.env.WA_PHONE, DEFAULT_COUNTRY_CODE);
      if (phone) await this.addAccount({ phone, accountMode: process.env.WA_ACCOUNT });
    }

    this.save();
    this.updateRuntimeCounts();
    for (const a of this.accounts.values()) {
      void this.startAccount(a.id);
    }
    if (this.accounts.size) {
      console.log(`[accounts] Starting ${this.accounts.size} linked account(s)`);
    }
    if (!this.watchdog) {
      this.watchdog = setInterval(() => this.watchdogTick(), WATCHDOG_MS);
      if (this.watchdog.unref) this.watchdog.unref();
    }
  }

  async shutdown() {
    if (this.watchdog) {
      clearInterval(this.watchdog);
      this.watchdog = null;
    }
    for (const a of this.accounts.values()) {
      if (a.reconnectTimer) {
        clearTimeout(a.reconnectTimer);
        a.reconnectTimer = null;
      }
      if (a.autoPairTimer) {
        clearTimeout(a.autoPairTimer);
        a.autoPairTimer = null;
      }
      await this.disposeSocket(a);
    }
  }

  watchdogTick() {
    const now = Date.now();
    for (const a of this.accounts.values()) {
      if (a.removed || a.status === 'connected' || a.status === 'logged_out' || a.status === 'removing') continue;
      if (a.starting && !a.pairCode && !a.pairPending && !a.autoPairPaused && a.startingAt && now - a.startingAt > STARTUP_TIMEOUT_MS) {
        console.warn(`[accounts] Watchdog: startup timed out for ${phoneLabel(a)} — restarting`);
        a.starting = false;
        void this.restartAccount(a);
        continue;
      }
      if (!a.starting && !a.reconnectTimer && a.status !== 'pairing' && a.status !== 'connecting') {
        this.scheduleReconnect(a);
      }
    }
  }

  save() {
    saveMeta([...this.accounts.values()].map((a) => ({
      id: a.id,
      phone: a.phone || null,
      name: a.name || null,
      label: a.label || null,
      authDir: path.relative(ROOT_DIR, a.authDir),
      accountMode: a.accountMode,
      createdAt: a.createdAt,
    })));
  }

  list() {
    return [...this.accounts.values()]
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      .map(publicAccount);
  }

  getPublic(id) {
    const a = this.accounts.get(id);
    return a ? publicAccount(a) : null;
  }

  async addAccount({ phone, accountMode, label } = {}) {
    const parsed = parsePhone(phone, DEFAULT_COUNTRY_CODE);
    if (!parsed) {
      const err = new Error(tr('رقم غير صالح. اكتبه بصيغة دولية أو محلي يبدأ بـ 0.', 'Invalid number. Use an international format or a local number starting with 0.'));
      err.statusCode = 400;
      throw err;
    }
    const mode = accountModeOf(accountMode);

    const existing = [...this.accounts.values()].find((a) => a.phone === parsed);
    if (existing) {
      if (existing.status !== 'connected' && !existing.starting) void this.startAccount(existing.id);
      return publicAccount(existing);
    }

    const id = randomId();
    const authDir = path.join(ACCOUNTS_DIR, id);
    const meta = {
      id,
      phone: parsed,
      name: null,
      label: label || null,
      authDir,
      accountMode: mode,
      createdAt: Date.now(),
    };
    this.accounts.set(id, freshRuntime(meta, authDir));
    this.save();
    this.updateRuntimeCounts();
    void this.startAccount(id);
    return publicAccount(this.accounts.get(id));
  }

  async setAccountMode(id, accountMode) {
    const a = this.accounts.get(id);
    if (!a) {
      const err = new Error(tr('الحساب مش موجود', 'Account not found'));
      err.statusCode = 404;
      throw err;
    }
    if (a.status === 'connected' || a.state?.creds?.registered) {
      const err = new Error(tr('الحساب متصل — افك الربط الأول قبل تغيير النوع.', 'Account is connected — unlink it before changing the type.'));
      err.statusCode = 409;
      throw err;
    }
    a.accountMode = accountModeOf(accountMode);
    a.resolvedMode = null;
    a.modeOverride = null;
    a.lastError = null;
    this.resetPairingState(a);
    this.save();
    console.log(`[accounts] Account type for ${phoneLabel(a)} set to ${a.accountMode}`);
    await this.restartAccount(a);
    return publicAccount(a);
  }

  resetPairingState(a) {
    if (a.autoPairTimer) {
      clearTimeout(a.autoPairTimer);
      a.autoPairTimer = null;
    }
    a.pairCode = null;
    a.codeAt = null;
    a.pairRequested = false;
    a.pairPending = false;
    a.pairAttempted = false;
    a.autoPairPaused = false;
    a.pairTriedModes = [];
  }

  async resolveMode(a) {
    if (a.accountMode === 'personal' || a.accountMode === 'smb') return a.accountMode;
    if (a.modeOverride === 'personal' || a.modeOverride === 'smb') return a.modeOverride;
    try {
      if (a.phone) return await detectAccountModeForPhone(a.phone);
      return await detectAccountMode();
    } catch {
      return 'personal';
    }
  }

  async disposeSocket(a) {
    const sock = a.sock;
    a.sock = null;
    if (!sock) return;
    try { sock.ev.removeAllListeners('connection.update'); } catch {}
    try { sock.ev.removeAllListeners('messages.upsert'); } catch {}
    try { sock.ev.removeAllListeners('messages.update'); } catch {}
    try { sock.ev.removeAllListeners('creds.update'); } catch {}
    try { if (typeof sock.end === 'function') await sock.end(undefined); } catch {}
  }

  async restartAccount(a) {
    if (a.reconnectTimer) {
      clearTimeout(a.reconnectTimer);
      a.reconnectTimer = null;
    }
    if (a.autoPairTimer) {
      clearTimeout(a.autoPairTimer);
      a.autoPairTimer = null;
    }
    a.starting = false;
    await this.disposeSocket(a);
    if (!a.removed) await this.startAccount(a.id);
  }

  async startAccount(id) {
    const a = this.accounts.get(id);
    if (!a || a.removed || a.starting) return;
    a.starting = true;
    a.startingAt = Date.now();
    a.status = 'starting';
    if (a.reconnectTimer) {
      clearTimeout(a.reconnectTimer);
      a.reconnectTimer = null;
    }
    await this.disposeSocket(a);

    try {
      fs.mkdirSync(a.authDir, { recursive: true });
      const { state, saveCreds } = await useMultiFileAuthState(a.authDir);
      a.state = state;
      a.saveCreds = saveCreds;
      const version = await this.getVersion();
      const mode = await this.resolveMode(a);
      a.resolvedMode = mode;

      const sock = makeWASocket({
        auth: state,
        logger: pino({ level: 'silent' }),
        printQRInTerminal: false,
        markOnlineOnConnect: false,
        syncFullHistory: false,
        connectTimeoutMs: 30000,
        keepAliveIntervalMs: 20000,
        defaultQueryTimeoutMs: 60000,
        retryRequestDelayMs: 500,
        maxMsgRetryCount: 5,
        browser: browserFor(mode),
        ...(version ? { version } : {}),
      });
      a.sock = sock;
      a.status = 'connecting';

      sock.ev.on('creds.update', () => {
        Promise.resolve(saveCreds()).catch((err) => {
          console.warn(`[accounts] Failed to save credentials for ${phoneLabel(a)}: ${err?.message || err}`);
        });
      });
      sock.ev.on('messages.upsert', (update) => {
        if (a.sock !== sock) return;
        this.onUpsert(a, update);
      });
      sock.ev.on('messages.update', (updates) => {
        if (a.sock !== sock) return;
        this.onUpdate(a, updates);
      });
      sock.ev.on('connection.update', (update) => {
        if (a.sock !== sock) return;
        void this.onConnectionUpdate(a, update).catch((err) => {
          console.warn(`[accounts] Connection handler error for ${phoneLabel(a)}: ${err?.message || err}`);
        });
      });
      console.log(`[accounts] Connecting ${phoneLabel(a)} (${browserLabelFor(mode)})`);
    } catch (err) {
      a.starting = false;
      a.status = 'error';
      a.lastError = err?.message || String(err);
      console.warn(`[accounts] Failed to start ${phoneLabel(a)}: ${toEnglish(String(a.lastError || ''))}`);
      this.scheduleReconnect(a);
    }
  }

  scheduleReconnect(a, delayMs) {
    if (a.removed || a.status === 'logged_out') return;
    if (a.reconnectTimer) return;
    a.reconnectDelay = Math.min((a.reconnectDelay || RECONNECT_BASE) * 2, RECONNECT_MAX);
    const delay = delayMs ?? a.reconnectDelay;
    a.reconnectCount = (a.reconnectCount || 0) + 1;
    console.log(`[accounts] Reconnecting ${phoneLabel(a)} in ${Math.max(1, Math.round(delay / 1000))}s`);
    a.reconnectTimer = setTimeout(() => {
      a.reconnectTimer = null;
      if (!a.removed) void this.startAccount(a.id);
    }, delay);
  }

  maybeAutoPair(a, delay = 600) {
    if (!a || a.removed || a.autoPairPaused || PAIR_MODE === 'qr') return;
    if (a.status === 'connected' || a.state?.creds?.registered) return;
    if (a.pairRequested || a.pairPending || a.autoPairTimer) return;
    a.autoPairTimer = setTimeout(() => {
      a.autoPairTimer = null;
      if (a.removed || a.autoPairPaused || a.status === 'connected' || a.state?.creds?.registered) return;
      if (a.pairRequested || a.pairPending) return;
      void this.requestCode(a.id).catch((err) => {
        console.warn(`[accounts] Pairing code request failed for ${phoneLabel(a)}: ${err?.message || err}`);
      });
    }, delay);
  }

  async requestCode(id, { manual = false } = {}) {
    const a = this.accounts.get(id);
    if (!a) throw new Error(tr('الحساب مش موجود', 'Account not found'));
    if (a.status === 'connected' || a.state?.creds?.registered) {
      return { code: null, connected: true };
    }
    if (!a.sock) {
      a.autoPairPaused = false;
      a.pairAttempted = false;
      a.lastError = null;
      if (!a.starting) {
        if (a.reconnectTimer) {
          clearTimeout(a.reconnectTimer);
          a.reconnectTimer = null;
        }
        void this.startAccount(id);
      }
      const err = new Error(tr('الحساب لسه بيبدأ — استنى ثانية وجرب تاني.', 'Account is still starting — wait a second and try again.'));
      err.statusCode = 409;
      throw err;
    }
    if (a.pairPending) return { code: a.pairCode || null, pending: true };
    if (a.pairRequested && a.pairCode && !manual) return { code: a.pairCode, pending: true };
    if (a.autoPairTimer) {
      clearTimeout(a.autoPairTimer);
      a.autoPairTimer = null;
    }
    const sock = a.sock;
    a.autoPairPaused = false;
    a.pairPending = true;
    a.pairRequested = true;
    a.pairAttempted = true;
    a.lastError = null;
    a.status = 'pairing';
    let timer = null;
    try {
      const code = await Promise.race([
        sock.requestPairingCode(a.phone),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(Object.assign(new Error('Pairing code request timed out'), { code: 'PAIR_TIMEOUT' })), PAIR_TIMEOUT_MS);
        }),
      ]).finally(() => clearTimeout(timer));
      a.pairPending = false;
      if (a.sock !== sock || a.removed) return { code: null, pending: true };
      a.pairCode = code;
      a.codeAt = Date.now();
      a.status = 'pairing';
      console.log(`[accounts] Pairing code for ${phoneLabel(a)}: ${code}`);
      return { code, pending: false };
    } catch (err) {
      timer && clearTimeout(timer);
      a.pairPending = false;
      a.pairRequested = false;
      a.pairCode = null;
      a.pairAttempted = false;
      a.status = 'error';
      const raw = err?.message || String(err);
      console.warn(`[accounts] Pairing code error for ${phoneLabel(a)}: ${raw}`);
      const isRate = /rate-overlimit|rate limit/i.test(raw);
      const isConn = /connection closed|timed out|not open|pair_timeout|closed/i.test(raw) || err?.code === 'PAIR_TIMEOUT';
      // Respect WhatsApp rate limits: do not auto-retry until the user asks for a new code.
      if (isRate) a.autoPairPaused = true;
      a.lastError = isRate
        ? 'واتساب رفض طلب الكود مؤقتاً (rate limit). استنى دقيقة وجرب تاني.'
        : isConn
          ? 'الاتصال اتقطع أثناء طلب الكود — جاري إعادة الاتصال وطلب كود جديد تلقائياً.'
          : raw;
      const e = new Error(localizeText(a.lastError));
      e.statusCode = isRate ? 429 : isConn ? 409 : 500;
      throw e;
    }
  }

  async onConnectionUpdate(a, update) {
    const { connection, lastDisconnect, qr } = update || {};

    if (qr) {
      this.maybeAutoPair(a, 150);
    }

    if (connection === 'connecting') {
      if (a.status !== 'pairing') a.status = 'connecting';
      this.maybeAutoPair(a, 2500);
    }

    if (connection === 'open') {
      a.starting = false;
      a.startingAt = 0;
      a.reconnectDelay = RECONNECT_BASE;
      a.status = 'connected';
      a.pairCode = null;
      a.codeAt = null;
      a.pairRequested = false;
      a.pairPending = false;
      a.pairAttempted = false;
      a.autoPairPaused = false;
      a.pairTriedModes = [];
      a.modeOverride = null;
      if (a.autoPairTimer) {
        clearTimeout(a.autoPairTimer);
        a.autoPairTimer = null;
      }
      a.lastError = null;
      a.connectedAt = Date.now();
      const me = a.sock?.user;
      if (me?.name) a.name = me.name;
      const digits = jidToDigits(me?.id);
      if (digits) a.phone = digits;
      this.save();
      this.updateRuntimeCounts();
      const mode = a.resolvedMode || a.accountMode;
      markConnected(a.phone, mode, browserLabelFor(mode));
      console.log(`[accounts] Connected: ${a.phone ? '+' + a.phone : a.id} (${browserLabelFor(mode)})`);
      return;
    }

    if (connection === 'close') {
      a.starting = false;
      a.startingAt = 0;
      a.sock = null;
      const status = lastDisconnect?.error?.output?.statusCode;
      const registered = Boolean(a.state?.creds?.registered);
      const wasPairing = Boolean(a.pairCode) || a.status === 'pairing' || (a.pairAttempted && !registered);
      const loggedOut = status === DisconnectReason.loggedOut;
      a.pairCode = null;
      a.codeAt = null;
      a.pairRequested = false;
      a.pairPending = false;
      if (a.autoPairTimer) {
        clearTimeout(a.autoPairTimer);
        a.autoPairTimer = null;
      }
      markDisconnected();

      if (wasPairing && !registered) {
        // Pairing attempt failed or timed out; try the other identity once when the type was auto-detected.
        a.pairAttempted = false;
        const currentMode = a.resolvedMode || (a.accountMode === 'smb' ? 'smb' : 'personal');
        const envForced = ['smb', 'personal'].includes(String(process.env.WA_ACCOUNT || '').toLowerCase());
        const canAutoFlip = a.accountMode === 'auto' && !envForced && !a.pairTriedModes.includes(currentMode);
        if (canAutoFlip) {
          a.pairTriedModes.push(currentMode);
          const nextMode = currentMode === 'smb' ? 'personal' : 'smb';
          a.modeOverride = nextMode;
          a.resolvedMode = nextMode;
          a.status = 'error';
          a.lastError = 'فشل الربط — جاري إعادة المحاولة تلقائياً بهوية الحساب التانية (شخصي/أعمال).';
          console.log(`[accounts] Pairing failed for ${phoneLabel(a)} as ${browserLabelFor(currentMode)} — retrying as ${browserLabelFor(nextMode)}`);
          this.updateRuntimeCounts();
          this.scheduleReconnect(a, 1500);
        } else {
          a.autoPairPaused = true;
          a.status = 'error';
          a.lastError = 'فشل الربط — غالباً نوع الحساب (شخصي/أعمال) مش متطابق. جرّب الكود تاني أو اختار النوع الصح من القائمة.';
          console.log(`[accounts] Pairing failed for ${phoneLabel(a)} (code: ${status ?? 'unknown'}) — waiting for manual retry`);
          this.updateRuntimeCounts();
          this.scheduleReconnect(a);
        }
        return;
      }

      if (loggedOut) {
        a.status = 'logged_out';
        a.lastError = 'الجهاز اتشال من واتساب — اعمل ربط جديد.';
        this.updateRuntimeCounts();
        console.log(`[accounts] Logged out ${phoneLabel(a)} (code: ${status ?? 'unknown'}) — session removed from WhatsApp`);
        return;
      }

      a.status = 'disconnected';
      a.lastError = null;
      this.updateRuntimeCounts();
      console.log(`[accounts] Disconnected ${phoneLabel(a)} (code: ${status ?? 'unknown'}) — reconnecting`);
      this.scheduleReconnect(a);
    }
  }

  onUpsert(a, update) {
    const { messages, type } = update || {};
    if (!Array.isArray(messages)) return;
    for (const msg of messages) {
      void this.handleSingleMessage(a, msg, type).catch((err) => {
        console.error(`[${a.id}] Message handling error:`, err?.message || err);
      });
    }
  }

  onUpdate(a, updates) {
    if (!Array.isArray(updates)) return;
    for (const item of updates) {
      try {
        handleMessageUpdate(item, a.sock);
      } catch (err) {
        console.warn(`[history] Failed to process update: ${err?.message || err}`);
      }
    }
  }

  trackSent(a, id) {
    if (!id) return;
    const now = Date.now();
    a.sentIds.set(id, now);
    if (a.sentIds.size > 2000) {
      for (const [k, t] of a.sentIds) {
        if (a.sentIds.size <= SENT_MAX && now - t < SENT_TTL_MS) break;
        a.sentIds.delete(k);
      }
    }
  }

  async handleSingleMessage(a, msg, upsertType) {
    if (!msg?.key?.remoteJid || !a.sock) return;
    const sock = a.sock;
    const rawChatJid = msg.key.remoteJid;
    const chatJid = jidNormalizedUser(rawChatJid);
    if (upsertType === 'notify') markMessage();

    if (!msg.message) return;

    if (!msg.key.fromMe && msg.pushName) {
      const sender = msg.key.participant || rawChatJid;
      const senderAlt = msg.key.participantAlt || msg.key.remoteJidAlt || null;
      rememberName(sender, msg.pushName, senderAlt);
    }

    if (!isBroadcastJid(chatJid)) {
      try {
        rememberMessage(msg, sock);
      } catch (err) {
        console.warn(`[history] Failed to record message: ${err?.message || err}`);
      }
      const record = rememberViewOnce(msg, sock, { notify: upsertType === 'notify' });
      if (record && !record.file && upsertType === 'notify') preloadViewOnce(record, sock);
    }

    if (upsertType !== 'notify') return;
    if (msg.key.fromMe && a.sentIds.has(msg.key.id)) return;
    if (isBroadcastJid(chatJid)) return;

    const senderRaw = msg.key.fromMe ? sock.user?.id : msg.key.participant || rawChatJid;
    const senderDigits =
      jidToDigits(msg.key.participantAlt || msg.key.remoteJidAlt || '') || jidToDigits(senderRaw || '');
    const isAllowed = msg.key.fromMe || (senderDigits && EXTRA_OWNERS.includes(senderDigits));
    if (!isAllowed) return;

    const content = unwrapContent(msg.message);
    const text = extractMessageText(content);

    const send = async (payload, options) => {
      const activeSock = a.sock || sock;
      const sent = await activeSock.sendMessage(chatJid, localizePayload(payload), options);
      if (sent?.key?.id) this.trackSent(a, sent.key.id);
      return sent;
    };

    const flowKey = `${a.id}|${makeFlowKey(chatJid, msg, senderDigits)}`;
    const consumed = await handlePendingInput({
      flowKey,
      msg,
      content,
      text,
      sock,
      getSock: () => a.sock,
      getStatus: () => a.status,
      send,
      trackSent: (id) => this.trackSent(a, id),
    });
    if (consumed) return;
    if (!text) return;

    const parsed = parseCommand(text, commands);
    if (!parsed) return;

    let phone = null;
    let arg = null;
    if (parsed.rest) {
      if (parsed.def.allowRawArg) arg = parsed.rest;
      else {
        phone = parsePhone(parsed.rest, DEFAULT_COUNTRY_CODE);
        if (!phone) return;
      }
    }

    const reply = extractReplyInfo(content);
    markCommand();
    const ctx = { sock, msg, chatJid, phone, arg, reply, send, flowKey, commands, accountId: a.id };
    console.log(
      `[${a.phone ? '+' + a.phone : a.id}] command: ${parsed.def.name}${phone ? ' -> +' + phone : arg ? ' -> ' + arg : reply ? ' -> reply' : ''} in ${chatJid}`
    );
    try {
      await parsed.def.run(ctx);
    } catch (err) {
      console.error(`[command:${parsed.def.name}]`, toEnglish(String(err?.message || err)));
      await send({ text: `⚠️ حصل خطأ: ${err?.message || err}` }, { quoted: msg }).catch(() => {});
    }
  }

  async removeAccount(id) {
    const a = this.accounts.get(id);
    if (!a) return false;
    a.removed = true;
    a.status = 'removing';
    if (a.reconnectTimer) {
      clearTimeout(a.reconnectTimer);
      a.reconnectTimer = null;
    }
    if (a.autoPairTimer) {
      clearTimeout(a.autoPairTimer);
      a.autoPairTimer = null;
    }
    await this.disposeSocket(a);
    try {
      if (a.authDir && fs.existsSync(a.authDir)) fs.rmSync(a.authDir, { recursive: true, force: true });
    } catch (err) {
      console.warn(`[accounts] Failed to remove session ${a.id}: ${err?.message || err}`);
    }
    this.accounts.delete(id);
    this.save();
    this.updateRuntimeCounts();
    console.log(`[accounts] Unlinked ${a.phone ? '+' + a.phone : a.id}`);
    return true;
  }

  async removeAll() {
    const ids = [...this.accounts.keys()];
    for (const id of ids) await this.removeAccount(id);
    return ids.length;
  }
}

export const manager = new AccountManager();
