// language: JavaScript (ESM), file: src/root-fallback.js, runtime: Node.js 22+
// استرجاع رسائل «عرض مرة واحدة» من بيانات واتساب على الموبايل نفسه (يحتاج روت).
// الفكرة: واتساب بيحتفظ بملفات ViewOnce مفكوكة التشفير في files/ViewOnce وبياناتها في msgstore.db.
// بننسخ نسخة مؤقتة من الداتابيز (مع الـ WAL) ونقرأ منها، ولو لقينا الرسالة المطلوبة بننسخ الملف للكاش بتاعنا.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { jidNormalizedUser } from '@whiskeysockets/baileys';
import { MEDIA_DIR } from './config.js';
import { jidToDigits } from './util.js';
import { addRecoveredRecord, extensionFor, safeFileBase } from './store.js';
import { getRootPackages } from './whatsapp-apps.js';

const execFileAsync = promisify(execFile);

const VIEWONCE_QUERY = `
  SELECT m.key_id, m.from_me, m.timestamp, m.message_type,
         j.raw_string AS chat_jid, jm.raw_string AS mapped_jid,
         js.raw_string AS sender_jid,
         mm.file_path, mm.mime_type, mm.media_duration, mm.media_caption
  FROM message_view_once_media v
  JOIN message m ON m._id = v.message_row_id
  LEFT JOIN chat c ON c._id = m.chat_row_id
  LEFT JOIN jid j ON j._id = c.jid_row_id
  LEFT JOIN jid_map map ON map.lid_row_id = j._id OR map.jid_row_id = j._id
  LEFT JOIN jid jm ON jm._id = CASE WHEN map.lid_row_id = j._id THEN map.jid_row_id ELSE map.lid_row_id END
  LEFT JOIN jid js ON js._id = m.sender_jid_row_id
  LEFT JOIN message_media mm ON mm.message_row_id = m._id
  ORDER BY m.timestamp DESC
  LIMIT 600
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
  if (!rootAvailable) console.warn('[root] su is not available — WhatsApp-memory recovery is disabled');
  return rootAvailable;
}

function shellQuote(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}

async function suCat(filePath, timeoutMs = 15000) {
  try {
    const { stdout } = await execFileAsync('su', ['-c', `cat ${shellQuote(filePath)}`], {
      encoding: 'buffer',
      timeout: timeoutMs,
      maxBuffer: 256 * 1024 * 1024,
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
  ].filter((p) => isAllowedPath(p, pkg));
}

function normalizeJid(raw) {
  if (!raw) return null;
  try {
    return jidNormalizedUser(raw);
  } catch {
    return String(raw);
  }
}

function mediaTypeOf(row) {
  const mime = String(row.mime_type || '').toLowerCase();
  if (row.message_type === 42 || mime.startsWith('image/')) {
    return { type: 'imageMessage', mimetype: row.mime_type || 'image/jpeg' };
  }
  if (row.message_type === 43 || mime.startsWith('video/')) {
    return { type: 'videoMessage', mimetype: row.mime_type || 'video/mp4' };
  }
  if (row.message_type === 82 || mime.startsWith('audio/')) {
    return { type: 'audioMessage', mimetype: row.mime_type || 'audio/ogg; codecs=opus' };
  }
  return null;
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

async function buildRecord(pkg, row, mediaType) {
  const { type, mimetype } = mediaType;
  const candidates = candidatePaths(pkg, row.file_path);
  let existingPath = null;
  for (const p of candidates) {
    if (await suFileExists(p)) {
      existingPath = p;
      break;
    }
  }
  if (!existingPath) return null;

  const buffer = await suCat(existingPath, 30000);
  if (!buffer || !buffer.length) return null;

  const ext = extensionFor(mimetype, type);
  const fileName = `${safeFileBase(row.key_id)}.${ext}`;
  fs.writeFileSync(path.join(MEDIA_DIR, fileName), buffer);

  const chatJid = normalizeJid(row.chat_jid);
  const mappedJid = normalizeJid(row.mapped_jid);
  const senderRaw = normalizeJid(row.sender_jid);
  const senderJid = row.from_me ? null : senderRaw || chatJid;
  const senderAlt = row.from_me ? null : senderRaw ? null : mappedJid;
  const seconds = Number(row.media_duration);
  const mediaInfo = {
    mimetype,
    viewOnce: true,
    ...(type === 'audioMessage' ? { ptt: true } : {}),
    ...(Number.isFinite(seconds) && seconds > 0 ? { seconds } : {}),
  };

  const record = {
    id: row.key_id,
    chatJid,
    chatAlt: mappedJid,
    senderJid,
    senderAlt,
    senderPhone: jidToDigits(senderAlt) || jidToDigits(senderJid) || jidToDigits(mappedJid),
    chatPhone: jidToDigits(mappedJid) || jidToDigits(chatJid),
    type,
    mimetype,
    caption: row.media_caption || '',
    ts: Date.now(),
    file: fileName,
    size: buffer.length,
    content: { [type]: mediaInfo },
    recovered: true,
  };

  addRecoveredRecord(record);
  const who = record.senderPhone ? '+' + record.senderPhone : record.senderJid || record.chatJid;
  console.log(
    `[viewonce] Recovered ${type.replace('Message', '')} from WhatsApp memory in ${
      record.chatPhone ? '+' + record.chatPhone : record.chatJid
    } from ${who}`
  );
  return record;
}

async function searchPackage(pkg, { keyId, targets, state }) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-root-'));
    try {
      const dbPath = path.join(tmpDir, 'msgstore.db');
      const dbData = await suCat(`/data/user/0/${pkg}/databases/msgstore.db`, 30000);
      if (!dbData || !dbData.length) return null;
      fs.writeFileSync(dbPath, dbData);
      const walData = await suCat(`/data/user/0/${pkg}/databases/msgstore.db-wal`, 10000);
      if (walData && walData.length) fs.writeFileSync(`${dbPath}-wal`, walData);

      let rows = [];
      const db = new DatabaseSync(dbPath);
      try {
        rows = db.prepare(VIEWONCE_QUERY).all();
      } finally {
        db.close();
      }

      let matched;
      if (keyId) {
        matched = rows.filter((r) => r.key_id === String(keyId));
      } else {
        matched = rows.filter((r) => matchesTarget(r, targets));
      }
      if (!matched.length) return null;

      for (const row of matched) {
        if (!row.file_path) continue;
        const mediaType = mediaTypeOf(row);
        if (!mediaType) continue;
        const record = await buildRecord(pkg, row, mediaType);
        if (record) return record;
      }

      if (keyId) {
        state.foundButMissingFile = true;
        return null;
      }
      return null;
    } catch (err) {
      if (attempt === 0) continue; // نسخة الداتابيز ممكن تكون اتغيرت أثناء النسخ — نحاول تاني
      console.warn(`[root] Failed to read ${pkg} data: ${err?.message || err}`);
      return null;
    } finally {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {}
    }
  }
  return null;
}

/**
 * يحاول يرجع رسالة «عرض مرة واحدة» من ذاكرة واتساب على الموبايل (روت).
 * - keyId: عشان الرد على رسالة معينة
 * - jids / phone: عشان نجيب أحدث رسالة في شات/رقم معين
 * يرجع السجل لو اتلقت، أو null.
 */
export async function recoverViewOnceFromPhone({ keyId = null, jids = [], phone = null } = {}) {
  if (!(await hasRoot())) return null;
  const packages = await getRootPackages();
  if (!packages.length) return null;

  const targets = [...jids, phone].filter(Boolean).map(String);
  if (!keyId && !targets.length) return null;

  const state = { foundButMissingFile: false };
  for (const pkg of packages) {
    const record = await searchPackage(pkg, { keyId, targets, state });
    if (record) return record;
    // لو لقينا الرسالة في نسخة واتساب لكن ملفها مش موجود، نكمل نجرب النسخ التانية
  }

  if (keyId && state.foundButMissingFile) {
    const err = new Error('الميديا اتمسحت من على الموبايل ومش موجودة في السجل.');
    err.userMessage = 'الميديا اتمسحت من ذاكرة واتساب على الموبايل، فمقدرتش أرجّعها.';
    throw err;
  }
  return null;
}
