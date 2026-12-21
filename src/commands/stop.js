// language: JavaScript (ESM), file: src/commands/stop.js, runtime: Node.js 20+
import { cancelActiveBlast } from '../sendflow.js';

export default {
  name: 'stop',
  aliases: ['ايقاف', 'وقف', 'الغاء', 'الغاء الارسال', 'ايقاف الارسال', 'stop'],
  category: 'send',
  description: 'إيقاف عملية «ارسال» الجارية في الشات.',
  usage: 'ايقاف',
  async run(ctx) {
    const stopped = cancelActiveBlast(ctx.flowKey);
    await ctx.send(
      { text: stopped ? '🛑 تم إيقاف الإرسال.' : '❕ مفيش إرسال شغال دلوقتي.' },
      { quoted: ctx.msg }
    );
  },
};
