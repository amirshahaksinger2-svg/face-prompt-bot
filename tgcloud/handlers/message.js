// هندلر پیام‌ها: پنل مدیریت برای مدیر اصلی، معرفی کانال برای بقیه.
// افزودن ساعت پست: مدیر یک ساعت مثل 18:30 می‌فرستد.
import { api } from 'sdk';
import { CONFIG } from '../lib/config.js';
import { panelText, panelKeyboard, publicText, publicKeyboard } from '../lib/menu.js';
import { getTimes, setTimes, promptByHash, getSetting, setSetting } from '../lib/store.js';
import { sendForwardDraft } from '../lib/post.js';
import { isValidTime, escapeHtml, TYPE_HINT, forwardedPostHtml } from '../lib/logic.js';

async function sendPanel(chatId, extraText) {
  const text = (extraText ? extraText + '\n\n' : '') + (await panelText());
  await api.sendMessage({
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    reply_markup: await panelKeyboard(),
  });
}


// پست فورواردشده از کانال دیگر: لینک‌ها با کانال خودمان عوض می‌شود،
// پیش‌نمایش با دکمه انتشار برای مدیر می‌آید و تا نزند چیزی پست نمی‌شود.
// آلبوم (چند عکس با یک media_group_id) تکه‌تکه می‌رسد؛ عکس‌ها جمع
// می‌شوند و فقط آخرین تکه پیش‌نمایش آلبومی را می‌فرستد.
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function handleForwardedPost(message, chatId) {
  const photo = message.photo && message.photo.length
    ? message.photo[message.photo.length - 1].file_id : null;
  const rawText = message.caption || message.text || '';
  const entities = message.caption_entities || message.entities || [];
  const groupId = message.media_group_id || null;

  let draft = { photos: photo ? [photo] : [], html: '', groupId };
  if (groupId) {
    try {
      const prev = JSON.parse((await getSetting('pending_forward', '')) || 'null');
      if (prev && prev.groupId === groupId) draft = prev;
    } catch (e) {
      console.error('خواندن پیش‌نویس آلبوم ناموفق بود', e);
    }
    if (photo && draft.photos.indexOf(photo) === -1) draft.photos.push(photo);
  }
  if (rawText) {
    draft.html = forwardedPostHtml(rawText, entities, CONFIG.channel, CONFIG.channelUrl);
  }
  if (!draft.html) {
    draft.html = '🔗 ' + CONFIG.channel;
  }
  draft.stamp = Date.now();
  await setSetting('pending_forward', JSON.stringify(draft));

  if (groupId) {
    // صبر می‌کنیم تا بقیه عکس‌های آلبوم برسند؛ اگر تکه تازه‌تری آمد،
    // همان تکه پیش‌نمایش را می‌فرستد و این یکی ساکت می‌ماند.
    await sleep(3000);
    let latest = null;
    try {
      latest = JSON.parse((await getSetting('pending_forward', '')) || 'null');
    } catch (e) {
      console.error('خواندن پیش‌نویس آلبوم ناموفق بود', e);
    }
    if (!latest || latest.stamp !== draft.stamp) return;
    draft = latest;
  }

  const keyboard = { inline_keyboard: [[
    { text: '📢 انتشار در کانال', callback_data: 'publish_forward', style: 'success' },
    { text: '❌ لغو', callback_data: 'cancel_forward', style: 'danger' },
  ]] };
  await sendForwardDraft(chatId, draft, keyboard);
  if (draft.photos.length <= 1) {
    await api.sendMessage({
      chat_id: chatId,
      text: '👆 پیش‌نمایش پست با لینک ' + CONFIG.channel +
        ' است. اگر درست است «📢 انتشار در کانال» را بزن تا با عکس و متن در کانال منتشر شود.',
    });
  }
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

  // هر پیام دیگری از مدیر (عکس و کپشن یا متن) پست کانال دیگر است
  // که باید با لینک کانال خودمان بازنشر شود؛ /start پنل را می‌آورد.
  if (text !== '/start' && (message.photo || text)) {
    await handleForwardedPost(message, chatId);
    return;
  }

  await sendPanel(chatId);
}
