// language: JavaScript (ESM), file: src/commands/send.js, runtime: Node.js 20+
import { startSendFlow } from '../sendflow.js';

export default {
  name: 'send',
  aliases: ['ارسال', 'ارسل', 'send'],
  category: 'send',
  description: 'إرسال رسالة/ميديا عدد مرات بسرعة — تفاعلي: ابعت الرسالة، وبعدها اكتب العدد.',
  usage: 'ارسال (ثم الرسالة ثم العدد)',
  async run(ctx) {
    await startSendFlow(ctx);
  },
};
