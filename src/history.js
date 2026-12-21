// language: JavaScript (ESM), file: src/history.js, runtime: Node.js 22+
// سجل رسائل الشات لاكتشاف الرسائل المحذوفة والمعدلة (عرضها بأوامر «حذف» و«معدل»).
import fs from 'node:fs';
import path from 'node:path';
import pino from 'pino';
import {
  normalizeMessageContent,
  getContentType,
  downloadMediaMessage,
  jidNormalizedUser,
  WAMessageStubType,
} from '@whiskeysockets/baileys';
import {
  DATA_DIR,
  HISTORY_MEDIA_DIR,
  HISTORY_TTL_MS,
  HISTORY_MAX_RECORDS,
  HISTORY_MAX_PER_CHAT,
  HISTORY_MAX_AUTO_DOWNLOAD,
} from './config.js';
import { isBroadcastJid, jidToDigits, extractMessageText } from './util.js';
import { safeFileBase, extensionFor } from './store.js';

const INDEX_FILE = path.join(DATA_DIR, 'messages.json');
const silentLogger = pino({ level: 'silent' });

fs.mkdirSync(HISTORY_MEDIA_DIR, { recursive: true });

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

function writeJsonAtomic(file, data) {
  try {
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, serialize(data));
    fs.renameSync(tmp, file);
  } catch (err) {
    console.warn(`[history] Failed to save ${path.basename(file)}: ${err.message}`);
  }
}

let records = [];
try {
  if (fs.existsSync(INDEX_FILE)) records = deserialize(fs.readFileSync(INDEX_FILE, 'utf8'));
  if (!Array.isArray(records)) records = [];
} catch (err) {
  console.warn(`[history] Failed to read messages.json: ${err.message}`);
  records = [];
}

let seqCounter = records.reduce((m, r) => Math.max(m, Number(r?.seq) || 0), 0);

function nextSeq() {
  return ++seqCounter;
}

function removeHistoryMediaFile(record) {
  const file = record?.media?.file;
  if (!file) return;
  try {
    const p = path.join(HISTORY_MEDIA_DIR, file);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  } catch {}
}

function prune() {
  const cutoff = Date.now() - HISTORY_TTL_MS;
  records = records.filter((r) => r && r.id && (r.ts || 0) >= cutoff);
  records.sort((a, b) => (a.seq || 0) - (b.seq || 0));

  // حد أقصى لكل شات (نحتفظ بأحدث الرسايل)
  const counts = new Map();
  const keptRev = [];
  for (let i = records.length - 1; i >= 0; i--) {
    const r = records[i];
    const chat = r.chatJid || '';
    const n = (counts.get(chat) || 0) + 1;
    if (n > HISTORY_MAX_PER_CHAT) {
      removeHistoryMediaFile(r);
      continue;
    }
    counts.set(chat, n);
    keptRev.push(r);
  }
  records = keptRev.reverse();

  if (records.length > HISTORY_MAX_RECORDS) {
    const removed = records.splice(0, records.length - HISTORY_MAX_RECORDS);
    for (const r of removed) removeHistoryMediaFile(r);
  }
}

prune();
writeJsonAtomic(INDEX_FILE, records);

function persist() {
  writeJsonAtomic(INDEX_FILE, records);
}

function normalizeJid(raw) {
  if (!raw) return null;
  try {
    return jidNormalizedUser(raw);
  } catch {
    return String(raw);
  }
}

function parseTimestampMs(value) {
  if (value == null) return Date.now();
  let n = Number(typeof value === 'object' && typeof value.toNumber === 'function' ? value.toNumber() : value);
  if (!Number.isFinite(n) || n <= 0) return Date.now();
  if (n > 1e12) return n; // milliseconds أصلاً
  if (n > 1e8) return n * 1000; // milliseconds صغيرة؟ (نادر)
  return n * 1000;
}

function unwrapContent(message) {
  let content = message;
  for (let i = 0; i < 8 && content; i++) {
    if (content.deviceSentMessage?.message) {
      content = content.deviceSentMessage.message;
      continue;
    }
    if (content.ephemeralMessage?.message) {
      content = content.ephemeralMessage.message;
      continue;
    }
    if (content.viewOnceMessage?.message) {
      content = content.viewOnceMessage.message;
      continue;
    }
    if (content.viewOnceMessageV2?.message) {
      content = content.viewOnceMessageV2.message;
      continue;
    }
    if (content.viewOnceMessageV2Extension?.message) {
      content = content.viewOnceMessageV2Extension.message;
      continue;
    }
    break;
  }
  try {
    return normalizeMessageContent(content) || content;
  } catch {
    return content;
  }
}

const MEDIA_TYPES = {
  imageMessage: 'image',
  videoMessage: 'video',
  audioMessage: 'audio',
  stickerMessage: 'sticker',
  documentMessage: 'document',
};

const MEDIA_FIELDS = [
  'url',
  'directPath',
  'mediaKey',
  'fileEncSha256',
  'fileSha256',
  'mimetype',
  'caption',
  'fileName',
  'ptt',
  'seconds',
  'gifPlayback',
  'viewOnce',
  'mediaKeyTimestamp',
];

function pickMediaContent(media, type) {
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

/** يستخرج وصف مختصر للرسالة (نص/كابشن/ميديا) من محتوى واتساب */
export function describeContent(message) {
  const content = unwrapContent(message);
  if (!content) return null;
  if (content.protocolMessage) return null;
  if (content.reactionMessage) return null;

  const directText = extractMessageText(content);
  const type = getContentType(content);

  if (type && MEDIA_TYPES[type]) {
    const media = content[type];
    if (!media || typeof media !== 'object') return null;
    const caption = typeof media.caption === 'string' ? media.caption : null;
    return {
      kind: MEDIA_TYPES[type],
      type,
      text: caption || null,
      caption,
      media: {
        kind: MEDIA_TYPES[type],
        type,
        mimetype: media.mimetype || null,
        fileName: media.fileName || null,
        ptt: Boolean(media.ptt),
        seconds: Number.isFinite(Number(media.seconds)) ? Number(media.seconds) : null,
        content: pickMediaContent(media, type),
        file: null,
        size: 0,
      },
    };
  }

  if (directText != null) {
    return { kind: 'text', type: type || 'conversation', text: directText, caption: null, media: null };
  }

  // أنواع تانية (موقع، جهة اتصال، استفتاء...) — نخزنها كنوع عام عشان تظهر في «حذف»
  return {
    kind: 'other',
    type: type || 'unknown',
    text: null,
    caption: null,
    media: null,
  };
}

function findRecordIndex(id, chatJid = null) {
  if (!id) return -1;
  const chat = chatJid ? normalizeJid(chatJid) : null;
  for (let i = records.length - 1; i >= 0; i--) {
    const r = records[i];
    if (!r || r.id !== id) continue;
    if (chat && r.chatJid !== chat && r.chatAlt !== chat) continue;
    return i;
  }
  return -1;
}

function senderInfo(msg, sock) {
  const fromMe = Boolean(msg.key.fromMe);
  const rawSender = fromMe ? sock?.user?.id || msg.key.participant || msg.key.remoteJid : msg.key.participant || msg.key.remoteJid;
  const rawSenderAlt = fromMe
    ? sock?.user?.lid || null
    : msg.key.participantAlt || msg.key.remoteJidAlt || null;
  const senderJid = normalizeJid(rawSender);
  const senderAlt = normalizeJid(rawSenderAlt);
  const senderPhone = jidToDigits(senderAlt) || jidToDigits(senderJid);
  const senderName = fromMe ? sock?.user?.name || null : msg.pushName || null;
  return { fromMe, senderJid, senderAlt, senderPhone, senderName };
}

function createRecord({ msg, info, sock }) {
  const rawChatJid = msg.key.remoteJid;
  const chatJid = normalizeJid(rawChatJid);
  const chatAlt = normalizeJid(msg.key.remoteJidAlt || null);
  const s = senderInfo(msg, sock);
  return {
    id: msg.key.id,
    chatJid,
    chatAlt,
    chatPhone: jidToDigits(chatAlt) || jidToDigits(chatJid),
    senderJid: s.senderJid,
    senderAlt: s.senderAlt,
    senderPhone: s.senderPhone,
    senderName: s.senderName,
    fromMe: s.fromMe,
    participant: msg.key.participant ? normalizeJid(msg.key.participant) : null,
    ts: parseTimestampMs(msg.messageTimestamp),
    seq: nextSeq(),
    kind: info.kind,
    type: info.type,
    text: info.text,
    caption: info.caption,
    media: info.media,
    deleted: false,
    deletedAt: null,
    deletedBy: null,
    missing: false,
    edited: false,
    editedAt: null,
    originalText: null,
    edits: [],
  };
}

/**
 * يسجّل رسالة جديدة في سجل الشات (نص/ميديا/كابشن) عشان نقدر نسترجعها لو اتحذفت أو اتعدلت.
 * بيتعامل كمان مع رسائل البروتوكول (حذف/تعديل) لو وصلت عن طريق upsert.
 */
export function rememberMessage(msg, sock = null) {
  if (!msg?.message || !msg.key?.id || !msg.key?.remoteJid) return null;
  const chatJid = normalizeJid(msg.key.remoteJid);
  if (!chatJid || isBroadcastJid(chatJid)) return null;

  const content = unwrapContent(msg.message);
  const proto = content?.protocolMessage;
  if (proto) {
    const targetId = proto.key?.id || null;
    if (proto.type === 0 || proto.type === 32) {
      // REVOKE / MESSAGE_UNSCHEDULE
      if (targetId) markMessageDeleted({ ...msg.key, id: targetId }, msg.key, sock);
    } else if (proto.type === 14 && proto.editedMessage && targetId) {
      // MESSAGE_EDIT
      applyMessageEdit({ ...msg.key, id: targetId }, proto.editedMessage, msg.messageTimestamp, sock);
    } else if (proto.type === 14 && proto.editedMessage) {
      applyMessageEdit(msg.key, proto.editedMessage, msg.messageTimestamp, sock);
    }
    return null;
  }

  const info = describeContent(msg.message);
  if (!info) return null;

  const existingIdx = findRecordIndex(msg.key.id, chatJid);
  if (existingIdx >= 0) {
    // لو كان tombstone ناقص من حذف وصل قبل الرسالة الأصلية، نكمّل بياناته
    const old = records[existingIdx];
    if (old.missing && old.deleted) {
      const fresh = createRecord({ msg, info, sock });
      fresh.seq = old.seq;
      fresh.deleted = true;
      fresh.deletedAt = old.deletedAt;
      fresh.deletedBy = old.deletedBy;
      records[existingIdx] = fresh;
      persist();
      return fresh;
    }
    return old;
  }

  const rec = createRecord({ msg, info, sock });
  records.push(rec);
  prune();
  persist();
  return rec;
}

/** إضافة سجل رسالة معدلة مسترجع من ذاكرة واتساب (روت) أو دمج بياناته مع سجل موجود */
export function addRecoveredEditedRecord(record) {
  if (!record?.id) return null;
  const idx = findRecordIndex(record.id, record.chatJid);
  if (idx >= 0) {
    const existing = records[idx];
    if (record.originalText != null && existing.originalText == null) existing.originalText = record.originalText;
    if (record.text && !existing.text) existing.text = record.text;
    if (record.editedAt && !existing.editedAt) existing.editedAt = record.editedAt;
    existing.edited = true;
    existing.recovered = true;
    if (!Array.isArray(existing.edits) || !existing.edits.length) {
      existing.edits = Array.isArray(record.edits) ? record.edits : [];
    }
    persist();
    return existing;
  }

  const rec = {
    ...record,
    seq: nextSeq(),
    deleted: Boolean(record.deleted),
    edited: true,
    recovered: true,
    edits: Array.isArray(record.edits) ? record.edits : [],
  };
  records.push(rec);
  prune();
  persist();
  return rec;
}

/** إضافة سجل محذوف مسترجع من ذاكرة واتساب (روت) أو دمج بياناته مع سجل موجود */
export function addRecoveredDeletedRecord(record) {
  if (!record?.id) return null;
  const idx = findRecordIndex(record.id, record.chatJid);
  if (idx >= 0) {
    const existing = records[idx];
    if (existing.missing) {
      record.seq = existing.seq;
      record.deleted = true;
      record.deletedAt = existing.deletedAt || record.deletedAt || Date.now();
      records[idx] = record;
      persist();
      return record;
    }
    // سجل موجود بالفعل — نكمّل أي بيانات ناقصة من نسخة الروت
    if (!existing.media && record.media) existing.media = record.media;
    if (!existing.text && record.text) existing.text = record.text;
    if (!existing.caption && record.caption) existing.caption = record.caption;
    if (!existing.senderName && record.senderName) existing.senderName = record.senderName;
    existing.recovered = true;
    persist();
    return existing;
  }

  const rec = {
    ...record,
    seq: nextSeq(),
    deleted: true,
    deletedAt: record.deletedAt || Date.now(),
    recovered: true,
    missing: false,
    edits: Array.isArray(record.edits) ? record.edits : [],
  };
  records.push(rec);
  prune();
  persist();
  return rec;
}

/** تعليم رسالة كمحذوفة (بعد ما كانت متسجلة) */
export function markMessageDeleted(key, revokeKey = null, sock = null) {
  if (!key?.id || !key?.remoteJid) return null;
  const chatJid = normalizeJid(key.remoteJid);
  if (!chatJid || isBroadcastJid(chatJid)) return null;

  let idx = findRecordIndex(key.id, chatJid);
  let rec = idx >= 0 ? records[idx] : null;
  if (!rec) {
    // مش متسجلة عندنا — نسجل مكان محذوف من غير محتوى عشان يظهر في القائمة
    const senderJid = normalizeJid(key.participant || key.remoteJid);
    rec = {
      id: key.id,
      chatJid,
      chatAlt: normalizeJid(key.remoteJidAlt || null),
      chatPhone: jidToDigits(key.remoteJidAlt || '') || jidToDigits(chatJid),
      senderJid,
      senderAlt: normalizeJid(key.participantAlt || null),
      senderPhone: jidToDigits(key.participantAlt || '') || jidToDigits(senderJid),
      senderName: null,
      fromMe: Boolean(key.fromMe),
      participant: key.participant ? normalizeJid(key.participant) : null,
      ts: Date.now(),
      seq: nextSeq(),
      kind: 'unknown',
      type: 'unknown',
      text: null,
      caption: null,
      media: null,
      deleted: true,
      deletedAt: Date.now(),
      deletedBy: normalizeJid(revokeKey?.participant || revokeKey?.remoteJid || null),
      missing: true,
      edited: false,
      editedAt: null,
      originalText: null,
      edits: [],
    };
    records.push(rec);
    prune();
    persist();
    return rec;
  }

  if (!rec.deleted) {
    rec.deleted = true;
    rec.deletedAt = Date.now();
    rec.deletedBy = normalizeJid(revokeKey?.participant || revokeKey?.remoteJid || null);
    persist();
    if (rec.media && rec.media.content) preloadHistoryMedia(rec, sock);
  }
  return rec;
}

/** تطبيق تعديل رسالة (نص جديد) مع حفظ النص الأصلي */
export function applyMessageEdit(key, editedContent, editTs, sock = null) {
  if (!key?.id || !key?.remoteJid) return null;
  const chatJid = normalizeJid(key.remoteJid);
  if (!chatJid || isBroadcastJid(chatJid)) return null;

  const info = describeContent(editedContent);
  if (!info) return null;
  const newText = info.text ?? info.caption ?? '';
  const ts = parseTimestampMs(editTs);
  const idx = findRecordIndex(key.id, chatJid);
  let rec = idx >= 0 ? records[idx] : null;

  if (!rec) {
    rec = {
      id: key.id,
      chatJid,
      chatAlt: normalizeJid(key.remoteJidAlt || null),
      chatPhone: jidToDigits(key.remoteJidAlt || '') || jidToDigits(chatJid),
      senderJid: normalizeJid(key.participant || key.remoteJid),
      senderAlt: normalizeJid(key.participantAlt || null),
      senderPhone: jidToDigits(key.participantAlt || '') || jidToDigits(key.participant || key.remoteJid),
      senderName: null,
      fromMe: Boolean(key.fromMe),
      participant: key.participant ? normalizeJid(key.participant) : null,
      ts,
      seq: nextSeq(),
      kind: info.kind,
      type: info.type,
      text: newText,
      caption: info.caption,
      media: info.media,
      deleted: false,
      deletedAt: null,
      deletedBy: null,
      missing: false,
      edited: true,
      editedAt: ts,
      originalText: null,
      edits: [{ text: newText, ts }],
    };
    records.push(rec);
    prune();
    persist();
    return rec;
  }

  const previous = rec.kind === 'text' || !rec.media ? rec.text : rec.caption ?? rec.text;
  if (!rec.edited) rec.originalText = previous ?? null;
  rec.edits = Array.isArray(rec.edits) ? rec.edits : [];
  rec.edits.push({ text: newText, ts });
  rec.text = newText;
  if (rec.media) rec.caption = newText;
  rec.edited = true;
  rec.editedAt = ts;
  persist();
  return rec;
}

/** معالجة أحداث messages.update (حذف/تعديل) */
export function handleMessageUpdate(item, sock = null) {
  if (!item || !item.key) return;
  const { key, update } = item;
  if (!update) return;

  // حذف (REVOKE)
  const stub = update.messageStubType;
  const isRevoke =
    stub === WAMessageStubType.REVOKE ||
    (update.message === null && stub != null && Number(stub) === 1);
  if (isRevoke) {
    markMessageDeleted(key, update.key || key, sock);
    return;
  }

  // تعديل: update.message.editedMessage.message
  const editedContent = update.message?.editedMessage?.message || update.message?.editedMessage || null;
  if (editedContent && typeof editedContent === 'object') {
    applyMessageEdit(key, editedContent, update.messageTimestamp ?? Date.now(), sock);
  }
}

function labelOf(rec) {
  return rec.deletedBy || rec.senderJid || rec.chatJid;
}

/** الرسائل المحذوفة في شات معين بترتيب زمني (الأقدم أولاً) */
export function getDeletedMessages(chatJid) {
  const chat = normalizeJid(chatJid);
  const list = records.filter(
    (r) => r && r.deleted && (r.chatJid === chat || r.chatAlt === chat)
  );
  list.sort((a, b) => (a.ts || 0) - (b.ts || 0) || (a.seq || 0) - (b.seq || 0));
  return list;
}

/** أحدث رسالة معدلة في شات معين */
export function getLatestEditedMessage(chatJid) {
  const chat = normalizeJid(chatJid);
  let best = null;
  for (const r of records) {
    if (!r || !r.edited) continue;
    if (r.chatJid !== chat && r.chatAlt !== chat) continue;
    if (!best || (r.editedAt || 0) >= (best.editedAt || 0)) best = r;
  }
  return best;
}

/** البحث عن رسالة مسجلة بالـ ID (اختياريًا في شات معين) */
export function getMessageRecord(id, chatJid = null) {
  if (!id) return null;
  const idx = findRecordIndex(id, chatJid);
  return idx >= 0 ? records[idx] : null;
}

/** تحميل/إرجاع ميديا رسالة محذوفة (من الكاش المحلي أو من واتساب) */
const mediaInflight = new Map();

export async function ensureHistoryMedia(record, sock) {
  if (!record?.media) throw new Error('الرسالة دي مش فيها ميديا');
  const media = record.media;

  if (media.file) {
    const p = path.join(HISTORY_MEDIA_DIR, media.file);
    if (fs.existsSync(p)) {
      return {
        buffer: fs.readFileSync(p),
        mimetype: media.mimetype || 'application/octet-stream',
        kind: media.kind,
        type: media.type,
      };
    }
  }

  const content = media.content;
  const inner = content?.[media.type];
  if (!inner || (!inner.url && !inner.directPath) || !inner.mediaKey) {
    throw new Error('ميديا الرسالة مش متاحة للتنزيل');
  }
  if (mediaInflight.has(record.id)) return mediaInflight.get(record.id);

  const job = (async () => {
    const fakeMessage = {
      key: {
        id: record.id,
        remoteJid: record.chatJid,
        fromMe: Boolean(record.fromMe),
        participant: record.participant || undefined,
      },
      message: { [media.type]: inner },
    };
    const buffer = await downloadMediaMessage(
      fakeMessage,
      'buffer',
      {},
      { logger: silentLogger, reuploadRequest: sock?.updateMediaMessage }
    );
    if (!buffer || !buffer.length) throw new Error('الملف فاضي');

    const fileName = `${safeFileBase(record.id)}.${extensionFor(media.mimetype, media.type)}`;
    const filePath = path.join(HISTORY_MEDIA_DIR, fileName);
    await fs.promises.writeFile(filePath, buffer);
    media.file = fileName;
    media.size = buffer.length;
    if (media.mimetype == null) media.mimetype = inner.mimetype || null;
    persist();

    return {
      buffer,
      mimetype: media.mimetype || inner.mimetype || 'application/octet-stream',
      kind: media.kind,
      type: media.type,
    };
  })();

  mediaInflight.set(record.id, job);
  try {
    return await job;
  } finally {
    mediaInflight.delete(record.id);
  }
}

/** تنزيل مسبق في الخلفية لميديا رسالة اتحدفت (لو حجمها معقول) */
export function preloadHistoryMedia(record, sock) {
  if (!record?.media || !record.media.content) return;
  const inner = record.media.content?.[record.media.type];
  const declared = Number(inner?.fileLength || 0);
  if (declared > HISTORY_MAX_AUTO_DOWNLOAD) return;
  ensureHistoryMedia(record, sock).catch((err) => {
    console.warn(`[history] Deleted-media download failed (${err?.message || err})`);
  });
}

/** إعادة تحميل كل السجلات (للاختبارات) */
export function _reloadHistory() {
  try {
    records = deserialize(fs.readFileSync(INDEX_FILE, 'utf8'));
    if (!Array.isArray(records)) records = [];
    seqCounter = records.reduce((m, r) => Math.max(m, Number(r?.seq) || 0), 0);
  } catch {
    records = [];
    seqCounter = 0;
  }
}
