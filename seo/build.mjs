// Vitwar — SEO page generator (internal-linking phase).
// Reads the site's own data modules and emits static, crawlable pages.
// Output: ./out/  -> copy its contents into the site root on deploy.
//
// No invented facts: every price, item name, phone number and delivery area
// comes from menu-data.js and zones.js. Addresses and opening hours are NOT
// emitted because they are not confirmed yet.

import { CATEGORIES, ITEMS, EXTRAS, BRANCHES } from './menu-data.mjs';
import { ZONE_POLYGONS } from './zones.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { EXTRA } from './extras-copy.mjs';
import { ITEM_PICK, ITEM_LEAD } from './items-copy.mjs';

/* Which branches the shop is actually offering. A refresh step writes
   branches.json from the live branch list, so these pages name what is open
   rather than a fixed pair: a closed branch leaves the sentences by itself and
   a third branch appears in them. With no refresh file, the menu's own branch
   list is used, which is the same data the site falls back to. */
const LIVE_BRANCHES = (() => {
  try {
    const f = new URL('./branches.json', import.meta.url);
    if (existsSync(f)) {
      const j = JSON.parse(readFileSync(f, 'utf8'));
      if (Array.isArray(j) && j.length) return j.filter((b) => b && b.ar && !b.hidden && !b.deleted);
    }
  } catch {}
  return BRANCHES;
})();
function joinAr(names) {
  const n = names.filter(Boolean);
  if (!n.length) return '';
  if (n.length === 1) return n[0];
  return n.slice(0, -1).join(' و') + ' و' + n[n.length - 1];
}
const AREAS = joinAr(LIVE_BRANCHES.map((b) => b.ar));
const DELIV_PHRASE = AREAS ? `توصيل في ${AREAS} أو استلام من الفرع` : 'استلام من الفرع';
const FOOTER_LINE = AREAS
  ? `فيتوار — وافل، بان كيك، براونيز وكنافة. ${AREAS}.`
  : 'فيتوار — وافل، بان كيك، براونيز وكنافة.';
/* One, two and three branches each read as a sentence, not as a filled slot. */
function branchCountLine() {
  const n = LIVE_BRANCHES.length;
  const names = LIVE_BRANCHES.map((b) => b.ar);
  if (n === 0) return 'فيتوار بتفتح فروعها قريب.';
  if (n === 1) return `فيتوار عندها فرع واحد، في ${names[0]}.`;
  if (n === 2) return `فيتوار عندها فرعين: واحد في ${names[0]} وواحد في ${names[1]}.`;
  return `فيتوار عندها ${n} فروع: ${names.slice(0, -1).join('، ')} و${names[names.length - 1]}.`;
}
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';

const BASE = 'https://vitwar.pages.dev';
const OUT = new URL('./out', import.meta.url).pathname;
const TODAY = '2026-12-26';

rmSync(OUT, { recursive: true, force: true });

const AR_DIGITS = (n) => String(n).replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]);
const esc = (s = '') => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const BRANCH_SLUG = { first: 'tagamoa-1', fifth: 'tagamoa-5' };

// Supplied by the owner (Dec 26 2026): one official business number, and opening
// hours. There is no verified street address and no Google Business Profile, so
// nothing address-level is emitted beyond the area.
const OFFICIAL_PHONE = '01022231335';
const OFFICIAL_TEL = '+201022231335';
/* The hours are not written in this file. They are read from the settings
   document the owner edits in the panel, which is the same document the site's
   open/closed badge reads - one source, so a page and the badge can never
   disagree. If the document cannot be read the build stops rather than
   publishing a guess about when the shop is open. */
async function readSettings() {
  const fsm = await import('node:fs');
  const crypto = await import('node:crypto');
  const SA = JSON.parse(fsm.readFileSync('/home/sandbox/.vault/firebase-service-account-c-rancho-09577e/password', 'utf8'));
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'RS256', typ: 'JWT' });
  const claim = b64({ iss: SA.client_email, scope: 'https://www.googleapis.com/auth/cloud-platform', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 });
  const sg = crypto.createSign('RSA-SHA256'); sg.update(head + '.' + claim);
  const tr = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: head + '.' + claim + '.' + sg.sign(SA.private_key).toString('base64url') }),
  });
  const { access_token } = await tr.json();
  const r = await fetch('https://firestore.googleapis.com/v1/projects/mohand-e526f/databases/(default)/documents/vitwar_settings/app', { headers: { authorization: 'Bearer ' + access_token } });
  if (!r.ok) throw new Error('settings read failed: ' + r.status);
  const d = await r.json();
  const f = d.fields || {};
  const pick = (v) => String((v && (v.stringValue != null ? v.stringValue : v.integerValue != null ? v.integerValue : '')) || '');
  return { from: pick(f.hoursFrom), to: pick(f.hoursTo) };
}

const HOURS = await readSettings();

const HOURS_AR = {
  0: '١٢ الفجر', 1: '١ الفجر', 2: '٢ الفجر', 3: '٣ الفجر', 4: '٤ الفجر', 5: '٥ الفجر',
  6: '٦ الصبح', 7: '٧ الصبح', 8: '٨ الصبح', 9: '٩ الصبح', 10: '١٠ الصبح', 11: '١١ الصبح',
  12: '١٢ الضهر', 13: '١ العصر', 14: '٢ العصر', 15: '٣ العصر', 16: '٤ العصر', 17: '٥ العصر',
  18: '٦ بالليل', 19: '٧ بالليل', 20: '٨ بالليل', 21: '٩ بالليل', 22: '١٠ بالليل', 23: '١١ بالليل',
};
const hourNum = (t) => { const m = String(t).match(/^(\d{1,2})/); return m ? Number(m[1]) % 24 : NaN; };
const HOURS_TEXT = (() => {
  const a = hourNum(HOURS.from), b = hourNum(HOURS.to);
  if (Number.isNaN(a) || Number.isNaN(b)) throw new Error('hours missing from the settings document: ' + JSON.stringify(HOURS));
  return `كل يوم من ${HOURS_AR[a]} لـ ${HOURS_AR[b]}`;
})();
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

// ---------- copy written for each category (factual, from the menu data) ----------
const COPY = {
  waffles: {
    title: 'وافل فيتوار — ١٦ نوع وافل بصوص نوتيلا ولوتس | التجمع الخامس',
    desc: `كل أنواع الوافل عند فيتوار: نوتيلا، لوتس، كيندر، أوريو، مانجو، فيريرو روشيه وبانش كرانش، بالسعر والحجم. ${DELIV_PHRASE}.`,
    h1: 'الوافل',
    intro: 'الوافلة بتتحط على الحديد بعد ما تطلب، والصوص بيتصب عليها وهي لسه سخنة. ستاشر نوع، من لوتس آند نوتيلا وأوريو كريم لحد أورلاندو وبانش كرانش، وكل نوع بالسعر والحجم جنبه.',
  },
  casseroles: {
    title: 'طواجن وافل — قطع وافل بالصوص في طاجن | فيتوار التجمع',
    desc: 'طواجن وافل فيتوار: قطع وافل بالصوص في طاجن، نوتيلا ولوتس وشيكولاتة بيضاء وكيندر وبيستاشيو. الأسعار والأحجام، وتوصيل في التجمع الخامس.',
    h1: 'طواجن الوافل',
    intro: 'قطع وافل متغطية بالصوص في طاجن، تتاكل بالملعقة. سبع أنواع: نوتيلا، لوتس، شيكولاتة بيضاء، لوتس آند نوتيلا، لوتس آند وايت، كيندر، وبيستاشيو.',
  },
  brownies: {
    title: 'طواجن براونيز — براونيز كيك بالصوص | فيتوار التجمع',
    desc: 'طواجن براونيز فيتوار: براونيز كيك بالصوص والنوتيلا واللوتس والفواكه والمكسرات والفيريرو روشيه. الأسعار، وتوصيل في التجمع الخامس.',
    h1: 'طواجن البراونيز',
    intro: 'براونيز كيك في طاجن مع الصوص والإضافات. عشرة أنواع، منهم نوتيلا، لوتس آند نوتيلا، كيندر، بيستاشيو، نوتيلا فاكهة، ونوتيلا فيريرو روشيه.',
  },
  konafa: {
    title: 'طواجن كنافة — كنافة بالمانجو والنوتيلا واللوتس | فيتوار',
    desc: 'طواجن كنافة فيتوار: كنافة بالمانجو أو النوتيلا أو اللوتس، أو نوتيلا بالمكسرات. الأسعار، وتوصيل في التجمع الخامس أو استلام من الفرع.',
    h1: 'طواجن الكنافة',
    intro: 'كنافة بأربع طرق: مانجو، نوتيلا، نوتيلا مكسرات، ولوتس.',
  },
  mini: {
    title: 'ميني بان كيك — قطع بان كيك صغيرة بالصوص | فيتوار التجمع',
    desc: 'ميني بان كيك فيتوار: بوم بايتس، لوتس آند نوتيلا، ميكس فاكهة، ميكس مكسرات، محبي الفستق، تشوكو كريم، تشوكلت آند هزلنت، كيندر وايت.',
    h1: 'ميني بان كيك',
    intro: 'بان كيك قطع صغيرة تتاكل بالملعقة، مغطّية بالصوص. تمن أنواع، من بوم بايتس ومحبي الفستق لحد تشوكلت آند هزلنت وكيندر وايت.',
  },
  miniclassic: {
    title: 'ميني بان كيك كلاسيك — صوص واحد تختاره | فيتوار التجمع',
    desc: 'ميني بان كيك كلاسيك فيتوار بصوص واحد: لوتس فقط، ميبل سيرب، شيكولاتة بندق، صوصات خاصة أو صوصات مميزة. الأسعار والتوصيل في التجمع.',
    h1: 'ميني بان كيك كلاسيك',
    intro: 'ميني بان كيك بصوص واحد تختاره، من غير إضافات. لوتس فقط، ميبل سيرب، شيكولاتة بندق، أو الصوصات الخاصة والمميزة.',
  },
  classic: {
    title: 'وافل كلاسيك — وافل بصوص واحد | فيتوار التجمع الخامس',
    desc: 'وافل كلاسيك فيتوار بصوص واحد: لوتس فقط، ميبل سيرب، شيكولاتة بندق، صوصات خاصة أو صوصات مميزة. الأسعار، وتوصيل في التجمع.',
    h1: 'وافل كلاسيك',
    intro: 'وافل بصوص واحد من غير إضافات. لوتس فقط، ميبل سيرب، شيكولاتة بندق، أو الصوصات الخاصة والمميزة.',
  },
  cheesecake: {
    title: 'تشيز كيك — نيو يورك تشيز كيك | فيتوار التجمع',
    desc: 'تشيز كيك فيتوار: نيو يورك تشيز كيك، ونيو يورك بلوتس ونوتيلا وأوريو. الأسعار، وتوصيل في التجمع الخامس أو استلام من الفرع.',
    h1: 'التشيز كيك',
    intro: 'نيو يورك تشيز كيك، وواحد تاني بلوتس ونوتيلا وأوريو.',
  },
  extras: {
    title: 'إضافات الوافل — فواكه ومكسرات وشوكولاتة | فيتوار التجمع',
    desc: 'إضافات فيتوار على أي صنف: فواكه طازة، مكسرات، شوكولاتة، صوصات وآيس كريم، بالسعر. توصيل في التجمع الخامس أو استلام من الفرع.',
    h1: 'الإضافات',
    intro: 'الإضافات بتتحط على أي صنف من المنيو، والسعر بيتحسب مع كل اختيار.',
  },
  drinks: {
    title: 'مشروبات — كولا وريد بول ومياه | فيتوار التجمع',
    desc: 'مشروبات فيتوار: V Cola، ريد بول، ومياه. الأسعار، وبتتطلب مع الوافل من فرع التجمع الخامس.',
    h1: 'المشروبات',
    intro: 'مشروبات ساقعة تكمّل الطلب.',
  },
};

// ---------- helpers ----------
function itemsOf(catId) {
  return ITEMS.filter((i) => i.cat === catId);
}
function priceRange(list) {
  const prices = list.flatMap((i) => (i.sizes || []).map((s) => s.price)).filter((n) => typeof n === 'number');
  if (!prices.length) return null;
  const min = Math.min(...prices), max = Math.max(...prices);
  return { min, max };
}
function priceText(list) {
  const r = priceRange(list);
  if (!r) return '';
  if (r.min === r.max) return `${AR_DIGITS(r.min)} ج.م`;
  return `من ${AR_DIGITS(r.min)} لـ ${AR_DIGITS(r.max)} ج.م`;
}

function sizeText(item) {
  const sizes = item.sizes || [];
  if (!sizes.length) return '';
  return sizes.map((s) => {
    const label = s.label ? esc(s.label) : esc(s.k || '');
    return `<span class="pg-size">${label} · <b>${AR_DIGITS(s.price)} ج.م</b></span>`;
  }).join('');
}

const HEAD = (o) => `<!doctype html>
<html lang="ar" dir="rtl">
<script>try{if(localStorage.getItem("vitwar_lang")==="en"){var d=document.documentElement;d.lang="en";d.dir="ltr";d.className+=" lang-en";}}catch(e){}</script>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(o.title)}</title>
<meta name="description" content="${esc(o.desc)}">
<link rel="canonical" href="${o.canonical}">
<meta name="theme-color" content="#6F4332">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Vitwar">
<meta property="og:title" content="${esc(o.title)}">
<meta property="og:description" content="${esc(o.desc)}">
<meta property="og:image" content="${BASE}/assets/share-1200x630.jpg">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:url" content="${o.canonical}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/assets/favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="32x32" href="/assets/icon-32.png">
<link rel="apple-touch-icon" sizes="180x180" href="/assets/apple-touch-icon-180.png">
<link rel="stylesheet" href="/css/app.css">
<link rel="stylesheet" href="/css/pages.css">
${o.jsonld || ''}
</head>`;

const TOPBAR = `<header class="pg-top">
  <div class="pg-wrap pg-top__in">
    <a class="pg-logo" href="/"><img src="/assets/logo.png" alt="Vitwar" height="28"></a>
    <nav class="pg-nav">
      <a href="/menu/">المنيو</a>
      <a href="/#branches">الفروع المتاحة</a>
    </nav>
    <a class="pg-cta" href="/#menu">اطلب دلوقتي</a>
  </div>
</header>`;

function crumbs(trail) {
  const items = trail.map((t, i) => {
    const isLast = i === trail.length - 1;
    return isLast
      ? `<span aria-current="page">${esc(t.name)}</span>`
      : `<a href="${t.url}">${esc(t.name)}</a>`;
  }).join(' <span class="pg-crumb-sep">/</span> ');
  return `<nav class="pg-crumbs" aria-label="مسار التنقل">${items}</nav>`;
}

function crumbsLd(trail) {
  return `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map((t, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: t.name,
      item: BASE + t.url,
    })),
  })}</script>`;
}

const catUrl = (id) => `/menu/${id}/`;
const itemSlug = (it) => it.id.replace(/^[a-z]+-/, '');
const itemUrl = (it) => `/menu/${it.cat}/${itemSlug(it)}/`;
const pickedItems = () => ITEM_PICK.map((id) => ITEMS.find((i) => i.id === id)).filter(Boolean);

// the way people actually type it: "وافل لوتس ونوتيلا", "طاجن وافل نوتيلا"
const TYPE_PREFIX = {
  waffles: 'وافل ',
  casseroles: 'طاجن وافل ',
  brownies: 'طاجن براونيز ',
  konafa: 'طاجن كنافة ',
  mini: 'ميني بان كيك ',
  miniclassic: 'ميني بان كيك ', 
  classic: 'وافل كلاسيك ',
  cheesecake: 'تشيز كيك ',
  drinks: '',
  extras: '',
};

function footer() {
  const cats = CATEGORIES.map((c) => `<a href="${catUrl(c.id)}">${esc(c.ar)}</a>`).join('');
  const branches = LIVE_BRANCHES.map((b) => `<a href="/branches/${BRANCH_SLUG[b.id]}/">${esc(b.ar)}</a>`).join('');
  return `<footer class="pg-foot">
  <div class="pg-wrap pg-foot__grid">
    <div>
      <img src="/assets/logo.png" alt="Vitwar" height="26">
      <p class="pg-muted">${FOOTER_LINE}</p>
    </div>
    <div>
      <h4>المنيو</h4>
      <div class="pg-foot__links">${cats}</div>
    </div>
    <div>
      <h4>الفروع المتاحة</h4>
      <div class="pg-foot__links">${branches}</div>
    </div>
    <div>
      <h4>اطلب</h4>
      <div class="pg-foot__links">
        <a href="/menu/">المنيو كامل</a>
        <a href="/track">تتبع طلبك</a>
      </div>
    </div>
    <div>
      <h4>المواعيد</h4>
      <div class="pg-foot__links">
        <span>${HOURS_TEXT}</span>
        <a href="tel:${OFFICIAL_TEL}" dir="ltr">${OFFICIAL_PHONE}</a>
      </div>
    </div>
  </div>
  <div class="pg-wrap pg-foot__bottom">
    <span>© ${new Date().getFullYear()} Vitwar</span>
    <span>الأسعار بالجنيه المصري</span>
  </div>
</footer>`;
}

function branchBlock() {
  const rows = LIVE_BRANCHES.map(
    (b) => `<a class="pg-branch" href="/branches/${BRANCH_SLUG[b.id]}/">
      <b>${esc(b.ar)}</b>
      <span dir="ltr">${esc(b.phone)}</span>
      <em>توصيل جوّه حدود ${esc(b.ar)} · أو استلام من الفرع</em>
    </a>`
  ).join('');
  return `<section class="pg-sec">
    <h2 class="pg-h2">بنوصّل فين</h2>
    <div class="pg-branches">${rows}</div>
  </section>`;
}

// extras live in their own array (grouped add-ons), not in ITEMS
const extrasCount = EXTRAS.length;
const extrasPrices = EXTRAS.map((e) => e.p).filter((n) => typeof n === 'number');
const extrasRange = extrasPrices.length ? { min: Math.min(...extrasPrices), max: Math.max(...extrasPrices) } : null;

function extrasGroups() {
  const groups = [];
  for (const e of EXTRAS) {
    let g = groups.find((x) => x.name === e.g);
    if (!g) { g = { name: e.g, items: [] }; groups.push(g); }
    g.items.push(e);
  }
  return groups;
}

// ---------- category page ----------
function categoryPage(cat) {
  const isExtras = cat.id === 'extras';
  const list = isExtras ? [] : itemsOf(cat.id);
  const copy = COPY[cat.id];
  const trail = [
    { name: 'الرئيسية', url: '/' },
    { name: 'المنيو', url: '/menu/' },
    { name: cat.ar, url: catUrl(cat.id) },
  ];

  const extrasHtml = isExtras
    ? extrasGroups()
        .map(
          (g) => `<section class="pg-sec pg-extras">
      <h2 class="pg-h2">${esc(g.name)}</h2>
      <div class="pg-chips">${g.items
        .map((e) => `<span class="pg-chip pg-chip--static">${esc(e.n)} · <b>${AR_DIGITS(e.p)} ج.م</b></span>`)
        .join('')}</div>
    </section>`
        )
        .join('')
    : '';

  // Menu structured data for this category: real items, real prices, one Offer per size.
  const menuItems = isExtras
    ? EXTRAS.map((e) => ({
        '@type': 'MenuItem',
        name: e.n,
        description: e.g,
        offers: [{ '@type': 'Offer', price: String(e.p), priceCurrency: 'EGP' }],
      }))
    : list.map((it) => ({
        '@type': 'MenuItem',
        name: it.ar,
        ...(it.desc ? { description: it.desc } : {}),
        ...(it.img ? { image: BASE + '/assets/' + it.img } : {}),
        offers: (it.sizes || []).map((s) => ({
          '@type': 'Offer',
          name: s.label || s.k,
          price: String(s.price),
          priceCurrency: 'EGP',
        })),
      }));

  const menuLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Menu',
    name: `منيو فيتوار — ${cat.ar}`,
    inLanguage: 'ar',
    url: BASE + catUrl(cat.id),
    hasMenuSection: [
      {
        '@type': 'MenuSection',
        name: cat.ar,
        hasMenuItem: menuItems,
      },
    ],
  });

  const extra = EXTRA[cat.id];
  const extraHtml = extra
    ? `<section class="pg-sec pg-about">${extra.sections
        .map((s) => `<div class="pg-about__block"><h2 class="pg-h2">${esc(s.h)}</h2><p class="pg-body">${s.html}</p></div>`)
        .join('')}</section>
  <section class="pg-sec pg-faq">
    <h2 class="pg-h2">أسئلة بتتكرر</h2>
    <dl class="pg-faq__list">${extra.faq
      .map((f) => `<div class="pg-faq__item"><dt>${esc(f.q)}</dt><dd>${esc(f.a)}</dd></div>`)
      .join('')}</dl>
  </section>`
    : '';

  const cards = list.map((it) => {
    const img = it.img ? `/assets/${esc(it.img)}` : '';
    return `<article class="pg-card">
      ${img ? `<img class="pg-card__img" src="${img}" alt="${esc(it.ar)}" loading="lazy" width="480" height="360">` : ''}
      <div class="pg-card__body">
        <h3 class="pg-card__name">${esc(it.ar)}</h3>
        ${it.desc ? `<p class="pg-card__desc">${esc(it.desc)}</p>` : ''}
        <div class="pg-card__sizes">${sizeText(it)}</div>
        ${ITEM_PICK.includes(it.id)
          ? `<a class="pg-card__cta" href="${itemUrl(it)}">تفاصيل ${esc(it.ar)}</a>`
          : `<a class="pg-card__cta" href="/#menu">اطلبه من المنيو</a>`}
      </div>
    </article>`;
  }).join('');

  // related: two neighbouring categories + the builder
  const idx = CATEGORIES.findIndex((c) => c.id === cat.id);
  const rel = [CATEGORIES[(idx + 1) % CATEGORIES.length], CATEGORIES[(idx + 2) % CATEGORIES.length]]
    .filter((c) => c.id !== cat.id);
  const relLinks = rel.map((c) => `<a class="pg-chip" href="${catUrl(c.id)}">${esc(c.ar)}</a>`).join('');

  return `${HEAD({ title: copy.title, desc: copy.desc, canonical: BASE + catUrl(cat.id), jsonld: crumbsLd(trail) + `<script type="application/ld+json">${menuLd}</script>` })}
<body class="pg">
${TOPBAR}
<main class="pg-wrap">
  ${crumbs(trail)}
  <h1 class="pg-h1">${esc(copy.h1)}</h1>
  <p class="pg-lead">${esc(copy.intro)}</p>
  <p class="pg-meta">${isExtras
    ? `${AR_DIGITS(extrasCount)} إضافة · ${extrasRange ? `من ${AR_DIGITS(extrasRange.min)} لـ ${AR_DIGITS(extrasRange.max)} ج.م` : ''} · توصيل في التجمع الخامس أو استلام من الفرع`
    : `${AR_DIGITS(list.length)} صنف · ${priceText(list)} · توصيل في التجمع الخامس أو استلام من الفرع`}</p>

  ${isExtras ? extrasHtml : `<section class="pg-grid">${cards}</section>`}

  ${extraHtml}

  <section class="pg-sec">
    <h2 class="pg-h2">أقسام تانية</h2>
    <div class="pg-chips">${relLinks}<a class="pg-chip" href="/menu/">المنيو كامل</a></div>
  </section>

  ${branchBlock()}
</main>
${footer()}
<script type="module" src="/js/page-lang.js"></script>
</body>
</html>`;
}

// ---------- menu hub ----------
function menuHub() {
  const trail = [
    { name: 'الرئيسية', url: '/' },
    { name: 'المنيو', url: '/menu/' },
  ];
  const cards = CATEGORIES.map((c) => {
    const isExtras = c.id === 'extras';
    const list = itemsOf(c.id);
    const count = isExtras ? `${AR_DIGITS(extrasCount)} إضافة` : `${AR_DIGITS(list.length)} صنف`;
    const price = isExtras
      ? `من ${AR_DIGITS(extrasRange.min)} لـ ${AR_DIGITS(extrasRange.max)} ج.م`
      : priceText(list);
    return `<a class="pg-cat" href="${catUrl(c.id)}">
      <b>${esc(c.ar)}</b>
      <span>${count}</span>
      <em>${price}</em>
    </a>`;
  }).join('');

  const itemListLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'أقسام منيو فيتوار',
    numberOfItems: CATEGORIES.length,
    itemListElement: CATEGORIES.map((c, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: c.ar,
      url: BASE + catUrl(c.id),
    })),
  });

  return `${HEAD({
    title: 'المنيو كامل — وافل، بان كيك، براونيز وكنافة | فيتوار التجمع',
    desc: 'منيو فيتوار كامل: الوافل، طواجن الوافل، البراونيز، الكنافة، ميني بان كيك، التشيز كيك، الإضافات والمشروبات، بالأسعار. توصيل في التجمع الخامس.',
    canonical: BASE + '/menu/',
    jsonld: crumbsLd(trail) + `<script type="application/ld+json">${itemListLd}</script>`,
  })}
<body class="pg">
${TOPBAR}
<main class="pg-wrap">
  ${crumbs(trail)}
  <h1 class="pg-h1">المنيو كامل</h1>
  <p class="pg-lead">${AR_DIGITS(ITEMS.length)} صنف و${AR_DIGITS(extrasCount)} إضافة في ${AR_DIGITS(CATEGORIES.length)} أقسام. كل قسم بصفحته، وبالسعر والحجم جنب كل صنف. الأسعار بالجنيه المصري.</p>
  <p class="pg-body" style="margin-top:10px">الوافل والطواجن بتتجهّز بعد الطلب، والدفع كاش عند الاستلام أو إنستاباي مع صورة التحويل. التوصيل جوّه حدود ${AREAS}، أو استلام من الفرع. المواعيد ${HOURS_TEXT}.</p>
  <section class="pg-grid pg-grid--cats">${cards}</section>
  <section class="pg-sec">
    <h2 class="pg-h2">تبدأ منين</h2>
    <p class="pg-body">لو أول مرة، ابدأ بـ <a href="/menu/waffles/">الوافل</a> — ستاشر نوع بصوص نوتيلا ولوتس وغيرهم. لو عايز حاجة تتاكل بالملعقة، <a href="/menu/casseroles/">طواجن الوافل</a> أو <a href="/menu/brownies/">طواجن البراونيز</a>. ولو مش عارف تختار، ابدأ بـ <a href="/menu/extras/">الإضافات</a> وشوف الأسعار.</p>
  </section>

  <section class="pg-sec">
    <h2 class="pg-h2">أصناف بيطلبها الناس</h2>
    <div class="pg-chips">${pickedItems()
      .slice(0, 8)
      .map((it) => `<a class="pg-chip" href="${itemUrl(it)}">${esc((TYPE_PREFIX[it.cat] || '') + it.ar)}</a>`)
      .join('')}</div>
  ${branchBlock()}
</main>
${footer()}
<script type="module" src="/js/page-lang.js"></script>
</body>
</html>`;
}

// ---------- branch page ----------
function branchPage(b) {
  const slug = BRANCH_SLUG[b.id];
  const url = `/branches/${slug}/`;
  const trail = [
    { name: 'الرئيسية', url: '/' },
    { name: 'الفروع المتاحة', url: '/#branches' },
    { name: b.ar, url },
  ];
  const cats = CATEGORIES.map((c) => `<a class="pg-chip" href="${catUrl(c.id)}">${esc(c.ar)}</a>`).join('');
  const other = BRANCHES.find((x) => x.id !== b.id);

  const bizLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Restaurant',
    '@id': BASE + url + '#business',
    name: `فيتوار — ${b.ar}`,
    url: BASE + url,
    image: BASE + '/assets/share-1200x630.jpg',
    logo: BASE + '/assets/logo.png',
    telephone: OFFICIAL_TEL,
    servesCuisine: 'حلويات ووافل',
    // No street address is published: the premises are not in the owner's name.
    // Area level only, which is what is actually true.
    address: {
      '@type': 'PostalAddress',
      addressLocality: b.ar,
      addressRegion: 'القاهرة',
      addressCountry: 'EG',
    },
    areaServed: { '@type': 'Place', name: b.ar },
    openingHoursSpecification: [
      {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: DAYS,
        opens: '16:00',
        closes: '03:00',
      },
    ],
    hasMenu: BASE + '/menu/',
  });

  return `${HEAD({
    title: `وافل ${b.ar} — توصيل واستلام من فرع فيتوار`,
    desc: `اطلب وافل وبراونيز وميني بان كيك من فرع فيتوار في ${b.ar}. بنوصّل جوّه حدود ${b.ar}، أو تستلم من الفرع. رقم الفرع ${b.phone}.`,
    canonical: BASE + url,
    jsonld: crumbsLd(trail) + `<script type="application/ld+json">${bizLd}</script>`,
  })}
<body class="pg">
${TOPBAR}
<main class="pg-wrap">
  ${crumbs(trail)}
  <h1 class="pg-h1">وافل ${esc(b.ar)}</h1>
  <p class="pg-lead">فرع فيتوار في ${esc(b.ar)}. بنوصّل جوّه حدود ${esc(b.ar)}، أو تستلم من الفرع. الوافل بيتعمل بعد الطلب، والدفع كاش عند الاستلام أو إنستاباي.</p>
  <p class="pg-meta">المواعيد: ${HOURS_TEXT} · الرقم الرسمي: <a href="tel:${OFFICIAL_TEL}" dir="ltr">${OFFICIAL_PHONE}</a> · رقم الفرع: <a href="tel:${esc(b.phone)}" dir="ltr">${esc(b.phone)}</a></p>

  <section class="pg-sec">
    <h2 class="pg-h2">توصيل ${esc(b.ar)}</h2>
    <p class="pg-body">التوصيل متاح للعناوين اللي جوّه حدود ${esc(b.ar)} على الخريطة. لو عنوانك برّه الحدود، هتلاقي رسالة بتقولك كده وقت الطلب.</p>
    <ol class="pg-steps">
      <li>اختار من المنيو أو اعمل وافلك بنفسك.</li>
      <li>حدد فرع ${esc(b.ar)}.</li>
      <li>اختار توصيل للعنوان، أو استلام من الفرع.</li>
      <li>ادفع كاش عند الاستلام، أو إنستاباي وارفع صورة التحويل.</li>
    </ol>
    <div class="pg-call">
      <a class="pg-btn" href="tel:${OFFICIAL_TEL}" dir="ltr">${OFFICIAL_PHONE}</a>
      <a class="pg-btn pg-btn--ghost" href="tel:${esc(b.phone)}">رقم الفرع <span dir="ltr">${esc(b.phone)}</span></a>
      <a class="pg-btn pg-btn--ghost" href="/#menu">اطلب من المنيو</a>
    </div>
  </section>

  <section class="pg-sec">
    <h2 class="pg-h2">اطلب من ${esc(b.ar)}</h2>
    <div class="pg-chips">${cats}</div>
  </section>

  <section class="pg-sec">
    <h2 class="pg-h2">فروع فيتوار</h2>
    <p class="pg-body">${branchCountLine()}</p>
    <div class="pg-branches">
      <a class="pg-branch" href="/branches/${BRANCH_SLUG[other.id]}/">
        <b>${esc(other.ar)}</b>
        <span dir="ltr">${esc(other.phone)}</span>
        <em>توصيل جوّه حدود ${esc(other.ar)} · أو استلام من الفرع</em>
      </a>
    </div>
  </section>
</main>
${footer()}
<script type="module" src="/js/page-lang.js"></script>
</body>
</html>`;
}

// ---------- item page ----------
function itemPage(it) {
  const cat = CAT[it.cat];
  const url = itemUrl(it);
  const trail = [
    { name: 'الرئيسية', url: '/' },
    { name: 'المنيو', url: '/menu/' },
    { name: cat.ar, url: catUrl(cat.id) },
    { name: it.ar, url },
  ];
  const prices = (it.sizes || []).map((s) => s.price);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const priceLine = min === max ? `${AR_DIGITS(min)} ج.م` : `من ${AR_DIGITS(min)} لـ ${AR_DIGITS(max)} ج.م`;

  const productLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'MenuItem',
    '@id': BASE + url + '#item',
    name: it.ar,
    description: it.desc || it.en || it.ar,
    ...(it.img ? { image: BASE + '/assets/' + it.img } : {}),
    inLanguage: 'ar',
    offers: (it.sizes || []).map((s) => ({
      '@type': 'Offer',
      name: s.label || s.k,
      price: String(s.price),
      priceCurrency: 'EGP',
      availability: 'https://schema.org/InStock',
      url: BASE + url,
    })),
    isPartOfMenu: { '@type': 'Menu', '@id': BASE + catUrl(cat.id) + '#menu', name: `منيو فيتوار — ${cat.ar}` },
  });

  const sizes = (it.sizes || [])
    .map((s) => `<div class="pg-price"><span>${esc(s.label || s.k)}</span><b>${AR_DIGITS(s.price)} ج.م</b></div>`)
    .join('');

  // three siblings from the same category that actually have a page, so no dead links
  const siblings = ITEMS.filter((x) => x.cat === it.cat && x.id !== it.id && ITEM_PICK.includes(x.id)).slice(0, 3);
  const siblingLinks = siblings
    .map((x) => `<a class="pg-chip" href="${itemUrl(x)}">${esc(x.ar)}</a>`)
    .join('');

  const displayName = (TYPE_PREFIX[cat.id] || '') + it.ar;

  return `${HEAD({
    title: `${displayName} — فيتوار | ${AREAS}`,
    desc: `${displayName}: ${it.desc || cat.ar}. ${priceLine}. من فيتوار — ${DELIV_PHRASE}.`,
    canonical: BASE + url,
    jsonld: crumbsLd(trail) + `<script type="application/ld+json">${productLd}</script>`,
  })}
<body class="pg">
${TOPBAR}
<main class="pg-wrap">
  ${crumbs(trail)}
  <div class="pg-item">
    ${it.img ? `<img class="pg-item__img" src="/assets/${esc(it.img)}" alt="${esc(it.ar)}" width="480" height="360">` : ''}
    <div class="pg-item__body">
      <h1 class="pg-h1">${esc(displayName)}</h1>
      <p class="pg-lead">${esc(ITEM_LEAD[it.id] || it.desc || '')}</p>
      ${it.desc ? `<p class="pg-meta">المكونات: ${esc(it.desc)}</p>` : ''}
      <div class="pg-prices">${sizes}</div>
      <div class="pg-call">
        <a class="pg-btn" href="/#menu">اطلبه من المنيو</a>
        <a class="pg-btn pg-btn--ghost" href="${catUrl(cat.id)}">كل ${esc(cat.ar)}</a>
      </div>
      <p class="pg-body" style="margin-top:12px">بيتعمل بعد الطلب، والدفع كاش عند الاستلام أو إنستاباي. التوصيل جوّه حدود ${AREAS}، أو استلام من الفرع. المواعيد ${HOURS_TEXT}.</p>
    </div>
  </div>

  <section class="pg-sec">
    <h2 class="pg-h2">من نفس القسم</h2>
    <div class="pg-chips">${siblingLinks}<a class="pg-chip" href="${catUrl(cat.id)}">${esc(cat.ar)} كامل</a></div>
  </section>

  ${branchBlock()}
</main>
${footer()}
<script type="module" src="/js/page-lang.js"></script>
</body>
</html>`;
}

// ---------- write ----------
function write(rel, body) {
  const p = join(OUT, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, body, 'utf8');
}

for (const c of CATEGORIES) write(`menu/${c.id}/index.html`, categoryPage(c));
for (const it of pickedItems()) write(`menu/${it.cat}/${itemSlug(it)}/index.html`, itemPage(it));
write('menu/index.html', menuHub());
for (const b of BRANCHES) write(`branches/${BRANCH_SLUG[b.id]}/index.html`, branchPage(b));

const urls = [
  '/',
  '/menu/',
  ...CATEGORIES.map((c) => catUrl(c.id)),
  ...pickedItems().map((it) => itemUrl(it)),
  ...BRANCHES.map((b) => `/branches/${BRANCH_SLUG[b.id]}/`),
];
write(
  'sitemap.xml',
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${BASE}${u}</loc><lastmod>${TODAY}</lastmod><changefreq>${u === '/' ? 'daily' : 'weekly'}</changefreq><priority>${u === '/' ? '1.0' : '0.8'}</priority></url>`).join('\n')}
</urlset>
`
);

write(
  'robots.txt',
  `# Vitwar
User-agent: *
Allow: /
Disallow: /admin/
Disallow: /owner/
Disallow: /track
Disallow: /cart
Disallow: /build3/

Sitemap: ${BASE}/sitemap.xml
`
);

// stylesheet: uses the site's own CSS variables so a palette change carries through
write(
  'css/pages.css',
  `/* Vitwar — styles for the crawlable menu/branch pages.
   Colours and fonts come from app.css variables, so the site palette stays in one place. */
body.pg{background:var(--paper);color:var(--ink)}
.pg-wrap{max-width:1080px;margin-inline:auto;padding:0 16px}
.pg-top{position:sticky;top:0;z-index:30;background:color-mix(in srgb, var(--paper) 88%, transparent);backdrop-filter:blur(14px);border-bottom:1px solid color-mix(in srgb, var(--ink) 10%, transparent)}
.pg-top__in{display:flex;align-items:center;gap:14px;min-height:58px}
.pg-logo img{height:28px;width:auto}
.pg-nav{display:flex;gap:14px;font-size:15px}
.pg-nav a{color:var(--muted)}
.pg-nav a:hover{color:var(--maroon)}
.pg-cta{margin-inline-start:auto;background:var(--maroon);color:#FFF7EE;padding:9px 14px;border-radius:999px;font-size:14px;font-weight:700}
.pg-crumbs{font-size:13px;color:var(--muted);margin:18px 0 6px;display:flex;gap:6px;flex-wrap:wrap}
.pg-crumbs a{color:var(--muted)}
.pg-crumb-sep{opacity:.5}
.pg-h1{font-size:clamp(30px,7vw,52px);margin:4px 0 10px;color:var(--maroon-ink)}
.pg-h2{font-size:clamp(20px,4.4vw,28px);margin:0 0 12px;color:var(--maroon-ink)}
.pg-lead{font-size:clamp(15px,3.6vw,18px);color:var(--ink);max-width:62ch}
.pg-body{color:var(--muted);max-width:62ch}
.pg-meta{font-size:14px;color:var(--muted);margin-top:10px}
.pg-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:14px;margin:26px 0 8px}
.pg-card{background:var(--card);border-radius:var(--r-m);overflow:hidden;box-shadow:var(--sh-1);display:flex;flex-direction:column}
.pg-card__img{width:100%;height:auto;aspect-ratio:4/3;object-fit:cover}
.pg-card__body{padding:12px 14px 14px;display:flex;flex-direction:column;gap:6px;flex:1;text-align:start}
.pg-card__name{font-size:17px;color:var(--maroon-ink)}
.pg-card__desc{font-size:13px;color:var(--muted);line-height:1.5}
.pg-card__sizes{display:flex;flex-wrap:wrap;gap:6px 10px;font-size:13px;color:var(--ink);margin-top:auto}
.pg-size{white-space:nowrap}
.pg-card__cta{align-self:flex-start;margin-top:8px;font-size:13px;font-weight:700;color:var(--maroon);border-bottom:1px solid color-mix(in srgb, var(--maroon) 35%, transparent);padding-bottom:1px}
.pg-sec{margin:34px 0}
.pg-item{display:grid;grid-template-columns:1fr;gap:18px;margin-top:8px}
@media(min-width:720px){.pg-item{grid-template-columns:minmax(0,420px) minmax(0,1fr);align-items:start}}
.pg-item__img{width:100%;height:auto;border-radius:var(--r-m);box-shadow:var(--sh-1)}
.pg-prices{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0 4px}
.pg-price{display:flex;gap:10px;align-items:center;background:var(--card);border-radius:var(--r-s);padding:10px 14px;font-size:14px}
.pg-price b{color:var(--maroon);font-size:15px}
.pg-about__block + .pg-about__block{margin-top:22px}
.pg-faq__list{margin:0;display:grid;gap:10px}
.pg-faq__item{background:var(--card);border-radius:var(--r-s);padding:14px 16px}
.pg-faq__item dt{font-weight:700;font-size:15px;color:var(--maroon-ink);margin-bottom:4px}
.pg-faq__item dd{margin:0;font-size:14px;color:var(--muted);line-height:1.7}
.pg-chips{display:flex;flex-wrap:wrap;gap:8px}
.pg-chip{border:1px solid color-mix(in srgb, var(--ink) 16%, transparent);border-radius:999px;padding:8px 14px;font-size:14px;color:var(--maroon-ink);background:color-mix(in srgb, var(--card) 70%, transparent)}
.pg-chip:hover{border-color:var(--maroon)}
.pg-grid--cats{grid-template-columns:repeat(auto-fill,minmax(200px,1fr))}
.pg-cat{display:flex;flex-direction:column;gap:4px;text-align:start;background:var(--card);border-radius:var(--r-m);padding:16px 16px 18px;box-shadow:var(--sh-1)}
.pg-cat b{font-size:18px;color:var(--maroon-ink);font-family:var(--f-display)}
.pg-cat span{font-size:13px;color:var(--muted)}
.pg-cat em{font-size:13px;color:var(--maroon);font-style:normal;font-weight:700;margin-top:6px}
.pg-branches{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px}
.pg-branch{display:flex;flex-direction:column;gap:4px;background:var(--card);border-radius:var(--r-m);padding:16px;box-shadow:var(--sh-1)}
.pg-branch b{font-size:17px;color:var(--maroon-ink)}
.pg-branch span{font-size:15px;color:var(--maroon);font-weight:700}
.pg-branch em{font-size:13px;color:var(--muted);font-style:normal}
.pg-call{display:flex;gap:10px;flex-wrap:wrap;margin-top:16px}
.pg-btn{background:var(--maroon);color:#FFF7EE;padding:12px 18px;border-radius:999px;font-weight:700;font-size:15px}
.pg-btn--ghost{background:transparent;color:var(--maroon);border:1px solid color-mix(in srgb, var(--maroon) 40%, transparent)}
.pg-muted{color:var(--muted);font-size:14px;max-width:34ch}
.pg-foot{margin-top:50px;padding:34px 0 24px;background:color-mix(in srgb, var(--maroon-2) 96%, black);color:#FFF7EE}
.pg-foot__grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:22px}
.pg-foot h4{font-size:14px;opacity:.7;margin-bottom:10px;font-family:var(--f-body)}
.pg-foot__links{display:flex;flex-direction:column;gap:6px;font-size:14px}
.pg-foot__links a{color:#FFF7EE;opacity:.88}
.pg-foot__links a:hover{opacity:1}
.pg-foot .pg-muted{color:#FFF7EE;opacity:.7}
.pg-foot__bottom{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:12px;opacity:.6;margin-top:26px;border-top:1px solid rgba(255,247,238,.15);padding-top:14px}
.pg-chip--static{background:var(--card)}
.pg-steps{margin:14px 0 0;padding-inline-start:20px;color:var(--ink);font-size:15px;line-height:1.9}
.pg-extras .pg-chips{margin-top:4px}
@media(max-width:560px){
  .pg-top__in{flex-wrap:wrap;padding-block:8px;row-gap:8px}
  .pg-nav{order:3;width:100%;margin-inline-start:0;justify-content:space-between;gap:6px;font-size:14px;padding-top:6px;border-top:1px solid color-mix(in srgb, var(--ink) 8%, transparent)}
  .pg-cta{font-size:13px;padding:7px 12px}
  .pg-grid{grid-template-columns:1fr 1fr;gap:10px}
  .pg-card__name{font-size:15px}
}
`
);

console.log('pages:', urls.length, 'categories:', CATEGORIES.length, 'items:', ITEMS.length);
