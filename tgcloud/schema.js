// دیتابیس ربات پرامپت چهره.
// نکته: پلتفرم Serverless کلید خارجی ندارد؛ ارتباط‌ها با ستون معمولی
// و در کد مدیریت می‌شوند.
import { table, integer, text, boolean, index, sql } from 'sdk/db';

// تنظیمات قابل تغییر از پنل مدیریت: ساعت‌های پست، روشن/خاموش،
// آخرین نوبت انجام‌شده و مانند آن. کلید/مقدار متنی.
export const settings = table('settings', {
  key: text('key').primaryKey(),
  value: text('value'),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
});

// صف پرامپت‌ها. hash یکتاست تا هیچ پرامپتی دوبار وارد صف یا پست نشود.
// status: queued (در صف) یا posted (پست‌شده).
export const prompts = table('prompts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  hash: text('hash').unique().notNull(),
  type: text('type').notNull(), // identity | portrait
  title: text('title').notNull(),
  prompt: text('prompt').notNull(),
  malePrompt: text('male_prompt'),
  imageUrl: text('image_url'),
  source: text('source'),
  sourceUrl: text('source_url'),
  status: text('status').default('queued'),
  createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
  postedAt: integer('posted_at', { mode: 'timestamp' }),
}, (t) => ({
  statusTypeIdx: index('idx_prompts_status_type').on(t.status, t.type),
}));

// گزارش هر تلاش برای پست (موفق یا ناموفق) — برای آمار و یکی‌درمیان بودن.
export const postLog = table('post_log', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  promptHash: text('prompt_hash'),
  type: text('type'),
  channel: text('channel'),
  ok: boolean('ok').default(false),
  error: text('error'),
  createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
}, (t) => ({
  createdIdx: index('idx_post_log_created').on(t.createdAt),
}));
