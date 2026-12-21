// language: JavaScript (ESM), file: src/store.js, runtime: Node.js 20+
import fs from 'node:fs';
import path from 'node:path';
import pino from 'pino';
import {
  normalizeMessageContent,
  getContentType,
  downloadMediaMessage,
  jidNormalizedUser,
} from '@whiskeysockets/baileys';
import {
  DATA_DIR,
  MEDIA_DIR,
  VIEWONCE_TTL_MS,
  VIEWONCE_MAX_RECORDS,
  VIEWONCE_MAX_AUTO_DOWNLOAD,
} from './config.js';
import { jidToDigits } from './util.js';

const VIEWONCE_INDEX = path.join(DATA_DIR, 'viewonce.json');
const NAMES_INDEX = path.join(DATA_DIR, 'names.json');
const silentLogger = pino({ level: 'silent' });

fs.mkdirSync(MEDIA_DIR, { recursive: true });

// ---------- (de)serialization للـ Buffers جوه JSON ----------
function serialize(value) {
  return JSON.stringify(value, (_key, v) => {
    if (v && typeof v === 'object' && v.type === 'Buffer' && Array.isArray(v.data)) {
      return { __b64: Buffer.from(v.data).toString('base64') };
    }
    return v;
  });
}

function deserialize(text) {
  return JSON.parse(text, (_key, v) => {
    if (v && typeof v === 'object' && typeof v.__b64 === 'string') {
      return Buffer.from(v.__b64, 'base64');
    }
    return v;
  });
}

function readJson(file, fallback) {
  try {
    if (!fs.existsSync(file)) return fallback;
    return deserialize(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    console.warn(`[store] Failed to read ${path.basename(file)}: ${err.message}`);
    return fallback;
  }
}

function writeJsonAtomic(file, data) {
  try {
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, serialize(data));
    fs.renameSync(tmp, file);
  } catch (err) {
    console.warn(`[store] Failed to save ${path.basename(file)}: ${err.message}`);
  }
}

// ---------- Names store (pushName لكل جهة اتصال) ----------
const names = readJson(NAMES_INDEX, { jids: {}, phones: {} });
if (!names.jids) names.jids = {};
if (!names.phones) names.phones = {};

export function rememberName(jid, name, altJid = null) {
  if (!jid || !name) return;
  let changed = false;
  for (const j of [jid, altJid]) {
    if (!j) continue;
    const norm = jidNormalizedUser(j);
    if (names.jids[norm] !== name) {
      names.jids[norm] = name;
      changed = true;
    }
    const digits = jidToDigits(norm);
    if (digits && names.phones[digits] !== name) {
      names.phones[digits] = name;
      changed = true;
    }
  }
  if (changed) writeJsonAtomic(NAMES_INDEX, names);
}

export function getKnownName(jid) {
  if (!jid) return null;
  const norm = jidNormalizedUser(jid);
  const digits = jidToDigits(norm);
  return names.jids[norm] || (digits && names.phones[digits]) || null;
}

// ---------- ViewOnce store ----------
let records = readJson(VIEWONCE_INDEX, []);
if (!Array.isArray(records)) records = [];

function removeRecordFile(record) {
  if (!record?.file) return;
  try {
    const p = path.join(MEDIA_DIR, record.file);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  } catch {}
}

function prune() {
  const cutoff = Date.now() - VIEWONCE_TTL_MS;
  const kept = [];
  for (const r of records) {
    if (!r || !r.id || (r.ts || 0) < cutoff) removeRecordFile(r);
    else kept.push(r);
  }
  records = kept.slice(-VIEWONCE_MAX_RECORDS);
}

prune();
writeJsonAtomic(VIEWONCE_INDEX, records);

function persistViewOnce() {
  writeJsonAtomic(VIEWONCE_INDEX, records);
}

const MEDIA_FIELDS = [
  'url',
  'directPath',
  'mediaKey',
  'fileEncSha256',
  'fileSha256',
  'mimetype',
  'caption',
  'viewOnce',
  'jpegThumbnail',
  'ptt',
  'seconds',
];

function pickMedia(media, type) {
  const out = {};
  for (const field of MEDIA_FIELDS) {
    if (media[field] !== undefined && media[field] !== null) out[field] = media[field];
  }
  if (media.fileLength != null) {
    const n = Number(typeof media.fileLength === 'object' ? media.fileLength.toString() : media.fileLength);
    if (Number.isFinite(n)) out.fileLength = n;
  }
  return { [type]: out };
}

const VIEWONCE_WRAPPERS = ['viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension'];

const VIEWONCE_MEDIA_TYPES = ['imageMessage', 'videoMessage', 'audioMessage'];

/** يكشف لو الرسالة صورة/فيديو/فويس «عرض مرة واحدة» ويرجع { type, media } أو null */
export function detectViewOnce(content) {
  if (!content) return null;
  let cur = content;
  let wrapped = false;

  for (let i = 0; i < 6 && cur; i++) {
    if (VIEWONCE_WRAPPERS.some((w) => cur[w])) {
      wrapped = true;
      cur = normalizeMessageContent(cur);
      break;
    }
    if (cur.ephemeralMessage?.message) {
      cur = cur.ephemeralMessage.message;
      continue;
    }
    if (cur.deviceSentMessage?.message) {
      cur = cur.deviceSentMessage.message;
      continue;
    }
    break;
  }

  const inner = normalizeMessageContent(cur);
  const type = getContentType(inner);
  if (!VIEWONCE_MEDIA_TYPES.includes(type)) return null;
  const media = inner[type];
  if (!media) return null;
  if (!wrapped && media.viewOnce !== true) return null;
  return { type, media };
}

/** الميديا قابلة للتنزيل فعلاً؟ (رسائل الويب بتيجي stub من غير url أو mediaKey) */
export function isDownloadableMedia(media) {
  if (!media || typeof media !== 'object') return false;
  const hasSource = Boolean(media.url || media.directPath);
  const hasKey = Boolean(media.mediaKey && media.mediaKey.length > 0);
  return hasSource && hasKey;
}

export function safeFileBase(id) {
  return String(id || Math.random().toString(36).slice(2)).replace(/[^A-Za-z0-9_-]/g, '_');
}

export function extensionFor(mimetype, type) {
  const mime = String(mimetype || '').toLowerCase();
  if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg';
  if (mime.includes('png')) return 'png';
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('gif')) return 'gif';
  if (mime.includes('ogg') || mime.includes('opus')) return 'ogg';
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'mp3';
  if (mime.includes('m4a') || mime.includes('audio/mp4')) return 'm4a';
  if (mime.includes('aac')) return 'aac';
  if (mime.includes('amr')) return 'amr';
  if (mime.includes('mp4')) return 'mp4';
  if (mime.includes('3gpp')) return '3gp';
  if (mime.includes('quicktime')) return 'mov';
  if (type === 'imageMessage') return 'jpg';
  if (type === 'audioMessage') return 'ogg';
  return 'mp4';
}

function defaultMimetype(type) {
  if (type === 'imageMessage') return 'image/jpeg';
  if (type === 'audioMessage') return 'audio/ogg; codecs=opus';
  return 'video/mp4';
}

/**
 * يسجّل رسالة «عرض مرة واحدة» جديدة في الكاش (بدون تنزيل).
 * يرجع السجل أو null لو الرسالة مش view-once.
 */
export function rememberViewOnce(msg, sock, { notify = true } = {}) {
  if (!msg?.message || !msg.key?.id || !msg.key?.remoteJid) return null;
  const found = detectViewOnce(msg.message);
  if (!found) return null;

  const existing = records.find((r) => r.id === msg.key.id);
  if (existing) return existing;

  const { type, media } = found;
  if (!isDownloadableMedia(media)) {
    if (notify) {
      console.log('[viewonce] Received a stub without media — WhatsApp blocked it for this device (Android identity required)');
    }
    return null;
  }

  const chatJid = jidNormalizedUser(msg.key.remoteJid);
  const chatAlt = msg.key.remoteJidAlt ? jidNormalizedUser(msg.key.remoteJidAlt) : null;
  const senderRaw = msg.key.fromMe ? sock.user?.id : msg.key.participant || msg.key.remoteJid;
  const senderAltRaw = msg.key.fromMe ? null : msg.key.participantAlt || msg.key.remoteJidAlt || null;
  const senderJid = senderRaw ? jidNormalizedUser(senderRaw) : null;
  const senderAlt = senderAltRaw ? jidNormalizedUser(senderAltRaw) : null;

  const record = {
    id: msg.key.id,
    chatJid,
    chatAlt,
    senderJid,
    senderAlt,
    senderPhone: jidToDigits(senderAlt) || jidToDigits(senderJid),
    chatPhone: jidToDigits(chatAlt) || jidToDigits(chatJid),
    type,
    mimetype: media.mimetype || defaultMimetype(type),
    caption: media.caption || '',
    ts: Date.now(),
    file: null,
    size: 0,
    content: pickMedia(media, type),
  };

  records.push(record);
  prune();
  persistViewOnce();

  if (notify) {
    const who = record.senderPhone ? '+' + record.senderPhone : record.senderJid;
    console.log(`[viewonce] Captured ${type.replace('Message', '')} in ${record.chatPhone ? '+' + record.chatPhone : record.chatJid} from ${who}`);
  }
  return record;
}

/** يضيف سجل مسترجع من ذاكرة واتساب (روت) للكاش الدائم */
export function addRecoveredRecord(record) {
  if (!record?.id) return null;
  const existing = records.find((r) => r.id === record.id);
  if (existing) return existing;
  records.push(record);
  prune();
  persistViewOnce();
  return record;
}

export function getViewOnceById(id) {
  if (!id) return null;
  for (let i = records.length - 1; i >= 0; i--) {
    if (records[i].id === id) return records[i];
  }
  return null;
}

/** أحدث سجل view-once لمحادثة معينة (JID أو أرقام) */
export function findLatestViewOnceForChat(jids, phone = null) {
  const jidSet = new Set();
  for (const j of jids || []) {
    if (!j) continue;
    const norm = jidNormalizedUser(j);
    jidSet.add(norm);
    const digits = jidToDigits(norm);
    if (digits) jidSet.add(digits);
  }
  if (phone) jidSet.add(String(phone));

  for (let i = records.length - 1; i >= 0; i--) {
    const r = records[i];
    const candidates = [r.chatJid, r.chatAlt, r.chatPhone, r.senderJid, r.senderAlt, r.senderPhone];
    for (const c of candidates) {
      if (!c) continue;
      if (jidSet.has(c)) return r;
      const digits = jidToDigits(c);
      if (digits && jidSet.has(digits)) return r;
    }
  }
  return null;
}

const inflight = new Map();

/**
 * يتأكد إن ملف الميديا موجود على الديسك (وينزّله لو لسه)، ويرجع { buffer, mimetype, type }.
 */
export async function ensureViewOnceFile(record, sock) {
  if (!record) throw new Error('record missing');

  if (record.file) {
    const filePath = path.join(MEDIA_DIR, record.file);
    if (fs.existsSync(filePath)) {
      return { buffer: fs.readFileSync(filePath), mimetype: record.mimetype, type: record.type };
    }
  }

  if (!isDownloadableMedia(record.content?.[record.type])) {
    throw new Error('الواتساب بعت الرسالة ناقصة من غير ميديا — الجهاز لازم يكون مربوط بهوية أندرويد');
  }

  if (inflight.has(record.id)) return inflight.get(record.id);

  const job = (async () => {
    const fakeMessage = {
      key: { id: record.id, remoteJid: record.chatJid, fromMe: false },
      message: record.content,
    };
    const buffer = await downloadMediaMessage(
      fakeMessage,
      'buffer',
      {},
      { logger: silentLogger, reuploadRequest: sock?.updateMediaMessage }
    );
    if (!buffer || !buffer.length) throw new Error('الملف فاضي');

    const fileName = `${safeFileBase(record.id)}.${extensionFor(record.mimetype, record.type)}`;
    const filePath = path.join(MEDIA_DIR, fileName);
    await fs.promises.writeFile(filePath, buffer);
    record.file = fileName;
    record.size = buffer.length;
    persistViewOnce();

    return { buffer, mimetype: record.mimetype, type: record.type };
  })();

  inflight.set(record.id, job);
  try {
    return await job;
  } finally {
    inflight.delete(record.id);
  }
}

/** تحميل سريع في الخلفية أول ما الرسالة توصل (عشان اللينك مينتهيش قبل ما تطلب «عرض») */
export function preloadViewOnce(record, sock) {
  const declared = Number(record?.content?.[record.type]?.fileLength || 0);
  if (declared > VIEWONCE_MAX_AUTO_DOWNLOAD) return;
  ensureViewOnceFile(record, sock).catch((err) => {
    console.warn(`[viewonce] Preload failed (${err.message}) — will retry when using the viewonce command`);
  });
}

/** سجل مؤقت من رسالة مقتبسة (لو الرسالة الأصلية مش في الكاش) */
export function recordFromQuoted(quotedMessage, keyId, chatJid, sock) {
  const found = detectViewOnce(quotedMessage);
  if (!found) return null;
  const id = keyId || 'quoted_' + Date.now();
  const existing = records.find((r) => r.id === id);
  if (existing) return existing;
  const { type, media } = found;
  if (!isDownloadableMedia(media)) return null;
  const record = {
    id,
    chatJid: jidNormalizedUser(chatJid),
    chatAlt: null,
    senderJid: null,
    senderAlt: null,
    senderPhone: null,
    chatPhone: jidToDigits(chatJid),
    type,
    mimetype: media.mimetype || defaultMimetype(type),
    caption: media.caption || '',
    ts: Date.now(),
    file: null,
    size: 0,
    content: pickMedia(media, type),
    temp: true,
  };
  records.push(record);
  prune();
  persistViewOnce();
  return record;
}
