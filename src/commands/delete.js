// language: JavaScript (ESM), file: src/commands/delete.js, runtime: Node.js 20+
// أمر «حذف»: استرجاع الرسائل المحذوفة اللي وصلت والأداة شغالة.
import { getDeletedMessages, getMessageRecord, ensureHistoryMedia } from '../history.js';
import { getLanguage } from '../i18n.js';
import { recoverDeletedFromPhone } from '../root-history.js';
import { parsePositiveInt } from '../util.js';

const USAGE =
  '❔ استخدم: *حذف* لعرض قائمة الرسائل المحذوفة، أو *حذف <رقم>* (مثلاً حذف 5) عشان يجيب الرسالة رقم 5 والرسائل الأحدث منها بالترتيب، أو ردّ على رسالة محذوفة واكتب *حذف*. لو البوت كان مقفول وقت الحذف، الأداة بتحاول ترجّعها بالروت من ذاكرة واتساب.';

const KIND_LABELS = {
  image: '🖼️ صورة',
  video: '🎥 فيديو',
  audio: '🎤 فويس',
  sticker: '🧩 ستيكر',
  document: '📎 ملف',
  other: '📄 رسالة',
  unknown: '❔ محتوى غير متسجل',
};

function senderLabel(rec) {
  if (rec.fromMe) return 'أنت';
  if (rec.senderName) return rec.senderName;
  if (rec.senderPhone) return `+${rec.senderPhone}`;
  if (rec.senderJid) return rec.senderJid.split('@')[0];
  return 'مجهول';
}

function timeLabel(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleString(getLanguage() === 'en' ? 'en-US' : 'ar-EG', { dateStyle: 'short', timeStyle: 'short' });
  } catch {
    return '';
  }
}

function previewOf(rec) {
  const text = (rec.text || rec.caption || '').replace(/\s+/g, ' ').trim();
  const media = rec.media ? KIND_LABELS[rec.media.kind] || '' : '';
  if (rec.deleted && rec.missing) return KIND_LABELS.unknown;
  if (text && media) return `${media} — ${text.length > 70 ? text.slice(0, 70) + '…' : text}`;
  if (text) return text.length > 70 ? text.slice(0, 70) + '…' : text;
  if (media) return media;
  return KIND_LABELS.other;
}

async function sendDeletedRecord(rec, { sock, send, msg, header }) {
  const sender = senderLabel(rec);
  const headerLine = header || `🗑️ *رسالة محذوفة* — من ${sender}:`;

  if (rec.missing || (!rec.text && !rec.media)) {
    await send(
      {
        text:
          `${headerLine}\n` +
          '⚠️ محتوى الرسالة دي مش متسجل عند الأداة (غالباً كانت قبل تشغيل الأداة أو واتساب مسحها قبل ما نوصلها).',
      },
      { quoted: msg }
    );
    return;
  }

  if (!rec.media) {
    await send({ text: `${headerLine}\n${rec.text || ''}` }, { quoted: msg });
    return;
  }

  let media;
  try {
    media = await ensureHistoryMedia(rec, sock);
  } catch (err) {
    const fallback = rec.text || rec.caption || '';
    await send(
      {
        text:
          `${headerLine}\n` +
          (fallback ? `${fallback}\n\n` : '') +
          `⚠️ مقدرتش أنزّل الميديا الأصلية: ${err?.message || err}`,
      },
      { quoted: msg }
    );
    return;
  }

  const captionText = rec.caption || rec.text || '';
  const caption = captionText ? `${headerLine}\n${captionText}` : headerLine;
  const mimetype = media.mimetype || rec.media.mimetype || undefined;
  let payload;
  if (media.kind === 'image') {
    payload = { image: media.buffer, mimetype: mimetype || 'image/jpeg', caption };
  } else if (media.kind === 'video') {
    payload = { video: media.buffer, mimetype: mimetype || 'video/mp4', caption };
  } else if (media.kind === 'audio') {
    payload = { audio: media.buffer, mimetype: mimetype || 'audio/ogg; codecs=opus', ptt: Boolean(rec.media.ptt) };
    if (rec.media.seconds) payload.seconds = Math.round(rec.media.seconds);
  } else if (media.kind === 'sticker') {
    payload = { sticker: media.buffer };
  } else {
    payload = {
      document: media.buffer,
      mimetype: mimetype || 'application/octet-stream',
      fileName: rec.media.fileName || `file-${rec.id.slice(0, 6)}`,
      caption,
    };
  }
  await send(payload, { quoted: msg });
}

export default {
  name: 'delete',
  aliases: ['حذف', 'المحذوف', 'المحذوفات', 'الرسائل المحذوفه', 'deleted', 'delete'],
  category: 'messages',
  description: 'استرجاع الرسائل المحذوفة (قائمة، أو رقم، أو بالرد على رسالة) — وروت لو البوت كان مقفول.',
  usage: 'حذف (أو حذف <رقم>)',
  allowRawArg: true,
  async run(ctx) {
    const { sock, chatJid, msg, reply, send, arg } = ctx;
    if (!chatJid || chatJid.endsWith('@broadcast') || chatJid.endsWith('@newsletter')) {
      await send({ text: USAGE }, { quoted: msg });
      return;
    }

    // رد على رسالة: هات أصل الرسالة دي
    if (reply?.stanzaId) {
      let rec = getMessageRecord(reply.stanzaId, chatJid);
      if (!rec) {
        try {
          const recovered = await recoverDeletedFromPhone({
            keyId: reply.stanzaId,
            jids: [chatJid, msg.key.remoteJidAlt],
          });
          rec = recovered.find((r) => r.id === reply.stanzaId) || recovered[0] || null;
        } catch (err) {
          if (err?.userMessage) {
            await send({ text: `❕ ${err.userMessage}` }, { quoted: msg });
            return;
          }
          console.warn(`[root-history] Recovery failed: ${err?.message || err}`);
        }
      }
      if (!rec) {
        await send(
          {
            text:
              '❕ الرسالة دي مش موجودة في سجل الأداة ولا في ذاكرة واتساب على الموبايل.\n' +
              'استرجاع المحذوف بيشتغل للرسائل اللي لسه واتساب محتفظ بمحتواها على الموبايل.',
          },
          { quoted: msg }
        );
        return;
      }
      await sendDeletedRecord(rec, {
        sock,
        send,
        msg,
        header: `🗑️ *الرسالة الأصلية* — من ${senderLabel(rec)}${timeLabel(rec.ts) ? ` (${timeLabel(rec.ts)})` : ''}:`,
      });
      return;
    }

    let deleted = getDeletedMessages(chatJid); // الأقدم → الأحدث

    // لو البوت ما كانش شغال وقت الحذف: نجرب نسترجع من ذاكرة واتساب على الموبايل (روت)
    try {
      const recovered = await recoverDeletedFromPhone({ jids: [chatJid, msg.key.remoteJidAlt] });
      if (recovered.length) deleted = getDeletedMessages(chatJid);
    } catch (err) {
      console.warn(`[root-history] Recovery failed: ${err?.message || err}`);
    }

    if (!deleted.length) {
      await send(
        {
          text:
            '❕ مفيش رسائل محذوفة متسجلة في الشات ده لحد دلوقتي.\n' +
            'لو الرسالة اتحذفت قبل تشغيل الأداة، جربنا نسترجعها من ذاكرة واتساب بالروت — بس واتساب ممكن يكون مسح محتواها من على الموبايل.',
        },
        { quoted: msg }
      );
      return;
    }

    // من غير رقم: قائمة الرسائل المحذوفة (الترقيم من الأحدث: 1 = أحدث رسالة محذوفة)
    if (!arg) {
      const newestFirst = [...deleted].reverse();
      const shown = newestFirst.slice(0, 30);
      const lines = shown.map((r, i) => {
        const t = timeLabel(r.ts);
        return `${i + 1}) ${senderLabel(r)}${t ? ` — ${t}` : ''}: ${previewOf(r)}`;
      });
      let text =
        `🗑️ *الرسائل المحذوفة* (الترقيم من الأحدث — 1 = أحدث واحدة):\n` +
        lines.join('\n');
      if (newestFirst.length > shown.length) {
        text += `\n… وفي ${newestFirst.length - shown.length} رسالة أقدم كمان.`;
      }
      text +=
        `\n\nاكتب *حذف <رقم>* عشان يجيب الرسالة رقم N وكل الرسائل اللي أحدث منها (تحتها في الشات) بالترتيب.`;
      await send({ text }, { quoted: msg });
      return;
    }

    const n = parsePositiveInt(arg);
    if (!n) {
      await send({ text: USAGE }, { quoted: msg });
      return;
    }

    // رقم N = آخر N رسائل محذوفة (من رقم N الأقدم لحد أحدث واحدة) بترتيب زمني
    const picked = deleted.slice(-n);
    const total = picked.length;
    console.log(`[delete] Showing ${total} deleted message(s) in ${chatJid} (requested ${n})`);
    for (let i = 0; i < picked.length; i++) {
      const rec = picked[i];
      const header =
        total > 1
          ? `🗑️ *رسالة محذوفة* (${i + 1}/${total}) — من ${senderLabel(rec)}:`
          : `🗑️ *رسالة محذوفة* — من ${senderLabel(rec)}:`;
      await sendDeletedRecord(rec, { sock, send, msg, header });
    }
  },
};
