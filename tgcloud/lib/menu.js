// پنل مدیریت فارسی ربات (فقط مدیر اصلی آن را می‌بیند).
import { CONFIG } from './config.js';
import { getTimes, isEnabled, queueCounts, getSetting } from './store.js';
import { tehranParts } from './logic.js';

export async function panelText() {
  const times = await getTimes();
  const enabled = await isEnabled();
  const counts = await queueCounts();
  const lastCheckRaw = await getSetting('last_task_check', '');
  const lastCheck = lastCheckRaw
    ? tehranParts(Date.parse(lastCheckRaw)).time : '—';
  const lastSlot = await getSetting('last_slot', '—');
  const now = tehranParts(Date.now());
  return [
    '🎨 <b>پنل مدیریت پرامپت چهره</b>',
    '',
    '📢 کانال مقصد: ' + CONFIG.channel,
    '🕐 ساعت الان تهران: ' + now.time,
    '⏰ ساعت‌های پست: ' + (times.length ? times.join(' ، ') : '—'),
    '🔘 وضعیت پست خودکار: ' + (enabled ? 'روشن ✅' : 'خاموش ⛔'),
    '',
    '📋 صف آماده: ' + counts.queued +
      ' (🪞 با عکس چهره: ' + counts.queuedIdentity +
      ' | 🎨 پرتره آماده: ' + counts.queuedPortrait + ')',
    '✅ پست‌شده تا امروز: ' + counts.posted,
    '🫀 آخرین بررسی خودکار ربات: ' + lastCheck + ' (تهران)',
    '🕘 آخرین نوبت پست خودکار: ' + lastSlot,
    ...(enabled ? [] : ['⚠️ پست خودکار خاموش است؛ برای انتشار در ساعت‌ها دکمه «روشن‌کردن پست خودکار» را بزن.']),
    '',
    'برای افزودن ساعت، همین‌جا بنویس مثلاً: 18:30',
    '📥 پست کانال دیگر را همین‌جا فوروارد کن تا لینکش با کانال خودمان عوض شود و با دکمه انتشار در کانال پست شود.',
  ].join('\n');
}

export async function panelKeyboard() {
  const times = await getTimes();
  const enabled = await isEnabled();
  const rows = [];
  // برای هر ساعت یک دکمه حذف
  for (const t of times) {
    rows.push([{ text: '🗑 حذف ساعت ' + t, callback_data: 'del_time:' + t }]);
  }
  rows.push([
    { text: enabled ? '⛔ خاموش‌کردن پست خودکار' : '✅ روشن‌کردن پست خودکار', callback_data: 'toggle' },
  ]);
  rows.push([
    { text: '▶️ پست فوری در کانال', callback_data: 'post_now' },
    { text: '🔄 همگام‌سازی منابع', callback_data: 'sync_now' },
  ]);
  rows.push([{ text: '👁 دیدن پرامپت‌ها و قالب', callback_data: 'preview' }]);
  rows.push([{ text: '🔁 تازه‌سازی پنل', callback_data: 'panel' }]);
  return { inline_keyboard: rows };
}

export function publicText() {
  return [
    '🎨 سلام! من ربات پرامپت چهره‌ام.',
    '',
    'هر روز پرامپت‌های آماده ساخت تصویر با چهره در کانال ' +
      CONFIG.channel + ' پست می‌کنم:',
    '🪞 پرامپت با عکس چهره خودت (Gemini و ChatGPT)',
    '🎨 پرتره آماده',
    '',
    'برای دیدن پرامپت‌ها عضو کانال شو 👇',
  ].join('\n');
}

export function publicKeyboard() {
  return {
    inline_keyboard: [[
      { text: '📢 کانال ' + CONFIG.channel, url: CONFIG.channelUrl },
    ]],
  };
}
