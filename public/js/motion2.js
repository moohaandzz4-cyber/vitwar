/* ============================================================
   Vitwar — motion pass 2 (v6.183-m2)
   Three moments the first pass did not have: the dish leaves the
   card and lands in the cart, the cart answers with a ring, and
   the story photo drifts under the scroll. Additive: no copy, no
   layout, no palette, no new controls. Skipped for reduced motion.
   ============================================================ */
(() => {
  'use strict';
  const doc = document;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const raf = requestAnimationFrame.bind(window);
  const ACCENT = getComputedStyle(doc.documentElement).getPropertyValue('--accent').trim() || '#98204D';

  /* ---------------- 1. the dish flies to the cart ----------------
     Fires on the same tap that adds the item. The add is the site's own
     handler and is never blocked; this only draws the trip. */
  let flying = false;
  function target() {
    const bar = doc.querySelector('.obar.has .obar__go') || doc.getElementById('hdrCart');
    if (!bar) return null;
    const r = bar.getBoundingClientRect();
    if (r.width === 0 || r.bottom < 0) return null;
    return r;
  }
  function ring(r) {
    const el = doc.createElement('span');
    el.className = 'm2-ring';
    const s = Math.max(r.width, r.height);
    el.style.width = el.style.height = s + 'px';
    el.style.left = (r.left + r.width / 2 - s / 2) + 'px';
    el.style.top = (r.top + r.height / 2 - s / 2) + 'px';
    el.style.opacity = '.85';
    doc.body.appendChild(el);
    el.animate([
      { transform: 'scale(.55)', opacity: .85 },
      { transform: 'scale(1.9)', opacity: 0 }
    ], { duration: 480, easing: 'cubic-bezier(.22,1,.36,1)' }).finished.finally(() => el.remove());
  }
  function fly(from, img, to, ms) {
    const size = 56;
    const el = doc.createElement('div');
    el.className = 'm2-fly';
    el.style.width = el.style.height = size + 'px';
    el.style.left = (from.left + from.width / 2 - size / 2) + 'px';
    el.style.top = (from.top + from.height / 2 - size / 2) + 'px';
    if (img) el.style.backgroundImage = 'url("' + (img.currentSrc || img.src) + '")';
    else el.style.background = ACCENT;
    doc.body.appendChild(el);
    const dx = (to.left + to.width / 2) - (from.left + from.width / 2);
    const dy = (to.top + to.height / 2) - (from.top + from.height / 2);
    const lift = Math.min(90, Math.abs(dx) * 0.28 + 34);
    const a = el.animate([
      { transform: 'translate3d(0,0,0) scale(1)', opacity: 1, offset: 0 },
      { transform: 'translate3d(' + (dx * 0.45) + 'px,' + (dy * 0.45 - lift) + 'px,0) scale(.7)', opacity: 1, offset: .52 },
      { transform: 'translate3d(' + dx + 'px,' + dy + 'px,0) scale(.24)', opacity: .2, offset: 1 }
    ], { duration: ms || 420, easing: 'cubic-bezier(.32,.06,.24,1)' });
    a.finished.finally(() => { el.remove(); ring(to); });
  }
  doc.addEventListener('click', (e) => {
    if (reduced() || flying) return;
    /* the add that counts is the one in the item sheet: a tap on a card's add
       button opens that sheet, it does not add. So the dish leaves the sheet. */
    const btn = e.target.closest && e.target.closest('#isAdd');
    if (!btn || btn.disabled) return;
    const img = doc.querySelector('#isBody .isheet__hero img') || doc.querySelector('.sheet.show .isheet__hero img');
    const to = target();
    if (!to) return;
    const from = img ? img.getBoundingClientRect() : btn.getBoundingClientRect();
    if (!from.width) return;
    flying = true;
    fly(from, img, to, 420);
    setTimeout(() => { flying = false; }, 480);
  }, true);

  /* ---------------- 2. the story photo drifts under the scroll ----------------
     One transform written on a frame, only while the block is on screen. */
  function drift() {
    const img = doc.querySelector('.story__img img');
    if (!img) return;
    let queued = false, last = null;
    const draw = () => {
      queued = false;
      const r = img.parentElement.getBoundingClientRect();
      if (r.bottom < -80 || r.top > innerHeight + 80) return;
      const p = Math.max(-1, Math.min(1, (r.top + r.height / 2 - innerHeight / 2) / innerHeight));
      const y = (p * 16).toFixed(1);
      if (y === last) return;
      last = y;
      img.style.transform = 'translate3d(0,' + y + 'px,0) scale(1.04)';
      img.style.willChange = 'transform';
    };
    addEventListener('scroll', () => { if (!queued) { queued = true; raf(draw); } }, { passive: true });
    addEventListener('resize', draw, { passive: true });
    draw();
  }

  /* ---------------- 3. the next page is fetched while the phone is still ----------------
     The pointer events in motion.js cover a tap; this covers the pause before
     one, so the two pages a visitor almost always opens are already warm. */
  function warm() {
    if (navigator.connection && navigator.connection.saveData) return;
    ['/menu/', '/track'].forEach((href) => {
      if (doc.querySelector('link[rel=prefetch][href="' + href + '"]')) return;
      const l = doc.createElement('link');
      l.rel = 'prefetch';
      l.href = href;
      doc.head.appendChild(l);
    });
  }


  /* ---------------- 4. the floating pills never sit on an add button ----------------
     They leave while the page is moving down, and once the scroll stops they
     only come back if no add button is under them. Measured, not guessed: the
     rects of the two pills against the rects of the add buttons on screen. */
  function fabs() {
    const chat = doc.getElementById('chatFab');
    const quick = doc.getElementById('quickFab');
    const bar = doc.getElementById('cartbar');
    const ftr = doc.querySelector('.ftr');
    if (!chat && !quick) return;
    let lastY = scrollY, idle = null;
    const pills = () => [chat, quick].filter((el) => el && !el.hidden && el.getBoundingClientRect().width > 0);
    const hits = (box, sel, skip) => {
      for (const a of doc.querySelectorAll(sel)) {
        if (skip && a.closest(skip)) continue;
        const r = a.getBoundingClientRect();
        if (r.width === 0 || r.bottom < 0 || r.top > innerHeight) continue;
        if (r.left < box.right + 6 && r.right > box.left - 6 && r.top < box.bottom + 6 && r.bottom > box.top - 6) return true;
      }
      return false;
    };
    const clear = () => {
      const away = doc.body.classList.contains('fabs-away') ? 20 : 0;
      const boxes = pills().map((el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top - away, bottom: r.bottom - away }; });
      let hit = false;
      for (const b of boxes) { if (hits(b, '#menuBody .card__add, .card__add, .againcard__btn, .btn')) { hit = true; break; } }
      if (ftr && ftr.getBoundingClientRect().top < innerHeight - 24) hit = true;
      doc.body.classList.toggle('fabs-away', hit);
      doc.body.classList.toggle('in-footer', !!ftr && ftr.getBoundingClientRect().top < innerHeight - 24);
      if (bar && bar.classList.contains('show')) {
        const r = bar.getBoundingClientRect();
        const box = { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
        doc.body.classList.toggle('cartbar-away', hits(box, 'button, a.btn, .btn', '.cartbar, .obar, .sheet, .hdr, .mnav'));
      } else {
        doc.body.classList.remove('cartbar-away');
      }
    };
    addEventListener('scroll', () => {
      lastY = scrollY;
      clearTimeout(idle);
      idle = setTimeout(clear, 150);
    }, { passive: true });
    clear();
    if (bar && 'MutationObserver' in window) new MutationObserver(clear).observe(bar, { attributes: true, attributeFilter: ['class'] });
    addEventListener('resize', clear, { passive: true });
  }

  /* ---------------- 5. one cart bar, and room for it ----------------
     The first motion pass drew its own strip under the site's cart bar; two
     bars on one page read as a mistake. The site's bar stays, the extra one
     goes, and the page keeps a gutter for the bar while it is up. */
  function cartSpace() {
    const extra = doc.querySelector('.obar');
    if (extra) { extra.remove(); doc.body.classList.remove('has-obar'); }
    const bar = doc.getElementById('cartbar');
    if (!bar) return;
    const apply = () => doc.body.classList.toggle('has-cartbar', bar.classList.contains('show'));
    new MutationObserver(apply).observe(bar, { attributes: true, attributeFilter: ['class'] });
    apply();
  }

  function boot() {
    cartSpace();
    if (reduced()) return;
    drift();
    fabs();
    if ('requestIdleCallback' in window) requestIdleCallback(warm, { timeout: 2500 });
    else setTimeout(warm, 1800);
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();
