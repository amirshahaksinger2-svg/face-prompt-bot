// منطق خالص ربات پرامپت چهره — بدون وابستگی به SDK.
// همین فایل هم در سندباکس Serverless اجرا می‌شود، هم جمع‌آورنده (Node)
// و تست‌های محلی از آن استفاده می‌کنند تا فیلتر و دسته‌بندی یکی باشد.
// قوانین سندباکس: بدون URL constructor، بدون Node globals.

export const TYPE_IDENTITY = 'identity'; // با عکس چهره خود کاربر
export const TYPE_PORTRAIT = 'portrait'; // پرتره آماده

export const TYPE_LABEL = {
  identity: '🪞 با عکس چهره خودت',
  portrait: '🎨 پرتره آماده',
};

export const TYPE_HINT = {
  identity: '✨ این پرامپت را همراه با عکس خودتان در Gemini یا ChatGPT بفرست',
  portrait: '✨ این پرامپت را در Gemini یا ChatGPT بفرست.',
};

// --- پاک‌سازی و نرمال‌سازی -------------------------------------------------

export function cleanPrompt(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let p = raw;
  p = p.replace(/<lora:[^>]*>/gi, ' '); // تگ‌های LoRA مخصوص Stable Diffusion
  p = p.replace(/^\s*\/imagine\s+(prompt:)?/i, ''); // پیشوند Midjourney
  p = p.replace(/\s--(ar|v|stylize|s|chaos|c|quality|q|niji|style|iw|seed)\b[^ ]*( [^ -][^ ]*)?/gi, ' ');
  p = p.replace(/[\u200b-\u200f\ufeff]/g, '');
  p = p.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return p;
}

export function normalizeForHash(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// هش پایدار FNV-1a (برای ضدتکرار کافی است؛ رمزنگاری نیست).
export function promptHash(text) {
  const s = normalizeForHash(text);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0') + '-' + s.length;
}

// --- دسته‌بندی نوع پرامپت ---------------------------------------------------

const IDENTITY_PATTERNS = [
  /uploaded (photo|image|picture|portrait|reference)/i,
  /reference (photo|image|face|portrait)/i,
  /(keep|preserve|maintain|retain) (the |her |his |their |your |my )?(exact |same |original )?(identity|facial identity|facial features|facial structure|face|likeness)/i,
  /exact (facial|face|identity|likeness)/i,
  /same (person|face|identity|man|woman)/i,
  /(my|your|the person'?s) (photo|face|picture|image)/i,
  /identity (anchor|reference|lock)/i,
  /face (swap|reference)/i,
  /based on \(?your photo/i,
  /edit (the|this) (uploaded )?(photo|portrait|image)/i,
];

export function classifyType(prompt) {
  const p = String(prompt || '');
  for (const re of IDENTITY_PATTERNS) {
    if (re.test(p)) return TYPE_IDENTITY;
  }
  return TYPE_PORTRAIT;
}

// --- فیلتر «فقط چهره» --------------------------------------------------------

const BLOCK_PATTERNS = [
  // محصول و تبلیغات
  /\b(product|advertis\w*|commercial|marketing|packaging|perfume bottle|brand(ing)?|logo|poster|flyer|banner|billboard|mockup|label design|infographic)\b/i,
  // غذا، ماشین و اشیای دیگر
  /\b(food|recipe|burger|pizza|coffee cup|car|vehicle|motorcycle|architecture|interior design|still life|koala|plushie|teddy|mascot)\b/i,
  // محتوای نامناسب
  /\b(nude|naked|nsfw|erotic|sexy|seductive|lingerie|bikini|cleavage|underwear|topless|porn\w*)\b/i,
  // کودک و نوجوان
  /\b(child|children|kid|kids|teen|teenager|toddler|baby|schoolgirl|schoolboy|young girl|young boy|little girl|little boy)\b/i,
];

const FACE_PATTERNS = [
  /\b(portrait|face|facial|headshot|selfie|close-?up)\b/i,
  /\b(person|man|woman|male|female|lady|gentleman|model|subject)\b/i,
  /\b(identity|likeness|uploaded photo|reference image)\b/i,
];

export const MIN_PROMPT_LEN = 40;
// پرامپت‌های «با عکس چهره» معمولاً بلند و دقیق‌اند؛ سقف بالا می‌ماند و
// پست بلند به صورت عکس + پیام متنی جدا ارسال می‌شود (سقف پیام تلگرام ۴۰۹۶).
export const MAX_PROMPT_LEN = 2500;

// خروجی: { ok, reason } — دلیل رد برای گزارش جمع‌آورنده.
export function filterPrompt(rawPrompt) {
  const p = cleanPrompt(rawPrompt);
  if (p.length < MIN_PROMPT_LEN) return { ok: false, reason: 'too-short' };
  if (p.length > MAX_PROMPT_LEN) return { ok: false, reason: 'too-long' };
  for (const re of BLOCK_PATTERNS) {
    if (re.test(p)) return { ok: false, reason: 'blocked-topic' };
  }
  // منظره/حیوان فقط وقتی رد می‌شود که آدمی در پرامپت نباشد
  // («پرتره زن در جنگل» می‌ماند، «منظره کوهستان» رد می‌شود).
  const scenery = /\b(landscape|mountain|forest|animal|cat|dog|bird|flower|building)\b/i;
  const person = /\b(person|man|woman|male|female|lady|gentleman|model|subject|identity)\b/i;
  if (scenery.test(p) && !person.test(p)) return { ok: false, reason: 'blocked-topic' };
  let hasFace = false;
  for (const re of FACE_PATTERNS) {
    if (re.test(p)) { hasFace = true; break; }
  }
  if (!hasFace) return { ok: false, reason: 'no-face' };
  return { ok: true, reason: 'ok' };
}

// --- عنوان فارسی --------------------------------------------------------------

const TITLE_KEYWORDS = [
  [/black and white|monochrome/i, 'سیاه‌وسفید'],
  [/cinematic/i, 'سینمایی'],
  [/golden hour|sunset/i, 'با نور غروب'],
  [/studio/i, 'آتلیه‌ای'],
  [/neon/i, 'نئونی'],
  [/anime/i, 'انیمه‌ای'],
  [/vintage|retro/i, 'به سبک قدیمی'],
  [/professional|linkedin|corporate/i, 'حرفه‌ای'],
  [/close-?up/i, 'نمای نزدیک'],
  [/fashion|editorial/i, 'فشن'],
  [/night|midnight/i, 'شبانه'],
  [/snow|winter/i, 'برفی'],
  [/beach|ocean|sea\b/i, 'کنار دریا'],
  [/city|urban|street/i, 'شهری'],
  [/nature|forest|garden/i, 'در طبیعت'],
  [/luxury|elegant/i, 'لوکس'],
  [/cyberpunk|futuristic/i, 'آینده‌نگرانه'],
  [/oil painting|painting/i, 'نقاشی‌مانند'],
  [/3d|pixar|cartoon/i, 'سه‌بعدی'],
  [/smile|smiling|happy/i, 'با لبخند'],
];

export function persianTitle(prompt, type) {
  const base = type === TYPE_IDENTITY ? 'پرامپت چهره' : 'پرتره';
  const tags = [];
  for (const [re, fa] of TITLE_KEYWORDS) {
    if (re.test(prompt) && tags.indexOf(fa) === -1) tags.push(fa);
    if (tags.length >= 2) break;
  }
  return tags.length ? base + ' ' + tags.join(' ') : base + ' تازه';
}

// --- ساخت آیتم صف از یک کاندیدا ----------------------------------------------

export function makeItem(candidate) {
  const prompt = cleanPrompt(candidate && candidate.prompt);
  const type = candidate && candidate.type ? candidate.type : classifyType(prompt);
  return {
    hash: promptHash(prompt),
    type,
    title: (candidate && candidate.titleFa) || persianTitle(prompt, type),
    prompt,
    malePrompt: candidate && candidate.malePrompt ? cleanPrompt(candidate.malePrompt) : null,
    imageUrl: (candidate && candidate.imageUrl) || null,
    source: (candidate && candidate.source) || 'نامشخص',
    sourceUrl: (candidate && candidate.sourceUrl) || null,
  };
}

// تکراری‌زدایی یک لیست بر اساس هش (اولین مورد می‌ماند).
export function dedupeItems(items) {
  const seen = {};
  const out = [];
  for (const item of items || []) {
    if (!item || !item.hash || seen[item.hash]) continue;
    seen[item.hash] = true;
    out.push(item);
  }
  return out;
}

// --- یکی‌درمیان بودن دو نوع ---------------------------------------------------

export function nextWantedType(lastType) {
  return lastType === TYPE_IDENTITY ? TYPE_PORTRAIT : TYPE_IDENTITY;
}

// از صف (به ترتیب ورود) اولین آیتم نوع خواسته‌شده؛ اگر نبود، نوع دیگر.
export function pickNext(queue, lastType) {
  const wanted = nextWantedType(lastType);
  let fallback = null;
  for (const item of queue || []) {
    if (!item) continue;
    if (item.type === wanted) return item;
    if (!fallback) fallback = item;
  }
  return fallback;
}

// --- زمان تهران و سررسید پست --------------------------------------------------
// ایران از ۲۰۲۲ ساعت تابستانی ندارد؛ تهران همیشه UTC+03:30 است.

export const TEHRAN_OFFSET_MIN = 210;

export function tehranParts(nowMs) {
  const d = new Date(nowMs + TEHRAN_OFFSET_MIN * 60000);
  const pad = (n) => String(n).padStart(2, '0');
  return {
    date: d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()),
    time: pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()),
    minutes: d.getUTCHours() * 60 + d.getUTCMinutes(),
  };
}

export function parseTimeToMinutes(t) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(t || '').trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function isValidTime(t) {
  return parseTimeToMinutes(t) !== null;
}

// اگر الان (به وقت تهران) داخل پنجره مجاز بعد از یکی از ساعت‌های پست
// باشیم و آن نوبت قبلاً انجام نشده باشد، کلید نوبت را برمی‌گرداند.
// پنجره ۵ دقیقه‌ای یعنی اگر اجرای تسک کمی دیر شد، پست از دست نمی‌رود.
// پنجره جبران: اگر ربات مدتی خاموش بوده یا تسک دیر اجرا شود، پست
// نوبت ازدست‌رفته تا ۴ ساعت بعد هم منتشر می‌شود (فقط یک پست، چون
// نوبت ثبت می‌شود و تکرار نمی‌شود).
export const DUE_WINDOW_MIN = 240;

export function dueSlot(times, lastSlot, nowMs) {
  const now = tehranParts(nowMs);
  let best = null;
  let bestDiff = Infinity;
  for (const t of times || []) {
    const mins = parseTimeToMinutes(t);
    if (mins === null) continue;
    const diff = now.minutes - mins;
    if (diff >= 0 && diff < DUE_WINDOW_MIN && diff < bestDiff) {
      const slot = now.date + ' ' + t;
      if (slot !== lastSlot) { best = slot; bestDiff = diff; }
    }
  }
  return best;
}

// --- قالب پست کانال -------------------------------------------------------------

export function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const FEMININE_RE = /\b(woman|women|girl|girls|female|lady|princess|queen|actress|she|her|hers|dress|skirt|makeup|lipstick|eyelashes|feminine)\b/i;
// نکته: صفت masculine به‌تنهایی نشانه سوژه مرد نیست (مثلاً «masculine streetwear»
// روی سوژه زن)؛ برای همین در این فهرست نیست.
const MASCULINE_RE = /\b(man|men|boy|boys|male|king|prince|actor|he|him|his|beard)\b/i;

// پرامپتی که فقط دخترانه است و نسخه پسرانه لازم دارد.
export function isFeminineOnly(prompt) {
  const text = String(prompt || '');
  return FEMININE_RE.test(text) && !MASCULINE_RE.test(text);
}

// قالب پست کانال به سبک تأییدشده امیر (2026-12-22، مثل پست نمونه‌ای
// که فرستاد): عکس/آلبوم بالا، عنوان و توضیح فارسی زیر آن، پرامپت در
// نقل‌قول جمع‌شونده با کلیک روی متن قابل کپی، نسخه پسرانه در نقل‌قول
// جدا، راهنمای استفاده و امضای کانال در آخر. نام منبع نوشته نمی‌شود.
export function formatPost(item, channel) {
  return formatPostParts(item, channel).join('\n\n');
}

// اگر هر دو نسخه با هم از سقف پیام تلگرام بگذرند، دو بخش برمی‌گردد.
export function formatPostParts(item, channel, tapCopy) {
  const hint = TYPE_HINT[item.type] || TYPE_HINT.portrait;
  const description = item.type === 'identity'
    ? '🪞 عکس چهره‌ات را همراه این پرامپت بفرست تا تصویر با همان چهره خودت ساخته شود.'
    : '🎨 پرتره آماده است؛ این پرامپت را بفرست تا تصویرش برایت ساخته شود.';
  const head = '<b>' + escapeHtml(item.title) + '</b>\n' + description;
  const tail = hint + '\n🔗 ' + escapeHtml(channel || '@xentrapro');
  // tapCopy: کد درون‌خطی داخل نقل‌قول جمع‌شونده تا با کلیک روی خود
  // متن پرامپت کپی شود؛ اگر تلگرام این ترکیب را نپذیرد، ارسال با
  // نقل‌قول ساده دوباره تلاش می‌شود.
  const quote = (text) => tapCopy === false
    ? '<blockquote expandable>' + escapeHtml(text) + '</blockquote>'
    : '<blockquote expandable><code>' + escapeHtml(text) + '</code></blockquote>';
  if (!item.malePrompt) {
    return [head + '\n\n' + quote(item.prompt) + '\n\n' + tail];
  }
  const female = '👩 <b>نسخه دخترانه:</b>\n' + quote(item.prompt);
  const male = '👨 <b>نسخه پسرانه:</b>\n' + quote(item.malePrompt);
  const whole = head + '\n\n' + female + '\n\n' + male + '\n\n' + tail;
  if (whole.length <= 4000) return [whole];
  return [head + '\n\n' + female, male + '\n\n' + tail];
}

// ترتیب پیش‌نمایش مدیر: همان یکی‌درمیان پست کانال، بدون مصرف از صف.
export function orderPreview(identityList, portraitList, startType, count) {
  const pools = {
    identity: (identityList || []).slice(),
    portrait: (portraitList || []).slice(),
  };
  const out = [];
  let wanted = startType === 'identity' ? 'identity' : 'portrait';
  while (out.length < count && (pools.identity.length || pools.portrait.length)) {
    const type = pools[wanted].length ? wanted : nextWantedType(wanted);
    out.push(pools[type].shift());
    wanted = nextWantedType(type);
  }
  return out;
}

// ساخت نسخه پسرانه بدون هوش مصنوعی بیرونی: جایگزینی دقیق واژه‌های
// دخترانه با معادل پسرانه + جمله تثبیت‌کننده. وقتی کلید Gemini در
// جمع‌آورنده باشد، بازنویسی هوش مصنوعی جای این را می‌گیرد.
const MASCULINE_SWAPS = [
  [/\byoung woman\b/gi, 'young man'],
  [/\byoung girl\b/gi, 'young man'],
  [/\bwomen\b/gi, 'men'],
  [/\bwoman\b/gi, 'man'],
  [/\bgirls\b/gi, 'boys'],
  [/\bgirl\b/gi, 'boy'],
  [/\bfemale\b/gi, 'male'],
  [/\blady\b/gi, 'gentleman'],
  [/\bprincess\b/gi, 'prince'],
  [/\bqueen\b/gi, 'king'],
  [/\bactress\b/gi, 'actor'],
  [/\bshe\b/gi, 'he'],
  [/\bhers\b/gi, 'his'],
  [/\bher\b/gi, 'his'],
  [/\bfeminine\b/gi, 'masculine'],
  [/\blong (?:wavy |straight |curly |flowing )?hair\b/gi, 'short styled hair'],
  [/\bponytail\b/gi, 'short styled hair'],
  [/\bbraids\b/gi, 'short styled hair'],
  [/\bbraid\b/gi, 'short styled hair'],
  [/\bdress\b/gi, 'tailored suit'],
  [/\bskirt\b/gi, 'trousers'],
  [/\bhigh heels\b/gi, 'leather boots'],
  [/\bheels\b/gi, 'leather boots'],
  [/\bblouse\b/gi, 'shirt'],
  [/\blipstick\b/gi, 'natural lips'],
  [/\beyelashes\b/gi, 'eyebrows'],
  [/\bmakeup\b/gi, 'clean natural skin'],
  [/\bnail polish\b/gi, 'clean nails'],
];

export function masculineTransform(prompt) {
  let text = String(prompt || '');
  for (const [pattern, replacement] of MASCULINE_SWAPS) {
    text = text.replace(pattern, replacement);
  }
  text = text.trim();
  if (!/\bman\b/i.test(text)) {
    text += ' The subject is a man.';
  }
  text += ' He has a defined masculine jawline and short styled hair,' +
    ' clean natural skin, no makeup and no feminine clothing.';
  return text;
}

// ---------- بازنشر پست کانال دیگر با لینک کانال خودمان ----------
// متن/کپشن پیام فورواردشده با همان قالب‌بندی (بولد، نقل‌قول، کد و...)
// به HTML تبدیل می‌شود و همه لینک‌ها و منشن‌های کانال‌های دیگر با
// کانال خودمان جایگزین می‌شوند. داخل کد/بلوک کد دست نمی‌خورد تا متن
// خود پرامپت خراب نشود.
const ENTITY_TAGS = {
  bold: 'b', italic: 'i', underline: 'u', strikethrough: 's',
  spoiler: 'tg-spoiler', code: 'code', pre: 'pre',
  blockquote: 'blockquote', expandable_blockquote: 'blockquote expandable',
};

function replacePlainLinks(segment, channel) {
  return segment
    .replace(/(?:https?:\/\/)?(?:t\.me|telegram\.me)\/[A-Za-z0-9_+\/-]+/g, channel)
    .replace(/@[A-Za-z][A-Za-z0-9_]{4,}/g, (m) => (m === channel ? m : channel));
}

function renderRange(text, entities, start, end, channel, channelUrl, insideCode) {
  const inside = entities
    .filter((e) => e.offset >= start && e.offset + e.length <= end)
    .sort((a, b) => a.offset - b.offset || b.length - a.length);
  let out = '';
  let pos = start;
  for (const e of inside) {
    if (e.offset < pos) continue; // موجودیت تودرتوی قبلی پوششش داده
    const plain = text.slice(pos, e.offset);
    out += escapeHtml(insideCode ? plain : replacePlainLinks(plain, channel));
    const eEnd = e.offset + e.length;
    const inner = text.slice(e.offset, eEnd);
    if (e.type === 'url' || e.type === 'mention' || e.type === 'text_mention') {
      out += escapeHtml(channel);
    } else if (e.type === 'text_link') {
      out += '<a href="' + escapeHtml(channelUrl) + '">' +
        renderRange(text, entities.filter((x) => x !== e), e.offset, eEnd, channel, channelUrl, insideCode) + '</a>';
    } else if (ENTITY_TAGS[e.type]) {
      const tag = ENTITY_TAGS[e.type];
      const close = tag.split(' ')[0];
      const childCode = insideCode || e.type === 'code' || e.type === 'pre';
      out += '<' + tag + '>' +
        renderRange(text, entities.filter((x) => x !== e), e.offset, eEnd, channel, channelUrl, childCode) +
        '</' + close + '>';
    } else {
      out += escapeHtml(insideCode ? inner : replacePlainLinks(inner, channel));
    }
    pos = eEnd;
  }
  const tail = text.slice(pos, end);
  out += escapeHtml(insideCode ? tail : replacePlainLinks(tail, channel));
  return out;
}

export function forwardedPostHtml(text, entities, channel, channelUrl) {
  const clean = String(text || '');
  let html = renderRange(clean, entities || [], 0, clean.length, channel, channelUrl, false);
  html = html.replace(/\n{3,}/g, '\n\n').trim();
  if (html.indexOf(channel) === -1) {
    html += '\n\n🔗 ' + escapeHtml(channel);
  }
  return html;
}
