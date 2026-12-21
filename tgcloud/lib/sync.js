// همگام‌سازی صف با فایل data/prompts.json که جمع‌آورنده در گیت‌هاب
// می‌سازد. پرامپت‌های تکراری (هش یکسان) دوباره وارد نمی‌شوند و
// پرامپت پست‌شده هم هرگز برنمی‌گردد، چون ردیفش با همان هش می‌ماند.
import { db, fetch } from 'sdk';
import { eq, and, isNull } from 'sdk/db';
import { prompts } from '../schema.js';
import { CONFIG } from './config.js';
import { filterPrompt, makeItem } from './logic.js';

export async function syncPrompts() {
  const url = CONFIG.promptsJsonUrl;
  if (!url || url.indexOf('REPLACE-ME') !== -1) {
    return {
      ok: false,
      skipped: true,
      message: 'نشانی مخزن گیت‌هاب هنوز در تنظیمات ربات وارد نشده است.',
    };
  }

  let data;
  try {
    const res = await fetch(url);
    if (!res.ok) {
      return { ok: false, message: 'دریافت صف ناموفق بود (HTTP ' + res.status + ').' };
    }
    data = await res.json();
  } catch (e) {
    console.error('همگام‌سازی صف ناموفق بود', e);
    return { ok: false, message: 'دریافت صف ناموفق بود: ' + ((e && e.message) || e) };
  }

  const items = data && Array.isArray(data.items) ? data.items : [];
  let added = 0;
  let skipped = 0;
  for (const raw of items) {
    // دفاع دوباره: حتی اگر فایل صف دست‌کاری شده باشد، فیلتر چهره اعمال می‌شود.
    if (!raw || !filterPrompt(raw.prompt).ok) { skipped++; continue; }
    const item = makeItem(raw);
    try {
      await db.insert(prompts).values({
        hash: item.hash,
        type: item.type,
        title: item.title,
        prompt: item.prompt,
        malePrompt: item.malePrompt,
        imageUrl: item.imageUrl,
        source: item.source,
        sourceUrl: item.sourceUrl,
        status: 'queued',
      }).run();
      added++;
    } catch (e) {
      // تعارض هش یکتا یعنی قبلاً در صف بوده یا پست شده؛ رد می‌شود.
      // اگر نسخه پسرانه تازه ساخته شده، روی ردیف در صف اضافه می‌شود.
      skipped++;
      if (item.malePrompt) {
        try {
          await db.update(prompts)
            .set({ malePrompt: item.malePrompt })
            .where(and(eq(prompts.hash, item.hash),
              eq(prompts.status, 'queued'), isNull(prompts.malePrompt)))
            .run();
        } catch (e2) {
          console.error('افزودن نسخه پسرانه به ردیف موجود ناموفق بود', e2);
        }
      }
    }
  }
  return { ok: true, added, skipped, total: items.length };
}
