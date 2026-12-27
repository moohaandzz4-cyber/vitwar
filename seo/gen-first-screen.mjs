// Generates a static first screen for the homepage menu.
//
// Why: /menuBody is empty in the HTML and filled by js/site.js at runtime. If the
// script fails - which it currently does, one ReferenceError on every page load -
// the homepage ships with no item names and no prices at all. This block sits inside
// the empty div: crawlers and no-JS visitors get real products, and the moment the
// script runs it replaces this content with the interactive version.
//
// Markup matches the site's own (menu__cat / menu__cathead / grid / card) so it looks
// native either way. Cards are links to the category page instead of buttons, because
// a button that opens a JS sheet is useless when the JS is what failed.

import { CATEGORIES, ITEMS } from './menu-data.mjs';
import { writeFileSync } from 'node:fs';

const PICK = { waffles: 6, casseroles: 4, brownies: 4, mini: 3 };
const egp = (n) => `${n} ج.م`;

const cat = (id) => CATEGORIES.find((c) => c.id === id);

function card(it) {
  const prices = (it.sizes || []).map((s) => s.price);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const priceTxt = min === max ? egp(min) : `${min} – ${max}`;
  return `        <a class="card" href="/menu/${it.cat}/">
          <div class="card__media">
            <img src="/assets/${it.img}" alt="${it.ar}" loading="lazy" width="480" height="360">
            <span class="card__price">${priceTxt}</span>
          </div>
          <div class="card__body">
            <h4 class="card__name">${it.ar}</h4>
            <p class="card__desc">${it.desc || it.en || ''}</p>
            <span class="card__add">شوف القسم</span>
          </div>
        </a>`;
}

const sections = Object.entries(PICK)
  .map(([id, n]) => {
    const c = cat(id);
    const list = ITEMS.filter((i) => i.cat === id).slice(0, n);
    return `    <section class="menu__cat" id="cat-${id}">
      <div class="menu__cathead"><h3>${c.ar}</h3><small>${c.en}</small></div>
      <div class="grid">
${list.map(card).join('\n')}
      </div>
    </section>`;
  })
  .join('\n');

const nav = CATEGORIES.map((c) => `        <a href="/menu/${c.id}/">${c.ar}</a>`).join('\n');

const style = `<style>
  /* static first screen: the site styles .mnav buttons, these are links */
  .mnav__in a{flex:0 0 auto;padding:9px 16px;border-radius:999px;font-size:14px;font-weight:600;
    color:var(--maroon);background:rgba(110,15,42,.06);white-space:nowrap}
  .mnav__in a:hover{background:rgba(110,15,42,.12)}
  .menu__all{margin:-14px 0 34px;text-align:center}
  .menu__all a{font-weight:700;color:var(--maroon);font-size:15px}
</style>
`;

const html = style + `  <nav class="mnav"><div class="mnav__in">
${nav}
  </div></nav>
${sections}
  <p class="menu__all"><a href="/menu/">المنيو كامل بالأسعار</a></p>
`;

writeFileSync('./menu-first-screen.html', html, 'utf8');
const items = (html.match(/class="card"/g) || []).length;
console.log('items in block:', items, '| bytes:', Buffer.byteLength(html));
