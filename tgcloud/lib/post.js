// پست‌کردن یک پرامپت در کانال: انتخاب یکی‌درمیان، ارسال،
// ثبت نتیجه و گزارش خطا به مدیر. پست ناموفق در صف می‌ماند.
import { api } from 'sdk';
import { CONFIG } from './config.js';
import { formatPostParts, nextWantedType, TYPE_LABEL, escapeHtml, orderPreview } from './logic.js';
import { nextQueuedOfType, queuedOfType, lastPostedType, markPosted, logPost } from './store.js';

const CAPTION_LIMIT = 1024;


async function sendFormatted(chatId, item) {
  try {
    await sendParts(chatId, item, true);
  } catch (e) {
    const msg = (e && e.description) || (e && e.message) || String(e);
    if (!/parse|entit/i.test(msg)) throw e;
    // تلگرام بلوک کد داخل نقل‌قول را نپذیرفت: همان پست با نقل‌قول
    // ساده (بدون لمس-کپی) ارسال می‌شود تا پست از دست نرود.
    console.error('لمس-کپی داخل نقل‌قول پذیرفته نشد؛ ارسال ساده', e);
    await sendParts(chatId, item, false);
  }
}

async function sendParts(chatId, item, tapCopy) {
  const parts = formatPostParts(item, CONFIG.channel, tapCopy);
  if (item.imageUrl && parts.length === 1 && parts[0].length <= CAPTION_LIMIT) {
    await api.sendPhoto({
      chat_id: chatId,
      photo: item.imageUrl,
      caption: parts[0],
      parse_mode: 'HTML',
    });
    return;
  }
  if (item.imageUrl) {
    // کپشن عکس جا نمی‌شود: اول عکس با عنوان، بعد متن کامل پرامپت.
    await api.sendPhoto({
      chat_id: chatId,
      photo: item.imageUrl,
      caption: '<b>' + escapeHtml(item.title) + '</b>',
      parse_mode: 'HTML',
    });
  }
  for (let i = 0; i < parts.length; i++) {
    await api.sendMessage({
      chat_id: chatId,
      text: parts[i],
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    });
  }
}

async function reportToAdmin(text) {
  try {
    await api.sendMessage({ chat_id: CONFIG.mainAdminId, text });
  } catch (e) {
    console.error('گزارش به مدیر ارسال نشد', e);
  }
}

// یک پرامپت پست می‌کند. خروجی: { ok, item?, error?, empty? }
export async function postNext(reason) {
  const wanted = nextWantedType(await lastPostedType());
  const other = nextWantedType(wanted);
  const item = (await nextQueuedOfType(wanted)) || (await nextQueuedOfType(other));

  if (!item) {
    await logPost({ ok: false, error: 'صف خالی است (' + reason + ')' });
    await reportToAdmin(
      '⚠️ ربات پرامپت چهره: صف خالی است و چیزی برای پست در ' +
      CONFIG.channel + ' نبود. از پنل، «همگام‌سازی منابع» را بزن.');
    return { ok: false, empty: true };
  }

  try {
    await sendFormatted(CONFIG.channel, item);
  } catch (e) {
    const msg = (e && e.description) || (e && e.message) || String(e);
    console.error('پست در کانال ناموفق بود', e);
    await logPost({ promptHash: item.hash, type: item.type, ok: false, error: msg });
    await reportToAdmin(
      '❌ پست پرامپت در ' + CONFIG.channel + ' ناموفق بود و پرامپت در صف ماند.\n' +
      'علت: ' + msg + '\n' +
      'اگر علت «ادمین نبودن ربات» است، ربات را در کانال ادمین کن.');
    return { ok: false, item, error: msg };
  }

  await markPosted(item.id);
  await logPost({ promptHash: item.hash, type: item.type, ok: true });
  return { ok: true, item };
}

// پیش‌نمایش مدیر: چند پرامپت بعدی صف را دقیقاً با قالب پست کانال
// برای خود مدیر می‌فرستد؛ چیزی پست یا از صف کم نمی‌شود.
export async function sendPreviewTo(chatId, count) {
  const n = count || 5;
  const wanted = nextWantedType(await lastPostedType());
  const identity = await queuedOfType('identity', n);
  const portrait = await queuedOfType('portrait', n);
  const items = orderPreview(identity, portrait, wanted, n);
  for (const item of items) {
    await sendFormatted(chatId, item);
  }
  return items.length;
}

// ارسال پیش‌نمایش/انتشار پست فورواردی: یک عکس با کپشن، چند عکس
// به‌صورت آلبوم (کپشن روی عکس اول)، یا فقط متن. دکمه‌ها فقط برای
// پیش‌نمایش مدیر فرستاده می‌شوند؛ آلبوم دکمه نمی‌گیرد، پس دکمه‌ها
// در پیام جداگانه زیر آلبوم می‌آیند.
export async function sendForwardDraft(chatId, draft, keyboard) {
  const photos = draft.photos || (draft.photo ? [draft.photo] : []);
  const html = draft.html || '';
  if (photos.length > 1) {
    const media = photos.map((fileId, i) => (i === 0 && html.length <= 1024)
      ? { type: 'photo', media: fileId, caption: html, parse_mode: 'HTML' }
      : { type: 'photo', media: fileId });
    await api.sendMediaGroup({ chat_id: chatId, media });
    if (html.length > 1024) {
      await api.sendMessage({
        chat_id: chatId, text: html, parse_mode: 'HTML',
        disable_web_page_preview: true,
      });
    }
    if (keyboard) {
      await api.sendMessage({
        chat_id: chatId,
        text: '👆 پیش‌نمایش آلبوم با لینک ' + CONFIG.channel + ' است.',
        reply_markup: keyboard,
      });
    }
    return;
  }
  // reply_markup خالی (null) را تلگرام رد می‌کند؛ فقط وقتی دکمه هست اضافه می‌شود.
  const markup = keyboard ? { reply_markup: keyboard } : {};
  if (photos.length === 1 && html.length <= 1024) {
    await api.sendPhoto({
      chat_id: chatId, photo: photos[0], caption: html, parse_mode: 'HTML',
      ...markup,
    });
    return;
  }
  if (photos.length === 1) await api.sendPhoto({ chat_id: chatId, photo: photos[0] });
  await api.sendMessage({
    chat_id: chatId, text: html, parse_mode: 'HTML',
    disable_web_page_preview: true, ...markup,
  });
}
