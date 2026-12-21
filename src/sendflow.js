// language: JavaScript (ESM), file: src/sendflow.js, runtime: Node.js 20+
// أمر «ارسال» التفاعلي: يسأل عن الرسالة، بعدين العدد، وبعدين يبعتها العدد المطلوب بسرعة عالية.
import pino from 'pino';
import { getContentType, downloadMediaMessage } from '@whiskeysockets/baileys';
import { normalizeArabic } from './util.js';

const silentLogger = pino({ level: 'silent' });
const FLOW_TTL_MS = 5 * 60 * 1000;
const CONCURRENCY = Math.max(1, Number(process.env.WA_SEND_CONCURRENCY) || 25);

const pending = new Map(); // flowKey -> { step: 'content' | 'count', payload, ts }
const activeJobs = new Map(); // flowKey -> { cancelled, sent, failed }

export function makeFlowKey(chatJid, msg, senderDigits) {
  const who = msg.key.fromMe ? 'me' : senderDigits || 'owner';
  return `${chatJid}|${who}`;
}

function cleanText(text) {
  return normalizeArabic(String(text || ''))
    .replace(/^[.\/!#،,]+\s*/, '')
    .toLowerCase()
    .trim();
}

function isCancelText(text) {
  const t = cleanText(text);
  return ['الغاء', 'الغي', 'لغاء', 'cancel', 'كنسل'].includes(t);
}

function parseCount(text) {
  if (!text) return null;
  const s = String(text)
    .trim()
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[,،_\s]/g, '');
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

async function buildPayloadFromMessage(msg, content, sock) {
  const type = getContentType(content);
  if (!type) return null;

  const text =
    typeof content.conversation === 'string'
      ? content.conversation
      : typeof content.extendedTextMessage?.text === 'string'
        ? content.extendedTextMessage.text
        : null;
  if (type === 'conversation' || type === 'extendedTextMessage') {
    return text ? { text } : null;
  }

  const media = content[type];
  if (!media || typeof media !== 'object') return null;

  const supported = ['imageMessage', 'videoMessage', 'audioMessage', 'stickerMessage', 'documentMessage'];
  if (!supported.includes(type)) return null;

  const buffer = await downloadMediaMessage(
    msg,
    'buffer',
    {},
    { logger: silentLogger, reuploadRequest: sock?.updateMediaMessage }
  );
  if (!buffer || !buffer.length) throw new Error('الملف فاضي');

  if (type === 'imageMessage') {
    return {
      image: buffer,
      mimetype: media.mimetype || 'image/jpeg',
      ...(media.caption ? { caption: media.caption } : {}),
    };
  }
  if (type === 'videoMessage') {
    return {
      video: buffer,
      mimetype: media.mimetype || 'video/mp4',
      ...(media.caption ? { caption: media.caption } : {}),
      ...(media.gifPlayback ? { gifPlayback: true } : {}),
    };
  }
  if (type === 'audioMessage') {
    const payload = {
      audio: buffer,
      mimetype: media.mimetype || 'audio/ogg; codecs=opus',
      ptt: Boolean(media.ptt),
    };
    const seconds = Number(media.seconds);
    if (Number.isFinite(seconds) && seconds > 0) payload.seconds = Math.round(seconds);
    return payload;
  }
  if (type === 'stickerMessage') {
    return { sticker: buffer };
  }
  return {
    document: buffer,
    mimetype: media.mimetype || 'application/octet-stream',
    fileName: media.fileName || 'file',
    ...(media.caption ? { caption: media.caption } : {}),
  };
}

/** بدء أمر «ارسال»: نسأل عن الرسالة */
export async function startSendFlow({ flowKey, msg, send }) {
  if (activeJobs.has(flowKey)) {
    await send(
      { text: '⚠️ فيه عملية إرسال شغالة بالفعل في الشات ده — استنى تخلص أو اكتب .ايقاف.' },
      { quoted: msg }
    );
    return;
  }
  pending.set(flowKey, { step: 'content', ts: Date.now() });
  await send(
    {
      text:
        '✍️ ابعت الرسالة اللي عايز تبعتها (نص / صورة / فيديو / فويس / ستيكر / ملف).\n' +
        'للإلغاء اكتب: الغاء',
    },
    { quoted: msg }
  );
}

/**
 * يعالج رسالة المستخدم لو فيه عملية «ارسال» معلّقة في الشات ده.
 * يرجع true لو الرسالة اتستهلكت في العملية، أو false لو مفيش عملية معلّقة.
 */
export async function handlePendingInput({ flowKey, msg, content, text, sock, send, trackSent }) {
  const state = pending.get(flowKey);
  if (!state) return false;

  if (Date.now() - state.ts > FLOW_TTL_MS) {
    pending.delete(flowKey);
    return false;
  }

  if (isCancelText(text)) {
    pending.delete(flowKey);
    await send({ text: '✅ تم إلغاء الإرسال.' }, { quoted: msg });
    return true;
  }

  if (state.step === 'content') {
    let payload = null;
    try {
      payload = await buildPayloadFromMessage(msg, content, sock);
    } catch (err) {
      await send(
        { text: `⚠️ مقدرتش أجهز الرسالة: ${err?.message || err}\nابعت الرسالة تاني أو اكتب الغاء.` },
        { quoted: msg }
      );
      return true;
    }
    if (!payload) {
      await send(
        { text: '❕ النوع ده مش مدعوم. ابعت نص أو صورة/فيديو/فويس/ستيكر/ملف، أو اكتب الغاء.' },
        { quoted: msg }
      );
      return true;
    }
    pending.set(flowKey, { step: 'count', payload, ts: Date.now() });
    await send(
      { text: '🔢 ادخل العدد (كام مرة تبعتها؟) — اكتب رقم صحيح أكبر من 0، أو الغاء للإلغاء.' },
      { quoted: msg }
    );
    return true;
  }

  // step === 'count'
  const count = parseCount(text);
  if (!count) {
    await send({ text: '❔ اكتب العدد كرقم صحيح أكبر من 0، أو اكتب الغاء للإلغاء.' }, { quoted: msg });
    return true;
  }

  pending.delete(flowKey);
  const job = { cancelled: false, sent: 0, failed: 0 };
  activeJobs.set(flowKey, job);
  console.log(`[send] Starting ${count} message(s) in ${flowKey} (concurrency ${CONCURRENCY})`);

  // في الخلفية عشان البوت يفضل يرد على الأوامر (زي .ايقاف) ويستقبل رسائل
  void runBlast({ flowKey, chatJid: msg.key.remoteJid, payload: state.payload, count, sock, job, send, trackSent });
  return true;
}

async function runBlast({ flowKey, chatJid, payload, count, sock, job, send, trackSent }) {
  const startedAt = Date.now();
  let next = 0;
  let consecutiveErrors = 0;

  const worker = async () => {
    while (!job.cancelled && consecutiveErrors < 25) {
      const idx = next++;
      if (idx >= count) return;
      try {
        const sent = await sock.sendMessage(chatJid, payload);
        if (sent?.key?.id) trackSent(sent.key.id);
        job.sent++;
        consecutiveErrors = 0;
      } catch (err) {
        job.failed++;
        consecutiveErrors++;
        if (job.failed <= 3) console.warn(`[send] Chunk failed: ${err?.message || err}`);
      }
    }
  };

  const workers = Array.from({ length: Math.min(CONCURRENCY, count) }, () => worker());
  await Promise.all(workers);
  activeJobs.delete(flowKey);

  const secs = Math.max(0.001, (Date.now() - startedAt) / 1000);
  console.log(
    `[send] Finished: sent ${job.sent}/${count}${job.failed ? ` — failed ${job.failed}` : ''}` +
      `${job.cancelled ? ' — cancelled' : ''} in ${secs.toFixed(2)}s (${Math.round(job.sent / secs)} msg/s)`
  );

  if (job.failed > 0) {
    await send({
      text: `⚠️ خلص الإرسال: نجح ${job.sent} وفشل ${job.failed}${job.cancelled ? ' (اتوقف)' : ''}.`,
    }).catch(() => {});
  }
}

/** إلغاء عملية إرسال شغالة في الشات ده. يرجع true لو كان فيه عملية شغالة. */
export function cancelActiveBlast(flowKey) {
  const job = activeJobs.get(flowKey);
  if (!job) return false;
  job.cancelled = true;
  return true;
}
