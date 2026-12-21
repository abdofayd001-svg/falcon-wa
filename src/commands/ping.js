// language: JavaScript (ESM), file: src/commands/ping.js, runtime: Node.js 20+
// أمر «بنج»: حالة البوت ومدة التشغيل والاتصال ومعلومات التشغيل.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { runtime } from '../runtime.js';
import { DATA_DIR, AUTH_DIR } from '../config.js';
import { jidToDigits } from '../util.js';
import { BOT_EMOJI, BOT_NAME } from '../branding.js';
import { getLanguage } from '../i18n.js';

const execFileAsync = promisify(execFile);

const VIEWONCE_FILE = path.join(DATA_DIR, 'viewonce.json');
const HISTORY_FILE = path.join(DATA_DIR, 'messages.json');
const VIEWONCE_DIR = path.join(DATA_DIR, 'viewonce');
const HISTORY_MEDIA_DIR = path.join(DATA_DIR, 'history_media');

function formatDuration(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const en = getLanguage() === 'en';
  const parts = [];
  if (d) parts.push(`${d} ${en ? 'd' : 'ي'}`);
  if (h) parts.push(`${h} ${en ? 'h' : 'س'}`);
  if (m) parts.push(`${m} ${en ? 'm' : 'د'}`);
  if (!d && !h && (s || !parts.length)) parts.push(`${s} ${en ? 's' : 'ث'}`);
  return parts.join(' ');
}

function formatDate(ts) {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString(getLanguage() === 'en' ? 'en-US' : 'ar-EG', { dateStyle: 'short', timeStyle: 'short' });
  } catch {
    return new Date(ts).toISOString();
  }
}

function countJsonArray(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(data) ? data.length : 0;
  } catch {
    return 0;
  }
}

function dirStats(dir) {
  try {
    let files = 0;
    let bytes = 0;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      files += 1;
      try {
        bytes += fs.statSync(path.join(dir, entry.name)).size;
      } catch {}
    }
    return { files, bytes };
  } catch {
    return { files: 0, bytes: 0 };
  }
}

function formatBytes(bytes) {
  if (!bytes) return '0 MB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

async function hasRootAccess() {
  try {
    const { stdout } = await execFileAsync('su', ['-c', 'id -u'], { timeout: 5000 });
    return String(stdout).trim() === '0';
  } catch {
    return false;
  }
}

export default {
  name: 'ping',
  aliases: ['بنج', 'ping', 'الحاله', 'حالة البوت', 'status'],
  category: 'tool',
  description: 'حالة البوت: مدة التشغيل، الاتصال، الرقم، الهوية، الإحصائيات، والذاكرة.',
  usage: 'بنج',
  async run(ctx) {
    const { sock, send, msg } = ctx;
    const now = Date.now();
    const uptime = now - runtime.startedAt;
    const connectedFor = runtime.connectedAt ? now - runtime.connectedAt : 0;
    const online = (runtime.accountsConnected || 0) > 0 || Boolean(runtime.connectedAt && !runtime.disconnectedAt);
    const viewonceCount = countJsonArray(VIEWONCE_FILE);
    const historyCount = countJsonArray(HISTORY_FILE);
    const viewonceStats = dirStats(VIEWONCE_DIR);
    const historyStats = dirStats(HISTORY_MEDIA_DIR);
    const rss = process.memoryUsage().rss;
    const rootAccess = await hasRootAccess();
    const phone = runtime.phone || jidToDigits(sock.user?.id) || null;
    const name = sock.user?.name || null;

    const lines = [
      `${BOT_EMOJI} *${BOT_NAME} — حالة البوت*`,
      '',
      `${online ? '🟢 *الاتصال:* متصل' : '🔴 *الاتصال:* غير متصل'}`,
      `🏷️ *الحسابات:* ${runtime.accountsConnected || 0} متصل من ${runtime.accountsTotal || 0}`,
      `📱 *الرقم:* ${phone ? '+' + phone : '—'}`,
      `👤 *الاسم:* ${name || '—'}`,
      `🧩 *هوية الجهاز:* ${runtime.browserLabel}`,
      '',
      `⏱️ *شغال من:* ${formatDate(runtime.startedAt)}`,
      `⌛ *مدة التشغيل:* ${formatDuration(uptime)}`,
      `🔗 *متصل من:* ${formatDate(runtime.connectedAt)} (${formatDuration(connectedFor)})`,
      `🔁 *مرات إعادة الاتصال:* ${runtime.reconnectCount}`,
      '',
      `💬 *رسائل اتشافت:* ${runtime.messagesSeen}`,
      `⚡ *أوامر اتنفذت:* ${runtime.commandsRun}`,
      `🕒 *آخر رسالة:* ${formatDate(runtime.lastMessageAt)}`,
      `🕒 *آخر أمر:* ${formatDate(runtime.lastCommandAt)}`,
      '',
      `👁️ *كاش عرض مرة واحدة:* ${viewonceCount} سجل — ${viewonceStats.files} ملف (${formatBytes(viewonceStats.bytes)})`,
      `🗑️ *سجل الرسائل:* ${historyCount} سجل — ${historyStats.files} ملف ميديا (${formatBytes(historyStats.bytes)})`,
      '',
      `💾 *الذاكرة:* ${formatBytes(rss)}`,
      `🆔 *PID:* ${process.pid}`,
      `🟩 *Node:* ${process.version}`,
      `🔐 *الروت:* ${rootAccess ? 'متاح لترمكس' : 'مش متاح لترمكس'}`,
      `🗂️ *الجلسة:* ${fs.existsSync(AUTH_DIR) ? 'محفوظة' : 'مش موجودة'}`,
    ];

    await send({ text: lines.join('\n') }, { quoted: msg });
  },
};
