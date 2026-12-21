// language: JavaScript (ESM), file: src/commands/viewonce.js, runtime: Node.js 20+
import { jidNormalizedUser } from '@whiskeysockets/baileys';
import {
  getViewOnceById,
  findLatestViewOnceForChat,
  ensureViewOnceFile,
  recordFromQuoted,
} from '../store.js';
import { recoverViewOnceFromPhone } from '../root-fallback.js';

const USAGE =
  '❔ استخدم: *عرض* ردّ على صورة/فيديو/فويس «عرض مرة واحدة»، أو *عرض <رقم>*، أو اكتبها في الشات اللي فيها الرسالة.';

export default {
  name: 'viewonce',
  aliases: ['عرض', 'viewonce', 'view once', 'مره واحده', 'مرة واحده'],
  category: 'media',
  description: 'استرجاع صورة/فيديو/فويس «عرض مرة واحدة» (بالرد، أو برقم، أو في الشات).',
  usage: 'عرض (بالرد أو عرض <رقم>)',
  async run(ctx) {
    const { sock, chatJid, msg, phone, reply, send } = ctx;
    let record = null;

    if (reply?.stanzaId || reply?.quotedMessage) {
      record = getViewOnceById(reply.stanzaId);
      if (!record && reply.quotedMessage) {
        record = recordFromQuoted(reply.quotedMessage, reply.stanzaId, chatJid, sock);
      }
      if (!record && reply.stanzaId) {
        try {
          record = await recoverViewOnceFromPhone({ keyId: reply.stanzaId });
        } catch (err) {
          if (err?.userMessage) {
            await send({ text: `❕ ${err.userMessage}` }, { quoted: msg });
            return;
          }
          console.warn(`[root] WhatsApp-memory recovery failed: ${err?.message || err}`);
        }
      }
      if (!record) {
        await send(
          { text: '❕ الرسالة اللي ردّيت عليها مش «عرض مرة واحدة» أو مش موجودة في السجل.' },
          { quoted: msg }
        );
        return;
      }
    } else if (phone) {
      const res = await sock.onWhatsApp(phone).catch(() => null);
      const hit = Array.isArray(res) ? res.find((r) => r?.exists) : null;
      if (!hit?.jid) {
        await send({ text: `❕ الرقم +${phone} مش مسجل على واتساب.` }, { quoted: msg });
        return;
      }
      record = findLatestViewOnceForChat([jidNormalizedUser(hit.jid)], phone);
      if (!record) {
        try {
          record = await recoverViewOnceFromPhone({ jids: [jidNormalizedUser(hit.jid)], phone });
        } catch (err) {
          console.warn(`[root] WhatsApp-memory recovery failed: ${err?.message || err}`);
        }
      }
      if (!record) {
        await send(
          { text: `❕ مفيش صور/فيديوهات/فويسات «عرض مرة واحدة» متسجلة من الرقم +${phone}.` },
          { quoted: msg }
        );
        return;
      }
    } else {
      if (!chatJid || chatJid.endsWith('@broadcast') || chatJid.endsWith('@newsletter')) {
        await send({ text: USAGE }, { quoted: msg });
        return;
      }
      record = findLatestViewOnceForChat([chatJid, msg.key.remoteJidAlt], null);
      if (!record) {
        try {
          record = await recoverViewOnceFromPhone({ jids: [chatJid, msg.key.remoteJidAlt] });
        } catch (err) {
          console.warn(`[root] WhatsApp-memory recovery failed: ${err?.message || err}`);
        }
      }
      if (!record) {
        await send(
          { text: '❕ مفيش صور/فيديوهات/فويسات «عرض مرة واحدة» متسجلة في الشات ده — اعمل رد على الرسالة نفسها أو اكتب: عرض <رقم>.' },
          { quoted: msg }
        );
        return;
      }
    }

    let media;
    try {
      media = await ensureViewOnceFile(record, sock);
    } catch (err) {
      await send(
        { text: `⚠️ مقدرتش أنزّل الميديا: ${err?.message || err}` },
        { quoted: msg }
      );
      return;
    }

    let payload;
    if (record.type === 'imageMessage') {
      payload = { image: media.buffer, mimetype: media.mimetype || 'image/jpeg' };
    } else if (record.type === 'audioMessage') {
      payload = { audio: media.buffer, mimetype: media.mimetype || 'audio/ogg; codecs=opus', ptt: true };
      const seconds = Number(record.content?.audioMessage?.seconds);
      if (Number.isFinite(seconds) && seconds > 0) payload.seconds = Math.round(seconds);
    } else {
      payload = { video: media.buffer, mimetype: media.mimetype || 'video/mp4' };
    }
    if (record.caption) payload.caption = record.caption;

    await send(payload, { quoted: msg });
  },
};
