// تنظیمات مرکزی ربات پرامپت چهره.
export const CONFIG = {
  projectName: 'X-Prompt | پرامپت چهره',
  botUsername: '@x_promptbot',
  // کانال مقصد پست‌ها (انتخاب امیر) — ربات باید در آن ادمین باشد.
  channel: '@xentrapro',
  channelUrl: 'https://t.me/xentrapro',
  // مدیر اصلی؛ فقط او پنل مدیریت را می‌بیند.
  mainAdminId: 738529336,
  // ساعت‌های پیش‌فرض پست به وقت تهران؛ از پنل مدیریت قابل تغییر است.
  defaultTimes: ['10:00', '16:00', '21:00'],
  // فایل صف پرامپت‌ها در مخزن عمومی پروژه؛ جمع‌آورنده آن را به‌روز می‌کند
  // و ربات از همین نشانی همگام‌سازی می‌کند.
  promptsJsonUrl:
    'https://raw.githubusercontent.com/amirshahaksinger2-svg/face-prompt-bot/main/data/prompts.json',
};
