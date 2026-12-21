// خواندن و نوشتن دیتابیس ربات: تنظیمات، صف پرامپت و گزارش پست.
import { db } from 'sdk';
import { eq, and, asc, desc, sql } from 'sdk/db';
import { settings, prompts, postLog } from '../schema.js';
import { CONFIG } from './config.js';
import { isValidTime } from './logic.js';

export async function getSetting(key, fallback) {
  const row = await db.select().from(settings).where(eq(settings.key, key)).get();
  if (!row || row.value === null || row.value === undefined) return fallback;
  return row.value;
}

export async function setSetting(key, value) {
  await db.insert(settings)
    .values({ key, value: String(value) })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: String(value), updatedAt: sql`(unixepoch())` },
    })
    .run();
}

// ساعت‌های پست (به وقت تهران)؛ اگر هنوز تنظیم نشده، پیش‌فرض‌ها.
export async function getTimes() {
  const raw = await getSetting('post_times', null);
  if (!raw) return CONFIG.defaultTimes.slice();
  try {
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) {
      const valid = arr.filter(isValidTime);
      if (valid.length) return valid;
    }
  } catch (e) {
    console.error('post_times خراب است، پیش‌فرض استفاده می‌شود', e);
  }
  return CONFIG.defaultTimes.slice();
}

export async function setTimes(times) {
  const clean = [];
  for (const t of times || []) {
    if (isValidTime(t) && clean.indexOf(t) === -1) clean.push(t);
  }
  clean.sort();
  await setSetting('post_times', JSON.stringify(clean));
  return clean;
}

export async function isEnabled() {
  return (await getSetting('enabled', '1')) === '1';
}

export async function setEnabled(on) {
  await setSetting('enabled', on ? '1' : '0');
}

export async function queueCounts() {
  const queuedIdentity = await db.$count(
    prompts, and(eq(prompts.status, 'queued'), eq(prompts.type, 'identity')));
  const queuedPortrait = await db.$count(
    prompts, and(eq(prompts.status, 'queued'), eq(prompts.type, 'portrait')));
  const posted = await db.$count(prompts, eq(prompts.status, 'posted'));
  return {
    queuedIdentity,
    queuedPortrait,
    queued: queuedIdentity + queuedPortrait,
    posted,
  };
}

// قدیمی‌ترین پرامپت در صف از یک نوع مشخص (یا null).
export async function nextQueuedOfType(type) {
  const row = await db.select().from(prompts)
    .where(and(eq(prompts.status, 'queued'), eq(prompts.type, type)))
    .orderBy(asc(prompts.id))
    .limit(1)
    .get();
  return row || null;
}

// چند پرامپت اول صف از یک نوع (برای پیش‌نمایش مدیر؛ چیزی مصرف نمی‌شود).
export async function queuedOfType(type, limit) {
  return db.select().from(prompts)
    .where(and(eq(prompts.status, 'queued'), eq(prompts.type, type)))
    .orderBy(asc(prompts.id))
    .limit(limit || 5)
    .all();
}

export async function markPosted(id) {
  await db.update(prompts)
    .set({ status: 'posted', postedAt: sql`(unixepoch())` })
    .where(eq(prompts.id, id))
    .run();
}

export async function logPost(entry) {
  await db.insert(postLog).values({
    promptHash: entry.promptHash || null,
    type: entry.type || null,
    channel: entry.channel || CONFIG.channel,
    ok: !!entry.ok,
    error: entry.error ? String(entry.error).slice(0, 500) : null,
  }).run();
}

// نوع آخرین پست موفق؛ برای یکی‌درمیان بودن دو نوع.
export async function lastPostedType() {
  const row = await db.select().from(postLog)
    .where(eq(postLog.ok, true))
    .orderBy(desc(postLog.id))
    .limit(1)
    .get();
  return row ? row.type : null;
}

// یک پرامپت با هش (برای دکمه‌های کپی کانال).
export async function promptByHash(hash) {
  const row = await db.select().from(prompts)
    .where(eq(prompts.hash, hash))
    .limit(1)
    .get();
  return row || null;
}
