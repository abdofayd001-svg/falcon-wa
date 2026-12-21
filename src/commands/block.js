// language: JavaScript (ESM), file: src/commands/block.js, runtime: Node.js 20+
import { jidNormalizedUser } from '@whiskeysockets/baileys';
import { isBroadcastJid, isGroupJid, jidToDigits } from '../util.js';

const USAGE = '❔ استخدم: *بلوك <رقم>*، أو ردّ على رسالة الشخص واكتب *بلوك*، أو اكتبها في الشات الخاص بيه.';

function isPnJid(jid) {
  return typeof jid === 'string' && /@(s\.whatsapp\.net|c\.us)$/.test(jid);
}

function pickPreferredJid(primary, alt) {
  const p = primary ? jidNormalizedUser(primary) : null;
  const a = alt ? jidNormalizedUser(alt) : null;
  if (p && isPnJid(p)) return p;
  if (a && isPnJid(a)) return a;
  return p || a;
}

export default {
  name: 'block',
  aliases: ['بلوك', 'حظر', 'block'],
  category: 'admin',
  description: 'حظر رقم، أو صاحب الرسالة اللي ردّيت عليها، أو الطرف التاني في الشات الخاص.',
  usage: 'بلوك (بالرد أو بلوك <رقم>)',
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
      targetJid = pickPreferredJid(hit.jid) || jidNormalizedUser(`${phone}@s.whatsapp.net`);
      displayPhone = phone;
    } else if (reply?.targetJid) {
      targetJid = pickPreferredJid(reply.targetJid, reply.targetAltJid);
      displayPhone = jidToDigits(reply.targetAltJid) || jidToDigits(reply.targetJid);
    } else if (isGroupJid(chatJid) || isBroadcastJid(chatJid)) {
      await send({ text: USAGE }, { quoted: msg });
      return;
    } else {
      targetJid = pickPreferredJid(chatJid, msg.key.remoteJidAlt);
      displayPhone = jidToDigits(chatJid) || jidToDigits(msg.key.remoteJidAlt);
    }

    if (!targetJid) {
      await send({ text: USAGE }, { quoted: msg });
      return;
    }

    displayPhone = displayPhone || jidToDigits(targetJid);
    const selfIds = [sock.user?.id, sock.user?.lid].filter(Boolean).map((j) => jidNormalizedUser(j));
    const selfPhone = jidToDigits(sock.user?.id || '');
    if (selfIds.includes(targetJid) || (displayPhone && selfPhone && displayPhone === selfPhone)) {
      await send({ text: '❕ مش هينفع تحظر رقمك أنت 😅' }, { quoted: msg });
      return;
    }

    try {
      await sock.updateBlockStatus(targetJid, 'block');
    } catch (err) {
      await send({ text: `⚠️ فشل الحظر: ${err?.message || err}` }, { quoted: msg });
      return;
    }

    const label = displayPhone ? `+${displayPhone}` : targetJid;
    await send({ text: `🚫 تم حظر ${label}.` }, { quoted: msg });
  },
};
