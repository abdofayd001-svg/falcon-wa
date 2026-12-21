// language: JavaScript (ESM), file: src/root-history.js, runtime: Node.js 22+
// استرجاع الرسائل المحذوفة من بيانات واتساب على الموبايل (روت) لما البوت ميكونش شغال وقت الحذف.
// الفكرة: واتساب بيمسح نص الرسالة من الداتابيز، لكن SQLite (بـ secure_delete=0) بيسيب النسخة القديمة
// في صفحات الداتابيز أو الـ WAL لحد ما يحصل checkpoint. بنقرأ النسخة المؤقتة (db + wal) ونستخرج
// سجل الرسالة القديم من صفحات جدول message، ونطابقه مع message_revoked.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { jidNormalizedUser } from '@whiskeysockets/baileys';
import { HISTORY_MEDIA_DIR } from './config.js';
import { jidToDigits } from './util.js';
import { addRecoveredDeletedRecord, addRecoveredEditedRecord } from './history.js';
import { extensionFor, safeFileBase } from './store.js';
import { getRootPackages } from './whatsapp-apps.js';

const execFileAsync = promisify(execFile);

const EDITED_QUERY = `
  SELECT ei.message_row_id,
         ei.original_key_id,
         ei.edited_timestamp,
         ei.sender_timestamp,
         m.key_id AS current_key_id,
         m.chat_row_id,
         m.timestamp,
         m.from_me,
         m.sender_jid_row_id,
         m.message_type,
         m.text_data AS current_text,
         j.raw_string AS chat_jid,
         jm.raw_string AS mapped_jid,
         js.raw_string AS stub_sender_jid
  FROM message_edit_info ei
  JOIN message m ON m._id = ei.message_row_id
  LEFT JOIN chat c ON c._id = m.chat_row_id
  LEFT JOIN jid j ON j._id = c.jid_row_id
  LEFT JOIN jid_map map ON map.lid_row_id = j._id OR map.jid_row_id = j._id
  LEFT JOIN jid jm ON jm._id = CASE WHEN map.lid_row_id = j._id THEN map.jid_row_id ELSE map.lid_row_id END
  LEFT JOIN jid js ON js._id = m.sender_jid_row_id
  ORDER BY ei.edited_timestamp DESC
  LIMIT 1000
`;

const DELETED_QUERY = `
  SELECT mr.message_row_id AS stub_row_id,
         mr.revoked_key_id AS key_id,
         mr.revoke_timestamp AS revoke_ts,
         m.chat_row_id,
         m.timestamp AS stub_ts,
         m.from_me AS stub_from_me,
         m.sender_jid_row_id AS stub_sender_id,
         j.raw_string AS chat_jid,
         jm.raw_string AS mapped_jid,
         js.raw_string AS stub_sender_jid,
         mm.file_path, mm.mime_type, mm.media_duration, mm.media_caption, mm.file_size
  FROM message_revoked mr
  JOIN message m ON m._id = mr.message_row_id
  LEFT JOIN chat c ON c._id = m.chat_row_id
  LEFT JOIN jid j ON j._id = c.jid_row_id
  LEFT JOIN jid_map map ON map.lid_row_id = j._id OR map.jid_row_id = j._id
  LEFT JOIN jid jm ON jm._id = CASE WHEN map.lid_row_id = j._id THEN map.jid_row_id ELSE map.lid_row_id END
  LEFT JOIN jid js ON js._id = m.sender_jid_row_id
  LEFT JOIN message_media mm ON mm.message_row_id = m._id
  ORDER BY mr.revoke_timestamp ASC
  LIMIT 1000
`;

let rootAvailable = null;

async function hasRoot() {
  if (rootAvailable !== null) return rootAvailable;
  try {
    const { stdout } = await execFileAsync('su', ['-c', 'id -u'], { timeout: 5000 });
    rootAvailable = String(stdout).trim() === '0';
  } catch {
    rootAvailable = false;
  }
  if (!rootAvailable) console.warn('[root-history] su is not available — WhatsApp-memory recovery is disabled');
  return rootAvailable;
}

function shellQuote(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}

async function suCat(filePath, timeoutMs = 30000, maxBuffer = 256 * 1024 * 1024) {
  try {
    const { stdout } = await execFileAsync('su', ['-c', `cat ${shellQuote(filePath)}`], {
      encoding: 'buffer',
      timeout: timeoutMs,
      maxBuffer,
    });
    return stdout;
  } catch {
    return null;
  }
}

async function suFileExists(filePath) {
  try {
    await execFileAsync('su', ['-c', `test -f ${shellQuote(filePath)}`], { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

function normalizeJid(raw) {
  if (!raw) return null;
  try {
    return jidNormalizedUser(raw);
  } catch {
    return String(raw);
  }
}

function jidUserPart(raw) {
  return String(raw || '').split('@')[0].split(':')[0];
}

function matchesTarget(row, targets) {
  const candidates = [row.chat_jid, row.mapped_jid].filter(Boolean);
  for (const target of targets) {
    const t = String(target || '');
    if (!t) continue;
    for (const cand of candidates) {
      const cu = jidUserPart(cand);
      const tu = jidUserPart(t);
      if (cu && tu && cu === tu) return true;
      const cd = cu.replace(/\D/g, '');
      const td = tu.replace(/\D/g, '');
      if (cd.length >= 7 && cd === td) return true;
    }
  }
  return false;
}

function isAllowedPath(p, pkg) {
  if (!p || p.includes('\0') || p.includes('..')) return false;
  return p.startsWith(`/data/user/0/${pkg}/`) || p.startsWith(`/data/media/0/Android/media/${pkg}/`);
}

function candidatePaths(pkg, rawPath) {
  if (!rawPath) return [];
  if (rawPath.startsWith('/')) return isAllowedPath(rawPath, pkg) ? [rawPath] : [];
  const rel = rawPath.replace(/^\/+/, '');
  return [
    `/data/media/0/Android/media/${pkg}/WhatsApp/${rel}`,
    `/data/user/0/${pkg}/files/${rel}`,
    `/data/user/0/${pkg}/${rel}`,
  ].filter((p) => isAllowedPath(p, pkg));
}

// ---------- SQLite raw record parser ----------
function readVarint(buf, offset) {
  let value = 0;
  for (let i = 0; i < 9; i++) {
    const c = buf[offset + i];
    value = value * 128 + (c & 0x7f);
    if (c < 0x80) return [value, offset + i + 1];
  }
  throw new Error('bad sqlite varint');
}

function decodeSerial(buf, offset, type) {
  if (type === 0) return [null, offset];
  if (type >= 1 && type <= 6) {
    const len = [0, 1, 2, 3, 4, 6, 8][type];
    let value = 0;
    for (let i = 0; i < len; i++) value = value * 256 + buf[offset + i];
    if (type === 2 && value >= 0x8000) value -= 0x10000;
    if (type === 3 && value >= 0x800000) value -= 0x1000000;
    if (type === 4 && value >= 0x80000000) value -= 0x100000000;
    return [value, offset + len];
  }
  if (type === 7) return [buf.readDoubleBE(offset), offset + 8];
  if (type === 8) return [0, offset];
  if (type === 9) return [1, offset];
  if (type >= 12) {
    const len = type % 2 === 0 ? (type - 12) / 2 : (type - 13) / 2;
    const data = buf.subarray(offset, offset + len);
    return [type % 2 === 1 ? data.toString('utf8') : data, offset + len];
  }
  throw new Error('bad sqlite serial type');
}

/** يفك سجل جدول message (24 عمود) من خلية SQLite */
function decodeMessageRecord(page, start) {
  try {
    const [payloadLen, o1] = readVarint(page, start);
    const [rowid, o2] = readVarint(page, o1);
    if (!payloadLen || o2 + payloadLen > page.length) return null;
    const payload = page.subarray(o2, o2 + payloadLen);
    const [headerLen, h0] = readVarint(payload, 0);
    if (headerLen < 1 || headerLen > payload.length) return null;

    const types = [];
    let o = h0;
    while (o < headerLen) {
      const [t, next] = readVarint(payload, o);
      types.push(t);
      o = next;
    }
    if (types.length < 24) return null;

    let vo = headerLen;
    const vals = [];
    for (const t of types) {
      const [v, next] = decodeSerial(payload, vo, t);
      vals.push(v);
      vo = next;
    }
    return { rowid, vals };
  } catch {
    return null;
  }
}

function pageRecords(page) {
  const out = [];
  if (!page || page.length < 100) return out;
  const type = page[0];
  if (type !== 0x0d) return out; // table leaf only
  const ncells = page.readUInt16BE(3);
  for (let i = 0; i < ncells; i++) {
    const off = page.readUInt16BE(8 + i * 2);
    const rec = decodeMessageRecord(page, off);
    if (rec) out.push(rec);
  }

  // الخلايا القديمة اللي SQLite سابها في freeblocks
  let fb = page.readUInt16BE(1);
  let guard = 0;
  while (fb && guard++ < 200) {
    const next = page.readUInt16BE(fb);
    const size = page.readUInt16BE(fb + 2);
    if (!size || fb + size > page.length) break;
    for (let s = fb + 4; s < fb + size; s++) {
      const rec = decodeMessageRecord(page, s);
      if (rec) out.push(rec);
    }
    fb = next;
  }
  return out;
}

function pageFromMain(buf, offset, pageSize) {
  const pageNo = Math.floor(offset / pageSize) + 1;
  const start = (pageNo - 1) * pageSize;
  if (start < 0 || start + pageSize > buf.length) return null;
  return buf.subarray(start, start + pageSize);
}

function pageFromWal(buf, offset, pageSize) {
  const frameSize = 24 + pageSize;
  if (offset < 32) return null;
  const frame = Math.floor((offset - 32) / frameSize);
  const frameStart = 32 + frame * frameSize;
  const pageStart = frameStart + 24;
  if (pageStart + pageSize > buf.length) return null;
  return buf.subarray(pageStart, pageStart + pageSize);
}

/** يدوّر على النسخة القديمة من سجل رسالة بالـ key_id في ملفات الداتابيز الخام */
function findRawMessage(raw, keyId, expectedChatRowId = null) {
  if (!raw?.main) return null;
  const needle = Buffer.from(String(keyId), 'latin1');
  const sources = [
    { buf: raw.main, from: (b, o) => pageFromMain(b, o, raw.pageSize) },
    { buf: raw.wal, from: (b, o) => pageFromWal(b, o, raw.pageSize) },
  ];
  const seen = new Set();

  for (const source of sources) {
    if (!source.buf || !source.buf.length) continue;
    let offset = 0;
    while ((offset = source.buf.indexOf(needle, offset)) >= 0) {
      const page = source.from(source.buf, offset);
      if (page) {
        const pageKey = `${source === sources[0] ? 'db' : 'wal'}:${offset - (offset % raw.pageSize)}`;
        if (!seen.has(pageKey)) {
          seen.add(pageKey);
          for (const rec of pageRecords(page)) {
            const key = rec?.vals?.[3];
            if (key !== String(keyId)) continue;
            if (expectedChatRowId != null && Number(rec.vals[1]) !== Number(expectedChatRowId)) continue;
            if (Number(rec.vals[14]) === 15) continue;
            return rec;
          }
        }
      }
      offset += needle.length;
    }
  }
  return null;
}

function rawPageSize(dbData) {
  // SQLite header: bytes 16..17 = page size (1 معناها 65536)
  if (!dbData || dbData.length < 100) return 4096;
  const n = dbData.readUInt16BE(16);
  return n === 1 ? 65536 : n || 4096;
}

function kindForMedia(mime, messageType) {
  const m = String(mime || '').toLowerCase();
  if (messageType === 42 || m.startsWith('image/')) return { kind: 'image', type: 'imageMessage' };
  if (messageType === 43 || m.startsWith('video/')) return { kind: 'video', type: 'videoMessage' };
  if (messageType === 82 || m.startsWith('audio/')) return { kind: 'audio', type: 'audioMessage' };
  if (m.startsWith('image/webp')) return { kind: 'sticker', type: 'stickerMessage' };
  return { kind: 'document', type: 'documentMessage' };
}

async function copyDeletedMedia(pkg, row, keyId) {
  if (!row.file_path) return null;
  const candidates = candidatePaths(pkg, row.file_path);
  for (const p of candidates) {
    if (!(await suFileExists(p))) continue;
    const declared = Number(row.file_size || 0);
    if (declared > 64 * 1024 * 1024) return null;
    const buffer = await suCat(p, 30000, 96 * 1024 * 1024);
    if (!buffer || !buffer.length) return null;
    const { kind, type } = kindForMedia(row.mime_type, row.message_type);
    const mimetype = row.mime_type || (kind === 'image' ? 'image/jpeg' : kind === 'video' ? 'video/mp4' : kind === 'audio' ? 'audio/ogg; codecs=opus' : 'application/octet-stream');
    const ext = extensionFor(mimetype, type);
    const fileName = `${safeFileBase(keyId)}.${ext}`;
    fs.writeFileSync(path.join(HISTORY_MEDIA_DIR, fileName), buffer);
    const seconds = Number(row.media_duration);
    return {
      kind,
      type,
      mimetype,
      fileName: null,
      ptt: kind === 'audio',
      seconds: Number.isFinite(seconds) && seconds > 0 ? seconds : null,
      content: null,
      file: fileName,
      size: buffer.length,
    };
  }
  return null;
}

function buildRecoveredRecord({ pkg, row, rawRec, media, jidById, lidToPn, pnToLid }) {
  const keyId = String(row.key_id);
  const chatJid = normalizeJid(row.chat_jid);
  const mappedJid = normalizeJid(row.mapped_jid);
  const rawSenderId = rawRec?.vals?.[4] ?? row.stub_sender_id;
  let senderJid = rawSenderId ? jidById.get(Number(rawSenderId)) || null : row.stub_sender_jid || null;
  let senderAlt = null;
  if (rawSenderId) {
    const mapped = lidToPn.get(Number(rawSenderId)) || pnToLid.get(Number(rawSenderId)) || null;
    if (mapped) {
      const mappedJidRaw = jidById.get(Number(mapped)) || null;
      if (mappedJidRaw && normalizeJid(mappedJidRaw) !== normalizeJid(senderJid)) senderAlt = normalizeJid(mappedJidRaw);
    }
  }
  if (!senderJid && !row.stub_from_me) senderJid = chatJid;
  if (!senderAlt && !row.stub_from_me && !rawSenderId) senderAlt = mappedJid;

  const rawType = Number(rawRec?.vals?.[14]);
  const rawText = typeof rawRec?.vals?.[15] === 'string' ? rawRec.vals[15] : null;
  const fromMe = rawRec ? Boolean(rawRec.vals[2]) : Boolean(row.stub_from_me);
  const ts = Number(rawRec?.vals?.[11]) || Number(row.stub_ts) || Number(row.revoke_ts) || Date.now();

  let kind = 'text';
  let type = 'conversation';
  let text = rawText;
  let caption = null;
  let mediaInfo = null;

  if (media) {
    kind = media.kind;
    type = media.type;
    caption = row.media_caption || rawText || null;
    text = caption;
    mediaInfo = media;
  } else if (rawType && rawType !== 0 && rawType !== 15 && rawText == null) {
    // رسالة ميديا قديمة لكن الملف/البيانات مش متاحة — نخزنها كنوع عام
    const inferred = kindForMedia(row.mime_type, rawType);
    kind = inferred.kind;
    type = inferred.type;
    caption = row.media_caption || null;
    text = caption;
    mediaInfo = null;
  }

  return {
    id: keyId,
    chatJid,
    chatAlt: mappedJid,
    chatPhone: jidToDigits(mappedJid) || jidToDigits(chatJid),
    senderJid: normalizeJid(senderJid),
    senderAlt: normalizeJid(senderAlt),
    senderPhone: jidToDigits(senderAlt) || jidToDigits(senderJid),
    senderName: null,
    fromMe,
    participant: null,
    ts,
    kind,
    type,
    text: text || null,
    caption: caption || null,
    media: mediaInfo,
    deleted: true,
    deletedAt: Number(row.revoke_ts) || Date.now(),
    deletedBy: null,
    missing: !rawText && !mediaInfo,
    edited: false,
    editedAt: null,
    originalText: null,
    edits: [],
    recovered: true,
  };
}

async function searchPackage(pkg, { keyId = null, targets = [] } = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-root-history-'));
  try {
    const dbPath = path.join(tmpDir, 'msgstore.db');
    const dbData = await suCat(`/data/user/0/${pkg}/databases/msgstore.db`, 30000);
    if (!dbData || !dbData.length) return null;
    const walData = await suCat(`/data/user/0/${pkg}/databases/msgstore.db-wal`, 15000, 512 * 1024 * 1024);
    fs.writeFileSync(dbPath, dbData);
    if (walData && walData.length) fs.writeFileSync(`${dbPath}-wal`, walData);

    const raw = { main: dbData, wal: walData, pageSize: rawPageSize(dbData) };
    const db = new DatabaseSync(dbPath);
    let rows;
    let jids;
    let lidMap;
    try {
      rows = db.prepare(DELETED_QUERY).all();
      jids = db.prepare('SELECT _id, raw_string FROM jid').all();
      lidMap = db.prepare('SELECT lid_row_id, jid_row_id FROM jid_map').all();
    } finally {
      db.close();
    }

    const jidById = new Map(jids.map((j) => [Number(j._id), j.raw_string]));
    const lidToPn = new Map();
    const pnToLid = new Map();
    for (const m of lidMap) {
      lidToPn.set(Number(m.lid_row_id), Number(m.jid_row_id));
      pnToLid.set(Number(m.jid_row_id), Number(m.lid_row_id));
    }

    let matched;
    if (keyId) matched = rows.filter((r) => String(r.key_id) === String(keyId));
    else matched = rows.filter((r) => matchesTarget(r, targets));
    if (!matched.length) return null;

    const records = [];
    for (const row of matched) {
      const rawRec = findRawMessage(raw, row.key_id, row.chat_row_id);
      let media = null;
      if (row.file_path) {
        try {
          media = await copyDeletedMedia(pkg, { ...row, message_type: rawRec?.vals?.[14] }, row.key_id);
        } catch (err) {
          console.warn(`[root-history] Failed to copy media ${row.key_id}: ${err?.message || err}`);
        }
      }
      const rec = buildRecoveredRecord({ pkg, row, rawRec, media, jidById, lidToPn, pnToLid });
      // في قائمة الشات منضيفش الرسائل القديمة اللي محتواها ضاع (مش مفيدة وهتزحم القائمة)
      if (!rec.missing || keyId) {
        addRecoveredDeletedRecord(rec);
        records.push(rec);
      }
    }
    return { rows: matched, records };
  } catch (err) {
    console.warn(`[root-history] Failed to read ${pkg} data: ${err?.message || err}`);
    return null;
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
}


function buildEditedRecord({ row, rawRec, jidById, lidToPn, pnToLid }) {
  const keyId = String(row.original_key_id || row.current_key_id);
  const chatJid = normalizeJid(row.chat_jid);
  const mappedJid = normalizeJid(row.mapped_jid);
  const rawSenderId = rawRec?.vals?.[4] ?? row.sender_jid_row_id;
  let senderJid = rawSenderId ? jidById.get(Number(rawSenderId)) || null : row.stub_sender_jid || null;
  let senderAlt = null;
  if (rawSenderId) {
    const mapped = lidToPn.get(Number(rawSenderId)) || pnToLid.get(Number(rawSenderId)) || null;
    if (mapped) {
      const mappedJidRaw = jidById.get(Number(mapped)) || null;
      if (mappedJidRaw && normalizeJid(mappedJidRaw) !== normalizeJid(senderJid)) senderAlt = normalizeJid(mappedJidRaw);
    }
  }
  if (!senderJid && !row.from_me) senderJid = chatJid;
  if (!senderAlt && !row.from_me && !rawSenderId) senderAlt = mappedJid;

  const currentText = typeof row.current_text === 'string' ? row.current_text : '';
  const rawText = typeof rawRec?.vals?.[15] === 'string' ? rawRec.vals[15] : null;
  const oldText = rawText != null && rawText !== currentText ? rawText : null;
  const editedAt = Number(row.edited_timestamp) || Number(row.sender_timestamp) || Date.now();
  return {
    id: keyId,
    chatJid,
    chatAlt: mappedJid,
    chatPhone: jidToDigits(mappedJid) || jidToDigits(chatJid),
    senderJid: normalizeJid(senderJid),
    senderAlt: normalizeJid(senderAlt),
    senderPhone: jidToDigits(senderAlt) || jidToDigits(senderJid),
    senderName: null,
    fromMe: Boolean(row.from_me),
    participant: null,
    ts: Number(row.timestamp) || editedAt,
    kind: 'text',
    type: 'conversation',
    text: currentText || null,
    caption: null,
    media: null,
    deleted: false,
    deletedAt: null,
    deletedBy: null,
    missing: !currentText,
    edited: true,
    editedAt,
    originalText: oldText,
    edits: currentText ? [{ text: currentText, ts: editedAt }] : [],
    recovered: true,
  };
}

async function searchEditedPackage(pkg, { keyId = null, targets = [] } = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-root-edit-'));
  try {
    const dbPath = path.join(tmpDir, 'msgstore.db');
    const dbData = await suCat(`/data/user/0/${pkg}/databases/msgstore.db`, 30000);
    if (!dbData || !dbData.length) return null;
    const walData = await suCat(`/data/user/0/${pkg}/databases/msgstore.db-wal`, 15000, 512 * 1024 * 1024);
    fs.writeFileSync(dbPath, dbData);
    if (walData && walData.length) fs.writeFileSync(`${dbPath}-wal`, walData);

    const raw = { main: dbData, wal: walData, pageSize: rawPageSize(dbData) };
    const db = new DatabaseSync(dbPath);
    let rows;
    let jids;
    let lidMap;
    try {
      rows = db.prepare(EDITED_QUERY).all();
      jids = db.prepare('SELECT _id, raw_string FROM jid').all();
      lidMap = db.prepare('SELECT lid_row_id, jid_row_id FROM jid_map').all();
    } finally {
      db.close();
    }

    const jidById = new Map(jids.map((j) => [Number(j._id), j.raw_string]));
    const lidToPn = new Map();
    const pnToLid = new Map();
    for (const m of lidMap) {
      lidToPn.set(Number(m.lid_row_id), Number(m.jid_row_id));
      pnToLid.set(Number(m.jid_row_id), Number(m.lid_row_id));
    }

    let matched;
    if (keyId) {
      matched = rows.filter(
        (r) => String(r.original_key_id) === String(keyId) || String(r.current_key_id) === String(keyId)
      );
    } else {
      matched = rows.filter((r) => matchesTarget(r, targets));
    }
    if (!matched.length) return null;

    const records = [];
    for (const row of matched) {
      let rawRec = findRawMessage(raw, row.original_key_id, row.chat_row_id);
      if (!rawRec || (typeof rawRec.vals?.[15] === 'string' && rawRec.vals[15] === row.current_text)) {
        const alt = findRawMessage(raw, row.current_key_id, row.chat_row_id);
        if (alt && typeof alt.vals?.[15] === 'string' && alt.vals[15] !== row.current_text) rawRec = alt;
      }
      const rec = buildEditedRecord({ row, rawRec, jidById, lidToPn, pnToLid });
      // في قائمة الشات نضيف فقط اللي لقينا له نسخة أصلية مختلفة
      if (rec.originalText != null || keyId) {
        const merged = addRecoveredEditedRecord(rec) || rec;
        records.push(merged);
      }
    }
    return { rows: matched, records };
  } catch (err) {
    console.warn(`[root-history] Failed to read ${pkg} edits: ${err?.message || err}`);
    return null;
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
}

/**
 * يسترجع النسخة الأصلية من رسالة معدلة من ذاكرة واتساب (روت).
 * keyId = ID الرسالة الأصلية (اللي بيرد عليها المستخدم).
 */
export async function recoverEditedFromPhone({ keyId = null, jids = [], phone = null } = {}) {
  if (!(await hasRoot())) return [];
  const packages = await getRootPackages();
  if (!packages.length) return [];
  const targets = [...jids, phone].filter(Boolean).map(String);
  if (!keyId && !targets.length) return [];

  const all = new Map();
  for (const pkg of packages) {
    const res = await searchEditedPackage(pkg, { keyId, targets });
    if (!res) continue;
    for (const rec of res.records) {
      if (!all.has(rec.id)) all.set(rec.id, rec);
    }
    if (!keyId && res.rows.length) break;
    if (keyId && res.records.some((r) => r.originalText != null)) break;
  }

  const records = [...all.values()].sort((a, b) => (a.editedAt || 0) - (b.editedAt || 0));
  if (records.length) console.log(`[root-history] Recovered ${records.length} edit(s) from WhatsApp memory`);
  return records;
}

/**
 * يسترجع الرسائل المحذوفة من ذاكرة واتساب (روت).
 * - keyId: لرسالة معينة (بالرد)
 * - jids / phone: كل الرسائل المحذوفة في شات/رقم
 * يرجع سجلات بترتيب زمني (الأقدم أولاً).
 */
export async function recoverDeletedFromPhone({ keyId = null, jids = [], phone = null } = {}) {
  if (!(await hasRoot())) return [];
  const packages = await getRootPackages();
  if (!packages.length) return [];
  const targets = [...jids, phone].filter(Boolean).map(String);
  if (!keyId && !targets.length) return [];

  const all = new Map();
  let foundRows = 0;
  for (const pkg of packages) {
    const res = await searchPackage(pkg, { keyId, targets });
    if (!res) continue;
    foundRows += res.rows.length;
    for (const rec of res.records) {
      if (!all.has(rec.id)) all.set(rec.id, rec);
    }
    // الباكدج الأول في الترتيب هو تطبيق البوت؛ لو لقينا فيه رسائل الشات مش محتاجين نقرأ التطبيق التاني
    if (!keyId && res.rows.length) break;
    if (keyId && res.records.some((r) => !r.missing)) break;
  }

  const records = [...all.values()].sort((a, b) => (a.ts || 0) - (b.ts || 0));
  if (keyId && foundRows > 0 && !records.some((r) => !r.missing)) {
    const err = new Error('الرسالة المحذوفة قديمة وواتساب مسح محتواها من على الموبايل.');
    err.userMessage = 'الرسالة دي قديمة وواتساب مسح محتواها من على الموبايل، فمقدرتش أرجّع النص. جرّب رسالة اتحذفت قريب.';
    throw err;
  }
  if (records.length) {
    console.log(`[root-history] Recovered ${records.length} deleted message(s) from WhatsApp memory`);
  }
  return records;
}

// تصدير داخلي للاختبارات
export const _rootHistoryTest = { findRawMessage, pageRecords, decodeMessageRecord, rawPageSize };
