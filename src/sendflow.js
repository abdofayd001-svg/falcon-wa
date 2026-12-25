// language: JavaScript (ESM), file: src/sendflow.js, runtime: Node.js 20+
// أمر «ارسال» التفاعلي: يسأل عن الرسالة، بعدين العدد، وبعدين يبعتها العدد المطلوب بسرعة عالية.
import pino from 'pino';
import { getContentType, downloadMediaMessage } from '@whiskeysockets/baileys';
import { normalizeArabic } from './util.js';

const silentLogger = pino({ level: 'silent' });
const FLOW_TTL_MS = 5 * 60 * 1000;
// إرسال متدرّج: توازي أقل + فاصل زمني بين الرسائل عشان واتساب ميعملش rate-limit بعد أول ~20 رسالة.
const CONCURRENCY = Math.max(1, Number(process.env.WA_SEND_CONCURRENCY) || 2);
const INTERVAL_MS = Math.max(0, Number(process.env.WA_SEND_INTERVAL_MS ?? 250));
const MAX_ATTEMPTS = Math.max(1, Number(process.env.WA_SEND_MAX_ATTEMPTS) || 6);
const ABORT_AFTER = Math.max(1, Number(process.env.WA_SEND_ABORT_AFTER) || 5);

const pending = new Map(); // flowKey -> { step: 'content' | 'count', payload, ts }
const activeJobs = new Map(); // flowKey -> { cancelled, sent, failed }

function sleepCancelable(ms, job) {
  return new Promise((resolve) => {
    const end = Date.now() + ms;
    const tick = () => {
      if (job.cancelled || Date.now() >= end) return resolve();
      setTimeout(tick, Math.min(250, Math.max(1, end - Date.now())));
    };
    tick();
  });
}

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
export async function handlePendingInput({ flowKey, msg, content, text, sock, getSock, getStatus, send, trackSent }) {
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
  console.log(
    `[send] Starting ${count} message(s) in ${flowKey} (concurrency ${CONCURRENCY}, interval ${INTERVAL_MS}ms)`
  );

  // في الخلفية عشان البوت يفضل يرد على الأوامر (زي .ايقاف) ويستقبل رسائل
  void runBlast({
    flowKey,
    chatJid: msg.key.remoteJid,
    payload: state.payload,
    count,
    sock,
    getSock,
    getStatus,
    job,
    send,
    trackSent,
  });
  return true;
}

async function runBlast({ flowKey, chatJid, payload, count, sock, getSock, getStatus, job, send, trackSent }) {
  const startedAt = Date.now();
  let next = 0;
  let consecutiveFailed = 0;
  let aborted = false;
  let stopReason = '';
  let nextSlot = 0;

  const liveSock = () => (typeof getSock === 'function' ? getSock() : null) || sock;
  const statusOf = () => (typeof getStatus === 'function' ? getStatus() : null);

  const waitGate = async () => {
    while (!job.cancelled && !aborted) {
      const now = Date.now();
      const wait = Math.max(0, nextSlot - now);
      if (wait === 0) {
        nextSlot = now + INTERVAL_MS;
        return true;
      }
      await sleepCancelable(Math.min(wait, 250), job);
    }
    return false;
  };

  await send({ text: `🚀 بدء الإرسال: ${count} رسالة...` }).catch(() => {});

  const worker = async () => {
    while (!job.cancelled && !aborted) {
      const idx = next++;
      if (idx >= count) return;

      let delivered = false;
      let lastErr = null;

      for (let attempt = 1; attempt <= MAX_ATTEMPTS && !job.cancelled && !aborted; attempt++) {
        if (statusOf() === 'logged_out') {
          aborted = true;
          stopReason = 'logged_out';
          break;
        }
        if (!(await waitGate())) break;

        const s = liveSock();
        if (!s) {
          lastErr = new Error('not connected');
        } else {
          try {
            const sent = await s.sendMessage(chatJid, payload);
            if (sent?.key?.id) trackSent(sent.key.id);
            job.sent++;
            consecutiveFailed = 0;
            delivered = true;
            break;
          } catch (err) {
            lastErr = err;
          }
        }

        if (attempt < MAX_ATTEMPTS && !job.cancelled && !aborted) {
          const delay = Math.min(15000, 1200 * 2 ** (attempt - 1));
          console.warn(
            `[send] Retry ${attempt}/${MAX_ATTEMPTS} for ${idx + 1}/${count} in ${delay}ms: ${lastErr?.message || lastErr}`
          );
          await sleepCancelable(delay, job);
        }
      }

      if (delivered || job.cancelled) continue;
      if (aborted) break;

      if (statusOf() === 'logged_out') {
        aborted = true;
        stopReason = 'logged_out';
        break;
      }

      job.failed++;
      consecutiveFailed++;
      console.warn(`[send] Failed ${idx + 1}/${count}: ${lastErr?.message || lastErr}`);
      if (consecutiveFailed >= ABORT_AFTER) {
        aborted = true;
        stopReason = 'too-many-failures';
      }
    }
  };

  const workers = Array.from({ length: Math.min(CONCURRENCY, count) }, () => worker());
  await Promise.all(workers);
  activeJobs.delete(flowKey);

  const secs = Math.max(0.001, (Date.now() - startedAt) / 1000);
  console.log(
    `[send] Finished: sent ${job.sent}/${count}${job.failed ? ` — failed ${job.failed}` : ''}` +
      `${job.cancelled ? ' — cancelled' : ''}${aborted ? ` — aborted (${stopReason})` : ''}` +
      ` in ${secs.toFixed(2)}s (${Math.round(job.sent / secs)} msg/s)`
  );

  let text;
  if (job.cancelled) {
    text = `🛑 تم إيقاف الإرسال: نجح ${job.sent} من ${count}${job.failed ? ` وفشل ${job.failed}` : ''}.`;
  } else if (aborted) {
    const reason =
      stopReason === 'logged_out' ? 'الحساب مش متصل بواتساب' : 'واتساب رفض أو قطع الاتصال';
    text = `⚠️ توقف الإرسال عند ${job.sent} من ${count} — ${reason}. استنى شوية وجرّب تاني.`;
  } else if (job.failed > 0) {
    text = `⚠️ خلص الإرسال: نجح ${job.sent} من ${count} وفشل ${job.failed}.`;
  } else {
    text = `✅ تم إرسال ${job.sent} من ${count} رسالة (${secs.toFixed(1)} ث).`;
  }
  await send({ text }).catch(() => {});
}

/** إلغاء عملية إرسال شغالة في الشات ده. يرجع true لو كان فيه عملية شغالة. */
export function cancelActiveBlast(flowKey) {
  const job = activeJobs.get(flowKey);
  if (!job) return false;
  job.cancelled = true;
  return true;
}
