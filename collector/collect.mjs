// جمع‌آورنده پرامپت چهره — در GitHub Actions اجرا می‌شود (Node خالص،
// بدون هیچ وابستگی). از منابع عمومی پرامپت می‌گیرد، فیلتر «فقط چهره»
// و دسته‌بندی نوع را با همان منطق ربات اعمال می‌کند و صف را در
// data/prompts.json می‌نویسد تا ربات از آن همگام شود.
//
// استفاده: node collector/collect.mjs [--limit 100] [--only civitai|github] [--dry-run]

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  cleanPrompt, filterPrompt, classifyType, makeItem, dedupeItems, isFeminineOnly, masculineTransform,
} from '../tgcloud/lib/logic.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_FILE = join(ROOT, 'data', 'prompts.json');
const MAX_QUEUE = 600;
const UA = 'face-prompt-bot collector (github actions)';

const args = process.argv.slice(2);
function argValue(name, fallback) {
  const i = args.indexOf(name);
  return i !== -1 && args[i + 1] ? args[i + 1] : fallback;
}
const CIVITAI_LIMIT = Number(argValue('--limit', '100')) || 100;
const ONLY = argValue('--only', '');
const DRY_RUN = args.includes('--dry-run');

// منابع گیت‌هاب: فایل‌های مارک‌داون دسته پرتره.
// reference = پرامپت با عکس مرجع چهره کاربر، generation = پرتره آماده.
const GITHUB_SOURCES = [
  {
    name: 'CoderLim/awesome-ai-image-prompts (پرتره با عکس مرجع)',
    url: 'https://raw.githubusercontent.com/CoderLim/awesome-ai-image-prompts/main/reference/portraits.md',
    pageUrl: 'https://github.com/CoderLim/awesome-ai-image-prompts',
  },
  {
    name: 'CoderLim/awesome-ai-image-prompts (پرتره آماده)',
    url: 'https://raw.githubusercontent.com/CoderLim/awesome-ai-image-prompts/main/generation/portraits.md',
    pageUrl: 'https://github.com/CoderLim/awesome-ai-image-prompts',
  },
  {
    name: 'daijiapeng2012-cyber/nano-banana-pro-prompts',
    url: 'https://raw.githubusercontent.com/daijiapeng2012-cyber/nano-banana-pro-prompts/main/README.md',
    pageUrl: 'https://github.com/daijiapeng2012-cyber/nano-banana-pro-prompts',
  },
  {
    name: 'tejasashinde/awesome-image-prompts (پرتره)',
    url: 'https://raw.githubusercontent.com/tejasashinde/awesome-image-prompts/main/categories/portraits.md',
    pageUrl: 'https://github.com/tejasashinde/awesome-image-prompts',
  },
];

const stats = { fetched: 0, accepted: 0, rejected: {}, perSource: {} };
function noteReject(reason) {
  stats.rejected[reason] = (stats.rejected[reason] || 0) + 1;
}

function accept(candidate, bucket) {
  stats.fetched++;
  const check = filterPrompt(candidate.prompt);
  if (!check.ok) { noteReject(check.reason); return; }
  const item = makeItem({
    prompt: cleanPrompt(candidate.prompt),
    type: candidate.type || classifyType(candidate.prompt),
    imageUrl: candidate.imageUrl || null,
    source: candidate.source,
    sourceUrl: candidate.sourceUrl || null,
  });
  bucket.push(item);
  stats.accepted++;
}

// --- منبع ۱: Civitai (API رسمی، فقط محتوای سالم) ---------------------------

async function collectCivitai(bucket) {
  const url = 'https://civitai.com/api/v1/images?withMeta=true&nsfw=None' +
    '&limit=' + CIVITAI_LIMIT + '&sort=Most%20Reactions&period=Week';
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
  if (res.status === 429) {
    // محدودیت نرخ: همین‌جا متوقف می‌شویم و دوباره تلاش نمی‌کنیم.
    throw new Error('Civitai rate limit (429) — جمع‌آوری از این منبع متوقف شد');
  }
  if (!res.ok) throw new Error('Civitai HTTP ' + res.status);
  const data = await res.json();
  const items = Array.isArray(data.items) ? data.items : [];
  let withPrompt = 0;
  for (const img of items) {
    const prompt = img && img.meta && img.meta.prompt;
    if (!prompt) { stats.fetched++; noteReject('no-prompt-meta'); continue; }
    withPrompt++;
    accept({
      prompt,
      imageUrl: img.url || null,
      source: 'Civitai' + (img.username ? ' (@' + img.username + ')' : ''),
      sourceUrl: img.id ? 'https://civitai.com/images/' + img.id : 'https://civitai.com',
    }, bucket);
  }
  stats.perSource.civitai = { images: items.length, withPrompt };
}

// --- منبع ۲: مخزن‌های عمومی گیت‌هاب ------------------------------------------

// از مارک‌داون، بلوک‌های کد (پرامپت) را با نزدیک‌ترین عنوان و عکس
// قبل از آن‌ها بیرون می‌کشد.
export function parseMarkdownPrompts(md) {
  const out = [];
  const lines = String(md || '').split('\n');
  let title = '';
  let image = null;
  let inCode = false;
  let codeLang = '';
  let buf = [];
  for (const line of lines) {
    const heading = /^#{2,4}\s+(.+)/.exec(line);
    if (heading && !inCode) { title = heading[1].trim(); image = null; continue; }
    const img = /!\[[^\]]*\]\(([^)\s]+)\)/.exec(line) ||
      /<img[^>]+src="([^"]+)"/i.exec(line);
    if (img && !inCode) { image = img[1]; continue; }
    const fence = /^```(\w*)\s*$/.exec(line.trim());
    if (fence) {
      if (!inCode) { inCode = true; codeLang = fence[1].toLowerCase(); buf = []; }
      else {
        inCode = false;
        const text = buf.join('\n').trim();
        // بلوک‌های کد برنامه‌نویسی پرامپت نیستند.
        if (text && ['', 'text', 'prompt', 'markdown'].includes(codeLang)) {
          out.push({ title, prompt: text, imageUrl: image });
        }
        buf = [];
      }
      continue;
    }
    if (inCode) buf.push(line);
  }
  return out;
}

async function collectGithub(bucket) {
  for (const src of GITHUB_SOURCES) {
    try {
      const res = await fetch(src.url, { headers: { 'User-Agent': UA } });
      if (res.status === 429) {
        console.error('محدودیت نرخ گیت‌هاب (429) در ' + src.name + ' — این منبع رد شد');
        stats.perSource[src.name] = { error: '429' };
        continue;
      }
      if (!res.ok) {
        console.error('دریافت ' + src.name + ' ناموفق بود: HTTP ' + res.status);
        stats.perSource[src.name] = { error: 'HTTP ' + res.status };
        continue;
      }
      const md = await res.text();
      const found = parseMarkdownPrompts(md);
      const before = bucket.length;
      const baseDir = src.url.slice(0, src.url.lastIndexOf('/') + 1);
      for (const f of found) {
        // عکس‌های نسبی مخزن را به نشانی کامل تبدیل می‌کنیم.
        let imageUrl = f.imageUrl;
        if (imageUrl && !/^https?:\/\//.test(imageUrl)) {
          imageUrl = baseDir + imageUrl.replace(/^\.\//, '');
        }
        accept({
          prompt: f.prompt,
          imageUrl,
          source: src.name,
          sourceUrl: src.pageUrl,
        }, bucket);
      }
      stats.perSource[src.name] = { blocks: found.length, accepted: bucket.length - before };
    } catch (e) {
      console.error('خطا در منبع ' + src.name + ':', e.message);
      stats.perSource[src.name] = { error: e.message };
    }
  }
}


// --- نسخه پسرانه ------------------------------------------------------------
// اگر کلید رایگان Gemini به‌صورت سکرت GEMINI_API_KEY در مخزن باشد،
// بازنویسی با هوش مصنوعی انجام می‌شود؛ وگرنه تبدیل دقیق واژه‌ای
// (masculineTransform) نسخه پسرانه را می‌سازد تا هیچ پستی بدون آن نماند.
// (GitHub Models در ژوئیه ۲۰۲۶ بازنشسته شد و دیگر پاسخ نمی‌دهد.)
const MALE_LIMIT_PER_RUN = 25;
const MALE_INSTRUCTION =
  'Rewrite the given feminine image-generation face prompt as a masculine ' +
  'version for a man: keep the same scene, style, lighting, camera, ' +
  'composition and identity-preservation instructions, but make the subject ' +
  'a man (he/him/his), replace feminine hair/clothing/makeup with masculine ' +
  'equivalents (dress -> tailored suit, long hair -> short styled hair, ' +
  'makeup -> clean natural skin, defined masculine jawline). Output ONLY ' +
  'the rewritten prompt text, similar length, no explanation.\n\n';

// چند مدل رایگان به ترتیب؛ اگر مدلی شلوغ/در دسترس نبود (503/404)
// مدل بعدی امتحان می‌شود. هر درخواست سقف زمانی دارد تا اجرا گیر نکند.
const GEMINI_MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen'];

async function makeMaleWithGemini(prompt, key) {
  let lastError = null;
  for (const model of GEMINI_MODELS) {
    let res;
    try {
      res = await fetch(
        'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          signal: AbortSignal.timeout(40000),
          body: JSON.stringify({
            contents: [{ parts: [{ text: MALE_INSTRUCTION + prompt }] }],
            generationConfig: { temperature: 0.4 },
          }),
        });
    } catch (e) {
      lastError = new Error('Gemini ' + model + ': ' + e.message);
      continue;
    }
    if (res.status === 429) return { rateLimited: true };
    if (res.status === 503 || res.status === 404) {
      lastError = new Error('Gemini HTTP ' + res.status + ' (' + model + ')');
      continue;
    }
    if (!res.ok) throw new Error('Gemini HTTP ' + res.status + ' (' + model + ')');
    const data = await res.json();
    const parts = data && data.candidates && data.candidates[0] &&
      data.candidates[0].content && data.candidates[0].content.parts;
    const male = cleanPrompt((parts || []).map((part) => part.text || '').join(' '));
    if (male.length < 100 || male.length > 3200) return {};
    if (isFeminineOnly(male)) return {};
    if (!/\b(man|male|he|him|his)\b/i.test(male)) return {};
    return { male };
  }
  throw lastError || new Error('Gemini در دسترس نیست');
}

async function addMaleVersions(items) {
  // بدون نسخه پسرانه، یا نسخه ساخته‌شده با تبدیل واژه‌ای که با کلید
  // Gemini می‌شود به بازنویسی هوش مصنوعی ارتقا داد.
  const need = items.filter((i) => isFeminineOnly(i.prompt) &&
    (!i.malePrompt ||
      (process.env.GEMINI_API_KEY &&
        i.malePrompt.endsWith('no feminine clothing.'))));
  if (!need.length) return 0;
  const key = process.env.GEMINI_API_KEY;
  let done = 0;
  let aiDone = 0;
  let aiFailures = 0;
  for (const item of need.slice(0, MALE_LIMIT_PER_RUN)) {
    let male = null;
    if (key && aiFailures < 2) {
      try {
        const result = await makeMaleWithGemini(item.prompt, key);
        if (result.rateLimited) {
          aiFailures = 99;
          console.log('نسخه پسرانه: سقف رایگان Gemini موقتاً پر شد؛ ادامه با تبدیل واژه‌ای.');
        } else if (result.male) {
          male = result.male;
          aiDone++;
          aiFailures = 0;
        } else {
          aiFailures++;
        }
      } catch (e) {
        aiFailures++;
        console.error('بازنویسی Gemini ناموفق بود، تبدیل واژه‌ای استفاده می‌شود:', e.message);
      }
    }
    if (!male) male = masculineTransform(item.prompt);
    if (male && !isFeminineOnly(male)) { item.malePrompt = male; done++; }
  }
  console.log('نسخه پسرانه ساخته شد: ' + done + ' از ' + need.length +
    ' (هوش مصنوعی: ' + aiDone + ')');
  return done;
}

// --- اجرا ---------------------------------------------------------------------

async function readExisting() {
  try {
    const raw = await readFile(OUT_FILE, 'utf8');
    const data = JSON.parse(raw);
    return Array.isArray(data.items) ? data.items : [];
  } catch {
    return [];
  }
}

async function main() {
  const fresh = [];
  if (ONLY !== 'github') {
    try { await collectCivitai(fresh); }
    catch (e) { console.error('Civitai:', e.message); stats.perSource.civitai = { error: e.message }; }
  }
  if (ONLY !== 'civitai') {
    await collectGithub(fresh);
  }

  // صف قبلی هم با فیلتر فعلی دوباره سنجیده می‌شود تا اگر فیلتر سخت‌تر
  // شد، آیتم نامناسب قدیمی در صف نماند. نوع هم دوباره دسته‌بندی می‌شود.
  const existing = (DRY_RUN ? [] : await readExisting())
    .filter((item) => item && filterPrompt(item.prompt).ok)
    .map((item) => makeItem({ ...item, type: null, titleFa: null }));
  // تازه‌ها جلوترند؛ تکراری‌ها با هش حذف می‌شوند؛ صف سقف دارد.
  const merged = dedupeItems([...dedupeItems(fresh), ...existing]).slice(0, MAX_QUEUE);
  if (!DRY_RUN) await addMaleVersions(merged);
  const byType = { identity: 0, portrait: 0 };
  for (const item of merged) byType[item.type] = (byType[item.type] || 0) + 1;

  console.log(JSON.stringify({
    fetched: stats.fetched,
    acceptedFresh: dedupeItems(fresh).length,
    rejected: stats.rejected,
    perSource: stats.perSource,
    queueTotal: merged.length,
    queueByType: byType,
    dryRun: DRY_RUN,
  }, null, 2));

  if (!DRY_RUN) {
    await mkdir(dirname(OUT_FILE), { recursive: true });
    await writeFile(OUT_FILE, JSON.stringify({
      updatedAt: new Date().toISOString(),
      items: merged,
    }, null, 2) + '\n', 'utf8');
    console.log('صف در data/prompts.json نوشته شد: ' + merged.length + ' پرامپت');
  }
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
