// تسک زمان‌بندی‌شده: هر دقیقه اجرا می‌شود (tgcloud.jsonc) و اگر ساعت
// تهران به یکی از ساعت‌های تنظیم‌شده در پنل رسیده باشد، پست می‌گذارد.
// ساعت‌ها در دیتابیس‌اند، پس تغییرشان از پنل نیازی به دیپلوی ندارد.
import { getTimes, isEnabled, getSetting, setSetting } from '../lib/store.js';
import { dueSlot } from '../lib/logic.js';
import { postNext } from '../lib/post.js';
import { syncPrompts } from '../lib/sync.js';

export default async function () {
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
