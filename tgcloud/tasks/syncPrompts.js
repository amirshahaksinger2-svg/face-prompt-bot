// تسک زمان‌بندی‌شده: هر ۳۰ دقیقه صف پرامپت را از مخزن گیت‌هاب تازه می‌کند.
import { syncPrompts } from '../lib/sync.js';

export default async function () {
  const result = await syncPrompts();
  if (result.ok) {
    console.log('همگام‌سازی صف: ' + result.added + ' تازه، ' + result.skipped + ' ردشده');
  } else if (!result.skipped) {
    console.error('همگام‌سازی صف ناموفق بود', result.message);
  }
}
