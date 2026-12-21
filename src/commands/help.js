// language: JavaScript (ESM), file: src/commands/help.js, runtime: Node.js 20+
// أمر «اوامر»: يعرض كل الأوامر مرتبة تحت أقسام، وتحت كل أمر شرحه.
import { BOT_EMOJI, BOT_NAME } from '../branding.js';
import { commandMeta, getLanguage } from '../i18n.js';

const CATEGORY_ORDER = ['account', 'media', 'messages', 'send', 'admin', 'tool'];
const CATEGORY_LABELS = {
  account: '👤 الحساب',
  media: '📥 الميديا',
  messages: '💬 الرسائل',
  send: '⚡ الإرسال',
  admin: '🛡️ الإدارة',
  tool: '⚙️ الأداة',
};

function commandLine(def) {
  const meta = commandMeta(def);
  const isEn = getLanguage() === 'en';
  const aliases = (def.aliases || [])
    .filter((a) => a && a !== def.name)
    .filter((a) => !isEn || /^[a-z0-9 ]+$/i.test(a))
    .slice(0, 3);
  const aliasText = aliases.length ? ` (${aliases.join(' / ')})` : '';
  const desc = meta.description || def.usage || '—';
  return `• *${meta.name}*${aliasText}\n   └ ${desc}`;
}

export default {
  name: 'help',
  aliases: ['اوامر', 'الأوامر', 'الاوامر', 'help', 'commands', 'مساعده', 'مساعدة'],
  category: 'tool',
  description: 'قائمة بكل الأوامر مرتبة تحت أقسام، وتحت كل أمر شرحه.',
  usage: 'اوامر',
  async run(ctx) {
    const { send, msg } = ctx;
    const list = Array.isArray(ctx.commands) ? ctx.commands : [];
    if (!list.length) {
      await send({ text: '❕ مفيش أوامر متسجلة.' }, { quoted: msg });
      return;
    }

    const order = new Map(CATEGORY_ORDER.map((c, i) => [c, i]));
    const sorted = [...list].sort((a, b) => {
      const ca = order.has(a.category) ? order.get(a.category) : CATEGORY_ORDER.length;
      const cb = order.has(b.category) ? order.get(b.category) : CATEGORY_ORDER.length;
      if (ca !== cb) return ca - cb;
      return list.indexOf(a) - list.indexOf(b);
    });

    const title = getLanguage() === 'en' ? 'Falcon — Tool commands' : `${BOT_NAME} — أوامر الأداة`;
    const lines = [`${BOT_EMOJI} *${title}*`, ''];
    let current = null;
    for (const def of sorted) {
      const category = def.category || 'tool';
      if (category !== current) {
        if (current !== null) lines.push('');
        lines.push(`*${CATEGORY_LABELS[category] || CATEGORY_LABELS.tool}*`);
        current = category;
      }
      lines.push(commandLine(def));
    }
    lines.push('', 'ℹ️ تقدر تكتب الأمر في أي شات من رقمك، والنقطة قبل الأمر اختيارية (مثلاً .معلومات).');

    await send({ text: lines.join('\n') }, { quoted: msg });
  },
};
