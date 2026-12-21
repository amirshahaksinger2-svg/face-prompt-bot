// هندلر پیام‌ها: پنل مدیریت برای مدیر اصلی، معرفی کانال برای بقیه.
// افزودن ساعت پست: مدیر یک ساعت مثل 18:30 می‌فرستد.
import { api } from 'sdk';
import { CONFIG } from '../lib/config.js';
import { panelText, panelKeyboard, publicText, publicKeyboard } from '../lib/menu.js';
import { getTimes, setTimes, promptByHash } from '../lib/store.js';
import { isValidTime, escapeHtml, TYPE_HINT } from '../lib/logic.js';

async function sendPanel(chatId, extraText) {
  const text = (extraText ? extraText + '\n\n' : '') + (await panelText());
  await api.sendMessage({
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    reply_markup: await panelKeyboard(),
  });
}

export default async function (message) {
  if (!message || !message.chat) return;
  const chatId = message.chat.id;
  const fromId = message.from && message.from.id;
  const text = (message.text || '').trim();

  // دکمه‌های کپی کانال: /start copy_f_<hash> یا copy_m_<hash>
  const copyMatch = text.match(/^\/start copy_([fm])_([A-Za-z0-9-]+)$/);
  if (copyMatch) {
    const item = await promptByHash(copyMatch[2]);
    const promptText = item && (copyMatch[1] === 'm' ? item.malePrompt : item.prompt);
    if (!promptText) {
      await api.sendMessage({
        chat_id: chatId,
        text: '⚠️ این پرامپت پیدا نشد؛ از پست کانال دوباره روی دکمه کپی بزن.',
        reply_markup: publicKeyboard(),
      });
      return;
    }
    const label = copyMatch[1] === 'm' ? '👨 پرامپت پسر' : '👩 پرامپت دختر';
    await api.sendMessage({
      chat_id: chatId,
      text: label + ' — روی متن بزن تا کپی شود:\n\n<pre>' +
        escapeHtml(promptText) + '</pre>\n\n' +
        (TYPE_HINT[item.type] || TYPE_HINT.portrait),
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      reply_markup: publicKeyboard(),
    });
    return;
  }

  if (fromId !== CONFIG.mainAdminId) {
    await api.sendMessage({
      chat_id: chatId,
      text: publicText(),
      reply_markup: publicKeyboard(),
    });
    return;
  }

  // افزودن ساعت پست با فرستادن خود ساعت، مثلاً 18:30
  // ارقام فارسی هم پذیرفته می‌شوند.
  const normalized = text.replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
  if (isValidTime(normalized)) {
    const times = await getTimes();
    if (times.indexOf(normalized) !== -1) {
      await sendPanel(chatId, 'ℹ️ ساعت ' + normalized + ' از قبل در لیست هست.');
      return;
    }
    times.push(normalized);
    const saved = await setTimes(times);
    await sendPanel(chatId, '✅ ساعت ' + normalized + ' اضافه شد. ساعت‌های پست: ' + saved.join(' ، '));
    return;
  }

  await sendPanel(chatId);
}
