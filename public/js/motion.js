/* ============================================================
   Vitwar — phase two motion layer (v6.134-m1)
   Additive only: reveal on scroll, photo settle, hero drift,
   count pops, link prefetch. No copy, no layout, no palette.
   Everything here is skipped when the visitor asks for less motion.
   ============================================================ */
(() => {
  'use strict';
  const doc = document;
  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  const reduced = () => mq.matches;
  const raf = requestAnimationFrame.bind(window);

  /* ---------------- 1. reveal on scroll ----------------
     Only elements that start below the fold are armed, so the first screen
     never flashes: it is painted by the browser as it always was. */
  const GROUPS = [
    { sel: '.sec__head, .orderbar, .msearch, .story__img, .revbars, .story__list li, .ftr__grid > div, .branches > *, .revs > *, .rev__avg', stagger: 55 },
    { sel: '.menu__cathead', stagger: 0 },
    { sel: '.grid > .card', stagger: 45 }
  ];

  const REVEAL_SEL = '.sec__head, .orderbar, .msearch, .story__img, .revbars, .story__list li, .ftr__grid > div, .branches > *, .revs > *, .rev__avg, .menu__cathead, .grid > .card';
  const OFF_STAGE = '.sheet, .chat, .navdrawer, .hero, .rcpt, .navscrim';
  let io = null;

  function observer() {
    if (io || !('IntersectionObserver' in window)) return io;
    io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const el = e.target;
        el.classList.add('mt-in');
        io.unobserve(el);
        el.addEventListener('transitionend', () => {
          el.classList.remove('mt-rev', 'mt-in');
        }, { once: true });
      }
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 });
    return io;
  }

  /* Arm anything that is still below the fold. Called once at boot for the
     page as it arrives, and again for every block the site renders later
     (the menu is redrawn from data, so its cards are new nodes). */
  function armEl(el) {
    const ob = observer();
    if (!ob || !el) return;
    const cands = [];
    if (el.matches && el.matches(REVEAL_SEL)) cands.push(el);
    if (el.querySelectorAll) cands.push(...el.querySelectorAll(REVEAL_SEL));
    const vh = innerHeight;
    for (const c of cands) {
      if (c.classList.contains('mt-rev') || c.classList.contains('mt-in')) continue;
      if (c.closest(OFF_STAGE)) continue;
      const r = c.getBoundingClientRect();
      if (r.top < vh * 0.98 && r.bottom > 0) continue;   // already on screen
      const sibs = c.parentElement ? [...c.parentElement.children].filter((n) => n.matches && n.matches(REVEAL_SEL)) : [c];
      const i = Math.min(sibs.indexOf(c), 5);
      if (i > 0) c.style.setProperty('--mt-d', (i * 50) + 'ms');
      c.classList.add('mt-rev');
      ob.observe(c);
    }
  }

  /* ---------------- 2. photos arrive, they do not pop ---------------- */
  function armImage(img) {
    if (!img || img.dataset.mtArmed) return;
    img.dataset.mtArmed = '1';
    img.decoding = 'async';
    if (img.closest('.hero__bg')) return;              // the hero has its own entrance
    const host = img.closest('.card__media');
    const settle = () => {
      img.classList.add('mt-in');
      if (host) host.classList.remove('mt-hold');
    };
    const drop = () => {
      img.classList.remove('mt-img');
      if (host) host.classList.remove('mt-hold');
    };
    if (img.complete && img.naturalWidth > 0) { settle(); return; }
    img.classList.add('mt-img');
    if (host) host.classList.add('mt-hold');
    img.addEventListener('load', settle, { once: true });
    img.addEventListener('error', drop, { once: true });
  }

  /* ---------------- 3. the hero drifts under the scroll ---------------- */
  function heroDrift() {
    const el = doc.querySelector('.hero__in');
    if (!el) return;
    let last = -1, queued = false;
    const draw = () => {
      queued = false;
      const y = scrollY;
      if (Math.abs(y - last) < 2) return;
      last = y;
      const span = Math.max(320, innerHeight * 0.9);
      if (y > span) return;
      const p = y / span;
      el.style.transform = 'translate3d(0,' + (p * -20).toFixed(1) + 'px,0)';
      el.style.opacity = (1 - p * 0.5).toFixed(3);
    };
    addEventListener('scroll', () => { if (!queued) { queued = true; raf(draw); } }, { passive: true });
  }

  /* ---------------- 4. counts land ---------------- */
  function pop(el) {
    if (!el) return;
    el.classList.remove('mt-pop');
    void el.offsetWidth;
    el.classList.add('mt-pop');
  }
  function watchCount(el) {
    if (!el || !('MutationObserver' in window)) return;
    new MutationObserver(() => pop(el)).observe(el, {
      childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['hidden']
    });
  }

  /* ---------------- 5. the next page is already on its way ---------------- */
  function prefetch() {
    const seen = new Set();
    const hit = (a) => {
      const href = a && a.getAttribute && a.getAttribute('href');
      if (!href || seen.has(href) || seen.size > 40) return;
      if (!href.startsWith('/') || href.startsWith('//') || href.startsWith('/apk/')) return;
      seen.add(href);
      const l = doc.createElement('link');
      l.rel = 'prefetch';
      l.href = href;
      l.as = 'document';
      doc.head.appendChild(l);
    };
    const find = (e) => {
      const a = e.target.closest && e.target.closest('a[href]');
      if (a) hit(a);
    };
    doc.addEventListener('pointerdown', find, { passive: true, capture: true });
    doc.addEventListener('pointerover', find, { passive: true, capture: true });
  }

  /* ---------------- 6. everything that arrives later ---------------- */
  function watchDom() {
    if (!('MutationObserver' in window)) return;
    new MutationObserver((muts) => {
      for (const m of muts) {
        for (const n of m.addedNodes) {
          if (n.nodeType !== 1) continue;
          if (n.tagName === 'IMG') armImage(n);
          else if (n.querySelectorAll) n.querySelectorAll('img').forEach(armImage);
          if (!reduced()) armEl(n);
        }
      }
    }).observe(doc.body, { childList: true, subtree: true });
  }

  /* ---------------- boot ---------------- */
  function boot() {
    doc.querySelectorAll('img').forEach(armImage);
    armEl(doc.body);
    watchCount(doc.getElementById('hdrCount'));
    watchCount(doc.getElementById('cartbarCount'));
    watchDom();
    if (reduced()) return;
    heroDrift();
    prefetch();
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();
