// language: JavaScript (ESM), file: src/commands/profile.js, runtime: Node.js 20+
import { jidNormalizedUser } from '@whiskeysockets/baileys';
import { getKnownName } from '../store.js';
import { isBroadcastJid, isGroupJid, jidToDigits } from '../util.js';

const USAGE = '❔ استخدم: *بروفايل* ردّ على رسالة الشخص، أو *بروفايل <رقم>*، أو اكتبها في الشات الخاص بيه.';

async function fetchBuffer(url, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  } finally {
    clearTimeout(timer);
  }
}

export default {
  name: 'profile',
  aliases: ['بروفايل', 'البروفايل', 'profile', 'صوره البروفايل', 'صوره بروفايل'],
  category: 'account',
  description: 'صورة البروفايل + الاسم + الحول (بالرد، أو برقم، أو في الشات الخاص).',
  usage: 'بروفايل (بالرد أو بروفايل <رقم>)',
  async run(ctx) {
    const { sock, chatJid, msg, phone, reply, send } = ctx;
    let targetJid = null;
    let displayPhone = null;

    if (phone) {
      const res = await sock.onWhatsApp(phone).catch(() => null);
      const hit = Array.isArray(res) ? res.find((r) => r?.exists) : null;
      if (!hit?.jid) {
        await send({ text: `❕ الرقم +${phone} مش مسجل على واتساب.` }, { quoted: msg });
        return;
      }
      targetJid = jidNormalizedUser(hit.jid);
      displayPhone = phone;
    } else if (reply?.targetJid) {
      targetJid = jidNormalizedUser(reply.targetJid);
      displayPhone = jidToDigits(reply.targetAltJid) || jidToDigits(reply.targetJid);
    } else if (isGroupJid(chatJid) || isBroadcastJid(chatJid)) {
      await send({ text: USAGE }, { quoted: msg });
      return;
    } else {
      targetJid = jidNormalizedUser(chatJid);
      displayPhone = jidToDigits(chatJid) || jidToDigits(msg.key.remoteJidAlt);
    }

    if (!targetJid) {
      await send({ text: USAGE }, { quoted: msg });
      return;
    }

    const selfIds = [sock.user?.id, sock.user?.lid].filter(Boolean).map((j) => jidNormalizedUser(j));
    const isSelf = selfIds.includes(targetJid);
    displayPhone = displayPhone || jidToDigits(targetJid);

    // الاسم: من الكاش أو من حسابك لو بتجيب بروفايل نفسك
    let name = getKnownName(targetJid);
    if (!name && isSelf) name = sock.user?.name || null;

    // "حول" (About/Status)
    let about = null;
    try {
      const list = await sock.fetchStatus(targetJid);
      if (Array.isArray(list) && list.length) {
        const entry = list.find((e) => jidNormalizedUser(e.id) === targetJid) || list[0];
        about = entry?.status?.status || null;
      }
    } catch {}

    // صورة البروفايل
    let picBuffer = null;
    let picError = null;
    try {
      const url = await sock.profilePictureUrl(targetJid, 'image');
      if (url) picBuffer = await fetchBuffer(url);
    } catch (err) {
      picError = err?.message || 'unavailable';
    }

    const label = displayPhone ? `+${displayPhone}` : targetJid.split('@')[0];
    const lines = [`👤 *بروفايل ${isSelf ? '(أنت)' : label}*`];
    if (name) lines.push(`📛 الاسم: ${name}`);
    lines.push(about ? `💬 الحول: ${about}` : '💬 الحول: —');
    if (!picBuffer) lines.push('🖼️ الصورة: مش متاحة (مخفية أو محذوفة)');

    if (picBuffer) {
      await send({ image: picBuffer, mimetype: 'image/jpeg', caption: lines.join('\n') }, { quoted: msg });
    } else {
      await send({ text: lines.join('\n') }, { quoted: msg });
    }
  },
};
