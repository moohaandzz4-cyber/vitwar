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

/* ============================================================
   the merged directions (v6.163)
   A builds the first screen, B opens a dish out of its own photo, C turns the
   cart into a bar that grows once there is something in it. The product grid
   is not touched by any of this.
   ============================================================ */
(() => {
  'use strict';
  const doc = document;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------------- A: split the headline into masked words ---------------- */
  function splitHero() {
    const h1 = doc.querySelector('.hero__h1');
    if (!h1 || h1.dataset.split) return;
    h1.dataset.split = '1';
    const out = [];
    h1.childNodes.forEach((node) => {
      if (node.nodeType === 3) {
        node.textContent.split(/(\s+)/).forEach((piece) => {
          if (!piece.trim()) { out.push(doc.createTextNode(piece)); return; }
          const w = doc.createElement('span'); w.className = 'w';
          const i = doc.createElement('i'); i.textContent = piece;
          w.appendChild(i); out.push(w);
        });
      } else if (node.nodeType === 1) {
        if (node.tagName === 'BR') { out.push(node); return; }
        const w = doc.createElement('span'); w.className = 'w';
        const i = doc.createElement('i'); i.innerHTML = node.outerHTML;
        w.appendChild(i); out.push(w);
      }
    });
    h1.innerHTML = '';
    out.forEach((n) => h1.appendChild(n));
    [...h1.querySelectorAll('.w > i')].forEach((el, idx) => { el.style.animationDelay = (0.2 + idx * 0.07) + 's'; });
  }
  const startA = () => setTimeout(() => { if (!reduced()) splitHero(); }, 500);
  if (doc.readyState === 'complete') startA(); else window.addEventListener('load', startA);

  /* ---------------- B: a dish photo grows out of its row ----------------
     The card's own photo and the sheet's photo carry the same view-transition
     name, so the browser moves one into the other instead of sliding a sheet
     over the page. Taps on the add and favourite buttons are left alone. */
  let inside = false;
  doc.addEventListener('click', (e) => {
    if (inside || reduced() || !doc.startViewTransition) return;
    const card = e.target.closest && e.target.closest('.card');
    if (!card || e.target.closest('.card__add') || e.target.closest('.card__fav')) return;
    const img = card.querySelector('.card__media img');
    if (!img) return;
    e.preventDefault(); e.stopPropagation();
    img.style.viewTransitionName = 'dish';
    inside = true;
    const t = doc.startViewTransition(() => {
      card.click();
      const hero = doc.querySelector('#isBody .isheet__hero img');
      if (hero) hero.style.viewTransitionName = 'dish';
      img.style.viewTransitionName = '';
    });
    t.finished.finally(() => { inside = false; });
  }, true);

  /* ---------------- C: the order bar ----------------
     A hairline at the bottom that grows into the cart button. It reads the same
     cart the site keeps, so it never disagrees with the header count. */
  function orderBar() {
    if (doc.querySelector('.obar') || !doc.getElementById('hdrCart')) return;
    const bar = doc.createElement('div');
    bar.className = 'obar';
    bar.innerHTML = '<div class="obar__pulse"></div><div class="obar__in"><span class="obar__n" id="obarN">0</span><span class="obar__t" id="obarT">0 ج.م</span><button class="obar__go" type="button">السلة</button></div>';
    doc.body.appendChild(bar);
    let last = -1;
    const read = () => { try { return JSON.parse(localStorage.getItem('vitwar_cart') || '[]'); } catch (e) { return []; } };
    function sync() {
      const cart = read();
      const n = cart.reduce((a, c) => a + (Number(c.qty) || 0), 0);
      const total = cart.reduce((a, c) => a + (Number(c.unit) || 0) * (Number(c.qty) || 0), 0);
      bar.classList.toggle('has', n > 0);
      doc.body.classList.toggle('has-obar', n > 0);
      const nn = doc.getElementById('obarN'), tt = doc.getElementById('obarT');
      if (nn) nn.textContent = String(n);
      if (tt) tt.textContent = total + ' ج.م';
      if (n > 0 && n !== last && last >= 0) { bar.classList.add('bump'); setTimeout(() => bar.classList.remove('bump'), 520); }
      last = n;
    }
    bar.querySelector('.obar__go').onclick = () => { const c = doc.getElementById('hdrCart'); if (c) c.click(); };
    setInterval(sync, 600);
    sync();
    window.addEventListener('vitwar:cart', sync);
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', orderBar); else orderBar();
})();

/* ============================================================
   the motion pass (v6.166)
   A category change staggers its cards in, the add button answers the thumb,
   the hero gains depth as the page scrolls, and closing the item sheet is the
   reverse of opening it: the photo travels back to the card it came from.
   All of it is dropped for anyone who asks for less motion.
   ============================================================ */
(() => {
  'use strict';
  const doc = document;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const raf = requestAnimationFrame.bind(window);

  /* ---------------- 1. a category change arrives in a stagger ---------------- */
  const CAT_SEL = '[data-cat], .mnav a, .mnav button, .menu__nav a, .menu__nav button, .cats a, .cats button';
  doc.addEventListener('click', (e) => {
    const chip = e.target.closest && e.target.closest(CAT_SEL);
    if (!chip || reduced()) return;
    /* the site re-renders the grid inside its own handler, so read the new
       cards on the next task, not now */
    setTimeout(() => {
      const cards = [...doc.querySelectorAll('#menuBody .card')];
      if (!cards.length || cards.length > 120) return;
      cards.forEach((c, i) => {
        if (c.classList.contains('cat-in')) return;
        c.style.animationDelay = Math.min(i * 18, 240) + 'ms';
        c.classList.add('cat-in');
        c.addEventListener('animationend', () => {
          c.classList.remove('cat-in');
          c.style.animationDelay = '';
        }, { once: true });
      });
    }, 0);
  }, true);

  /* ---------------- 2. the add button answers ---------------- */
  doc.addEventListener('click', (e) => {
    const btn = e.target.closest && e.target.closest('.card__add');
    if (!btn || reduced()) return;
    btn.classList.remove('add-ok');
    void btn.offsetWidth;
    btn.classList.add('add-ok');
    btn.addEventListener('animationend', () => btn.classList.remove('add-ok'), { once: true });
  }, true);

  /* ---------------- 3. the hero gains depth on scroll ----------------
     The photo sits in its own wrapper, so it can be moved without fighting the
     entrance animation on the image itself. One transform, written on a frame,
     only while the hero is on screen. */
  (function heroDepth() {
    const bg = doc.querySelector('.hero__bg');
    if (!bg) return;
    let last = -1, queued = false;
    const draw = () => {
      queued = false;
      const y = scrollY;
      if (Math.abs(y - last) < 2) return;
      last = y;
      const span = Math.max(320, innerHeight * 0.9);
      const p = Math.min(1, y / span);
      bg.style.transform = 'translate3d(0,' + (p * 22).toFixed(1) + 'px,0) scale(' + (1 + p * 0.05).toFixed(3) + ')';
      bg.style.willChange = p < 1 ? 'transform' : 'auto';
    };
    addEventListener('scroll', () => { if (!queued) { queued = true; raf(draw); } }, { passive: true });
  })();

  /* ---------------- 4. closing the item sheet is the reverse of opening ----------------
     The sheet's photo and the card's photo carry the same transition name, so
     the photo travels back to the row it came from. Only when the card is still
     on screen and only when the browser can do it; otherwise the sheet closes
     the way it always did. */
  let closing = false;
  doc.addEventListener('click', (e) => {
    if (closing || reduced() || !doc.startViewTransition) return;
    const t = e.target;
    if (!t.closest) return;
    const closer = t.closest('.sheet__x') || t.closest('#ov') || t.closest('[data-close]');
    if (!closer) return;
    const sheet = closer.closest('.sheet') || doc.querySelector('.sheet.show');
    if (!sheet || (sheet.id !== 'isSheet' && sheet.id !== 'itemSheet')) return;
    const hero = doc.querySelector('#isBody .isheet__hero img');
    if (!hero) return;
    const src = hero.getAttribute('src');
    const cardImg = [...doc.querySelectorAll('#menuBody .card__media img')].find((i) => i.getAttribute('src') === src);
    if (!cardImg) return;
    const r = cardImg.getBoundingClientRect();
    if (r.bottom < 40 || r.top > innerHeight - 40) return;   /* off screen: just close */
    e.preventDefault(); e.stopPropagation();
    closing = true;
    hero.style.viewTransitionName = 'dish';
    cardImg.style.viewTransitionName = 'dish';
    const vt = doc.startViewTransition(() => {
      hero.style.viewTransitionName = '';
      cardImg.style.viewTransitionName = '';
      closing = true;
      closer.click();
    });
    vt.finished.finally(() => {
      closing = false;
      hero.style.viewTransitionName = '';
      cardImg.style.viewTransitionName = '';
    });
  }, true);
})();

/* ============================================================
   the top bar answers the scroll (v6.169)
   One class, toggled from a passive scroll listener on a frame, so the glass
   thickens and the shadow deepens once the page is moving under it. Nothing
   else changes, and it does nothing at all for a reader who asked for less
   motion.
   ============================================================ */
(() => {
  'use strict';
  const hdr = document.getElementById('hdr');
  if (!hdr) return;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let on = false, queued = false;
  const apply = () => {
    queued = false;
    const next = scrollY > 8;
    if (next === on) return;
    on = next;
    hdr.classList.toggle('hdr--scrolled', on);
  };
  addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(apply); } }, { passive: true });
  apply();
})();
