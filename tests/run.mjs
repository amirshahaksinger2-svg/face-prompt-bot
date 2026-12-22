// تست محلی منطق ربات با داده نمونه (جدا از صف واقعی).
// اجرا: node tests/run.mjs
import {
  cleanPrompt, filterPrompt, classifyType, makeItem, dedupeItems,
  pickNext, nextWantedType, dueSlot, tehranParts, formatPost, formatPostParts, promptHash, orderPreview, isFeminineOnly, masculineTransform, forwardedPostHtml,
} from '../tgcloud/lib/logic.js';
import { parseMarkdownPrompts } from '../collector/collect.mjs';

let passed = 0;
let failed = 0;
function check(name, cond) {
  if (cond) { passed++; console.log('✅ ' + name); }
  else { failed++; console.log('❌ ' + name); }
}

// --- فیلتر «فقط چهره» ---
check('پرتره زن پذیرفته می‌شود',
  filterPrompt('Cinematic portrait of a woman with freckles, golden hour light, 85mm lens, detailed skin').ok);
check('پرامپت محصول رد می‌شود',
  !filterPrompt('Luxury product photography of a perfume bottle on marble, advertisement style, studio light').ok);
check('پرامپت تبلیغاتی/پوستر رد می‌شود',
  !filterPrompt('Bold advertising poster with a smiling man holding a phone, marketing campaign design').ok);
check('منظره بدون آدم رد می‌شود',
  !filterPrompt('Breathtaking mountain landscape at sunrise with a forest valley and dramatic clouds').ok);
check('پرتره زن در جنگل می‌ماند',
  filterPrompt('Portrait of a woman standing in a misty forest, soft morning light on her face').ok);
check('ماشین رد می‌شود',
  !filterPrompt('A red sports car portrait shot in a neon city street at night, cinematic').ok);
check('محتوای نامناسب رد می‌شود',
  !filterPrompt('Sexy nude portrait of a woman, erotic studio photography, detailed face').ok);
check('کودک رد می‌شود',
  !filterPrompt('Close-up portrait of a young girl smiling in a garden, natural light').ok);
check('پرامپت خیلی کوتاه رد می‌شود',
  !filterPrompt('portrait of a man').ok);
check('بدون چهره/آدم رد می‌شود',
  !filterPrompt('Abstract geometric pattern with vibrant colors and flowing shapes, digital art').ok);

// --- دسته‌بندی نوع ---
check('پرامپت با عکس آپلودی = identity',
  classifyType('Use the uploaded photo as the exact facial reference and keep the identity unchanged in a studio portrait.') === 'identity');
check('حفظ هویت = identity',
  classifyType('Preserve the exact identity and facial structure of the person, place them in a luxury office portrait.') === 'identity');
check('پرتره آماده = portrait',
  classifyType('Cinematic portrait of an elderly man with a white beard, Rembrandt lighting.') === 'portrait');

// --- پاک‌سازی و هش و ضدتکرار ---
check('تگ LoRA حذف می‌شود',
  !cleanPrompt('<lora:abc:0.8> portrait of a woman smiling').includes('lora'));
const a = makeItem({ prompt: 'Cinematic portrait of a woman, golden hour, detailed face and skin texture' });
const b = makeItem({ prompt: 'cinematic   portrait of a woman golden hour detailed face and skin texture!' });
check('هش دو متن هم‌معنا یکی است', a.hash === b.hash && promptHash(a.prompt) === a.hash);
check('تکراری‌زدایی یکی را نگه می‌دارد', dedupeItems([a, b, a]).length === 1);
check('عنوان فارسی ساخته می‌شود', /پرتره/.test(a.title) && /سینمایی|نور غروب/.test(a.title));

// --- یکی‌درمیان بودن ---
const queue = [
  makeItem({ prompt: 'Portrait of a man in studio light, professional headshot, sharp focus on face' }),
  makeItem({ prompt: 'Use the uploaded image as reference, keep the same face, cinematic portrait in the city' }),
  makeItem({ prompt: 'Portrait of a woman with neon light, night city portrait, detailed facial features' }),
];
check('بعد از identity نوبت portrait است', nextWantedType('identity') === 'portrait');
check('pickNext نوع خواسته‌شده را برمی‌دارد',
  pickNext(queue, 'identity').type === 'portrait' &&
  pickNext(queue, 'portrait').type === 'identity');
check('اگر نوع خواسته‌شده نبود، نوع دیگر می‌آید',
  pickNext([queue[0]], 'identity').type === 'portrait');
check('صف خالی null می‌دهد', pickNext([], 'portrait') === null);

// شبیه‌سازی ۶ پست پشت سر هم: باید یکی‌درمیان باشند
{
  const simQueue = [];
  for (let i = 0; i < 4; i++) {
    simQueue.push(makeItem({ prompt: 'Portrait of a woman number ' + i + ' in soft studio light, detailed face' }));
    simQueue.push(makeItem({ prompt: 'Use the uploaded photo, keep the identity, portrait scene number ' + i + ' in the city' }));
  }
  let last = null;
  const order = [];
  while (simQueue.length) {
    const item = pickNext(simQueue, last);
    order.push(item.type);
    last = item.type;
    simQueue.splice(simQueue.indexOf(item), 1);
  }
  let alternating = true;
  for (let i = 1; i < order.length; i++) if (order[i] === order[i - 1]) alternating = false;
  check('۸ پست پشت سر هم یکی‌درمیان‌اند', alternating && order.length === 8);
}

// --- ساعت تهران و سررسید ---
// 2026-12-18T06:30:00Z یعنی 10:00 تهران
const tenTehran = Date.UTC(2026, 11, 18, 6, 30, 0);
check('تبدیل ساعت تهران درست است', tehranParts(tenTehran).time === '10:00');
check('سر ساعت ۱۰ نوبت سررسید است',
  dueSlot(['10:00', '16:00', '21:00'], '', tenTehran) === '2026-12-18 10:00');
check('۳ دقیقه دیرکرد هنوز داخل پنجره است',
  dueSlot(['10:00'], '', tenTehran + 3 * 60000) !== null);
check('دیرکرد تا ۴ ساعت جبران می‌شود و بعد از آن نه',
  dueSlot(['10:00'], '', tenTehran + 10 * 60000) !== null
  && dueSlot(['10:00'], '', tenTehran + 241 * 60000) === null);
check('نزدیک‌ترین نوبت ازدست‌رفته انتخاب می‌شود',
  dueSlot(['10:00', '16:00', '21:00'], '', tenTehran + 7 * 3600000) === '2026-12-18 16:00');
check('نوبت انجام‌شده دوباره سررسید نمی‌شود',
  dueSlot(['10:00'], '2026-12-18 10:00', tenTehran) === null);
check('قبل از ساعت سررسید نیست',
  dueSlot(['10:00'], '', tenTehran - 60000) === null);
// 21:00 تهران = 17:30 UTC
check('ساعت ۲۱ تهران درست تشخیص داده می‌شود',
  dueSlot(['21:00'], '', Date.UTC(2026, 11, 18, 17, 30, 0)) === '2026-12-18 21:00');

// --- قالب پست ---
const post = formatPost(makeItem({
  prompt: 'Use the uploaded photo <b>keep</b> the exact face, studio portrait with soft light',
  source: 'Civitai (@test)',
}));
check('قالب پست برچسب نوع و راهنمای Gemini و ChatGPT دارد و منبع ندارد',
  post.includes('عکس چهره‌ات را همراه این پرامپت بفرست') && post.includes('Gemini') && post.includes('ChatGPT') && !post.includes('Civitai'));
check('قالب تأییدشده: عنوان، توضیح فارسی، بلوک نقل‌قول، راهنمای دقیق و امضای کانال',
  post.includes('<b>') && !post.includes('<u>') && post.includes('<blockquote expandable><code>') && post.includes('</code></blockquote>')
  && post.includes('✨ این پرامپت را همراه با عکس خودتان در Gemini یا ChatGPT بفرست')
  && post.includes('🔗 @xentrapro'));
const bothPost = formatPost(makeItem({
  prompt: 'Portrait of a woman in a red dress, she smiles at the camera, studio light',
  malePrompt: 'Portrait of a man in a tailored suit, he smiles at the camera, studio light',
}));
check('هر دو نسخه دخترانه و پسرانه در قالب می‌آیند',
  bothPost.includes('👩 <b>نسخه دخترانه:</b>') && bothPost.includes('👨 <b>نسخه پسرانه:</b>')
  && bothPost.includes('tailored suit'));
check('تشخیص پرامپت فقط دخترانه',
  isFeminineOnly('a woman in a dress, she poses') === true
  && isFeminineOnly('a man and a woman together, he and she pose') === false
  && isFeminineOnly('a man in a suit, he poses') === false);
const longParts = formatPostParts(makeItem({
  prompt: 'woman ' + 'x'.repeat(2300),
  malePrompt: 'man ' + 'y'.repeat(2300),
}));
check('زن با لباس masculine هم دخترانه حساب می‌شود',
  isFeminineOnly('A young woman in masculine oversized streetwear sitting on a bench, she wears a jacket.'));
const transformed = masculineTransform(
  'Portrait of a young woman with long wavy hair in a red dress and makeup, she smiles, her lipstick is red');
check('تبدیل پسرانه واژه‌های دخترانه را حذف می‌کند',
  !isFeminineOnly(transformed) && transformed.includes('young man')
  && transformed.includes('tailored suit') && transformed.includes('masculine jawline'));
check('دو نسخه بلند در دو پیام جدا می‌آیند و هر بخش زیر سقف است',
  longParts.length === 2 && longParts.every((part) => part.length <= 4096));
check('پیش‌نمایش مدیر یکی‌درمیان و بدون مصرف صف مرتب می‌شود',
  orderPreview([{id:'i1'},{id:'i2'}], [{id:'p1'},{id:'p2'}], 'portrait', 5)
    .map((x) => x.id).join(',') === 'p1,i1,p2,i2');
check('HTML داخل پرامپت خنثی می‌شود', post.includes('&lt;b&gt;'));

// --- پارس مارک‌داون منابع گیت‌هاب ---
const md = [
  '### Studio Portrait',
  '![sample](https://example.com/a.jpg)',
  '```text',
  'Professional studio portrait of a woman, soft light, detailed face',
  '```',
  '### Code Example',
  '```js',
  'const x = 1;',
  '```',
].join('\n');
const parsed = parseMarkdownPrompts(md);
check('پارس مارک‌داون فقط بلوک پرامپت را می‌گیرد',
  parsed.length === 1 && parsed[0].imageUrl === 'https://example.com/a.jpg');

// --- بازنشر پست کانال دیگر ---
const fwdText = 'عنوان\n@otherchan use @style prompt\nt.me/otherchan';
const fwdHtml = forwardedPostHtml(fwdText, [
  { type: 'mention', offset: fwdText.indexOf('@otherchan'), length: 10 },
  { type: 'code', offset: fwdText.indexOf('use @style prompt'), length: 17 },
], '@xentrapro', 'https://t.me/xentrapro');
check('لینک و منشن کانال دیگر با کانال خودمان عوض می‌شود',
  !fwdHtml.includes('otherchan') && fwdHtml.includes('@xentrapro'));
check('داخل کد پرامپت دست نمی‌خورد', fwdHtml.includes('<code>use @style prompt</code>'));
check('امضای کانال اگر نبود اضافه می‌شود',
  forwardedPostHtml('hello', [], '@xentrapro', 'https://t.me/xentrapro').includes('🔗 @xentrapro'));

console.log('\nنتیجه: ' + passed + ' موفق، ' + failed + ' ناموفق');
process.exit(failed ? 1 : 0);
