// language: JavaScript (ESM), file: src/commands/edit.js, runtime: Node.js 20+
// أمر «معدل»: يوريك النسخة المعدلة من الرسالة (بالرد على الرسالة أو أحدث رسالة معدلة في الشات).
import { getLatestEditedMessage, getMessageRecord } from '../history.js';
import { recoverEditedFromPhone } from '../root-history.js';

const USAGE =
  '❔ استخدم: *معدل* ردّ على الرسالة المعدلة، أو اكتب *معدل* في الشات عشان يجيب أحدث رسالة اتعدلت. لو البوت كان مقفول وقت التعديل، الأداة بتحاول ترجّع النسخة الأصلية بالروت من ذاكرة واتساب.';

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
    return new Date(ts).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' });
  } catch {
    return '';
  }
}

function buildEditedText(rec) {
  const sender = senderLabel(rec);
  const when = timeLabel(rec.editedAt || rec.ts);
  const latestText = rec.text ?? rec.caption ?? '';
  const lines = [
    `✏️ *رسالة معدلة* — من ${sender}${when ? ` (${when})` : ''}`,
  ];
  if (rec.originalText != null) {
    lines.push('', '📝 *قبل:*', rec.originalText || '—');
  } else {
    lines.push('', '📝 *قبل:* (النسخة الأصلية مش متسجلة)');
  }
  lines.push('', '✅ *بعد:*', latestText || '—');
  if ((rec.edits?.length || 0) > 1) {
    lines.push('', `🔁 عدد التعديلات: ${rec.edits.length}`);
  }
  return lines.join('\n');
}

export default {
  name: 'edit',
  aliases: ['معدل', 'المعدل', 'تعديل', 'edit', 'edited'],
  category: 'messages',
  description: 'عرض الرسالة المعدلة (قبل/بعد) بالرد أو أحدث تعديل — وروت لو البوت كان مقفول.',
  usage: 'معدل (بالرد أو في الشات)',
  async run(ctx) {
    const { chatJid, msg, reply, send } = ctx;
    if (!chatJid || chatJid.endsWith('@broadcast') || chatJid.endsWith('@newsletter')) {
      await send({ text: USAGE }, { quoted: msg });
      return;
    }

    let rec = null;
    if (reply?.stanzaId) {
      rec = getMessageRecord(reply.stanzaId, chatJid);

      // لو البوت ما كانش شغال وقت التعديل، نجرب نسترجع النسخة الأصلية من ذاكرة واتساب (روت)
      if (!rec || !rec.edited) {
        try {
          const recovered = await recoverEditedFromPhone({
            keyId: reply.stanzaId,
            jids: [chatJid, msg.key.remoteJidAlt],
          });
          const rootRec = recovered.find((r) => r.id === reply.stanzaId) || recovered[0] || null;
          if (rootRec?.edited) rec = rootRec;
        } catch (err) {
          console.warn(`[root-history] Edit recovery failed: ${err?.message || err}`);
        }
      }

      if (!rec) {
        // لو مش متسجلة عندنا، نحاول نستخدم النص المقتبس (النسخة الحالية بعد التعديل) كحل أخير
        const quotedText =
          reply.quotedMessage?.conversation ||
          reply.quotedMessage?.extendedTextMessage?.text ||
          reply.quotedMessage?.editedMessage?.message?.conversation ||
          reply.quotedMessage?.editedMessage?.message?.extendedTextMessage?.text ||
          null;
        if (quotedText) {
          await send(
            {
              text:
                `✏️ *النسخة الحالية من الرسالة:*\n${quotedText}\n\n` +
                'ℹ️ النسخة الأصلية قبل التعديل مش متسجلة عند الأداة ولا في ذاكرة واتساب.',
            },
            { quoted: msg }
          );
          return;
        }
        await send({ text: '❕ الرسالة دي مش متسجلة عند الأداة عشان أقدر أطلع المعدل.' }, { quoted: msg });
        return;
      }
      if (!rec.edited) {
        await send({ text: '❕ الرسالة دي مش متعدلة.' }, { quoted: msg });
        return;
      }
    } else {
      rec = getLatestEditedMessage(chatJid);
      if (!rec) {
        try {
          await recoverEditedFromPhone({ jids: [chatJid, msg.key.remoteJidAlt] });
          rec = getLatestEditedMessage(chatJid);
        } catch (err) {
          console.warn(`[root-history] Edit recovery failed: ${err?.message || err}`);
        }
      }
      if (!rec) {
        await send(
          { text: '❕ مفيش رسائل متعدلة متسجلة في الشات ده لحد دلوقتي — اعمل رد بـ *معدل* على الرسالة المعدلة.' },
          { quoted: msg }
        );
        return;
      }
    }

    console.log(`[edit] Showing edited message ${rec.id} in ${chatJid}`);
    await send({ text: buildEditedText(rec) }, { quoted: msg });
  },
};
