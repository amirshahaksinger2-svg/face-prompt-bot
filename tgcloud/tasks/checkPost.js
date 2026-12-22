// تسک زمان‌بندی‌شده: هر دقیقه اجرا می‌شود (tgcloud.jsonc) و اگر ساعت
// تهران به یکی از ساعت‌های تنظیم‌شده در پنل رسیده باشد، پست می‌گذارد.
// ساعت‌ها در دیتابیس‌اند، پس تغییرشان از پنل نیازی به دیپلوی ندارد.
import { getTimes, isEnabled, getSetting, setSetting } from '../lib/store.js';
import { dueSlot } from '../lib/logic.js';
import { postNext, sendForwardDraft } from '../lib/post.js';
import { api } from 'sdk';
import { CONFIG } from '../lib/config.js';
import { syncPrompts } from '../lib/sync.js';

// پیش‌نمایش آلبوم فورواردی: وقتی از آخرین تکه آلبوم چند ثانیه گذشت،
// آلبوم کامل با دکمه‌های انتشار/لغو برای مدیر فرستاده می‌شود.
async function sendPendingAlbumPreview() {
  let draft = null;
  try {
    draft = JSON.parse((await getSetting('pending_forward', '')) || 'null');
  } catch (e) {
    console.error('خواندن پیش‌نویس آلبوم ناموفق بود', e);
    return;
  }
  if (!draft || !draft.groupId || draft.previewSent) return;
  if (Date.now() - (draft.stamp || 0) < 15000) return;
  const keyboard = { inline_keyboard: [[
    { text: '📢 انتشار در کانال', callback_data: 'publish_forward', style: 'success' },
    { text: '❌ لغو', callback_data: 'cancel_forward', style: 'danger' },
  ]] };
  try {
    await sendForwardDraft(CONFIG.mainAdminId, draft, keyboard);
    draft.previewSent = true;
    await setSetting('pending_forward', JSON.stringify(draft));
  } catch (e) {
    const msg = (e && e.description) || (e && e.message) || String(e);
    console.error('ارسال پیش‌نمایش آلبوم ناموفق بود', e);
    draft.previewSent = true;
    await setSetting('pending_forward', JSON.stringify(draft));
    await api.sendMessage({
      chat_id: CONFIG.mainAdminId,
      text: '⚠️ پیش‌نمایش آلبوم ساخته نشد. علت: ' + msg,
    });
  }
}

export default async function () {
  // ضربان تسک دقیقه‌ای برای تشخیص در پنل مدیریت ثبت می‌شود.
  try {
    await setSetting('last_task_check', new Date().toISOString());
  } catch (e) {
    console.error('ثبت ضربان تسک ناموفق بود', e);
  }
  await sendPendingAlbumPreview();
  if (!(await isEnabled())) return;

  const times = await getTimes();
  const lastSlot = await getSetting('last_slot', '');
  const slot = dueSlot(times, lastSlot, Date.now());
  if (!slot) return;

  // نوبت را قبل از پست ثبت می‌کنیم تا اگر تسک دوباره اجرا شد،
  // همان نوبت دوبار پست نشود. اگر پست ناموفق باشد، پرامپت در صف
  // می‌ماند و در نوبت بعدی یا با «پست فوری» ارسال می‌شود.
  await setSetting('last_slot', slot);

  // قبل از پست، صف را تازه می‌کنیم تا پرامپت‌های تازه جمع‌آوری‌شده برسند.
  const sync = await syncPrompts();
  if (!sync.ok && !sync.skipped) {
    console.error('همگام‌سازی قبل از پست ناموفق بود', sync.message);
  }

  await postNext('schedule:' + slot);
}
