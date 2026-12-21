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
import { localizePayload, localizeText, tr } from './i18n.js';

const ACCOUNTS_DIR = path.join(DATA_DIR, 'accounts');
const ACCOUNTS_FILE = path.join(DATA_DIR, 'accounts.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const PAIR_MODE = (process.env.WA_PAIR_MODE || 'code').toLowerCase();
const SENT_TTL_MS = 10 * 60 * 1000;
const SENT_MAX = 200000;
const RECONNECT_MAX = 30000;

fs.mkdirSync(ACCOUNTS_DIR, { recursive: true });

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
  }

  async getVersion() {
    if (!this.versionPromise) {
      this.versionPromise = (async () => {
        try {
          const res = await fetchLatestWaWebVersion();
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
      this.accounts.set(meta.id, {
        ...meta,
        authDir,
        sock: null,
        status: 'starting',
        pairCode: null,
        pairRequested: false,
        pairAttempted: false,
        lastError: null,
        reconnectDelay: 3000,
        reconnectCount: 0,
        starting: false,
        removed: false,
        sentIds: new Map(),
      });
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
      this.accounts.set(id, {
        ...meta,
        authDir: AUTH_DIR,
        sock: null,
        status: 'starting',
        pairCode: null,
        pairRequested: false,
        pairAttempted: false,
        lastError: null,
        reconnectDelay: 3000,
        reconnectCount: 0,
        starting: false,
        removed: false,
        sentIds: new Map(),
      });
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
    this.accounts.set(id, {
      ...meta,
      sock: null,
      status: 'starting',
      pairCode: null,
      pairRequested: false,
      pairAttempted: false,
      lastError: null,
      reconnectDelay: 3000,
      reconnectCount: 0,
      starting: false,
      removed: false,
      sentIds: new Map(),
    });
    this.save();
    this.updateRuntimeCounts();
    void this.startAccount(id);
    return publicAccount(this.accounts.get(id));
  }

  async resolveMode(a) {
    if (a.accountMode === 'personal' || a.accountMode === 'smb') return a.accountMode;
    try {
      if (a.phone) return await detectAccountModeForPhone(a.phone);
      return await detectAccountMode();
    } catch {
      return 'personal';
    }
  }

  async startAccount(id) {
    const a = this.accounts.get(id);
    if (!a || a.removed || a.starting) return;
    a.starting = true;
    a.status = 'starting';
    a.lastError = null;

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
        browser: browserFor(mode),
        ...(version ? { version } : {}),
      });
      a.sock = sock;
      a.status = 'connecting';

      sock.ev.on('creds.update', saveCreds);
      sock.ev.on('messages.upsert', (update) => this.onUpsert(a, update));
      sock.ev.on('messages.update', (updates) => this.onUpdate(a, updates));
      sock.ev.on('connection.update', (update) => this.onConnectionUpdate(a, update));
      console.log(`[accounts] Connecting ${a.phone ? '+' + a.phone : a.id} (${browserLabelFor(mode)})`);
    } catch (err) {
      a.starting = false;
      a.status = 'error';
      a.lastError = err?.message || String(err);
      console.warn(`[accounts] Failed to start ${a.phone ? '+' + a.phone : a.id}: ${a.lastError}`);
      this.scheduleReconnect(a);
    }
  }

  scheduleReconnect(a) {
    if (a.removed || a.status === 'logged_out') return;
    a.reconnectDelay = Math.min((a.reconnectDelay || 3000) * 2, RECONNECT_MAX);
    const delay = a.reconnectDelay;
    a.reconnectCount += 1;
    setTimeout(() => {
      if (!a.removed) void this.startAccount(a.id);
    }, delay);
  }

  async requestCode(id, { manual = false } = {}) {
    const a = this.accounts.get(id);
    if (!a) throw new Error(tr('الحساب مش موجود', 'Account not found'));
    if (a.status === 'connected' || a.state?.creds?.registered) {
      return { code: null, connected: true };
    }
    if (!a.sock) {
      if (!a.starting) void this.startAccount(id);
      const err = new Error(tr('الحساب لسه بيبدأ — استنى ثانية وجرب تاني.', 'Account is still starting — wait a second and try again.'));
      err.statusCode = 409;
      throw err;
    }
    if (a.pairRequested && !manual) return { code: a.pairCode, pending: true };
    a.pairRequested = true;
    a.pairAttempted = true;
    a.lastError = null;
    a.status = 'pairing';
    try {
      const code = await a.sock.requestPairingCode(a.phone);
      a.pairCode = code;
      a.codeAt = Date.now();
      a.status = 'pairing';
      console.log(`[accounts] Pairing code for ${a.phone ? '+' + a.phone : a.id}: ${code}`);
      return { code, pending: false };
    } catch (err) {
      a.pairRequested = false;
      a.pairCode = null;
      a.lastError = err?.message || String(err);
      a.status = 'error';
      const friendly = /rate-overlimit|bad-request/i.test(a.lastError)
        ? tr('واتساب رفض طلب الكود مؤقتاً (rate limit). استنى دقيقة وجرب تاني.', 'WhatsApp temporarily rejected the code request (rate limit). Wait a minute and try again.')
        : a.lastError;
      const e = new Error(friendly);
      e.statusCode = 429;
      throw e;
    }
  }

  async onConnectionUpdate(a, update) {
    const { connection, lastDisconnect } = update || {};

    if (connection === 'connecting') {
      a.status = 'connecting';
      if (!a.state?.creds?.registered && !a.pairAttempted && PAIR_MODE !== 'qr') {
        setTimeout(() => {
          if (a.removed || a.status === 'connected' || a.state?.creds?.registered) return;
          void this.requestCode(a.id).catch(() => {});
        }, 2000);
      }
    }

    if (connection === 'open') {
      a.starting = false;
      a.reconnectDelay = 3000;
      a.status = 'connected';
      a.pairCode = null;
      a.pairRequested = false;
      a.lastError = null;
      a.connectedAt = Date.now();
      const me = a.sock?.user;
      if (me?.name) a.name = me.name;
      const digits = jidToDigits(me?.id);
      if (digits) a.phone = digits;
      this.save();
      this.updateRuntimeCounts();
      markConnected(a.phone, a.resolvedMode || a.accountMode, browserLabelFor(a.resolvedMode || a.accountMode));
      console.log(`[accounts] Connected: ${a.name || ''} (+${a.phone || '—'}) — ${browserLabelFor(a.resolvedMode || a.accountMode)}`);
    }

    if (connection === 'close') {
      a.starting = false;
      const status = lastDisconnect?.error?.output?.statusCode;
      const loggedOut = status === DisconnectReason.loggedOut;
      a.status = loggedOut ? 'logged_out' : 'disconnected';
      a.pairCode = null;
      a.pairRequested = false;
      a.lastError = loggedOut ? 'الجهاز اتشال من واتساب — اعمل ربط جديد.' : null;
      markDisconnected();
      this.updateRuntimeCounts();
      console.log(`[accounts] Disconnected ${a.phone ? '+' + a.phone : a.id} (code: ${status ?? 'unknown'})`);
      if (loggedOut) return;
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
      const sent = await sock.sendMessage(chatJid, localizePayload(payload), options);
      if (sent?.key?.id) this.trackSent(a, sent.key.id);
      return sent;
    };

    const flowKey = `${a.id}|${makeFlowKey(chatJid, msg, senderDigits)}`;
    const consumed = await handlePendingInput({ flowKey, msg, content, text, sock, send, trackSent: (id) => this.trackSent(a, id) });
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
      console.error(`[command:${parsed.def.name}]`, err?.message || err);
      await send({ text: `⚠️ حصل خطأ: ${err?.message || err}` }, { quoted: msg }).catch(() => {});
    }
  }

  async removeAccount(id) {
    const a = this.accounts.get(id);
    if (!a) return false;
    a.removed = true;
    a.status = 'removing';
    try {
      await a.sock?.end?.(undefined);
    } catch {}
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
