// language: JavaScript (ESM), file: src/commands/info.js, runtime: Node.js 20+
// أمر «معلومات»: تقرير منظم عن حساب واتساب لشخص (رقم/يوزر/اسم/حول/صورة/بيانات أعمال).
import { jidNormalizedUser, USyncQuery, USyncUser } from '@whiskeysockets/baileys';
import { getKnownName } from '../store.js';
import { isBroadcastJid, isGroupJid, jidToDigits } from '../util.js';

const USAGE =
  '❔ استخدم: *معلومات* ردّ على رسالة الشخص، أو *معلومات <رقم>*، أو اكتبها في الشات الخاص بيه.';

async function fetchBuffer(url, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function short(text, max = 160) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

async function resolveTarget({ sock, chatJid, msg, phone, reply }) {
  let targetJid = null;
  let targetAltJid = null;
  let displayPhone = null;

  if (phone) {
    const res = await sock.onWhatsApp(phone).catch(() => null);
    const hit = Array.isArray(res) ? res.find((r) => r?.exists) : null;
    if (!hit?.jid) return { error: `❕ الرقم +${phone} مش مسجل على واتساب.` };
    targetJid = jidNormalizedUser(hit.jid);
    displayPhone = phone;
  } else if (reply?.targetJid) {
    targetJid = jidNormalizedUser(reply.targetJid);
    targetAltJid = reply.targetAltJid ? jidNormalizedUser(reply.targetAltJid) : null;
    displayPhone = jidToDigits(targetAltJid) || jidToDigits(targetJid);
  } else if (isGroupJid(chatJid) || isBroadcastJid(chatJid)) {
    return { error: USAGE };
  } else {
    targetJid = jidNormalizedUser(chatJid);
    targetAltJid = msg.key.remoteJidAlt ? jidNormalizedUser(msg.key.remoteJidAlt) : null;
    displayPhone = jidToDigits(targetAltJid) || jidToDigits(targetJid);
  }

  if (!targetJid) return { error: USAGE };
  displayPhone = displayPhone || jidToDigits(targetAltJid) || jidToDigits(targetJid);

  const selfIds = [sock.user?.id, sock.user?.lid].filter(Boolean).map((j) => jidNormalizedUser(j));
  const isSelf = selfIds.includes(targetJid) || (targetAltJid && selfIds.includes(targetAltJid));
  return { targetJid, targetAltJid, displayPhone, isSelf };
}

async function fetchAbout(sock, targetJid, targetAltJid) {
  for (const jid of [targetJid, targetAltJid].filter(Boolean)) {
    try {
      const list = await sock.fetchStatus(jid);
      if (Array.isArray(list) && list.length) {
        const entry = list.find((e) => jidNormalizedUser(e.id) === jid) || list[0];
        return entry?.status?.status || null;
      }
    } catch {}
  }
  return null;
}

async function fetchUsername(sock, targetJid, isSelf) {
  if (isSelf) {
    try {
      const own = await sock.getUsername();
      if (own && 'username' in own) return { username: own.username || null, known: true };
    } catch {}
  }

  try {
    const query = new USyncQuery()
      .withContactProtocol()
      .withUsernameProtocol()
      .withStatusProtocol()
      .withUser(new USyncUser().withId(targetJid));
    const result = await sock.executeUSyncQuery(query);
    const entry =
      result?.list?.find((e) => jidNormalizedUser(e.id) === targetJid) || result?.list?.[0] || null;
    return {
      username: entry?.username || null,
      status: entry?.status?.status || null,
      known: true,
      contact: entry?.contact,
    };
  } catch (err) {
    return { username: null, known: false, error: err?.message || String(err) };
  }
}

async function fetchBusinessProfile(sock, targetJid, targetAltJid) {
  for (const jid of [targetJid, targetAltJid].filter(Boolean)) {
    try {
      const profile = await sock.getBusinessProfile(jid);
      if (profile) return profile;
    } catch {}
  }
  return null;
}

async function fetchProfilePicture(sock, targetJid, targetAltJid) {
  for (const jid of [targetJid, targetAltJid].filter(Boolean)) {
    try {
      const url = await sock.profilePictureUrl(jid, 'image');
      if (url) {
        const buffer = await fetchBuffer(url);
        if (buffer) return buffer;
      }
    } catch {}
  }
  return null;
}

function businessHoursLines(profile) {
  const config = profile?.business_hours?.business_config;
  if (!Array.isArray(config) || !config.length) return [];
  const lines = config
    .slice(0, 7)
    .map((h) => {
      const day = h.day || '';
      const mode = h.mode || '';
      if (mode === 'closed') return `${day}: مقفول`;
      if (h.open_time && h.close_time) return `${day}: ${h.open_time} - ${h.close_time}`;
      return day ? `${day}: ${mode || '—'}` : '';
    })
    .filter(Boolean);
  return lines.length ? ['🕒 ساعات العمل:', ...lines.map((l) => `   • ${l}`)] : [];
}

export default {
  name: 'info',
  aliases: ['معلومات', 'المعلومات', 'معلومات الحساب', 'info', 'account'],
  category: 'account',
  description: 'معلومات الحساب: الرقم، اليوزر، الاسم، الحول، الصورة، وبيانات الأعمال.',
  usage: 'معلومات (بالرد أو معلومات <رقم> أو في الشات الخاص)',
  async run(ctx) {
    const { sock, chatJid, msg, phone, reply, send } = ctx;
    const target = await resolveTarget({ sock, chatJid, msg, phone, reply });
    if (target.error) {
      await send({ text: target.error }, { quoted: msg });
      return;
    }

    const { targetJid, targetAltJid, displayPhone, isSelf } = target;
    const [usernameInfo, businessProfile, picBuffer, fallbackAbout] = await Promise.all([
      fetchUsername(sock, targetJid, isSelf),
      fetchBusinessProfile(sock, targetJid, targetAltJid),
      fetchProfilePicture(sock, targetJid, targetAltJid),
      fetchAbout(sock, targetJid, targetAltJid),
    ]);

    let name = getKnownName(targetJid) || getKnownName(targetAltJid);
    if (!name && isSelf) name = sock.user?.name || null;

    const username = usernameInfo.username;
    const about = usernameInfo.status ?? fallbackAbout;
    const label = displayPhone ? `+${displayPhone}` : targetJid.split('@')[0];

    const lines = [`👤 *معلومات الحساب${isSelf ? ' (أنت)' : ''}*`, ''];
    lines.push(`📱 *الرقم:* ${displayPhone ? '+' + displayPhone : '—'}`);
    if (username) {
      lines.push(`🆔 *اليوزر:* @${username}`);
    } else if (usernameInfo.known) {
      lines.push('🆔 *اليوزر:* — (مش حاطط يوزر)');
    } else {
      lines.push('🆔 *اليوزر:* مش متاح دلوقتي');
    }
    lines.push(`📛 *الاسم:* ${name || '—'}`);
    lines.push(`💬 *الحول:* ${about ? short(about, 180) : '— (مخفي أو فاضي)'}`);

    if (businessProfile) {
      lines.push('', '🏢 *حساب أعمال*');
      if (businessProfile.category) lines.push(`🏷️ *النوع:* ${short(businessProfile.category, 80)}`);
      if (businessProfile.description) lines.push(`📝 *الوصف:* ${short(businessProfile.description, 220)}`);
      if (businessProfile.address) lines.push(`📍 *العنوان:* ${short(businessProfile.address, 160)}`);
      if (Array.isArray(businessProfile.website) && businessProfile.website.length) {
        lines.push(`🌐 *الموقع:* ${short(businessProfile.website.join(' | '), 160)}`);
      }
      if (businessProfile.email) lines.push(`✉️ *الإيميل:* ${short(businessProfile.email, 120)}`);
      lines.push(...businessHoursLines(businessProfile));
    } else {
      lines.push('', '👤 *النوع:* حساب شخصي');
    }

    lines.push('', `🖼️ *الصورة:* ${picBuffer ? 'موجودة' : 'مخفية أو مش متاحة'}`);
    lines.push('ℹ️ *ملاحظة:* آخر ظهور/جهاز الطرف التاني مش متاحين من واتساب للأجهزة المرتبطة.');

    const text = lines.join('\n');
    if (picBuffer) {
      if (text.length <= 1000) {
        await send({ image: picBuffer, mimetype: 'image/jpeg', caption: text }, { quoted: msg });
      } else {
        await send({ image: picBuffer, mimetype: 'image/jpeg', caption: `🖼️ صورة بروفايل ${label}` }, { quoted: msg });
        await send({ text }, { quoted: msg });
      }
    } else {
      await send({ text }, { quoted: msg });
    }
  },
};
