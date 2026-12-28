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
    ], { duration: ms || 360, easing: 'cubic-bezier(.32,.06,.24,1)' });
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
    fly(from, img, to, 360);
    setTimeout(() => { flying = false; }, 420);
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


  /* ---------------- 4. the cart bar steps aside, cheaply ----------------
     The side buttons never hide: they are stable, on every scroll position.
     The cart bar is the one thing that can still cover a real button, so at
     rest it checks what is under its own edge with five hit tests, not by
     measuring every button on the page. */
  function barGuard() {
    const bar = doc.getElementById('cartbar');
    if (!bar) return;
    let idle = null;
    const check = () => {
      if (!bar.classList.contains('show')) { doc.body.classList.remove('cartbar-away'); return; }
      const r = bar.getBoundingClientRect();
      if (!r.width) return;
      let hit = false;
      for (const y of [r.top - 8, r.top - 2]) {
        for (const fx of [0.12, 0.35, 0.5, 0.65, 0.88]) {
          const el = doc.elementFromPoint(r.left + r.width * fx, y);
          if (!el || el.closest('.cartbar, .obar, .sheet, .hdr, .mnav')) continue;
          if (el.closest('button, a.btn, .btn, .card__add, .againcard__btn')) { hit = true; break; }
        }
        if (hit) break;
      }
      doc.body.classList.toggle('cartbar-away', hit);
    };
    addEventListener('scroll', () => { clearTimeout(idle); idle = setTimeout(check, 120); }, { passive: true });
    if ('MutationObserver' in window) new MutationObserver(check).observe(bar, { attributes: true, attributeFilter: ['class'] });
    addEventListener('resize', check, { passive: true });
    check();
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
  /* ---------------- the side pills step aside, never disappear ----------
     He asked for stable, which means never vanishing - it does not mean a pill
     may sit on an add button. So a pill keeps its place and only shifts up when
     its own resting rect would cover an add button in the viewport. Six rects at
     most, once the scroll settles, and the resting rect is used rather than the
     animated one so a transition cannot hide the overlap. */
  function fabGuard() {
    let idle = null;
    const check = () => {
      const pills = doc.querySelectorAll('.chatfab, .quickfab');
      if (!pills.length) return;
      const adds = [...doc.querySelectorAll('.card__add, .againcard__btn')]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.bottom > 0 && r.top < innerHeight);
      for (const el of pills) {
        const cur = parseFloat(el.style.getPropertyValue('--fab-nudge')) || 0;
        const r0 = el.getBoundingClientRect();
        const rest = { left: r0.left, right: r0.right, top: r0.top - cur, bottom: r0.bottom - cur };
        let nudge = 0;
        for (let step = 0; step <= 3; step += 1) {
          const top = rest.top - 68 * step, bottom = rest.bottom - 68 * step;
          const hit = adds.some((a) => !(rest.right < a.left || rest.left > a.right || bottom < a.top || top > a.bottom));
          if (!hit) { nudge = -68 * step; break; }
          nudge = -68 * 3;
        }
        el.style.setProperty('--fab-nudge', nudge + 'px');
      }
    };
    addEventListener('scroll', () => { clearTimeout(idle); idle = setTimeout(check, 140); }, { passive: true });
    addEventListener('resize', check, { passive: true });
    check();
  }

    barGuard();
    fabGuard();
    if ('requestIdleCallback' in window) requestIdleCallback(warm, { timeout: 2500 });
    else setTimeout(warm, 1800);
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();
