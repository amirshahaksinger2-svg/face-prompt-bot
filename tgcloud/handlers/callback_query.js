// هندلر دکمه‌های پنل مدیریت (فقط مدیر اصلی).
import { api } from 'sdk';
import { CONFIG } from '../lib/config.js';
import { panelText, panelKeyboard } from '../lib/menu.js';
import { getTimes, setTimes, isEnabled, setEnabled, getSetting, setSetting } from '../lib/store.js';
import { postNext, sendPreviewTo } from '../lib/post.js';
import { syncPrompts } from '../lib/sync.js';

async function refreshPanel(chatId, messageId, extraText) {
  const text = (extraText ? extraText + '\n\n' : '') + (await panelText());
  try {
    await api.editMessageText({
      chat_id: chatId,
      message_id: messageId,
      text,
      parse_mode: 'HTML',
      reply_markup: await panelKeyboard(),
    });
  } catch (e) {
    // اگر ویرایش ممکن نبود (مثلاً متن همان قبلی است)، پیام تازه می‌فرستیم
    // تا مدیر حتماً نتیجه را ببیند.
    console.error('ویرایش پنل ناموفق بود، پیام تازه ارسال می‌شود', e);
    await api.sendMessage({
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      reply_markup: await panelKeyboard(),
    });
  }
}

export default async function (query) {
  if (!query || !query.message) return;
  const chatId = query.message.chat.id;
  const messageId = query.message.message_id;
  const fromId = query.from && query.from.id;
  const data = query.data || '';

  if (fromId !== CONFIG.mainAdminId) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'این بخش فقط برای مدیر ربات است.',
      show_alert: true,
    });
    return;
  }

  await api.answerCallbackQuery({ callback_query_id: query.id });

  if (data === 'panel') {
    await refreshPanel(chatId, messageId);
    return;
  }

  if (data === 'toggle') {
    const now = await isEnabled();
    await setEnabled(!now);
    await refreshPanel(chatId, messageId,
      !now ? '✅ پست خودکار روشن شد.' : '⛔ پست خودکار خاموش شد.');
    return;
  }

  if (data.indexOf('del_time:') === 0) {
    const t = data.slice('del_time:'.length);
    const times = (await getTimes()).filter((x) => x !== t);
    if (!times.length) {
      await refreshPanel(chatId, messageId,
        '⚠️ نمی‌شود همه ساعت‌ها را حذف کرد؛ دست‌کم یک ساعت باید بماند.');
      return;
    }
    await setTimes(times);
    await refreshPanel(chatId, messageId, '🗑 ساعت ' + t + ' حذف شد.');
    return;
  }

  if (data === 'post_now') {
    const result = await postNext('manual');
    if (result.ok) {
      await refreshPanel(chatId, messageId,
        '✅ یک پرامپت در ' + CONFIG.channel + ' پست شد: «' + result.item.title + '»');
    } else if (result.empty) {
      await refreshPanel(chatId, messageId,
        '⚠️ صف خالی است؛ اول «همگام‌سازی منابع» را بزن.');
    } else {
      await refreshPanel(chatId, messageId,
        '❌ پست ناموفق بود و پرامپت در صف ماند. علت: ' + result.error);
    }
    return;
  }

  if (data === 'preview') {
    const sent = await sendPreviewTo(chatId, 5);
    await api.sendMessage({
      chat_id: chatId,
      text: sent
        ? '👁 این ' + sent + ' پرامپت بعدی صف‌اند، دقیقاً با قالب پست کانال. چیزی پست نشد و از صف هم کم نشد.'
        : '⚠️ صف خالی است؛ اول «همگام‌سازی منابع» را بزن.',
      reply_markup: await panelKeyboard(),
    });
    return;
  }

  if (data === 'publish_forward' || data === 'cancel_forward') {
    const raw = await getSetting('pending_forward', null);
    if (!raw) {
      await api.sendMessage({
        chat_id: chatId,
        text: '⚠️ پستی برای انتشار نیست؛ اول پست کانال دیگر را برای ربات بفرست.',
      });
      return;
    }
    if (data === 'cancel_forward') {
      await setSetting('pending_forward', '');
      await api.sendMessage({ chat_id: chatId, text: '❌ انتشار لغو شد؛ چیزی در کانال پست نشد.' });
      return;
    }
    const draft = JSON.parse(raw);
    try {
      if (draft.photo && draft.html.length <= 1024) {
        await api.sendPhoto({
          chat_id: CONFIG.channel, photo: draft.photo,
          caption: draft.html, parse_mode: 'HTML',
        });
      } else {
        if (draft.photo) await api.sendPhoto({ chat_id: CONFIG.channel, photo: draft.photo });
        await api.sendMessage({
          chat_id: CONFIG.channel, text: draft.html, parse_mode: 'HTML',
          disable_web_page_preview: true,
        });
      }
      await setSetting('pending_forward', '');
      await api.sendMessage({
        chat_id: chatId,
        text: '✅ در ' + CONFIG.channel + ' منتشر شد.',
        reply_markup: await panelKeyboard(),
      });
    } catch (e) {
      const msg = (e && e.description) || (e && e.message) || String(e);
      console.error('انتشار پست فورواردی ناموفق بود', e);
      await api.sendMessage({
        chat_id: chatId,
        text: '❌ انتشار ناموفق بود و پیش‌نمایش نگه داشته شد. علت: ' + msg,
      });
    }
    return;
  }

  if (data === 'sync_now') {
    const result = await syncPrompts();
    if (result.ok) {
      await refreshPanel(chatId, messageId,
        '🔄 همگام‌سازی انجام شد: ' + result.added + ' پرامپت تازه به صف اضافه شد' +
        ' (' + result.skipped + ' تکراری یا نامناسب رد شد).');
    } else {
      await refreshPanel(chatId, messageId, '⚠️ ' + result.message);
    }
    return;
  }
}
