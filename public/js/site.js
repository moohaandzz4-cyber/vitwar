// Vitwar — customer site
import * as FB from "./fb.js";
import { CATEGORIES, ITEMS, EXTRAS, BRANCHES, HOURS_FALLBACK } from "./menu-data.js";
import { delivSentence, delivSentenceEn } from "./branchcopy.js";

/* The add-ons are documents now (vitwar_extras) so the owner can add one or
   change its price without a deploy. The list in menu-data.js stays as the
   fallback for a cold start with no network, and only what is switched on in
   the panel is offered. */
let extrasLive = EXTRAS;
/* An add-on has three states, not a switch: unlimited, a limited number left,
   or finished. A finished one stays visible and greyed so nobody wonders where
   it went; a limited one says how many are left. */
const extraState = (e) => e.stock || (e.available === false ? "out" : "unlimited");

/* Whether a stock number can take an item off the menu.
   OFF deliberately at deploy on 27 Dec: the owner has not started using stock
   counts, and his item data could not be read to prove nothing already sits at
   zero. With this false an item is sold out only when the shop switches it off
   by hand. Flip to true once his items have been read. */
const STOCK_COUNTS = false;
const isSoldOut = (it) => it.available === false
  || (STOCK_COUNTS && typeof it.stock === "number" && it.stock <= 0);
const liveExtras = () => (extrasLive || []);
import { ZONE_POLYGONS } from "./zones.js";
import { openReceipt, printInvoice, saveInvoicePdf } from "./receipt.js";
import { initAccount, openAccount, recordOrder } from "./account.js";
import { initLang, setLang, isEN, t, nm, lat } from "./i18n.js";
import { badgeSvg } from "./badges.js";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const egp = (n) => {
  const v = Math.round(Number(n) || 0).toLocaleString("en-US");
  return isEN() ? `${v} EGP` : `${v} ج.م`;
};
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let catObserver = null;
let trackTimer = null;

/* ---------------- language ----------------
   Arabic is the shop's own language and the source of every string on the site;
   English is a rendering of the same words. The switch reloads the page instead
   of patching text back and forth, so the screen is never half in each. Every
   string the site renders passes through translateTree as it lands, and a string
   with no English entry stays Arabic rather than breaking or showing a key. */
function translateTree(root) {
  if (!isEN()) return;
  const host = root || document.body;
  if (!host) return;
  const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const n of nodes) {
    const raw = n.nodeValue;
    const key = raw.trim();
    if (!key) continue;
    const en = t(key);
    if (en !== key) n.nodeValue = raw.replace(key, en);
  }
  host.querySelectorAll("[placeholder],[aria-label],[title]").forEach((el) => {
    ["placeholder", "aria-label", "title", "alt"].forEach((attr) => {
      const v = el.getAttribute(attr);
      if (!v) return;
      const en = t(v.trim());
      if (en !== v.trim()) el.setAttribute(attr, en);
    });
  });
}

function applyLang() {
  initLang();
  const btn = $("#hdrLang");
  if (btn) btn.textContent = isEN() ? "ع" : "EN";
  /* which build this device is actually running: the number comes from the meta
     tag the deploy writes, so it can never drift from what was shipped */
  const ver = document.querySelector('meta[name="vitwar-version"]');
  const vbox = $("#drawerVer");
  if (ver && vbox) vbox.textContent = "ViTWAR · " + ver.content;
  translateTree(document.body);
  /* Every render writes the shop's Arabic and the English is a rendering on
     top. That translation used to wait 60ms after a change, which meant a
     customer reading English watched the words they had just tapped turn back
     to Arabic and then flip again. A MutationObserver callback runs at the
     microtask checkpoint, before the browser paints, so translating the nodes
     that actually changed leaves no frame in which the Arabic is on screen.
     Only the changed subtrees are walked, so this costs less than the old
     full-body pass it replaces. */
  const seen = new WeakSet();
  const fix = (el) => {
    if (!el || el.nodeType !== 1 || !el.isConnected || seen.has(el)) return;
    seen.add(el);
    translateTree(el);
  };
  new MutationObserver((records) => {
    if (!isEN()) return;
    for (const r of records) {
      if (r.type === "characterData") { fix(r.target.parentElement); continue; }
      for (const n of r.addedNodes) {
        if (n.nodeType === 1) fix(n);
        else if (n.nodeType === 3) fix(n.parentElement);
      }
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
}
// InstaPay: same account as C Rancho. Admin settings override these.
const INSTAPAY = { handle: "@sherifsamysaeed", link: "https://ipn.eg/S/sherifsamysaeed/instapay/9zEWGz" };
const waNumber = (phone) => {
  const d = String(phone || "").replace(/\D/g, "");
  if (!d) return "";
  if (d.startsWith("20")) return d;
  if (d.startsWith("0")) return "20" + d.slice(1);
  return "20" + d;
};
const extraText = (v) => Array.isArray(v)
  ? v.map(e => (e && typeof e === "object") ? (e.n || e.name || "") : e).filter(Boolean).join(" · ")
  : (v || "");
const state = {
  cats: CATEGORIES,
  items: ITEMS,
  branches: BRANCHES,
  settings: { ...HOURS_FALLBACK },
  offers: [],
  chatThread: null,
  cart: [],
  uid: null,
  lastOrder: null,
  contact: null,
  revOrder: null, revRating: 0, revBusy: false, revDone: false,
  co: { step: 1, type: "delivery", branchId: BRANCHES[0].id, zone: "first", name: "", phone: "", address: "", cafe: "", note: "", orderNote: "", payment: "cash", proof: null, ref: "", geo: null, pickupIn: 30 },
  sheet: null
};

/* ---------------- boot ---------------- */

async function init() {
  /* Declared first: init() publishes the item count on its third line, and a
     const declared further down is not hoisted - calling it there threw and
     took every line after it down with it. */
  const setStatItems = (n) => { const el = document.getElementById("statItems"); if (el && n) el.textContent = String(n); };
  /* One broken step used to take the whole page down with it: init() is a chain
     of calls, and an exception in any of them left every line below it unrun -
     the cart button, the overlay, the X on every sheet and the chat all stopped
     answering while the menu still painted. Each step now stands on its own, and
     the first failure is written on <html data-boot-error> so it can be read
     instead of guessed at. */
  const bootErrors = [];
  const safe = (fn, tag) => { try { fn(); } catch (e) { bootErrors.push(tag + ": " + ((e && e.message) || e)); document.documentElement.dataset.bootError = bootErrors.join(" | "); console.error("boot step failed", tag, e); } };
  safe(loadCart, "cart");
  try { state.contact = JSON.parse(localStorage.getItem("vitwar_contact") || "null"); } catch {}
  safe(() => renderMenu(state.items), "menu");
  safe(() => setStatItems(state.items.length), "stat-items");
  safe(() => renderBranches(state.branches), "branches");
  safe(renderStatus, "status");
  safe(showQuickFab, "quick-fab");
  safe(() => { $("#yr").textContent = new Date().getFullYear(); }, "year");
  safe(wireChrome, "chrome");
  safe(wireChatGate, "chat-gate");
  safe(wireVoiceRecorder, "voice");
  safe(wireOrderbar, "orderbar-wire");
  safe(renderOrderbar, "orderbar");
  safe(observeReveal, "reveal");

  const cachedS = FB.cachedSettings();
  applyBrand();
  applyAbout();
  if (cachedS.branches?.length) { state.branches = cachedS.branches; state.settings = cachedS.settings || {}; renderBranches(state.branches); renderStatus(); applyStyleSetting(); }

  FB.loadSettings().then(({ settings, branches }) => {
    try { applyHeroBackground(settings); } catch (e) {}
    /* merge, and ignore an empty answer: a failed or empty read must not wipe
       the fallback hours and leave the bar claiming the shop is open */
    if (settings && Object.keys(settings).length) { state.settings = { ...state.settings, ...settings }; applyStyleSetting(); }
    if (branches?.length) { state.branches = branches; renderBranches(branches); showQuickFab(); }
    renderStatus();
    /* TEMPORARY DIAGNOSTIC - removed in the next build */
    if (state.settings.instapay) state.instapay = state.settings.instapay;
  }).catch((e) => { console.warn("settings", e); });

  const cm = FB.cachedMenu();
  if (cm?.items?.length) { state.items = cm.items; state.cats = cm.cats?.length ? cm.cats : CATEGORIES; renderMenu(state.items); }

  /* add-ons: the cached list first so the sheet opens instantly, then the
     published copy, which is what the owner edits in the panel. The published
     copy is the same KV file the menu comes from, so this costs no database
     read; Firestore is only the fallback. */
  const cx = FB.cachedExtras();
  if (cx?.length) extrasLive = cx;
  FB.loadExtrasFast().then((list) => {
    if (!list?.length) return;
    extrasLive = list;
    /* the sheet may already be open on a slow connection, and an add-on that
       arrives after it was painted must still be there to tap */
    try { if (state.sheet && document.querySelector("#itemSheet.on")) renderItemSheet(); } catch (e) {}
  }).catch(() => {});
  /* the branch panel's «على الموقع دلوقتي»: one quiet write a minute while the
     tab is in front, so the number is people, not page loads */
  FB.pingPresence(state.co.branchId);
  setInterval(() => {
    if (document.visibilityState === "visible") FB.pingPresence(state.co.branchId);
  }, 60000);

  FB.loadMenu().then((m) => {
    if (!m?.items?.length) return;
    state.items = m.items;
    state.cats = m.cats?.length ? m.cats : CATEGORIES;
    setStatItems(m.items?.length);
    applyBrand();
    applyAbout();
    renderMenu(state.items);
    observeReveal();
  }).catch(() => { setStatItems(state.items.length); });

  /* Offers are never painted from a stored copy. A customer was shown a card for
     an offer that had already been deleted, on every cold load, because the last
     session's list was drawn before the network answered. The list comes from
     the shop or it does not come at all. */
  FB.loadOffers().then((list) => {
    state.offers = list || [];
    renderMenu(state.items);
    observeReveal();
  }).catch(() => {});

  /* the app shells hand over their FCM token through a bridge; in a browser
     this call returns immediately and nothing is requested */
  try { initNativePush(); } catch (e) {}
  /* the auto-accept countdown runs on server time */
  syncServerClock();
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") syncServerClock(); });

  mountReviewForm();
  wireReviewAsk();
  /* ask once the page has settled, and again if they come back to the tab */
  setTimeout(() => maybeAskReview(), 1200);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") maybeAskReview();
  });
  /* twelve, not two hundred: every review is a document read on a free-tier
     project, and the page shows the newest ones anyway */
  FB.loadReviews(12).then((l) => { renderReviews(l); observeReveal(); }).catch(() => {});
  loadMsgs();
  paintOrdersDot();

  FB.ensureAuth().then(u => { state.uid = u.uid; }).catch(() => {});
  /* a customer who was asked to sign in mid-order continues where he was,
     with the same cart and the same form */
  FB.onAuthStateChanged(FB.auth, async (u) => {
    if (!u || u.isAnonymous || !state.co.pendingPlace) return;
    state.co.pendingPlace = false;
    try {
      const p = await FB.getProfile(u.uid);
      if (p) {
        state.co.name = state.co.name || p.name || "";
        state.co.phone = state.co.phone || p.phone || "";
        state.co.address = state.co.address || p.address || "";
      }
    } catch (e) {}
    closeAll();
    setTimeout(() => { submitOrder().catch(() => {}); }, 250);
  });
  /* a returning customer finds the address they used last time already there */
  try {
    const saved = localStorage.getItem("vitwar_addr");
    if (saved && !state.co.address) state.co.address = saved;
  } catch (e) {}

  renderCart();
  /* A device that is left open has to pick up a new build by itself. The worker
     already takes over on install; what is missing is the page: it keeps running
     the JavaScript it loaded with until something reloads it. So when a new
     worker finishes installing, reload once - silently when nothing would be
     lost, and behind a quiet one-line bar when the customer is in the middle of
     something (a sheet, a half-filled checkout, a half-typed message). */
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").then((reg) => {
      const bar = $("#updBar");
      const busyNow = () => {
        if ($$(".sheet.show").length) return true;
        const chat = $("#chatPanel");
        if (chat && chat.classList.contains("show")) return true;
        if (document.body.classList.contains("locked")) return true;
        const a = document.activeElement;
        if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return true;
        return false;
      };
      const reload = () => {
        try { sessionStorage.setItem("vitwar_upd", String(Date.now())); } catch (e) {}
        location.reload();
      };
      const go = () => {
        if (busyNow()) { if (bar) bar.hidden = false; return; }
        let last = 0;
        try { last = Number(sessionStorage.getItem("vitwar_upd") || 0); } catch (e) {}
        /* never loop: a reload for the same build is not repeated */
        if (Date.now() - last < 20000) { if (bar) bar.hidden = false; return; }
        reload();
      };
      reg.addEventListener("updatefound", () => {
        const w = reg.installing;
        if (!w) return;
        w.addEventListener("statechange", () => {
          if (w.state !== "installed") return;
          if (!navigator.serviceWorker.controller) return; /* first install */
          go();
        });
      });
      const check = () => { reg.update().catch(() => {}); };
      setInterval(check, 60000);
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") check();
      });
      if (bar) bar.onclick = reload;
    }).catch(() => {});
  }

  guardShop();

  if (location.pathname.replace(/\/$/, "") === "/track") setTimeout(openTrackLookup, 300);
  watchMenuForFab();
  /* no scroll on arrival: the page opens at the top. A hash in the link is
     dropped by the script in the head, and an in-page jump still works because
     the browser handles a click on #menu itself. */
}

/* ---------------- branch status ----------------
   Read from vitwar_branches (open flag) and vitwar_settings.hours. It says only
   what the data says: no hours invented, no "closed" claim without a flag. */
/* Every device has to reach zero at the same moment, so the countdown runs on
   the server's clock, not the phone's: the offset is read once from the Date
   header of our own response and refreshed if the tab sleeps. */
let serverSkew = 0;
const serverNow = () => Date.now() + serverSkew;
async function syncServerClock() {
  try {
    const r = await fetch("/", { method: "HEAD", cache: "no-store" });
    const d = r.headers.get("date");
    if (d) {
      const t = Date.parse(d);
      if (isFinite(t)) serverSkew = t - Date.now();
    }
  } catch (e) {}
}

function cairoMinutes() {
  try {
    const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date());
    const h = Number(p.find(x => x.type === "hour").value) % 24;
    const m = Number(p.find(x => x.type === "minute").value);
    return h * 60 + m;
  } catch (e) { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); }
}
function clockMinutes(s) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || "").trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
/* 16:00 to 03:00 crosses midnight, so a same-day comparison would call the shop
   closed all evening. Wrap the window instead of comparing two plain numbers. */
function insideHours(from, to, now) {
  if (from == null || to == null) return null;
  if (from === to) return true;
  return from < to ? (now >= from && now < to) : (now >= from || now < to);
}

/* ---------- a branch's own hours ----------
   Automatic means the shop-wide line, exactly as before. Manual means only what
   the owner typed on that branch - and if he typed only one end, nothing at all
   is printed: no empty «من», no dash, no fallback to the shop's line. The line
   is a display; the master switch for open and closed stays the branch's own
   open flag, so a typed window can never shut the shop behind him. */
const AR_DIGITS = ["٠","١","٢","٣","٤","٥","٦","٧","٨","٩"];
function arNum(n) { return String(n).split("").map(c => AR_DIGITS[+c] || c).join(""); }
function arClock(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || "").trim());
  if (!m) return "";
  const h24 = Number(m[1]), mins = Number(m[2]);
  if (!(h24 >= 0 && h24 < 24) || !(mins >= 0 && mins < 60)) return "";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const part = h24 < 5 ? "الفجر" : h24 < 12 ? "الصبح" : h24 < 16 ? "الضهر" : h24 < 19 ? "العصر" : "بالليل";
  return `${arNum(h12)}${mins ? ":" + arNum(String(mins).padStart(2, "0")) : ""} ${part}`;
}
/* The same window in English. The shop's own line is Arabic ("يوميًا ٤ العصر —
   ٣ الفجر"), so the English side reads the clock words out of it rather than
   inventing hours of its own; a line it cannot read stays as the shop wrote it. */
const EN_PART = { "الفجر": "am", "الصبح": "am", "الضهر": "pm", "العصر": "pm", "بالليل": "pm" };
function hoursEn(s) {
  const txt = lat(String(s || "")).trim();
  if (!txt) return "";
  const m = /^(يوميًا\s*)?(\d{1,2})(?::(\d{2}))?\s*(الفجر|الصبح|الضهر|العصر|بالليل)?\s*[—–-]\s*(\d{1,2})(?::(\d{2}))?\s*(الفجر|الصبح|الضهر|العصر|بالليل)?$/.exec(txt);
  if (!m) return txt;
  const one = (h, mm, p) => `${h}${mm ? ":" + mm : ""} ${EN_PART[p] || ""}`.trim();
  return `${m[1] ? "Daily " : ""}${one(m[2], m[3], m[4])} - ${one(m[5], m[6], m[7])}`;
}
function enClock(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || "").trim());
  if (!m) return "";
  const h24 = Number(m[1]), mins = Number(m[2]);
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}${mins ? ":" + String(mins).padStart(2, "0") : ""} ${h24 < 12 ? "am" : "pm"}`;
}
function branchHours(b) {
  const mode = String((b && b.hoursMode) || "auto");
  if (mode === "manual") {
    const from = arClock(b && b.hoursFrom);
    const to = arClock(b && b.hoursTo);
    if (!from || !to) return "";
    return isEN() ? `${enClock(b.hoursFrom)} - ${enClock(b.hoursTo)}` : `من ${from} لـ ${to}`;
  }
  const raw = String((state.settings || {}).hours || "");
  return isEN() ? hoursEn(raw) : lat(raw);
}
/* How long is left before the branch closes, from the same window the status
   uses. Nothing is shown for a branch a human opened or closed by hand: the
   countdown only exists where the shop's own hours say when closing is. */
function closingEta(list) {
  const now = cairoMinutes();
  let best = null;
  (list || []).forEach((b) => {
    if (!b || b.open === false || b.statusBy) return;
    const a = b.autoOpen;
    if (!a || a.on !== true) return;
    const from = clockMinutes(a.from), to = clockMinutes(a.to);
    if (from == null || to == null || from === to) return;
    const inside = from < to ? (now >= from && now < to) : (now >= from || now < to);
    if (!inside) return;
    const left = from < to ? (to - now) : (now >= from ? (1440 - now) + to : (to - now));
    if (left > 0 && (best === null || left < best)) best = left;
  });
  if (best === null) return "";
  const h = Math.floor(best / 60), m = best % 60;
  if (isEN()) return h ? `Closes in ${h}h ${m}m` : `Closes in ${m}m`;
  if (h) return `فاضل ${h} ساعة و${m} دقيقة على القفل`;
  return `فاضل ${m} دقيقة على القفل`;
}

function renderStatus() {
  const bar = $("#statusBar");
  if (!bar) return;
  const list = liveBranches();
  if (!list.length) {
    bar.hidden = false;
    const d0 = $("#statusDot"), t0 = $("#statusTxt"), s0 = $("#statusSub");
    if (d0) d0.className = "statusbar__dot is-shut";
    if (t0) t0.textContent = t("كل الفروع مقفولة دلوقتي");
    if (s0) s0.textContent = "";
    return;
  }
  /* the hours line follows the branch that is open; if none of them has a line
     to print, nothing is printed */
  const hoursFor = (b) => branchHours(b);
  const hoursOfOpen = (list.filter(b => b.open !== false).map(hoursFor).find(Boolean)) || "";
  const hoursOfAny = (list.map(hoursFor).find(Boolean)) || "";
  const now = cairoMinutes();
  /* The branch decides, and effectiveStatus() is where that decision lives: a
     state a human set in the panel (statusBy) wins over the hours, and the hours
     only answer when nobody set one. The bar used to run its own clock check on
     top of that, so a branch switched open in the panel still read closed until
     the schedule agreed, and a busy branch never showed at all. */
  const states = list.map(b => (b.open === false ? "closed" : effectiveStatus(b)));
  const isOpen = states.some(st => st !== "closed");
  /* Not named "t": that is the translation function, and a local "t" shadowing it
     made t.textContent = t("...") call a DOM element. It threw on every load, and
     because init() is a chain the throw took every binding below it - the cart,
     the overlay, the X on every sheet and the chat - with it. */
  const dot = $("#statusDot"), txt = $("#statusTxt"), sub = $("#statusSub");
  bar.hidden = false;
  if (isOpen) {
    dot.className = "statusbar__dot is-open";
    txt.textContent = t("مفتوح دلوقتي · بنستقبل طلبات");
    const eta = closingEta(list);
    sub.textContent = [hoursOfOpen, eta].filter(Boolean).join(" · ");
  } else {
    dot.className = "statusbar__dot is-shut";
    txt.textContent = t("مقفول دلوقتي");
    sub.textContent = hoursOfAny ? L(`بنفتح ${hoursOfAny}`, `We open ${hoursOfAny}`) : "";
  }
}

/* the countdown has to keep counting without a reload, and it must cost
   nothing: one text node, once every thirty seconds, and only while the bar is
   showing an open branch */
setInterval(() => {
  try {
    if (document.hidden) return;
    const list = liveBranches();
    if (!list.length) return;
    if (!list.some(b => b.open !== false && effectiveStatus(b) !== "closed")) return;
    const sub = $("#statusSub");
    if (!sub) return;
    const eta = closingEta(list);
    const hours = (list.filter(b => b.open !== false).map(branchHours).find(Boolean)) || "";
    sub.textContent = [hours, eta].filter(Boolean).join(" · ");
  } catch (e) {}
}, 30000);

/* ---------------- chrome ---------------- */
function wireChrome() {
  const navBtn = $("#navBtn"), drawer = $("#navDrawer");
  if (navBtn && drawer) {
    let closing = null;
    const scrim = $("#navScrim");
    const openDrawer = () => {
      clearTimeout(closing);
      /* The popup grows out of the button it came from: the circle is centred on
         the button's own middle and its radius reaches the farthest corner. */
      const r = navBtn.getBoundingClientRect();
      const cx = Math.round(r.left + r.width / 2);
      const cy = Math.round(r.top + r.height / 2);
      const far = Math.max(
        Math.hypot(cx, cy), Math.hypot(window.innerWidth - cx, cy),
        Math.hypot(cx, window.innerHeight - cy), Math.hypot(window.innerWidth - cx, window.innerHeight - cy)
      );
      drawer.style.setProperty("--cx", cx + "px");
      drawer.style.setProperty("--cy", cy + "px");
      drawer.style.setProperty("--cr", Math.ceil(far) + "px");
      drawer.style.setProperty("--ny", Math.round(r.bottom + 10) + "px");
      drawer.hidden = false;
      if (scrim) scrim.hidden = false;
      requestAnimationFrame(() => {
        drawer.classList.add("is-open");
        if (scrim) scrim.classList.add("is-open");
      });
      lockPage("drawer");
      navBtn.setAttribute("aria-expanded", "true");
    };
    const closeDrawer = () => {
      drawer.classList.remove("is-open");
      if (scrim) scrim.classList.remove("is-open");
      unlockPage("drawer");
      navBtn.setAttribute("aria-expanded", "false");
      closing = setTimeout(() => {
        drawer.hidden = true;
        if (scrim) scrim.hidden = true;
      }, 560);
    };
    if (scrim) scrim.onclick = closeDrawer;
    navBtn.onclick = () => (drawer.hidden ? openDrawer() : closeDrawer());
    $$("a", drawer).forEach(a => a.onclick = closeDrawer);
    /* The switch is wired now and reloads through the language module, so the
       only thing left when the strings arrive is the strings themselves. */
    $$("[data-lang]", drawer).forEach((b) => {
      b.classList.toggle("on", (b.dataset.lang === "en") === isEN());
      b.onclick = () => { setLang(b.dataset.lang); location.reload(); };
    });
    const shut = $("#navClose");
    if (shut) shut.onclick = closeDrawer;
    /* The drawer's call button opens a branch picker instead of dialling one
       branch: there is more than one, and the numbers come from vitwar_branches
       so a branch added in the panel shows up here without a code change. */
    const callBtn = $("#drawerCall"), heroCall = $("#heroCall");
    const openCallPicker = () => {
      const body = $("#callBody");
      const list = liveBranches().filter(b => b.phone);
      const main = (state.settings && state.settings.mainPhone) || "";
      if (body) {
        const mainRow = main ? `
          <a class="callsheet__row callsheet__row--main" href="tel:${esc(main)}">
            <b>الرقم الرسمي</b>
            <span dir="ltr">${esc(main)}</span>
          </a>` : "";
        body.innerHTML = mainRow + list.map(b => `
          <a class="callsheet__row" href="tel:${esc(b.phone)}">
            <b>${esc(bName(b))}</b>
            <span dir="ltr">${esc(b.phone)}</span>
          </a>`).join("");
      }
      closeDrawer();
      openSheet("callSheet");
    };
    if (callBtn) callBtn.onclick = openCallPicker;
    if (heroCall) heroCall.onclick = openCallPicker;
    const favBtn = $("#favDrawer");
    if (favBtn) favBtn.onclick = () => { closeDrawer(); renderFavs(); openSheet("favSheet"); };
    /* the inbox lives in the drawer, so its click handler has to be inside this
       block: closeDrawer only exists here */
    const msgBtn = $("#msgDrawer");
    if (msgBtn) msgBtn.onclick = () => { closeDrawer(); openMsgs(); };
    drawer.addEventListener("click", (e) => { if (e.target === drawer) closeDrawer(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !drawer.hidden) closeDrawer(); });
  }
  const hdr = $("#hdr");
  const onScroll = () => {
    hdr.classList.toggle("hdr--solid", window.scrollY > 40);
    document.body.classList.toggle("scrolled", window.scrollY > window.innerHeight * 0.6);
    const nav = $(".mnav");
    if (nav) nav.classList.toggle("mnav--stuck", nav.getBoundingClientRect().top <= 66);
  };
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  // "تتبع طلبك" opens the sheet in place. A navigation to /track used to be the
  // only way in, and on a phone it kept landing back on the homepage.
  document.addEventListener("click", (e) => {
    const a = e.target && e.target.closest ? e.target.closest('a[href="/track"],a[href="/track/"]') : null;
    if (!a) return;
    e.preventDefault();
    shutDrawer();
    openTrackLookup();
  });
  /* Escape closes whatever is open, the same way the X does, so the keyboard
     path can never leave the page behind an overlay that is no longer there */
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const chat = $("#chatPanel");
    if (($("#ov") && $("#ov").classList.contains("show")) || (chat && chat.classList.contains("show"))) closeAll();
  });
  addEventListener("pageshow", (e) => {
    /* a page restored from the back/forward cache can come back with the
       overlay still marked open: nothing is on screen, so clear it */
    if (e && e.persisted) closeAll();
    if (location.pathname.replace(/\/$/, "") === "/track" && !$("#trackSheet").classList.contains("show")) openTrackLookup();
  });

  const storyChat = $("#storyChat");
  if (storyChat) storyChat.onclick = openChat;

  const langBtn = $("#hdrLang");
  if (langBtn) langBtn.onclick = () => { setLang(isEN() ? "ar" : "en"); location.reload(); };

  $("#hdrCart").onclick = openCart;
  const cb = $("#cartbar");
  if (cb) cb.onclick = openCart;
  $("#ov").onclick = () => closeAll();
  /* One delegated handler, not a binding per button at boot: the account sheet
     and the tracking sheet redraw their own bodies, and any close button that
     appears after this line used to be a dead X. */
  document.addEventListener("click", (e) => {
    const t = e.target && e.target.closest ? e.target.closest("[data-close],[data-close-chat]") : null;
    if (t) { e.preventDefault(); closeAll(); }
  });
  /* the entry openChat pushed: the back button lands here, closes the chat and
     leaves the page where it was */
  addEventListener("popstate", () => {
    if (!chatPushed) return;
    chatPushed = false;
    shutChat();
    closeSheets();
    shutDrawer();
    $("#ov").classList.remove("show");
    reconcilePageLock();
  });
  $("#chatFab").onclick = openChat;
  const qf = $("#quickFab");
  if (qf) qf.onclick = openQuick;
  /* the install entry is wired in installFlow(): it asks which phone first, and
     it does not exist at all inside our own app */
  const msgClearBtn = $("#msgClear");
  if (msgClearBtn) msgClearBtn.onclick = clearMsgs;
  const photoBtn = $("#chatPhoto");
  if (photoBtn) photoBtn.onclick = pickPhoto;
  $("#chatSend").onclick = sendChatMsg;
  $("#chatInput").addEventListener("keydown", (e) => { if (e.key === "Enter") sendChatMsg(); });

  // sheet drag-to-close (mobile)
  $$(".sheet").forEach(sheet => {
    let y0 = null;
    const grab = sheet.querySelector(".sheet__grab");
    if (!grab) return;
    grab.addEventListener("touchstart", (e) => { y0 = e.touches[0].clientY; }, { passive: true });
    grab.addEventListener("touchmove", (e) => {
      if (y0 == null) return;
      const dy = Math.max(0, e.touches[0].clientY - y0);
      sheet.style.transform = `translateY(${dy}px)`;
    }, { passive: true });
    grab.addEventListener("touchend", (e) => {
      const dy = Math.max(0, (e.changedTouches[0].clientY - y0));
      sheet.style.transform = "";
      if (dy > 90) closeAll();
      y0 = null;
    });
  });
}

/* The drawer is not a sheet: it has its own scrim, its own blur and its own
   scroll lock. Entries inside it used to hide the drawer by setting hidden on
   the element alone, which left the scrim's blur and the lock behind - the page
   stayed blurred after the sheet that opened on top of it was closed. Every
   path that opens something from the drawer now goes through here, and
   closeAll() calls it too, so no close order can leave the blur on. */
/* ---------------- one page-scroll lock ----------------
   Every overlay used to toggle its own body class, so a close path that missed
   its own class left the page frozen. The chat did exactly that: the X ran
   closeAll, which stripped .show from the panel first and then skipped
   shutChat, so body.chat-open stayed behind and the page would not scroll.
   The classes are still the styling hooks, but they are driven from one set of
   owners that has to come back to empty, and reconcilePageLock() re-derives
   them from what is actually on screen after every close. */
const lockOwners = new Set();
function syncPageLock() {
  const b = document.body;
  b.classList.toggle("locked", lockOwners.size > 0);
  b.classList.toggle("chat-open", lockOwners.has("chat"));
  b.classList.toggle("nav-locked", lockOwners.has("drawer"));
}
function lockPage(owner) { lockOwners.add(owner); syncPageLock(); }
function unlockPage(owner) { lockOwners.delete(owner); syncPageLock(); }
function releaseAllLocks() { lockOwners.clear(); syncPageLock(); }
function reconcilePageLock() {
  const chat = $("#chatPanel");
  if (chat && chat.classList.contains("show")) lockOwners.add("chat"); else lockOwners.delete("chat");
  if ($$(".sheet.show").length) lockOwners.add("sheet"); else lockOwners.delete("sheet");
  const dr = $("#navDrawer");
  if (dr && dr.classList.contains("is-open")) lockOwners.add("drawer"); else lockOwners.delete("drawer");
  syncPageLock();
}

function shutDrawer() {
  const d = $("#navDrawer");
  const scrim = $("#navScrim");
  if (d && !d.hidden) {
    d.classList.remove("is-open");
    d.hidden = true;
  }
  if (scrim) {
    scrim.classList.remove("is-open");
    scrim.hidden = true;
  }
  unlockPage("drawer");
  reconcilePageLock();
  const nb = $("#navBtn");
  if (nb) nb.setAttribute("aria-expanded", "false");
}

function openSheet(id) {
  closeSheets();
  shutDrawer();
  /* A toast left over from the tap that opened the sheet painted as an empty dark
     pill on top of it: the toast sits at z-index 120 and the sheet at 90. */
  const _t = $("#toast");
  if (_t) { _t.classList.remove("show"); clearTimeout(_t._h); }
  $("#ov").classList.add("show");
  $("#" + id).classList.add("show");
  lockPage("sheet");
}
function closeSheets() {
  /* The review sheet cannot be dismissed until a star is picked: that is what
     "mandatory" means here. Every close path (the X, the backdrop, a swipe
     down) goes through this one function. */
  const rev = $("#revSheet");
  if (rev && rev.classList.contains("show") && !state.revRating) {
    toast("اختار كام نجمة الأول");
    return;
  }
  $$(".sheet").forEach(s => s.classList.remove("show"));
  $("#ov").classList.remove("show");
  unlockPage("sheet");
  reconcilePageLock();
}
function closeAll() {
  clearInterval(trackTimer); clearInterval(trackPoll);
  const chat = $("#chatPanel");
  const wasChat = !!(chat && chat.classList.contains("show"));
  /* the order matters: shutChat has to see the panel still open, or the chat's
     lock is never released */
  shutChat();
  closeSheets();
  shutDrawer();
  stopSay();
  $("#ov").classList.remove("show");
  reconcilePageLock();
  if (wasChat && chatPushed) { chatPushed = false; try { history.back(); } catch (e) {} }
}

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove("show"), 2200);
}

/* ---------------- marquee ---------------- */
function renderMarquee() {
  const words = ["وافل طازة", "بان كيك", "براونيز", "كنافة", "تشيز كيك", "توصيل التجمع", "Taste the joy"];
  const line = words.map(w => `<span>${w}</span>`).join("");
  $("#marq").innerHTML = line + line;
}

/* ---------------- categories ---------------- */
/* A category with nothing in it is a tab that jumps nowhere: the extras live
   inside the item sheet as add-ons, so "إضافات" must not appear as a section. */
function renderCats(cats) {
  const live = (cats || []).filter(c => !state.items || state.items.some(i => i.cat === c.id));
  $("#catsRail").innerHTML = live.map(c => `
    <a class="cat" href="#cat-${esc(c.id)}">
      <div class="cat__img"><img src="/assets/${esc(imgFor(c))}" alt="${esc(itemName(c))}" loading="lazy" decoding="async"></div>
      <div class="cat__name">${esc(itemName(c))}</div>
    </a>`).join("");
}
const ZONES = [
  { id: "first", ar: "التجمع الأول" },
  { id: "fifth", ar: "التجمع الخامس" },
  { id: "other", ar: "مكان تاني" }
];
/* The owner decides whether the site offers a light/dark choice at all:
   settings.style = "cream" or "dark" forces one and hides the control,
   "hide" leaves the site as designed and hides the control, empty shows it. */
/* Which ways of ordering the shop offers. The owner switches these in the
   panel; the checkout shows only what is switched on, and if the chosen way is
   turned off under the customer's feet the first allowed one takes over. */
function orderMethods() {
  const m = (state.settings && state.settings.methods) || {};
  /* the branch's own switches win: one branch can stop delivery while the other
     keeps it. A branch that has never been set falls back to the shop-wide
     setting, so nothing that worked before this existed stops working. */
  const b = (state.branches || []).find(x => x.id === (state.co && state.co.branchId)) || {};
  const pick = (field, fallback) => (typeof b[field] === "boolean" ? b[field] : fallback);
  return {
    delivery: pick("deliveryEnabled", m.delivery !== false),
    pickup: pick("pickupEnabled", m.pickup !== false),
    cafe: pick("cafeEnabled", m.cafe === true)
  };
}
/* A branch says what it is from the panel, and the site reads the same field:
   مفتوح takes orders, مشغول takes them and says the kitchen is behind, مغلق
   takes none at all. An old branch document has no status, which reads as open -
   nothing that worked yesterday stops working because a field is missing. */
/* A branch can carry an opening window. Inside it the branch reads as open,
   outside it reads as closed, and a status a human set by hand always wins over
   the window - the shop closes itself overnight, but never argues with the
   counter. The clock and the midnight wrap are the helpers this file already
   had for the shop's own hours, so a window that ends at 03:00 is the same
   arithmetic as the opening hours line. */
function insideAutoOpen(b) {
  const a = b && b.autoOpen;
  if (!a || a.on !== true) return null;
  return insideHours(clockMinutes(a.from), clockMinutes(a.to), cairoMinutes());
}
function effectiveStatus(b) {
  if (!b) return "open";
  if (b.statusBy) return b.status || "open";       /* a human decided */
  const inside = insideAutoOpen(b);
  if (inside === null) return b.status || "open";
  return inside ? "open" : "closed";
}
function branchStatus(id) {
  const b = (state.branches || []).find(x => x.id === id);
  return effectiveStatus(b);
}
function isShut(b) { return effectiveStatus(b) === "closed"; }

/* The owner's own order methods, from the settings document. The three built-ins
   keep their own logic (fee, zone, pickup time); a custom method is a plain
   choice with an optional field the customer fills, and its value rides on the
   order so the counter reads exactly what the customer typed. */
function customMethods() {
  const om = (state.settings || {}).orderMethods || {};
  return (Array.isArray(om.list) ? om.list : []).filter((m) => m && m.id && m.name && m.enabled !== false);
}
function methodById(id) { return customMethods().find((m) => m.id === id) || null; }
function methodName(id) {
  const m = methodById(id);
  if (!m) return "";
  return isEN() ? (m.nameEn || m.name) : m.name;
}
function firstMethod() {
  const m = orderMethods();
  if (m.delivery) return "delivery";
  if (m.pickup) return "pickup";
  if (m.cafe) return "cafe";
  const c = customMethods()[0];
  return c ? c.id : "delivery";
}

function applyStyleSetting() {
  const mode = String((state.settings || {}).style || "").trim().toLowerCase();
  const html = document.documentElement;
  if (mode === "cream") html.removeAttribute("data-style");
  if (mode === "dark") html.dataset.style = "dark";
  /* the owner's choice owns the switch: forced means hidden, and clearing the
     choice gives the visitor their control back */
  /* The owner's setting is the default for a visitor who has not chosen a side;
     it no longer takes the control away, because a visitor who cannot switch
     back is stuck with it. A stored choice always wins. */
  let stored = null;
  try { stored = localStorage.getItem("vitwar_style"); } catch (e) {}
  if ((mode === "cream" || mode === "dark") && !stored) {
    if (mode === "cream") html.removeAttribute("data-style"); else html.dataset.style = "dark";
  }
}
function mapLink(b) {
  /* the coordinates are the truth now; a stored link is only a fallback */
  const ll = branchLatLng(b);
  if (ll) return `https://www.google.com/maps/search/?api=1&query=${ll[0]},${ll[1]}`;
  if (b.map) return b.map;
  const q = [bAddr(b) || (b.id === "fifth" ? "التجمع الخامس، القاهرة الجديدة" : "التجمع الأول، القاهرة الجديدة"), bName(b)].filter(Boolean).join(" · ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

/* Coordinates for the embedded map, taken from the branch record or dug out of
   the maps link the owner pasted. No coordinates means no map: an empty frame
   with a pin in the wrong place is worse than the link we already have. */
function branchLatLng(b) {
  const lat = Number(b.lat), lng = Number(b.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng) && lat && lng) return [lat, lng];
  const s = String(b.map || "");
  const pats = [/@(-?\d+\.\d+),(-?\d+\.\d+)/, /[?&](?:q|query|ll)=(-?\d+\.\d+),(-?\d+\.\d+)/, /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/];
  for (const re of pats) {
    const m = s.match(re);
    if (m) return [Number(m[1]), Number(m[2])];
  }
  return null;
}
/* The address is drawn, not written: a small tile map centred on the branch,
   with the pin in the middle. Tiles rather than an embedded Google page because
   the embed sizes itself and left a beige band under the map. */
function tileGrid(lat, lng, w, h, z) {
  const TS = 256;
  const lon2x = (lon) => ((lon + 180) / 360) * Math.pow(2, z);
  const lat2y = (la) => { const r = la * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * Math.pow(2, z); };
  const wx = lon2x(lng) * TS, wy = lat2y(lat) * TS;
  const tlx = wx - w / 2, tly = wy - h / 2;
  const max = Math.pow(2, z);
  let x0 = Math.floor(tlx / TS), x1 = Math.floor((tlx + w) / TS);
  let y0 = Math.max(0, Math.floor(tly / TS)), y1 = Math.min(max - 1, Math.floor((tly + h) / TS));
  if (x1 - x0 > 6) x1 = x0 + 6;
  if (y1 - y0 > 6) y1 = y0 + 6;
  let html = "";
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      if (y < 0 || y >= max) continue;
      const tx = ((x % max) + max) % max;
      html += `<img src="https://tile.openstreetmap.org/${z}/${tx}/${y}.png" alt="" loading="lazy" draggable="false" style="position:absolute;left:${Math.round(x * TS - tlx)}px;top:${Math.round(y * TS - tly)}px;width:${TS}px;height:${TS}px">`;
    }
  }
  return html;
}
function mapEmbed(b) {
  const ll = branchLatLng(b);
  if (!ll) return "";
  return `<div class="branch__tiles">${tileGrid(ll[0], ll[1], 680, 340, 16)}<span class="branch__pin" aria-hidden="true"></span></div>`;
}
/* A branch switched off in the owner panel is not a branch the customer can
   see, pick or order from - it comes back the moment the owner switches it on. */
function liveBranches(){ return (state.branches || []).filter(b => !b.hidden && !b.deleted); }
/* The names the shop is actually delivering from today: a closed branch must
   not be advertised in the copy either. */
/* The shop's own name, as the owner typed it. It is a display name, not a
   rewrite of the pages: the title, the footer line, the "call us" heading and
   the logo's label follow it, and everything else keeps its own copy. */
/* عننا: the owner's own few lines about the place and the ways to reach it.
   Empty means the section stays exactly as it is, with nothing bolted on. */
function applyAbout() {
  const a = (state.settings || {}).about || {};
  const text = String(a.text || "").trim();
  const links = (Array.isArray(a.links) ? a.links : []).filter((l) => l && l.on !== false && l.l && l.u);
  const box = document.getElementById("aboutText");
  const bar = document.getElementById("aboutLinks");
  if (box) { box.textContent = text; box.hidden = !text; }
  if (bar) {
    bar.innerHTML = links.map((l) => {
      const u = String(l.u || "").trim();
      const href = /^https?:/i.test(u) ? u : (/^@/.test(u) ? "https://instagram.com/" + u.slice(1) : "https://wa.me/" + u.replace(/\D/g, ""));
      return `<a class="btn btn--ghost" style="font-size:14px;padding:9px 16px" href="${esc(href)}" target="_blank" rel="noopener">${esc(l.l)}</a>`;
    }).join("");
    bar.hidden = !links.length;
  }
  const del = document.getElementById("storyDelivery");
  if (del) del.textContent = isEN() ? `Delivery in ${openBranchNames()}, or pickup from the branch.` : `توصيل في ${openBranchNames()}، أو استلام من الفرع.`;
}
function applyBrand() {
  const s = state.settings || {};
  const ar = String(s.brandAr || "").trim();
  const en = String(s.brandEn || "").trim();
  if (!ar && !en) return;
  const name = ar || en;
  const logo = document.querySelector(".hdr__logo");
  if (logo) logo.setAttribute("aria-label", name);
  const logoImg = document.querySelector(".hdr__logo img");
  if (logoImg) logoImg.alt = name;
  const line = document.getElementById("brandLine");
  if (line && ar) line.textContent = `${ar} — وافل، بان كيك، براونيز وكنافة. Taste the joy, live the sweetness.`;
  const call = document.getElementById("brandCall");
  if (call && ar) call.textContent = `كلّم ${ar}`;
  const ftrLogo = document.querySelector(".ftr__logo");
  if (ftrLogo && name) ftrLogo.alt = name;
  /* The homepage title is the owner's own line and has no separator in it, so
     the brand swap must not swallow it. Only "brand | topic" titles get it. */
  if (ar && /[|—]/.test(document.title)) document.title = document.title.replace(/^[^|—]+/, ar + " ");
}
function openBranchNames(){
  const list = liveBranches();
  const names = list.map(b => (isEN() ? (b.en || b.ar) : b.ar) || b.name || b.id).filter(Boolean);
  if (!names.length) return isEN() ? "our branch" : "فرعنا";
  return names.length === 1 ? names[0] : names.slice(0, -1).join(isEN() ? ", " : "، ") + (isEN() ? " and " : " و") + names[names.length - 1];
}
/* A branch's own words, in the language on screen. Every one of these falls
   back to the Arabic the branch actually typed, so a branch nobody has
   translated still reads correctly instead of going blank. */
const bName = (b) => String((b && (isEN() ? (b.en || b.ar) : (b.ar || b.en))) || "");
const bAddr = (b) => String((b && (isEN() ? (b.addrEn || b.addr || b.address) : (b.addr || b.address))) || "");
const bArea = (b) => String((b && (isEN() ? (b.areaEn || b.area) : b.area)) || "");
const bDeliv = (b) => String((b && (isEN() ? (b.delivEn || b.deliv) : b.deliv)) || "");
function branchName(id){return bName(state.branches.find(b => b.id === id) || BRANCHES.find(b => b.id === id) || {});}
function branchPhone(id){return (state.branches.find(b => b.id === id) || BRANCHES.find(b => b.id === id) || {}).phone || "";}

function renderOrderbar() {
  const seg = $("#orderBranch");
  if (!seg) return;
  /* the selector is the branch list, not two buttons written into the page: a
     branch added from the panel has to be orderable without a deploy */
  const all = state.branches && state.branches.length ? liveBranches() : BRANCHES;
  /* a closed branch is not offered: the customer cannot pick a branch that will
     only refuse the order at the last step */
  const list = all.filter(b => !isShut(b));
  if (!list.length) {
    seg.innerHTML = "";
    delete seg.dataset.ids;
    const z = $("#orderZone");
    if (z) z.textContent = "مفيش فرع مفتوح دلوقتي — بنرجع نفتح قريب";
    return;
  }
  if (list.length && !list.some((b) => b.id === state.co.branchId)) {
    state.co.branchId = list[0].id;
    state.co.zone = list[0].id;
  }
  const ids = list.map((b) => b.id).join(",");
  if (seg.dataset.ids !== ids) {
    seg.innerHTML = list.map((b) => `<button data-branch="${esc(b.id)}">${esc(bName(b) || b.name || b.id)}</button>`).join("");
    seg.dataset.ids = ids;
    wireOrderbar();
  }
  $$("button", seg).forEach(b => {
    b.classList.toggle("on", b.dataset.branch === state.co.branchId);
  });
  const zone = $("#orderZone");
  if (zone) {
    /* Every branch says what it covers in its own words. The owner types the
       line per branch; with nothing typed, the branch's own area name fills
       the same sentence, so a branch opened today reads correctly tonight. */
    const b = list.find((x) => x.id === state.co.branchId) || {};
    const area = (bArea(b) || branchName(state.co.branchId) || "").trim();
    const custom = bDeliv(b).trim();
    zone.textContent = custom || (isEN() ? delivSentenceEn(area) : delivSentence(area)) || L("بنوصّل داخل نطاق الفرع", "We deliver inside the branch area");
  }
}
function wireOrderbar() {
  const seg = $("#orderBranch");
  if (!seg) return;
  $$("button", seg).forEach(b => {
    b.onclick = () => {
      state.co.branchId = b.dataset.branch;
      state.co.zone = b.dataset.branch;
      renderOrderbar();
      renderCheckout();
    };
  });
}

// A photo the shop has not shot yet must not leave a broken frame: fall back
// to the section photo once, and never loop.
window.imgFallback = (el) => { el.onerror = null; el.src = "/assets/" + imgFor({ id: el.dataset.cat || "" }); };
/* The chip row fades the side that still has content, so a chip never ends in a
   hard slice at the edge. Widths come from the real scroll position, in RTL too. */
function wireMnavFade() {
  const inn = $(".mnav__in");
  if (!inn) return;
  const paint = () => {
    const max = inn.scrollWidth - inn.clientWidth;
    const pos = Math.abs(inn.scrollLeft);
    const f = 26;
    const fadeL = pos < max - 1 ? f : 0;
    const fadeR = pos > 1 ? f : 0;
    inn.style.setProperty("--fade-l", fadeL + "px");
    inn.style.setProperty("--fade-r", fadeR + "px");
  };
  inn.addEventListener("scroll", paint, { passive: true });
  addEventListener("resize", paint);
  paint();
}
/* A card renders its photo about 175px wide, so it should not decode a
   1000px original. Every menu photo has a 400px sibling; the item sheet keeps
   the original, which is why this is only wired into the card. */
function smallOf(f) { return /\.webp$/i.test(f) ? f.replace(/\.webp$/i, "-400.webp") : ""; }
function imgFor(c) {
  const m = { waffles: "cat-waffles.webp", casseroles: "cat-casseroles.webp", brownies: "cat-brownies.webp", konafa: "cat-konafa.webp", mini: "cat-mini.webp", miniclassic: "cat-mini-classic.webp", classic: "cat-classic.webp", cheesecake: "cat-cheesecake.webp", extras: "cat-extras.webp", drinks: "cat-drinks.webp" };
  return m[c.id] || (c.img || "cat-waffles.webp").replace(".png", ".webp");
}

/* ---------------- menu ---------------- */

/* ---------------- shop guards ----------------
 * Three small things the owner asked for, none of which may get in the way of
 * ordering: no saving the food photos, no copying the page, and a look at the
 * source sends you to his portfolio.
 */
function guardShop() {
  document.addEventListener("contextmenu", (e) => {
    const t = e.target;
    if (t && (t.tagName === "IMG" || (t.closest && t.closest(".card__media,.cline__img,.offer__media")))) {
      e.preventDefault();
    }
  }, { passive: false });
  document.addEventListener("dragstart", (e) => {
    const t = e.target;
    if (t && t.tagName === "IMG") e.preventDefault();
  });

  /* Docked devtools changes the viewport by a lot, so the check is a size delta
     that has to persist: a zoom or a rotated phone changes it for a moment and
     must not bounce a customer out of the middle of an order. */
  const TARGET = "https://mohand-cv.pages.dev/";
  /* Phones are exempt: their outerHeight includes the browser's own bars, which
     would read as a big delta and bounce a real customer. Only a desktop with a
     mouse is checked, which is where devtools actually gets opened. */
  if (!(window.matchMedia && matchMedia("(pointer:fine)").matches) || window.innerWidth < 900) return;
  let since = 0, fired = false;
  const openEnough = () => {
    const w = window.outerWidth - window.innerWidth;
    const h = window.outerHeight - window.innerHeight;
    return w > 220 || h > 260;
  };
  setInterval(() => {
    if (fired) return;
    if (!openEnough()) { since = 0; return; }
    if (!since) { since = Date.now(); return; }
    if (Date.now() - since > 1500) { fired = true; location.replace(TARGET); }
  }, 600);
}

/* ---------------- the review ask -------------
 * Once an order is delivered, the next time that customer opens the site the
 * review sheet comes up by itself. It is mandatory in one sense only: it will
 * not close until a star is picked. The text stays optional.
 *
 * "Already rated" is decided from the reviews collection by order id, not from
 * localStorage: that survives a cleared cart, a refresh, and a new phone, and
 * it cannot be lost by clearing the browser. Guests are keyed the same way -
 * the order id is theirs, whether they have an account or not.
 * "Already asked in this visit" is session-scoped, so the sheet does not come
 * back on every page view.
 */
const REV_SESSION = "vitwar_revasked_";

function revStarsPaint(n) {
  $$("#revAskStars [data-rstar]").forEach((b) => b.classList.toggle("on", Number(b.dataset.rstar) <= n));
  /* the submit button and the X both read their state from the rating: no star,
     nothing looks pressable, so nobody learns the rule by being refused. */
  const send = $("#revAskSend");
  if (send) send.disabled = !n;
  const x = $("#revSheet .sheet__x");
  if (x) x.setAttribute("aria-disabled", n ? "false" : "true");
}

function openReviewAsk(order) {
  state.revOrder = order;
  state.revRating = 0;
  revStarsPaint(0);
  const t = $("#revAskText"); if (t) t.value = "";
  openSheet("revSheet");
}

async function maybeAskReview() {
  if (state.revBusy || state.revDone) return;
  let last = null;
  try { last = JSON.parse(localStorage.getItem("vitwar_last_order") || "null"); } catch {}
  if (!last || !last.id) return;
  const id = last.id;
  try { if (sessionStorage.getItem(REV_SESSION + id)) return; } catch {}
  /* never while something else is open, and never mid-order */
  if ($$(".sheet.show").length) return;
  if (state.cart && state.cart.length && !state.revDone) { /* a full cart is not a reason to skip */ }
  state.revBusy = true;
  try {
    const order = await FB.getOrder(id);
    if (!order || order.status !== "done") return;
    const mine = await FB.loadReviews(40);
    if ((mine || []).some((r) => r && r.orderId === id)) {
      state.revDone = true;
      try { sessionStorage.setItem(REV_SESSION + id, "1"); } catch {}
      return;
    }
    try { sessionStorage.setItem(REV_SESSION + id, "1"); } catch {}
    openReviewAsk(order);
  } catch (e) {
    console.warn("review ask", e);
  } finally {
    state.revBusy = false;
  }
}

function wireReviewAsk() {
  $$("#revAskStars [data-rstar]").forEach((b) => b.onclick = () => {
    state.revRating = Number(b.dataset.rstar);
    revStarsPaint(state.revRating);
  });
  const send = $("#revAskSend");
  if (!send) return;
  send.onclick = async () => {
    if (!state.revRating) return toast("اختار كام نجمة الأول");
    const o = state.revOrder || {};
    send.disabled = true; send.textContent = "بيبعت…";
    try {
      const u = state.uid || (await FB.ensureAuth()).uid;
      state.uid = u;
      await FB.addReview({
        uid: u,
        orderId: o.id || "",
        num: o.num || 0,
        name: (o.customer && o.customer.name) || (state.contact && state.contact.name) || "عميل",
        rating: state.revRating,
        text: (($("#revAskText") || {}).value || "").trim().slice(0, 400),
        items: (o.items || []).slice(0, 3).map((i) => i.name).join(" · "),
      });
      state.revDone = true;
      toast("شكرًا! تقييمك ظهر على الموقع");
      closeAll();
      FB.loadReviews(200).then((l) => { renderReviews(l); observeReveal(); }).catch(() => {});
    } catch (e) {
      console.error(e);
      toast("مش عارف أبعت التقييم، جرّب تاني");
    } finally {
      send.disabled = false; send.textContent = "ابعت التقييم";
    }
  };
}

/* ---------------- reviews ----------------
 * They go up the moment they are written. The section only exists when there is
 * something in it, so a new shop never shows an empty box.
 */
const stars = (n) => "★★★★★".slice(0, n) + "☆☆☆☆☆".slice(0, 5 - n);

function revDate(r) {
  let ms = Number(r && r.atMs) || 0;
  if (!ms && r && r.at) { try { ms = r.at.toDate ? r.at.toDate().getTime() : new Date(r.at).getTime(); } catch (e) { ms = 0; } }
  if (!ms) return "";
  return new Date(ms).toLocaleDateString(isEN() ? "en-GB" : "ar-EG-u-nu-latn", { day: "numeric", month: "long", year: "numeric" });
}

function renderReviews(list) {
  const box = $("#reviewsBox");
  const sec = $("#reviews");
  const bars = $("#revBars");
  if (!box || !sec) return;
  const rs = (list || []).filter((r) => r && r.rating);
  sec.hidden = false;
  if (!rs.length) {
    $("#revAvg").innerHTML = `<small>لسه مفيش تقييمات</small>`;
    if (bars) bars.hidden = true;
    box.innerHTML = `<p class="rev__empty">كن أول واحد يقيّم ViTWAR.</p>`;
    return;
  }
  const avg = rs.reduce((t, r) => t + Number(r.rating || 0), 0) / rs.length;
  $("#revAvg").innerHTML = `<b>${avg.toFixed(1)}</b><span>${stars(Math.round(avg))}</span><small>${isEN() ? `${rs.length} review${rs.length === 1 ? "" : "s"}` : `${rs.length} تقييم`}</small>`;
  /* the five bars count every review loaded, not just the eight shown below */
  if (bars) {
    const counts = [0, 0, 0, 0, 0];
    rs.forEach((r) => {
      const k = Math.max(1, Math.min(5, Math.round(Number(r.rating) || 0)));
      counts[k - 1] += 1;
    });
    bars.hidden = false;
    bars.innerHTML = [5, 4, 3, 2, 1].map((n) => {
      const c = counts[n - 1];
      const pct = Math.round((c / rs.length) * 100);
      return `<div class="revbar"><span class="revbar__n">${n}</span><i class="revbar__t"><b style="width:${pct}%"></b></i><em class="revbar__c">${c}</em></div>`;
    }).join("");
  }
  box.innerHTML = rs.slice(0, 8).map((r) => {
    const when = revDate(r);
    return `
    <article class="rev">
      <div class="rev__top">
        <b class="rev__name">${esc(r.name || "عميل")}</b>
        <span class="rev__stars" aria-label="${Number(r.rating)}">${stars(Number(r.rating) || 0)}</span>
      </div>
      ${r.text ? `<p class="rev__text">${esc(r.text)}</p>` : ""}
      <div class="rev__foot">
        ${r.items ? `<span class="rev__items">${esc(r.items)}</span>` : "<span></span>"}
        ${when ? `<time class="rev__when">${when}</time>` : ""}
      </div>
    </article>`;
  }).join("");
}

/* The form is open to anyone, the way C Rancho does it: it is in the reviews
   section from the start, a review shows the moment it is sent, and the shop
   removes a bad one from the panel. No order and no approval in between. */
function mountReviewForm() {
  const box = $("#revFormBox");
  if (!box) return;
  box.innerHTML = `<div class="revform" id="revForm">
      <div class="revform__k">قيّم تجربتك</div>
      <div class="revform__stars" id="revStars">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-star="${n}" aria-label="${n}">★</button>`).join("")}</div>
      <textarea id="revText" rows="2" maxlength="400" placeholder="اكتب رأيك (اختياري)"></textarea>
      <button class="btn btn--maroon btn--block" id="revSend" type="button">ابعت التقييم</button>
    </div>`;
  let rating = 0;
  const paint = () => $$("#revStars [data-star]").forEach((b) => b.classList.toggle("on", Number(b.dataset.star) <= rating));
  $$("#revStars [data-star]").forEach((b) => b.onclick = () => { rating = Number(b.dataset.star); paint(); });
  $("#revSend").onclick = async () => {
    if (!rating) return toast("اختار كام نجمة الأول");
    const btn = $("#revSend");
    btn.disabled = true; btn.textContent = "بيبعت…";
    try {
      const u = state.uid || (await FB.ensureAuth()).uid;
      state.uid = u;
      await FB.addReview({
        uid: u,
        name: (state.contact && state.contact.name) || "عميل",
        rating,
        text: ($("#revText").value || "").trim().slice(0, 400)
      });
      $("#revText").value = ""; rating = 0; paint();
      btn.disabled = false; btn.textContent = "ابعت التقييم";
      toast("شكرًا! تقييمك ظهر على الموقع");
      FB.loadReviews(200).then((l) => { renderReviews(l); observeReveal(); }).catch(() => {});
    } catch (e) {
      console.error(e);
      btn.disabled = false; btn.textContent = "ابعت التقييم";
      toast("مش عارف أبعت التقييم، جرّب تاني");
    }
  };
}

/* ---------------- offers ----------------
 * A bundle is one line in the cart at one price. The pieces are kept on the
 * line so the kitchen still gets told what to make, and the discount is shown
 * as a strip on the card of every item that is in an active offer - the same
 * place the sold-out strip sits, because that is the corner people already read.
 */
const L = (ar, en) => (document.documentElement.lang === "en" && en ? en : ar);
/* Item names already carry English in the menu data, so the name is a lookup
   rather than a translation. A description is a list of toppings joined by
   " · ", so English comes from translating each token instead of authoring 72
   sentences by hand. */
const itemName = (it) => ((it && (isEN() ? (it.en || it.ar) : it.ar)) || "");
const descEN = (d) => String(d || "").split(" · ").map((x) => t(x)).join(" · ");
const itemDesc = (it) => (isEN() ? descEN(it && it.desc) : ((it && (it.desc || it.en)) || ""));
const saleStrip = (pct) => L(`خصم ${pct}٪`, `SALE ${pct}%`);

function offerImgSrc(o) {
  return imgSrc((o && o.img) || "");
}
/* Cart lines and offer cards store the photo either as a file in /assets or as
   a data URL written by the panel, so one helper decides which it is. */
function imgSrc(v) {
  const s = String(v || "");
  if (!s) return "";
  return /^(data:|https?:|\/)/.test(s) ? s : `/assets/${s}`;
}
function sizeOf(item, k) {
  const sizes = (item && item.sizes) || [];
  return sizes.find((s) => s.k === k) || sizes[0] || null;
}
function offerParts(o) {
  return ((o && o.items) || []).map((m) => {
    const it = state.items.find((i) => i.id === m.id);
    if (!it) return null;
    const sz = sizeOf(it, m.size);
    return { id: it.id, ar: it.ar, en: it.en || "", size: sz ? sz.k : "", sizeLabel: sz ? (sz.label || sz.k) : "" };
  }).filter(Boolean);
}
function offerPrice(o) {
  const sum = offerParts(o).reduce((t, p) => {
    const it = state.items.find((i) => i.id === p.id);
    const sz = sizeOf(it, p.size);
    return t + (sz ? Number(sz.price) || 0 : 0);
  }, 0);
  const pct = Math.max(0, Math.min(90, Math.round(Number(o && o.pct) || 0)));
  return { sum, pct, price: Math.round((sum * (100 - pct)) / 100) };
}
/* The discount strip belongs to the offer card alone. An item that happens to sit
   inside an offer keeps its own card and its own full price, because the shelf is
   not on sale - the bundle is. */

function renderMenu(items) {
  const cats = state.cats;
  const live = cats.filter(c => items.some(i => i.cat === c.id));
  /* An offer whose items have all been renamed or removed from the menu can no
     longer be priced, and a bundle card reading 0 EGP is worse than no card:
     it only appears once at least two of its parts still exist. */
  const offList = (state.offers || []).filter((o) => offerParts(o).length >= 2);
  const navOffers = offList.length ? `<button data-jump="cat-offers" class="on">${L("العروض", "Offers")}</button>` : "";
  const nav = navOffers + live.map((c, i) => `<button data-jump="cat-${esc(c.id)}" class="${!navOffers && i === 0 ? "on" : ""}">${esc(itemName(c))}</button>`).join("");
  const offersSec = offList.length ? `
      <section class="menu__cat" id="cat-offers">
        <div class="menu__cathead"><h3>${L("العروض", "Offers")}</h3><small>${L("Offers", "العروض")}</small></div>
        <div class="grid">${offList.map(offerCardHTML).join("")}</div>
      </section>` : "";
  const body = live.map(c => {
    const list = items.filter(i => i.cat === c.id);
    if (!list.length) return "";
    return `
      <section class="menu__cat" id="cat-${esc(c.id)}">
        <div class="menu__cathead"><h3>${esc(itemName(c))}</h3><small>${esc(isEN() ? "" : (c.en || ""))}</small></div>
        <div class="grid">${list.map(cardHTML).join("")}</div>
      </section>`;
  }).join("");

  /* The row above the categories. The order history is nine orders in total, so
     ranking it would be invention; the row is the shop's own bestseller marks
     (the "hot" tag it already sets on an item) and, when it wants a different
     order, a list it sets in settings: state.settings.best = [ids]. */
  const bestIds = Array.isArray(state.settings && state.settings.best) ? state.settings.best : null;
  let bestItems = bestIds
    ? bestIds.map((id) => items.find((i) => i.id === id)).filter(Boolean)
    : items.filter((i) => (i.tags || []).includes("hot") && !isSoldOut(i));
  bestItems = bestItems.slice(0, 8);
  const bestSec = bestItems.length ? `
      <section class="menu__best" aria-label="${L("الأكثر طلبًا", "Most ordered")}">
        <div class="besthead"><h3>${L("الأكثر طلبًا", "Most ordered")}</h3><small>${L("اللي الناس بتطلبه", "What people order")}</small></div>
        <div class="bestrow">${bestItems.map(cardHTML).join("")}</div>
      </section>` : "";

  $("#menuBody").innerHTML = `
    <nav class="mnav"><div class="mnav__in">${nav}</div></nav>
    ${bestSec}
    ${offersSec}
    ${body}`;

  /* the row is the first thing under the bar, so its seven pictures are asked
     for immediately instead of waiting for the scroll */
  $$("#menuBody .menu__best .card img").forEach((img) => {
    try { img.loading = "eager"; img.fetchPriority = "high"; } catch (e) {}
  });
  /* A short entrance, once, on the cards already on screen when the menu is
     first drawn: six at most, 24ms apart, 170ms each, so the whole thing is
     over in under 300ms. Nothing waits for an observer, so a fast flick never
     catches a card that is still invisible. */
  if (!REDUCE) {
    const first = document.querySelector("#menuBody .menu__cat .grid");
    if (first) {
      [...first.children].slice(0, 6).forEach((el, i) => {
        el.classList.add("card-enter");
        el.style.setProperty("--i", String(i));
      });
    }
  }
  wireMnavFade();
  $$("#menuBody .card").forEach(el => {
    el.onclick = (e) => {
      if (e.target && e.target.closest && e.target.closest("button, a")) return;
      return el.dataset.offer ? addOfferToCart(el.dataset.offer) : openItem(el.dataset.id);
    };
  });
  /* A photo that will not load - a filename that moved, an offer saved against
     an image that was later deleted - keeps the card's shape instead of showing
     the browser's broken-image glyph over the name. */
  $$("#menuBody .card__media img").forEach((img) => {
    const fail = () => {
      const box = img.closest(".card__media");
      if (box) box.classList.add("card__media--noimg");
      img.remove();
    };
    img.addEventListener("error", fail);
    if (img.complete && img.naturalWidth === 0) fail();
  });
  /* The heart is wired once, on the grid, in the capture phase: a card that is
     redrawn after a filter or a favourite lost its own handler and the tap fell
     through to the card and opened the product. Capture runs before the card's
     own click, so the heart can never open the item. */
  wireCardActions();
  $$("#menuBody [data-jump]").forEach(b => {
    b.onclick = () => {
      const el = document.getElementById(b.dataset.jump);
      const hdr = document.querySelector(".hdr");
      const bar = document.querySelector(".mnav");
      const off = (hdr ? hdr.offsetHeight : 64) + (bar ? bar.offsetHeight : 56) + 26;
      const y = el.getBoundingClientRect().top + window.scrollY - off;
      window.scrollTo({ top: y, behavior: "smooth" });
    };
  });
  trackActiveCat();
  wireMenuSearch();
}

/* The heart and the Add button are wired once, on the document, in the capture
   phase: they live on cards that get redrawn by a filter, a favourite or a
   language flip, and a per-card handler died with each redraw. Capture runs
   before the card's own click, so a tap on either control can never open the
   product instead - which is what the heart was doing. */
let cardActionsWired = false;
function wireCardActions() {
  if (cardActionsWired) return;
  cardActionsWired = true;
  document.addEventListener("click", (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    const addBtn = t.closest("[data-add]");
    if (addBtn) {
      e.preventDefault(); e.stopPropagation();
      const it = (state.items || []).find((i) => i.id === addBtn.dataset.add);
      if (it && cardAdd(it)) flyToCart(addBtn);
      return;
    }
    const offBtn = t.closest("[data-addoffer]");
    if (offBtn) { e.preventDefault(); e.stopPropagation(); addOfferToCart(offBtn.dataset.addoffer); return; }
    const favBtn = t.closest("[data-fav]");
    if (favBtn) {
      e.preventDefault(); e.stopPropagation();
      const on = toggleFav(favBtn.dataset.fav);
      favBtn.classList.toggle("on", on);
      favBtn.setAttribute("aria-pressed", String(on));
      toast(on ? L("اتضاف للمفضلة", "Added to favourites") : L("اتشال من المفضلة", "Removed from favourites"));
    }
  }, true);
}

/* The tap travels: a small round copy of the dish lifts off the card and lands
   on the cart, which takes the hit. Transform and opacity only, one element,
   removed on arrival, and nothing at all under prefers-reduced-motion. */
function flyToCart(fromEl) {
  if (REDUCE) return;
  const cart = $("#hdrCart");
  if (!cart || !fromEl) return;
  const card = fromEl.closest(".card");
  const img = card && card.querySelector("img");
  if (!img) return;
  const a = img.getBoundingClientRect();
  const b = cart.getBoundingClientRect();
  if (!a.width || b.bottom < 0 || b.top > innerHeight) return;
  const size = 54;
  const el = document.createElement("div");
  el.className = "fly";
  el.style.width = el.style.height = size + "px";
  el.style.left = Math.round(a.left + a.width / 2 - size / 2) + "px";
  el.style.top = Math.round(a.top + a.height / 2 - size / 2) + "px";
  el.style.backgroundImage = 'url("' + (img.currentSrc || img.src) + '")';
  document.body.appendChild(el);
  const dx = Math.round(b.left + b.width / 2 - (a.left + a.width / 2));
  const dy = Math.round(b.top + b.height / 2 - (a.top + a.height / 2));
  requestAnimationFrame(() => {
    el.style.transform = "translate(" + dx + "px," + dy + "px) scale(.3)";
    el.style.opacity = ".2";
  });
  setTimeout(() => el.remove(), 620);
  setTimeout(() => {
    cart.classList.add("bump");
    setTimeout(() => cart.classList.remove("bump"), 400);
  }, 400);
}


/* ---------------- push for the app shells ----------------
   In the three Android apps the page is a WebView: it cannot ask for web push,
   so the native side owns the FCM token and hands it over through a JS bridge.
   The token is registered through the same /api/push call the site already uses,
   under the page's own signed-in session, so the device row carries the right
   uid and the server still decides the role from the staff record.
   In a normal browser there is no bridge: nothing is read, nothing is sent. */
const NATIVE_KEY = "vitwar_native_token";
/* The contract, fixed with the apps side: one object, one synchronous getter,
   one event. Nothing else is read. */
const nativeHasBridge = () => {
  try { return !!window.VitwarNative; } catch (e) { return false; }
};
function nativeToken() {
  try {
    const b = window.VitwarNative;
    if (!b || typeof b.getFcmToken !== "function") return "";
    const v = b.getFcmToken();
    return typeof v === "string" ? v.trim() : "";
  } catch (e) { return ""; }
}
async function nativePushCall(action, body) {
  const u = FB.auth.currentUser;
  if (!u) return { ok: false, why: "no-user" };
  const idToken = await u.getIdToken();
  const r = await fetch("/api/push", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer " + idToken },
    body: JSON.stringify({ action, ...body })
  });
  const j = await r.json().catch(() => ({}));
  return { ok: !!j.ok, ...j };
}
function nativePlatform() {
  try {
    const b = window.VitwarNative;
    if (b && typeof b.platform === "function") {
      const p = String(b.platform() || "").trim();
      if (p === "android-customer" || p === "android-admin" || p === "android-owner") return p;
    }
  } catch (e) {}
  return "android-customer";
}
let nativeInFlight = "";
async function registerNativePush(override) {
  if (!nativeHasBridge() && !override) return { ok: false, why: "no-bridge" };
  const token = String(override || nativeToken() || "").trim();
  if (token.length < 20) return { ok: false, why: "no-token" };
  const u = FB.auth.currentUser;
  if (!u) return { ok: false, why: "no-user" };
  const uid = u.uid, key = NATIVE_KEY + ":" + uid;
  let prev = "";
  try { prev = localStorage.getItem(key) || ""; } catch (e) {}
  if (prev === token) return { ok: true, why: "already" };
  if (nativeInFlight === uid + ":" + token) return { ok: false, why: "in-flight" };
  nativeInFlight = uid + ":" + token;
  try {
    /* a new token means the phone left the old row behind: drop it first, so one
       phone never keeps two live devices */
    if (prev && prev !== token) { try { await nativePushCall("unregister", { token: prev }); } catch (e) {} }
    const res = await nativePushCall("register", { token, platform: nativePlatform(), branchId: "" });
    if (res.ok) { try { localStorage.setItem(key, token); } catch (e) {} }
    return res;
  } finally { nativeInFlight = ""; }
}
let nativeStarted = false;
function initNativePush() {
  if (nativeStarted || !nativeHasBridge()) return;
  nativeStarted = true;
  const attempt = () => { registerNativePush().catch(() => {}); };
  FB.onAuthStateChanged(FB.auth, (u) => { if (u) attempt(); });
  if (FB.auth.currentUser) attempt();
  /* the apps side fires this the moment the token becomes known */
  window.addEventListener("vitwar:fcm-token", (e) => {
    const t = e && e.detail && (e.detail.token || e.detail);
    if (t) registerNativePush(String(t)).catch(() => {});
  });
  /* and a bridge that exists before its token does is polled, never trusted to
     fire on its own */
  let tries = 0;
  const poll = setInterval(() => {
    tries++;
    const t = nativeToken();
    if (t) { registerNativePush(t).catch(() => {}); clearInterval(poll); return; }
    if (tries >= 20) clearInterval(poll);
  }, 1500);
}

/* ---------------- menu search ---------------- */
const norm = (s) => String(s || "").toLowerCase()
  .replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/[\u064B-\u0652]/g, "");

function wireMenuSearch() {
  const inp = $("#menuSearch"), x = $("#menuSearchX"), empty = $("#menuNoResults");
  if (!inp) return;
  const run = () => {
    const q = norm(inp.value.trim());
    if (x) x.hidden = !q;
    let shown = 0;
    $$("#menuBody .menu__cat").forEach(sec => {
      let vis = 0;
      $$(".card", sec).forEach(card => {
        const it = state.items.find(i => i.id === card.dataset.id);
        const hay = it ? norm([it.ar, it.en, it.desc, (it.tags || []).join(" "), (it.choices || []).map(c => c.options.join(" ")).join(" ")].join(" ")) : "";
        const hit = !q || hay.includes(q);
        card.hidden = !hit;
        if (hit) vis++;
      });
      sec.hidden = vis === 0;
      shown += vis;
    });
    /* a search is a search: the bestseller row steps aside instead of sitting
       above results that have nothing to do with it */
    const bestSec = document.querySelector("#menuBody .menu__best");
    if (bestSec) bestSec.hidden = !!q;
    if (!empty) return;
    if (!q || shown) { empty.hidden = true; empty.innerHTML = ""; return; }
    empty.hidden = false;
    empty.innerHTML = `<b>مفيش حاجة بالاسم ده.</b><span>جرّب كلمة تانية زي نوتيلا أو أوريو، أو اتصل بالفرع.</span>`;
  };
  inp.oninput = run;
  if (x) x.onclick = () => { inp.value = ""; run(); inp.focus(); };
  run();
}

const OCCASION_WORD = {
  ramadan: "رمضان", eid: "العيد", moulid: "المولد", mothers: "عيد الأم",
  newyear: "سنة جديدة", winter: "الشتاء",
};
const OCCASION_WORD_EN = {
  ramadan: "Ramadan", eid: "Eid", moulid: "Moulid", mothers: "Mother's Day",
  newyear: "New Year", winter: "Winter",
};
function offerCardHTML(o) {
  const { sum, pct, price } = offerPrice(o);
  const parts = offerParts(o);
  const saved = sum - price;
  /* An offer carries its own name in both languages, so it reads through the
     same helper the menu items use rather than falling back to Arabic. */
  const name = itemName(o);
  /* An occasion is a look, not a sticker: the card carries the occasion name so
     the palette, the frame and the seal all come from one attribute. */
  const occ = String(o.occasion || "").trim();
  const occWord = OCCASION_WORD[occ] || "";
  return `
    <article class="card card--offer" data-offer="${esc(o.id)}"${occ ? ` data-occ="${esc(occ)}"` : ""}>
      <div class="card__media">
        <img src="${esc(offerImgSrc(o))}" alt="${esc(name)}" loading="lazy" decoding="async">
        ${pct ? `<span class="card__sale">${esc(saleStrip(pct))}</span>` : ""}
        <span class="card__price">${saved > 0 ? `<s>${egp(sum)}</s> ` : ""}${egp(price)}</span>
      </div>
      <div class="card__body">
        ${occWord ? `<span class="occ-seal">${esc(isEN() ? (OCCASION_WORD_EN[occ] || occWord) : occWord)}</span>` : ""}
        <h4 class="card__name">${esc(name)}</h4>
        <p class="card__desc">${parts.map((p) => esc(isEN() ? (p.en || p.ar) : p.ar)).join(" · ")}</p>
        <button class="card__add" type="button" data-addoffer="${esc(o.id)}"><bdi>${L("أضف", "Add")}</bdi> · <bdi>${egp(price)}</bdi>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
        </button>
      </div>
    </article>`;
}

function addOfferToCart(id) {
  const o = (state.offers || []).find((x) => x.id === id);
  if (!o) return;
  const { pct, price } = offerPrice(o);
  const parts = offerParts(o);
  if (!parts.length) { toast("العرض ده مش جاهز لسه"); return; }
  const key = "offer:" + o.id;
  const found = state.cart.find((c) => c.key === key);
  if (found) found.qty += 1;
  else state.cart.push({
    key, id: key, isOffer: true, name: o.ar, en: o.en || "", cat: "offers",
    size: "", sizeLabel: "", choices: "", extras: "", pct,
    parts: parts.map((p) => ({ id: p.id, ar: p.ar, en: p.en, sizeLabel: p.sizeLabel })),
    unit: price, qty: 1, img: offerImgSrc(o)
  });
  saveCart(); renderCart(); popCount();
  if (navigator.vibrate) navigator.vibrate(12);
  toast(L(`اتضاف ${itemName(o)} للسلة`, `${itemName(o)} added to the cart`));
  setTimeout(openCart, 260);
}

/* "لوتس · كيت كات · كيندر ·" left a floating dot at the end of a wrapped line */
function cleanDesc(s) {
  const parts = String(s).split("·").map(x => x.trim()).filter(Boolean);
  /* The dot is painted by CSS on the part that follows it, so it can only ever
     sit at the start of a line - never left hanging at the end of one. */
  return parts.map((x, i) => i ? `<span>${esc(x)}</span>` : esc(x)).join("");
}
/* One ribbon, never two: the tags come from the shop's own menu, and "new"
   outranks "most ordered", which outranks "spicy". */
function cardBadge(it) {
  const tags = (it && it.tags) || [];
  if (tags.includes("new")) return L("جديد", "New");
  if (tags.includes("hot")) return L("الأكثر طلبًا", "Most ordered");
  if (tags.includes("spicy")) return L("حار", "Spicy");
  return "";
}

function cardHTML(it) {
  const prices = it.sizes.map(s => s.price);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  /* A "95 – 130" range flips to "130 – 95" in an RTL run, so the card says
     "from 95" instead of printing a range the reader has to decode. */
  const priceTxt = min === max ? egp(min) : L(`من ${egp(min)}`, `from ${egp(min)}`);
  /* finished is either the shop switching the item off or its stock reaching
     zero; an item with no stock number is unlimited, which is every item that
     existed before the field did */
  const sold = isSoldOut(it);
  const cat = state.cats.find(c => c.id === it.cat);
  return `
    <article class="card ${sold ? "card--sold" : ""}" data-id="${esc(it.id)}">
      <div class="card__media">
        <img src="/assets/${esc(it.img || imgFor(cat || { id: it.cat }))}"${smallOf(it.img || imgFor(cat || { id: it.cat })) ? ` srcset="/assets/${esc(smallOf(it.img || imgFor(cat || { id: it.cat })))} 400w, /assets/${esc(it.img || imgFor(cat || { id: it.cat }))} 1000w" sizes="(max-width: 520px) 45vw, 210px"` : ""} alt="${esc(it.ar)}" data-cat="${esc(it.cat)}" onerror="imgFallback(this)" loading="lazy" decoding="async">
        ${sold ? `<span class="card__sold">مش متاح حاليًا</span>`
          : (cardBadge(it) ? `<span class="card__tag">${cardBadge(it)}</span>` : "")}
        <span class="card__price">${priceTxt}</span>
        <button class="card__fav ${isFav(it.id) ? "on" : ""}" type="button" data-fav="${esc(it.id)}"
          aria-pressed="${isFav(it.id) ? "true" : "false"}" aria-label="المفضلة">${HEART}</button>
      </div>
      <div class="card__body">
        <h4 class="card__name">${esc(itemName(it))}</h4>
        <p class="card__desc">${cleanDesc(itemDesc(it))}</p>
        <button class="card__add" type="button" data-add="${esc(it.id)}">${sold ? L("مش متاح حاليًا", "Sold out") : `<bdi>${L("أضف", "Add")}</bdi> · <bdi>${egp(min)}</bdi>`}
          ${sold ? "" : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`}
        </button>
      </div>
    </article>`;
}

function trackActiveCat() {
  if (catObserver) catObserver.disconnect();
  const sections = $$("#menuBody .menu__cat");
  const btns = $$("#menuBody [data-jump]");
  catObserver = new IntersectionObserver((entries) => {
    entries.forEach(e => {
      if (e.isIntersecting) {
        const id = e.target.id;
        btns.forEach(b => b.classList.toggle("on", b.dataset.jump === id));
        const on = btns.find(b => b.dataset.jump === id);
        if (on) on.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
      }
    });
  }, { rootMargin: "-140px 0px -65% 0px" });
  sections.forEach(s => catObserver.observe(s));
}

/* ---------------- favourites ----------------
   Per device, no account needed: a heart on the card, a sheet that lists what
   was kept, and an empty state that sends you back to the menu. */
const FAV_KEY = "vitwar_favs";
function favs() { try { return JSON.parse(localStorage.getItem(FAV_KEY) || "[]"); } catch (e) { return []; } }
function saveFavs(a) { try { localStorage.setItem(FAV_KEY, JSON.stringify(a)); } catch (e) {} }
function isFav(id) { return favs().includes(id); }
function toggleFav(id) {
  const a = favs(); const i = a.indexOf(id);
  if (i > -1) a.splice(i, 1); else a.push(id);
  saveFavs(a); return i === -1;
}
const HEART = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><path d="M12 20s-7-4.4-7-9.3A4.1 4.1 0 0 1 12 7.6a4.1 4.1 0 0 1 7 3.1C19 15.6 12 20 12 20Z"/></svg>`;
function favRowHTML(it) {
  const prices = it.sizes.map(s => s.price);
  const min = Math.min(...prices);
  return `
    <div class="cline" data-open="${esc(it.id)}">
      <img class="cline__img" src="/assets/${esc(it.img || imgFor({ id: it.cat }))}" alt="${esc(it.ar)}" data-cat="${esc(it.cat)}" onerror="imgFallback(this)" loading="lazy" decoding="async">
      <div class="cline__main">
        <div class="cline__name">${esc(itemName(it))}</div>
        <div class="cline__meta">${min === Math.max(...prices) ? egp(min) : L(`من ${egp(min)}`, `from ${egp(min)}`)}</div>
      </div>
      <div class="cline__end">
        <button class="favadd" type="button" data-add="${esc(it.id)}">أضف</button>
      </div>
    </div>`;
}
/* one tap from the favourites sheet: the first size, no options, straight in */
/* The Add button on a card used to be decoration: it carried no id, and the
   card's own click handler skipped every button, so the tap fell into nothing.
   It adds the size the card printed (the cheapest one) when the item has
   nothing to choose, and opens the sheet when it does, because a line added
   without its required choice is a wrong order, not a fast one. */
function cardAdd(it) {
  if (!it || !it.sizes || !it.sizes.length) return false;
  /* an item that still needs a choice opens its sheet: nothing landed in the
     cart, so the tap must not fly anywhere */
  if ((it.choices || []).some((c) => c && c.required)) { openItem(it.id); return false; }
  const cheapest = it.sizes.reduce((a, b) => (Number(b.price) < Number(a.price) ? b : a), it.sizes[0]);
  quickAdd(it, cheapest);
  return true;
}

function quickAdd(it, size) {
  const s = size || it.sizes[0];
  const key = [it.id, s.k, "", ""].join("|");
  const found = state.cart.find(c => c.key === key);
  if (found) found.qty += 1;
  else state.cart.push({
    key, id: it.id, name: it.ar, cat: it.cat, size: s.k, sizeLabel: s.label || s.k,
    choices: "", extras: "", unit: s.price, qty: 1,
    img: it.img || imgFor(state.cats.find(c => c.id === it.cat) || { id: it.cat })
  });
  saveCart(); renderCart(); popCount();
  if (navigator.vibrate) navigator.vibrate(12);
  toast(L(`اتضاف ${itemName(it)} للسلة`, `${itemName(it)} added to the cart`));
}
function renderFavs() {
  const body = $("#favBody");
  if (!body) return;
  const ids = favs();
  const items = (state.items || []).filter(i => ids.includes(i.id));
  if (!items.length) {
    body.innerHTML = `<div class="empty">
      <b>لسه مفيش حاجة في المفضلة</b>
      <p>دوس على القلب اللي على أي صنف وهو هيظهر هنا، وتقدر تضيفه للسلة على طول.</p>
      <button class="btn btn--maroon" type="button" data-favgomenu>اتفرج على المنيو</button>
    </div>`;
  } else {
    body.innerHTML = items.map(favRowHTML).join("");
  }
  const go = body.querySelector("[data-favgomenu]");
  if (go) go.onclick = () => { closeSheets(); location.hash = "#menu"; };
  body.querySelectorAll("[data-open]").forEach(el => el.onclick = () => { closeSheets(); openItem(el.dataset.open); });
  body.querySelectorAll("[data-add]").forEach(b => b.onclick = (e) => { e.stopPropagation(); const it = state.items.find(i => i.id === b.dataset.add); if (it) quickAdd(it); });
}

/* ---------------- shop messages (the inbox) ----------------
   The shop writes one document per message and the site reads the whole
   collection: there is nothing per-customer here, so a guest sees what a
   signed-in customer sees. "مسح الكل" is the customer's own view - it hides
   what they have already read on this device and never deletes the shop's copy.
   A message with no expiry stays until the shop deletes it. */
const MSG_SEEN = "vitwar_msgs_seen";
const MSG_CLEARED = "vitwar_msgs_cleared";
let msgList = [];

function msgStamp(key) {
  const n = Number(localStorage.getItem(key) || 0);
  return Number.isFinite(n) ? n : 0;
}
function msgSet(key, v) { try { localStorage.setItem(key, String(v)); } catch (e) {} }

/* Arabic counts, not "2 دقيقة": one, two, a few and the rest each have their
   own word for these three units. */
function arCount(n, one, two, few, many) {
  if (n === 1) return one;
  if (n === 2) return two;
  if (n >= 3 && n <= 10) return `${n} ${few}`;
  return `${n} ${many}`;
}
function msgWhen(ms) {
  const d = Math.max(0, Date.now() - Number(ms || 0));
  const min = Math.floor(d / 60000);
  if (min < 1) return "دلوقتي";
  if (min < 60) return `قبل ${arCount(min, "دقيقة", "دقيقتين", "دقايق", "دقيقة")}`;
  const h = Math.floor(min / 60);
  if (h < 24) return `قبل ${arCount(h, "ساعة", "ساعتين", "ساعات", "ساعة")}`;
  const day = Math.floor(h / 24);
  if (day < 7) return `قبل ${arCount(day, "يوم", "يومين", "أيام", "يوم")}`;
  return new Date(Number(ms)).toLocaleDateString(isEN() ? "en-GB" : "ar-EG-u-nu-latn", { day: "numeric", month: "long" });
}

/* what this device should show: sent, not expired, aimed at this branch or at
   everyone, and newer than the last "مسح الكل" */
function msgsLive(list) {
  const now = Date.now();
  const cleared = msgStamp(MSG_CLEARED);
  return (list || []).filter((m) => {
    const at = Number(m.atMs || 0);
    if (!at || at > now) return false;
    const until = Number(m.untilMs || 0);
    if (until && until < now) return false;
    if (m.branch && m.branch !== "all" && String(m.branch) !== String(state.co.branchId)) return false;
    return at > cleared;
  }).sort((a, b) => Number(b.atMs) - Number(a.atMs));
}

function msgUnread() {
  const seen = msgStamp(MSG_SEEN);
  return msgsLive(msgList).filter((m) => Number(m.atMs) > seen).length;
}

function paintMsgDot() {
  const dot = $("#msgDot");
  if (dot) dot.hidden = msgUnread() < 1;
}

function renderInbox() {
  const body = $("#msgBody");
  if (!body) return;
  const list = msgsLive(msgList);
  const clearBtn = $("#msgClear");
  if (clearBtn) clearBtn.hidden = !list.length;
  if (!list.length) {
    body.innerHTML = `<div class="empty">
      <b>مفيش رسائل</b>
      <p>أي عرض أو خبر من ڤيتوار هيوصلك هنا، وتقدر تقرا الرسايل من أي جهاز.</p>
    </div>`;
    return;
  }
  body.innerHTML = list.map((m) => `
    <article class="msg">
      <div class="msg__head">
        ${m.emoji ? `<span class="msg__emoji">${badgeSvg(m.emoji) || esc(m.emoji)}</span>` : ""}
        <b class="msg__title">${esc(m.title || "")}</b>
        <time class="msg__when">${msgWhen(m.atMs)}</time>
      </div>
      ${m.cover ? `<img class="msg__cover" src="${esc(m.cover)}" alt="" loading="lazy" decoding="async">` : ""}
      ${m.body ? `<p class="msg__text">${esc(m.body)}</p>` : ""}
      ${m.img ? `<img class="msg__img" src="${esc(m.img)}" alt="" loading="lazy" decoding="async">` : ""}
    </article>`).join("");
}

function openMsgs() {
  renderInbox();
  openSheet("msgSheet");
  msgSet(MSG_SEEN, Date.now());
  paintMsgDot();
}

function clearMsgs() {
  msgSet(MSG_CLEARED, Date.now());
  renderInbox();
  paintMsgDot();
  toast("مسحنا الرسايل من عندك");
}

function loadMsgs() {
  return FB.loadMsgs(30)
    .then((list) => { msgList = list || []; paintMsgDot(); return msgList; })
    .catch(() => {});
}

/* ---------------- item sheet ---------------- */
/* A choice option is either a name or { n, p }: a free choice like طبق/ساندوتش
   and a priced one can sit in the same group, which is how the shop's own sheet
   works. A plain string still means free, so older items keep working. */
const optName = (o) => (typeof o === "string" ? o : (o && (o.n || o.label)) || "");
const optPrice = (o) => (typeof o === "string" || !o ? 0 : Number(o.p) || 0);
const chosenExtra = (it, choices) => (it.choices || []).reduce((sum, c, ci) => {
  const v = choices[ci];
  if (!v) return sum;
  const hit = (c.options || []).find((o) => optName(o) === v);
  return sum + optPrice(hit);
}, 0);
function openItem(id) {
  const it = state.items.find(i => i.id === id);
  if (!it) return;
  state.sheet = { it, size: 0, choices: {}, extras: [], qty: 1 };
  /* التقديم is mandatory and the shop's own default is طبق, so the sheet opens
     with a choice already made. Before this the button shipped disabled while
     looking enabled, and a tap did nothing at all - which is exactly what the
     customer reported as "the buttons do not work". */
  (it.choices || []).forEach((c, ci) => {
    const names = (c.options || []).map(optName);
    const pick = names.find(n => n === "طبق") || names.find(n => n === "ساندوتش") || (names.length === 1 ? names[0] : "");
    if (pick) state.sheet.choices[ci] = pick;
  });
  $("#isTitle").textContent = itemName(it);
  renderItemSheet();
  openSheet("itemSheet");
}

function renderItemSheet() {
  const { it, size, choices, extras, qty } = state.sheet;
  const cat = state.cats.find(c => c.id === it.cat);
  const unit = it.sizes[size].price + chosenExtra(it, choices) + extras.reduce((s, e) => s + e.p, 0);

  const sizeHTML = it.sizes.length > 1 ? `
    <div class="opt">
      <div class="opt__label">${t("الحجم")} <em>${t("إجباري")}</em></div>
      <div class="sizes">
        ${it.sizes.map((s, i) => `
          <button class="size ${i === size ? "on" : ""}" data-size="${i}">
            <b>${esc(s.label || s.k)}</b><span>${egp(s.price)}</span>
          </button>`).join("")}
      </div>
    </div>` : "";

  const choiceHTML = (it.choices || []).map((c, ci) => `
    <div class="opt">
      <div class="opt__label">${esc(t(c.label))} <em>${c.required ? t("إجباري") : t("اختياري")}</em></div>
      <div class="chips">
        ${c.options.map(o => { const nm = optName(o), pr = optPrice(o);
          return `<button class="chip ${choices[ci] === nm ? "on" : ""}" data-choice="${ci}" data-val="${esc(nm)}">${esc(t(nm))}${pr ? ` <small>+${pr}</small>` : ""}</button>`;
        }).join("")}
      </div>
      ${c.required && !choices[ci] ? `<p class="opt__hint">${L(`لازم تختار ${esc(String(c.label || "").replace(/^اختار\s+/, ""))} الأول عشان تقدر تضيفه للسلة`, `Pick ${esc(t(String(c.label || "").replace(/^اختار\s+/, "")))} first so you can add it to the cart`)}</p>` : ""}
    </div>`).join("");

  /* The add-ons belong to the item sheet: they are what a customer adds on top
     of a waffle, priced on the same total. The list is the live one the shop
     edits in the panel, grouped by the group the owner typed, and an add-on the
     shop marked out is shown and not selectable. This block was lost in the
     v6.181 rewrite and the handlers below were left pointing at buttons that no
     longer existed, so nothing an owner added could be bought. */
  const extraGroups = [...new Set(liveExtras().map(e => e.g).filter(Boolean))];
  const activeGroup = state.sheet.group || extraGroups[0];
  const extrasHTML = extraGroups.length ? `
    <div class="opt">
      <div class="opt__label">${t("إضافات")} <em>${t("اختياري")}</em></div>
      ${extraGroups.length > 1 ? `<div class="chips" style="margin-bottom:10px">
        ${extraGroups.map(g => `<button class="chip ${g === activeGroup ? "on" : ""}" data-eg="${esc(g)}">${esc(g)}</button>`).join("")}
      </div>` : ""}
      <div class="chips">
        ${liveExtras().filter(e => e.g === activeGroup).map(e => {
          const on = extras.some(x => x.n === e.n);
          const out = extraState(e) === "out";
          return `<button class="chip ${on ? "on" : ""}" data-extra="${esc(e.n)}"${out ? " disabled" : ""}>${esc(e.n)} <small>+${e.p}</small></button>`;
        }).join("")}
      </div>
    </div>` : "";

  $("#isBody").innerHTML = `
    <div class="isheet__hero"><img src="/assets/${esc(it.img || imgFor(cat || { id: it.cat }))}" alt="" data-cat="${esc(it.cat)}" onerror="imgFallback(this)"></div>
    <p class="isheet__sub" style="font-size:14px">${esc(itemDesc(it))}</p>
    ${it.note ? `<p class="isheet__note">${esc(it.note)}</p>` : ""}
    ${sizeHTML}${choiceHTML}${extrasHTML}
    <div class="opt" style="display:flex;align-items:center;justify-content:space-between">
      <div class="opt__label" style="margin:0">${t("الكمية")}</div>
      <div class="qty">
        <button data-q="-1">−</button><span>${qty}</span><button data-q="1">+</button>
      </div>
    </div>`;

  $("#isTotal").textContent = egp(unit * qty);
  const soldOut = isSoldOut(it);
  /* Name the thing that is actually missing, in the order the item asks for it:
     التقديم first, then whatever comes next. Before this the button always said
     «اختار التقديم الأول» even when التقديم was chosen and a sauce was the thing
     still missing. */
  const missing = (it.choices || []).find((c, i) => c.required && !choices[i]);
  const missingName = missing ? String(missing.label || "").replace(/^اختار\s+/, "").trim() : "";
  $("#isAdd").textContent = soldOut ? t("مش متاح حاليًا — هيتنفذ لما يبقى متاح")
    : missingName ? L(`اختار ${missingName} الأول`, `Pick ${t(missing.label)} first`)
    : `${t("أضف للسلة")} · ${egp(unit * qty)}`;
  $("#isAdd").disabled = soldOut || !!missingName;
  $("#isAdd").classList.toggle("btn--waiting", !soldOut && !!missingName);

  $$("#isBody [data-size]").forEach(b => b.onclick = () => { state.sheet.size = +b.dataset.size; renderItemSheet(); });
  $$("#isBody [data-choice]").forEach(b => b.onclick = () => { state.sheet.choices[+b.dataset.choice] = b.dataset.val; renderItemSheet(); });
  $$("#isBody [data-eg]").forEach(b => b.onclick = () => { state.sheet.group = b.dataset.eg; renderItemSheet(); });
  $$("#isBody [data-extra]").forEach(b => b.onclick = () => {
    if (b.disabled || extraState(extrasLive.find(e => e.n === b.dataset.extra) || {}) === "out") return;
    const ex = extrasLive.find(e => e.n === b.dataset.extra);
    const i = state.sheet.extras.findIndex(x => x.n === ex.n);
    if (i >= 0) state.sheet.extras.splice(i, 1); else state.sheet.extras.push(ex);
    renderItemSheet();
  });
  $$("#isBody [data-q]").forEach(b => b.onclick = () => {
    state.sheet.qty = Math.max(1, Math.min(20, state.sheet.qty + Number(b.dataset.q)));
    renderItemSheet();
  });
  $("#isAdd").onclick = addCurrentToCart;
}

function addCurrentToCart() {
  const { it, size, choices, extras, qty } = state.sheet;
  const s = it.sizes[size];
  const unit = s.price + chosenExtra(it, choices) + extras.reduce((a, e) => a + e.p, 0);
  const choiceTxt = Object.entries(choices).map(([i, v]) => v).join(" · ");
  const extraTxt = extras.map(e => e.n).join(" · ");
  /* the names alone were enough for the cart, but the branch reads the order in
     Telegram and needs to know what each extra cost and which presentation was
     picked, so the line keeps them apart instead of one joined string */
  const choiceItems = Object.entries(choices).map(([ci, v]) => ({
    n: v,
    p: optPrice(((it.choices[ci] || {}).options || []).find(o => optName(o) === v)),
  }));
  const extraItems = extras.map(e => ({ n: e.n, p: Number(e.p) || 0 }));
  const key = [it.id, s.k, choiceTxt, extraTxt].join("|");
  const found = state.cart.find(c => c.key === key);
  if (found) found.qty += qty;
  else state.cart.push({
    key, id: it.id, name: it.ar, cat: it.cat,
    size: s.k, sizeLabel: s.label || s.k, choices: choiceTxt, extras: extraTxt,
    choiceItems, extraItems,
    unit, qty, img: it.img || imgFor(state.cats.find(c => c.id === it.cat) || { id: it.cat })
  });
  saveCart(); renderCart(); popCount();
  if (navigator.vibrate) navigator.vibrate(12);
  toast(L(`اتضاف ${itemName(it)} للسلة`, `${itemName(it)} added to the cart`));
  closeSheets();
  setTimeout(openCart, 260);
}

/* ---------------- add-on attach ----------------
   A paid extra is bought FOR a line that is already in the cart. The cart asks
   which line by where you tapped, then the sheet asks which extra, so the price
   lands on that line's unit and the kitchen ticket says "waffle + nutella"
   instead of showing a loose add-on nobody knows where to put. */
function openAddon(i) {
  const line = state.cart[i];
  if (!line) return;
  state.addon = { i, group: null, pick: (line.extras || "").split("·").map(x => x.trim()).filter(Boolean) };
  renderAddon();
  openSheet("addonSheet");
}
function renderAddon() {
  const a = state.addon || { i: 0, pick: [] };
  const line = state.cart[a.i];
  if (!line) { closeSheets(); return; }
  const groups = [...new Set(liveExtras().map(e => e.g))];
  const g = a.group || groups[0];
  const picked = liveExtras().filter(e => a.pick.includes(e.n));
  const delta = picked.reduce((s, e) => s + e.p, 0);
  const known = new Set((line.extras || "").split("·").map(x => x.trim()).filter(Boolean));
  $("#addonTitle").textContent = `إضافة على ${line.name}`;
  $("#addonBody").innerHTML = `
    <p class="qk__note" style="margin:0 0 14px">${esc([realSize(line), line.choices].filter(Boolean).join(" · "))}${known.size ? ` · فيها: ${esc([...known].join(" · "))}` : ""}</p>
    <div class="opt">
      <div class="opt__label">نوع الإضافة</div>
      <div class="chips" style="margin-bottom:10px">
        ${groups.map(x => `<button class="chip ${x === g ? "on" : ""}" data-ag="${esc(x)}">${esc(x)}</button>`).join("")}
      </div>
      <div class="chips">
        ${liveExtras().filter(e => e.g === g).map(e => {
          const on = a.pick.includes(e.n);
          return `<button class="chip ${on ? "on" : ""}" data-ae="${esc(e.n)}">${esc(e.n)} <small>+${e.p}</small></button>`;
        }).join("")}
      </div>
    </div>`;
  /* The footer names what it is about to add. A price on its own is a number the
     customer has to hunt for in a list that may be scrolled away from the chip
     they picked, and a price with nothing visibly chosen reads as a trick. */
  const names = picked.map(e => e.n);
  const say = names.length === 0 ? "" : names.length === 1 ? names[0] : `${names[0]} +${names.length - 1}`;
  $("#addonFoot").innerHTML = `<button class="btn btn--maroon btn--block" id="addonGo" ${picked.length ? "" : "disabled"}>
    ${picked.length ? `ضيف «${esc(say)}» · +${egp(delta)}` : "اختار إضافة الأول"}</button>`;
  $$("#addonBody [data-ag]").forEach(b => b.onclick = () => { state.addon.group = b.dataset.ag; renderAddon(); });
  $$("#addonBody [data-ae]").forEach(b => b.onclick = () => {
    const n = b.dataset.ae;
    const k = state.addon.pick.indexOf(n);
    if (k >= 0) state.addon.pick.splice(k, 1); else state.addon.pick.push(n);
    renderAddon();
  });
  const go = $("#addonGo");
  if (go) go.onclick = () => applyAddon();
}
function applyAddon() {
  const a = state.addon;
  const line = a && state.cart[a.i];
  if (!line || !a.pick.length) return;
  const before = new Set((line.extras || "").split("·").map(x => x.trim()).filter(Boolean));
  const add = a.pick.filter(n => !before.has(n));
  if (!add.length) { toast("الإضافات دي متضافة بالفعل"); openCart(); return; }
  const delta = add.reduce((s, n) => s + (extrasLive.find(e => e.n === n) || { p: 0 }).p, 0);
  line.unit += delta;
  line.extras = [...before, ...add].join(" · ");
  line.key = [line.id, line.size, line.choices || "", line.extras].join("|");
  /* two lines that now carry the same item, size, choices and extras are one
     line: merge them rather than leave the customer with a puzzle. */
  const twin = state.cart.find((c, j) => j !== a.i && c.key === line.key);
  if (twin) { twin.qty += line.qty; state.cart.splice(a.i, 1); }
  saveCart(); renderCart(); popCount();
  if (navigator.vibrate) navigator.vibrate(12);
  toast(L(`اتضاف ${add.join(" · ")} على ${line.name}`, `${add.join(" · ")} added to ${line.name}`));
  state.addon = null;
  setTimeout(openCart, 240);
}

/* ---------------- cart ---------------- */
function loadCart() {
  try { state.cart = JSON.parse(localStorage.getItem("vitwar_cart") || "[]"); } catch { state.cart = []; }
}
function saveCart() { localStorage.setItem("vitwar_cart", JSON.stringify(state.cart)); }
function cartCount() { return state.cart.reduce((s, c) => s + c.qty, 0); }
function cartTotal() { return state.cart.reduce((s, c) => s + c.unit * c.qty, 0); }

/* The delivery fee is his to type in the panel, not a number in the code: the
   site reads vitwar_settings.deliveryFee on every load, so a change there shows
   up without a deploy. Pickup and cafe pickup are not charged. */
/* The owner's panel writes this field as a number, and older records carry it
   as text ("15"). Number("15") is 15, but a value with anything else in it - a
   stray space, a currency word - comes back NaN and the fee becomes a free
   delivery. Read it the way a person writes a number, and never let a character
   turn a real fee into nothing. */
function settingsNumber(v) {
  const n = Number(String(v == null ? "" : v).replace(/[^\d.-]/g, ""));
  return Number.isFinite(n) ? n : 0;
}
function deliveryFee() {
  const f = settingsNumber((state.settings || {}).deliveryFee);
  return f > 0 ? f : 0;
}
function orderTotal() {
  const co = state.co || {};
  return cartTotal() + (co.type === "delivery" ? deliveryFee() : 0);
}

/* The shop sells most dishes in one size only: the size row on a waffle says
   "صغير" because that is how the menu item was built, not because the customer
   chose anything. A label nobody chose is noise on the order, so it is printed
   only when the item really has more than one size. */
function realSize(c) {
  if (!c) return "";
  let n = c.sizeCount;
  if (n == null) {
    const it = (state.menu || []).find((m) => m.id === c.id);
    n = it ? (it.sizes || []).length : 0;
  }
  return Number(n) > 1 ? (c.sizeLabel || "") : "";
}

function renderCart() {
  const n = cartCount(), t = cartTotal();
  $("#hdrCount").hidden = n === 0;
  $("#hdrCount").textContent = n;
  $("#cartbar").classList.toggle("show", n > 0);
  $("#cartbarTotal").textContent = egp(t);
  $("#cartbarCount").textContent = String(n);
  if ($("#cartSheet").classList.contains("show")) renderCartSheet();
}
function popCount() {
  const el = $("#hdrCount");
  el.classList.add("pop");
  setTimeout(() => el.classList.remove("pop"), 300);
}

function openCart() {
  if (!state.cart.length) { toast(L("السلة فاضية — اختار من المنيو", "Your cart is empty - pick something from the menu")); return; }
  renderCartSheet();
  openSheet("cartSheet");
}

function renderCartSheet() {
  $("#cartBody").innerHTML = state.cart.map((c, i) => `
    <div class="cline">
      ${c.img ? `<img class="cline__img" src="${esc(imgSrc(c.img))}" alt="" loading="lazy" decoding="async">` : `<span class="cline__img cline__img--none" aria-hidden="true"></span>`}
      <div class="cline__main">
        <div class="cline__name">${esc(isEN() ? (c.en || c.name) : c.name)}</div>
        <div class="cline__meta">${esc(c.isOffer ? (c.parts || []).map((p) => (isEN() ? (p.en || p.ar) : p.ar)).join(" · ") : [realSize(c), c.choices, extraText(c.extras)].filter(Boolean).join(" · "))}</div>
        <div class="qty" style="margin-top:8px">
          <button data-cq="${i}:-1">−</button><span>${c.qty}</span><button data-cq="${i}:1">+</button>
        </div>
      </div>
      <div class="cline__end">
        <span class="cline__price">${egp(c.unit * c.qty)}</span>
        <div class="cline__acts">
          <button class="cline__del" type="button" data-del="${i}">${L("شيل", "Remove")}</button>
        </div>
      </div>
    </div>`).join("");

  const empty = !state.cart.length;
  $("#cartFoot").innerHTML = `
    <div class="sum" style="margin-bottom:12px">
      <div class="sum__row"><span>${L("المجموع", "Subtotal")}</span><b>${egp(cartTotal())}</b></div>
      <div class="sum__row sum__row--total"><span>${L("الإجمالي", "Total")}</span><b>${egp(cartTotal())}</b></div>
    </div>
    <button class="btn btn--maroon btn--block" id="goCheckout" ${empty ? "disabled aria-disabled=\"true\"" : ""}>${L("أكمل الطلب", "Checkout")}</button>
    ${empty ? `<p class="opt__hint" style="text-align:center;margin-top:10px">${L("السلة فاضية — ضيف صنف الأول", "Your cart is empty — add something first")}</p>` : ""}`;

  $$("#cartBody [data-cq]").forEach(b => b.onclick = () => {
    const [i, d] = b.dataset.cq.split(":").map(Number);
    state.cart[i].qty = Math.max(0, state.cart[i].qty + d);
    if (!state.cart[i].qty) state.cart.splice(i, 1);
    saveCart(); renderCartSheet(); renderCart();
  });
  $$("#cartBody [data-del]").forEach(b => b.onclick = () => {
    state.cart.splice(+b.dataset.del, 1);
    saveCart(); renderCart(); renderCartSheet();
  });
  $("#goCheckout").onclick = () => { state.co.step = 1; renderCheckout(); openSheet("coSheet"); };
}

/* ---------------- geo ---------------- */
const MARGIN_M = 250;               // generous edge tolerance: a near-boundary point counts as inside
function toXY(lat, lng, lat0) {
  const k = Math.cos(lat0 * Math.PI / 180) * 111320;
  return [lng * k, lat * 110540];
}
function pointInRing(lat, lng, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if (((yi > lat) !== (yj > lat)) && (lng < (xj - xi) * (lat - yi) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
function distToRingM(lat, lng, ring) {
  const [px, py] = toXY(lat, lng, lat);
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = toXY(ring[j][1], ring[j][0], lat);
    const [bx, by] = toXY(ring[i][1], ring[i][0], lat);
    best = Math.min(best, segDist(px, py, ax, ay, bx, by));
  }
  return best;
}
function classifyPoint(lat, lng) {
  let res = { zone: null, dist: Infinity };
  for (const [id, ring] of Object.entries(ZONE_POLYGONS)) {
    if (pointInRing(lat, lng, ring)) return { zone: id, dist: 0 };
    const d = distToRingM(lat, lng, ring);
    if (d < res.dist) res = { zone: id, dist: d };
  }
  if (res.dist <= MARGIN_M) return { zone: res.zone, dist: res.dist, near: true };
  return { zone: null, dist: res.dist };
}
function zoneCentre(id) {
  const ring = ZONE_POLYGONS[id] || ZONE_POLYGONS.first;
  let x = 0, y = 0;
  ring.forEach(([lon, lat]) => { x += lon; y += lat; });
  return [y / ring.length, x / ring.length];
}
let coMap = null, coMarker = null, coMapEl = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (window.__leafletLoading) return window.__leafletLoading;
  window.__leafletLoading = new Promise((resolve, reject) => {
    if (!document.querySelector('link[data-leaflet]')) {
      const css = document.createElement("link");
      css.rel = "stylesheet"; css.href = "/vendor/leaflet/leaflet.css"; css.dataset.leaflet = "1";
      document.head.appendChild(css);
    }
    const js = document.createElement("script");
    js.src = "/vendor/leaflet/leaflet.js";
    js.onload = () => resolve(window.L);
    js.onerror = reject;
    document.head.appendChild(js);
  });
  return window.__leafletLoading;
}
window.__vitwarGeo = { classify: (lat, lng) => classifyPoint(lat, lng), apply: (z, lat, lng) => applyGeo(z, lat, lng) };
function zoneLabel(id) { return id === "first" ? "التجمع الأول" : id === "fifth" ? "التجمع الخامس" : "برّه نطاقنا"; }
function captureInputs() {
  const co = state.co;
  const g = (id) => { const el = $(id); return el ? el.value.trim() : null; };
  const c = g("#coCafe"); if (c !== null) co.cafe = c;
  const n = g("#coName"); if (n !== null) co.name = n;
  const ph = g("#coPhone"); if (ph !== null) co.phone = ph;
  const a = g("#coAddr"); if (a !== null) co.address = a;
  const nt = g("#coNote"); if (nt !== null) co.note = nt;
  const on = g("#coOrderNote"); if (on !== null) co.orderNote = on;
  const mf = g("#coMethodField"); if (mf !== null) co.methodField = mf;
}
function applyGeo(zoneId, lat, lng, near) {
  const co = state.co;
  captureInputs();
  co.geo = { lat, lng };
  co.geoNear = !!near;
  co.zone = zoneId || "other";
  if (zoneId) co.branchId = zoneId;
  renderOrderbar();
  renderCheckout();
}

/* ---------------- checkout ---------------- */
/* الكافيهات: the owner keeps the list of cafes we deliver to, so the customer
   picks one instead of typing a name that may not match. An empty list puts the
   free-text field back, so the shop is never blocked by it. */
function cafeList() {
  const list = (state.settings || {}).cafes;
  return (Array.isArray(list) ? list : []).filter((c) => c && c.on !== false && String(c.n || "").trim()).map((c) => String(c.n).trim());
}
function cafeFieldHTML() {
  const list = cafeList();
  const cur = String((state.co || {}).cafe || "");
  if (!list.length) {
    return `<div class="field"><label>اسم الكافيه</label><input id="coCafe" value="${esc(cur)}" placeholder="اسم الكافيه اللي بنوصّل له"></div>`;
  }
  const opts = list.map((n) => `<option value="${esc(n)}" ${n === cur ? "selected" : ""}>${esc(n)}</option>`).join("");
  return `<div class="field"><label>اسم الكافيه</label>
    <select id="coCafe"><option value="">اختار الكافيه</option>${opts}</select></div>`;
}
async function initCoMap() {
  const el = $("#coMap");
  if (!el) return;
  const co = state.co;
  if (!el.dataset.ready) el.innerHTML = `<div class="mapbox__load"><i></i>بنحمّل الخريطة…</div>`;
  let L;
  try { L = await loadLeaflet(); } catch (e) {
    el.innerHTML = `<div class="mapbox__fail">الخريطة مش راضية تفتح. جرّب تحديث الصفحة، أو استلم من الفرع.<br><button type="button" class="btn btn--line btn--sm" id="mapPickup">استلام من الفرع</button></div>`;
    const mp = $("#mapPickup");
    if (mp) mp.onclick = () => { co.type = "pickup"; renderCheckout(); };
    return;
  }
  el.dataset.ready = "1";
  if (!$("#coMap")) return;
  if (coMap && coMapEl !== el) { try { coMap.remove(); } catch (e) {} coMap = null; coMarker = null; }
  const start = co.geo ? [co.geo.lat, co.geo.lng] : zoneCentre(co.branchId === "fifth" ? "fifth" : "first");
  if (!coMap) {
    coMapEl = el;
    coMap = L.map(el, { zoomControl: false, attributionControl: true, scrollWheelZoom: false }).setView(start, 12);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }).addTo(coMap);
    Object.entries(ZONE_POLYGONS).forEach(([id, ring]) => {
      L.polygon(ring.map(([lon, lat]) => [lat, lon]), {
        color: id === "first" ? "#F0B75E" : "#8C1B36", weight: 2, fillOpacity: 0.10, interactive: false
      }).addTo(coMap);
    });
    coMarker = L.marker(start, { draggable: true }).addTo(coMap);
    coMarker.on("dragend", () => {
      const p = coMarker.getLatLng();
      const r = classifyPoint(p.lat, p.lng);
      applyGeo(r.zone, p.lat, p.lng, r.near);
    });
    coMap.on("click", (e) => {
      coMarker.setLatLng(e.latlng);
      const r = classifyPoint(e.latlng.lat, e.latlng.lng);
      applyGeo(r.zone, e.latlng.lat, e.latlng.lng, r.near);
    });
  } else {
    coMap.invalidateSize();
    coMarker.setLatLng(start);
  }
  const locate = $("#coLocate");
  if (locate) locate.onclick = () => {
    if (!navigator.geolocation) return toast("جهازك مش بيدعم تحديد الموقع");
    locate.disabled = true;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        locate.disabled = false;
        const { latitude, longitude } = pos.coords;
        coMarker.setLatLng([latitude, longitude]);
        coMap.setView([latitude, longitude], 15);
        const r = classifyPoint(latitude, longitude);
        applyGeo(r.zone, latitude, longitude, r.near);
      },
      () => { locate.disabled = false; toast("مش عارفين نحدد موقعك، حرّك الدبوس بإيدك"); },
      { timeout: 8000, maximumAge: 60000 }
    );
  };
}

function renderCheckout() {
  const co = state.co;
  const step = co.step;
  if (!orderMethods()[state.co.type] && !methodById(state.co.type)) state.co.type = firstMethod();
  $("#coTitle").textContent = step === 1 ? (state.co.type === "pickup" ? t("الاستلام من الفرع") : state.co.type === "cafe" ? t("توصيل كافيه") : t("التوصيل والفرع")) : step === 2 ? t("بياناتك") : t("الدفع والتأكيد");
  const stepsBar = `<div class="steps">${[1, 2, 3].map(i => `<i class="${i <= step ? "on" : ""}"></i>`).join("")}</div>`;

  let body = "", foot = "";

  if (step === 1) {
    const bn = branchName(co.branchId);
    const zone = co.zone || co.branchId;
    /* A café order has two ways to say where it goes: the café the customer
       picked, or a pin on the map. Either one is enough — the café's own
       address is the destination, so the pin stops being mandatory for it.
       Delivery keeps the pin as a hard requirement, and pickup never had one. */
    const cafePick = co.type === "cafe" && !!(co.cafe || "").trim();
    const needsZone = co.type === "delivery" || co.type === "cafe";
    const hasPin = !!co.geo;
    const outOther = hasPin && co.zone === "other";
    const noPin = needsZone && !hasPin && !cafePick;
    const out = needsZone && (!hasPin || co.zone === "other") && !cafePick;
    body = `${stepsBar}
      <div class="field"><label>${t("الفرع")}</label>
        <div class="branchpick">
          ${liveBranches().filter(b => !isShut(b)).map(b => `
            <button class="branchpick__one ${co.branchId === b.id ? "on" : ""}" data-branch="${esc(b.id)}">
              <b>${esc(bName(b))}</b>
              <span>${L("بنوصّل كل", "We deliver across")} ${esc(bName(b))}</span>
              <em dir="ltr">${esc(b.phone || branchPhone(b.id))}</em>
            </button>`).join("")}
        </div>
      </div>
      <div class="field"><label>${t("نوع الطلب")}</label>
        <div class="seg" style="grid-template-columns:repeat(auto-fit,minmax(0,1fr))">
          ${orderMethods().delivery ? `<button data-type="delivery" class="${co.type === "delivery" ? "on" : ""}">
            <svg viewBox="0 0 24 24"><path d="M3 7h11v9H3z"/><path d="M14 10h4l3 3v3h-7z"/><circle cx="6.5" cy="18.5" r="1.6"/><circle cx="17.5" cy="18.5" r="1.6"/></svg>${t("توصيل")}</button>` : ""}
          ${orderMethods().pickup ? `<button data-type="pickup" class="${co.type === "pickup" ? "on" : ""}">
            <svg viewBox="0 0 24 24"><path d="M6 8h12l-1 12H7z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>${t("استلام")}</button>` : ""}
          ${orderMethods().cafe ? `<button data-type="cafe" class="${co.type === "cafe" ? "on" : ""}">
            <svg viewBox="0 0 24 24"><path d="M4 8h12v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z"/><path d="M16 9h2a2 2 0 0 1 0 4h-2"/><path d="M4 21h14"/></svg>${t("كافيه")}</button>` : ""}
          ${customMethods().map((m) => `<button data-type="${esc(m.id)}" class="${co.type === m.id ? "on" : ""}">${esc((m.emoji ? m.emoji + " " : "") + (isEN() ? (m.nameEn || m.name) : m.name))}</button>`).join("")}
        </div>
      </div>
      ${co.type === "cafe" ? cafeFieldHTML() : ""}
      ${(() => { const m = methodById(co.type); return m && m.field ? `<div class="field"><label>${esc(isEN() ? (m.fieldEn || m.field) : m.field)}</label><input id="coMethodField" value="${esc(co.methodField || "")}" placeholder="${esc(isEN() ? (m.fieldEn || m.field) : m.field)}"></div>` : ""; })()}
      ${branchStatus(co.branchId) === "busy" ? `<div class="note note--busy">${L("الفرع مشغول شوية دلوقتي — طلبك بيتسجل وبيتنفّذ أول ما يفضى، وهنكلّمك لو اتأخر.", "The branch is a little busy right now - your order is taken and made as soon as it clears, and we call you if it runs late.")}</div>` : ""}

      ${co.type === "cafe" ? `<div class="note">${L("اختار الكافيه أو حدّد مكانك على الخريطة — واحد منهم كفاية، والكافيه هو عنوان التوصيل.", "Pick the café or drop your pin on the map - either one is enough, and the café is the delivery address.")}</div>` : ""}
      ${needsZone ? `
        <div class="field"><label>${co.type === "cafe" ? t("موقعك على الخريطة (اختياري لو اخترت كافيه)") : t("موقعك على الخريطة")}</label>
          <div class="mapbox">
            <div id="coMap" class="mapbox__canvas"></div>
            <div class="mapbox__bar">
              <span id="coMapMsg" class="mapbox__msg">${co.geo ? (co.zone === "other" ? "إنت برّه نطاق التوصيل" : co.geoNear ? `إنت قريب من حدود ${esc(zoneLabel(co.zone))}، اتأكد إن الدبوس على مكانك` : `إنت في ${esc(zoneLabel(co.zone))}`) : "حرّك الدبوس على مكانك بالظبط"}</span>
              <button type="button" class="mapbox__loc" id="coLocate">${t("حدد موقعي")}</button>
            </div>
          </div>
        </div>` : ""}
      ${noPin ? `
        <div class="oops">
          <div class="oops__t">${L("حدّد مكانك على الخريطة", "Drop your pin on the map")}</div>
          <div class="oops__p">${L("التوصيل محتاج مكانك بالظبط على الخريطة عشان يوصلك صح. حرّك الدبوس أو دوس \"حدد موقعي\".", "Delivery needs your exact spot on the map so it reaches you right. Move the pin, or tap \"Find my location\".")}</div>
          <div class="oops__acts">
            ${orderMethods().pickup ? `<button class="btn btn--line" data-type="pickup">${t("أو استلم من الفرع")}</button>` : ""}
          </div>
        </div>` : outOther ? `
        <div class="oops">
          <div class="oops__t">${L("برّه نطاق التوصيل", "Outside the delivery area")}</div>
          <div class="oops__p">${L(`إحنا بنوصّل ${esc(openBranchNames())} بس. لو حابب، اطلب استلام من الفرع أو كلّمنا.`, `We deliver ${esc(openBranchNames())} only. If you like, pick up from the branch or call us.`)}</div>
          <div class="oops__acts">
            <a class="btn btn--line" href="tel:${esc(branchPhone(co.branchId))}">كلّم الفرع · <b dir="ltr">${esc(branchPhone(co.branchId))}</b></a>
            ${orderMethods().pickup ? `<button class="btn btn--line" data-type="pickup">${t("استلام من الفرع")}</button>` : ""}
          </div>
        </div>` : `
        ${co.type === "delivery" ? `<div class="note">${L(`التوصيل داخل ${esc(bn)} بس، وبيوصل في حدود ٣٠ دقيقة.`, `Delivery inside ${esc(bn)} only, and it arrives in about 30 minutes.`)}</div>` : ""}`}
      ${co.type === "pickup" ? `<div class="note">${L(`هتستلم من فرع ${esc(bn)}`, `You pick up from ${esc(bn)}`)} · <b dir="ltr">${esc(branchPhone(co.branchId))}</b></div>` : ""}
      ${co.type === "pickup" ? `<div class="field"><label>هتستلم إمتى؟</label>
        <div class="seg" style="grid-template-columns:1fr 1fr 1fr">
          ${[15, 30, 60].map(m => `<button type="button" data-pickup="${m}" class="${(Number(co.pickupIn) || 30) === m ? "on" : ""}">${m} دقيقة</button>`).join("")}
        </div>
        <div class="note">بنبدأ نحضّره قبل ميعاد الاستلام، فاختار الوقت اللي يناسبك.</div>
      </div>` : ""}`;
    foot = `<button class="btn btn--maroon btn--block" id="coNext" ${out ? "disabled" : ""}>التالي</button>`;
  }

  if (step === 2) {
    body = `${stepsBar}
      <div class="field"><label>الاسم</label><input id="coName" value="${esc(co.name)}" placeholder="اسمك" autocomplete="name"></div>
      <div class="field"><label>رقم الموبايل</label><input id="coPhone" value="${esc(co.phone)}" placeholder="01xxxxxxxxx" inputmode="tel" dir="ltr" autocomplete="tel"></div>
      ${co.type === "delivery" ? `<div class="field"><label>العنوان</label><textarea id="coAddr" placeholder="الشارع، رقم العمارة، الدور، علامة مميزة">${esc(co.address)}</textarea></div>` : ""}
      <div class="field"><label>${L("تعليقك هنا", "Your Comments here")}</label><textarea id="coNote" placeholder="${L("أي حاجة تحب تقولها للمطبخ (اختياري)", "Anything for the kitchen (optional)")}">${esc(co.note)}</textarea></div>`;
    foot = `<div style="display:flex;gap:10px"><button class="btn btn--line" id="coBack">رجوع</button><button class="btn btn--maroon" style="flex:1" id="coNext">التالي</button></div>`;
  }

  if (step === 3) {
    /* the owner panel writes its payment methods into settings.pay, one object
       per method, and the switch in it means "shows to the customer". This page
       used to read only settings.instapay and settings.instapayLink, so a method
       the owner closed stayed on the checkout for good. Same field names as the
       panel writes, nothing invented: pay.cash.on / .note / .img and
       pay.instapay.on / .note / .img. No pay object yet means both are open,
       which is exactly how the shop behaves today. */
    const payCfg = (state.settings && state.settings.pay) || {};
    const cashCfg = payCfg.cash || {};
    const ipCfg = payCfg.instapay || {};
    const cashOn = cashCfg.on !== false;
    const ipOn = ipCfg.on !== false;
    const open = [cashOn ? "cash" : "", ipOn ? "instapay" : ""].filter(Boolean);
    if (!open.length) open.push("cash");   /* the panel refuses to close both; a stray state still needs a way to pay */
    if (!open.includes(co.payment)) co.payment = open[0];
    const ipHandle = ipCfg.handle || state.settings?.instapay || state.instapay || INSTAPAY.handle;
    const ipLink = ipCfg.link || state.settings?.instapayLink || INSTAPAY.link;
    const branch = state.branches.find(b => b.id === co.branchId) || state.branches[0];
    body = `${stepsBar}
      <div class="field"><label>طريقة الدفع</label>
        <div class="seg" style="grid-template-columns:${open.length > 1 ? "1fr 1fr" : "1fr"}">
          ${cashOn ? `<button data-pay="cash" class="${co.payment === "cash" ? "on" : ""}">كاش</button>` : ""}
          ${ipOn ? `<button data-pay="instapay" class="${co.payment === "instapay" ? "on" : ""}">إنستاباي</button>` : ""}
        </div>
        ${co.payment === "cash" && cashCfg.note ? `<div class="paybox__hint" style="margin-top:10px">${esc(cashCfg.note)}</div>` : ""}
        ${co.payment === "cash" && cashCfg.img ? `<img src="${esc(cashCfg.img)}" alt="" style="display:block;max-width:180px;max-height:180px;margin-top:10px;border-radius:12px">` : ""}
      </div>
      ${co.payment === "instapay" ? `
        <div class="paybox">
          <div class="paybox__amt">حوّل <b>${egp(cartTotal())}</b> على إنستاباي</div>
          <div class="paybox__handle">
            <b dir="ltr">${esc(ipHandle)}</b>
            <button type="button" class="paybox__copy" id="copyIp">انسخ</button>
          </div>
          ${ipLink ? `<a class="btn btn--gold btn--block paybox__go" href="${esc(ipLink)}" target="_blank" rel="noopener">افتح لينك الدفع</a>` : ""}
          ${ipCfg.img ? `<img src="${esc(ipCfg.img)}" alt="" style="display:block;max-width:180px;max-height:180px;margin:8px auto;border-radius:12px">` : ""}
          ${ipCfg.note ? `<div class="paybox__hint">${esc(ipCfg.note)}</div>` : ""}
          <div class="paybox__hint">بعد التحويل ارفع صورة التحويل تحت. لو حوّلت من رقم تاني، اكتب المرجع.</div>
        </div>
        <div class="field"><label>رقم عملية التحويل (اختياري)</label>
          <input id="coRef" value="${esc(co.ref || "")}" dir="ltr" inputmode="text" placeholder="الرقم اللي ظهرلك في إنستاباي"></div>
        <div class="field"><label>صورة التحويل</label>
          <label class="filepick" for="coProof">
            <input type="file" id="coProof" accept="image/*" class="filepick__in">
            <span class="filepick__txt" id="coProofName">${co.proof ? "الصورة اتضافت ✓" : "اختار صورة من جهازك"}</span>
          </label>
          <div class="paybox__hint" id="coProofState">${co.proof ? "" : "تقدر ترفعها بعد الطلب كمان لو حبيت"}</div>
        </div>` : ""}
      <div class="sum" style="margin-top:8px">
        ${state.cart.map(c => `<div class="sum__row"><span>${c.qty}× ${esc(c.name)} ${realSize(c) ? `<small>(${esc(realSize(c))})</small>` : ""}${[c.choices, extraText(c.extras)].filter(Boolean).length ? `<br><small>${esc([c.choices, extraText(c.extras)].filter(Boolean).join(" · "))}</small>` : ""}</span><b>${egp(c.unit * c.qty)}</b></div>`).join("")}
        ${state.co && state.co.type === "delivery" ? `<div class="sum__row"><span>رسوم التوصيل</span><b>${egp(deliveryFee())}</b></div>` : ""}
        <div class="sum__row sum__row--total"><span>الإجمالي</span><b>${egp(orderTotal())}</b></div>
      </div>
      <div class="note" style="margin-top:12px">
        ${esc(co.type === "delivery" ? "توصيل" : co.type === "pickup" ? "استلام من الفرع" : "توصيل لكافيه")} · ${esc(branch?.ar || "")}${co.type === "pickup" ? ` · استلام بعد ${Number(co.pickupIn) || 30} دقيقة` : ""}
        ${co.type === "delivery" && co.address ? `<br>${esc(co.address)}` : ""}
      </div>`;
    foot = `<div style="display:flex;gap:10px"><button class="btn btn--line" id="coBack">رجوع</button><button class="btn btn--gold" style="flex:1" id="coPlace">أكّد الطلب · ${egp(cartTotal())}</button></div>`;
  }

  $("#coBody").innerHTML = body;
  $("#coFoot").innerHTML = foot;

  $$("#coBody [data-pickup]").forEach(b => b.onclick = () => {
    co.pickupIn = Number(b.dataset.pickup) || 30;
    renderCheckout();
  });
  $$("#coBody [data-type]").forEach(b => b.onclick = () => {
    captureInputs();
    co.type = b.dataset.type;
    if (co.type === "pickup") co.zone = co.branchId;
    renderCheckout();
  });
  $$("#coBody [data-zone]").forEach(b => b.onclick = () => { co.zone = b.dataset.zone; renderCheckout(); });
  $$("#coBody [data-switch]").forEach(b => b.onclick = () => { co.branchId = b.dataset.switch; co.zone = b.dataset.switch; renderOrderbar(); renderCheckout(); });
  $$("#coBody [data-branch]").forEach(b => b.onclick = () => { co.branchId = b.dataset.branch; renderCheckout(); });
  $$("#coBody [data-pay]").forEach(b => b.onclick = () => { co.payment = b.dataset.pay; renderCheckout(); });
  /* Picking a café is a decision, not a draft: the choice has to reach co.cafe
     the moment it changes, or the location requirement stays switched on until
     some other field is edited. */
  const cafeSel = $("#coCafe");
  if (cafeSel) cafeSel.onchange = () => { co.cafe = cafeSel.value.trim(); renderCheckout(); };
  const next = $("#coNext"), back = $("#coBack");
  if (next) next.onclick = () => {
    if (step === 1) {
      if (co.type === "cafe") co.cafe = $("#coCafe")?.value.trim() || co.cafe;
      if (co.type === "cafe" && !co.cafe) return toast("اكتب اسم الكافيه");
      co.step = 2; renderCheckout(); return;
    }
    if (step === 2) {
      co.name = $("#coName").value.trim();
      co.phone = $("#coPhone").value.trim();
      co.address = $("#coAddr")?.value.trim() || co.address;
      co.note = $("#coNote")?.value.trim() || "";
      if (co.name.length < 2) return toast("اكتب اسمك");
      if (!/^01[0-9]{9}$/.test(co.phone.replace(/\D/g, ""))) return toast("رقم الموبايل مش مظبوط");
      if (co.type === "delivery" && co.address.length < 6) return toast("اكتب عنوان التوصيل");
      co.step = 3; renderCheckout(); return;
    }
  };
  if (back) back.onclick = () => { co.step = Math.max(1, step - 1); renderCheckout(); };

  const proofInput = $("#coProof");
  if (proofInput) proofInput.onchange = async () => {
    const f = proofInput.files[0];
    if (!f) return;
    co.proof = await shrinkImage(f);
    const st = $("#coProofState"), nm = $("#coProofName");
    if (nm) nm.textContent = co.proof ? "الصورة اتضافت ✓" : (f ? f.name : "اختار صورة من جهازك");
    if (st) st.textContent = co.proof ? "" : "الصورة مش مقروءة، جرّب صورة تانية";
    toast(co.proof ? "الصورة اتضافت" : "الصورة مش مقروءة");
  };
  const copyIp = $("#copyIp");
  if (copyIp) copyIp.onclick = async () => {
    const h = state.settings?.instapay || state.instapay || INSTAPAY.handle;
    try { await navigator.clipboard.writeText(h); toast("اتنسخ: " + h); }
    catch { toast(h); }
  };
  const refIn = $("#coRef");
  if (refIn) refIn.oninput = () => { co.ref = refIn.value.trim(); };

  initCoMap();

  const place = $("#coPlace");
  if (place) place.onclick = submitOrder;
}

function shrinkImage(file, max = 1100, q = 0.72) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL("image/jpeg", q));
    };
    img.onerror = () => resolve(null);
    img.src = URL.createObjectURL(file);
  });
}

/* an order needs an account; browsing, the menu and the cart never do */
function hasAccount() {
  const u = FB.auth.currentUser;
  return !!(u && !u.isAnonymous);
}

/* ---------------- branch alerts ----------------
   A new order is announced in the branch's Telegram chats. The bot token is
   never in the page: this only asks the site's own server route to send, and
   the branch panel decides which chats receive it. A branch with no chats set
   simply gets no message, so an unconfigured branch is quiet, not broken. */
function tgOrderText(o, branch) {
  const L = [];
  L.push(`طلب جديد #${o.num}`);
  L.push(`الفرع: ${branch.ar}`);
  L.push(`النوع: ${o.type === "pickup" ? `استلام بعد ${o.pickupIn || 30} دقيقة` : o.type === "cafe" ? "توصيل كافيه" : "توصيل"}`);
  L.push(`الاسم: ${o.customer.name}`);
  L.push(`الموبايل: ${o.customer.phone}`);
  if (o.customer.address) L.push(`العنوان: ${o.customer.address}`);
  if (o.customer.cafe) L.push(`الكافيه: ${o.customer.cafe}`);
  if (o.geo && o.geo.lat != null && o.geo.lng != null && o.type !== "pickup") {
    L.push(`الموقع: https://maps.google.com/?q=${o.geo.lat},${o.geo.lng}`);
  }
  L.push(`الدفع: ${o.payment === "instapay" ? "إنستاباي" : "كاش"}${o.payRef ? ` · ${o.payRef}` : ""}`);
  if (o.orderNote) L.push(`ملاحظات: ${o.orderNote}`);
  if (o.customer.note) L.push(`ملاحظة: ${o.customer.note}`);
  L.push("");
  /* every line the way the kitchen ticket prints it: what it is, the size, the
     presentation (ساندوتش / طبق - mandatory at checkout, and without it the
     branch cannot know what to make), and each extra with its price */
  const money = (n) => {
    const v = Number(n) || 0;
    return v ? ` +${v}` : "";
  };
  for (const it of o.items) {
    const bits = [];
    /* one size means the size says nothing the customer chose - the presentation
       is the real choice, so a single-size line carries no size at all */
    if (it.sizeLabel && it.sizeCount !== 1) bits.push(it.sizeLabel);
    const chosen = Array.isArray(it.choiceItems) && it.choiceItems.length
      ? it.choiceItems.map(c => `${c.n}${money(c.p)}`).join(" · ")
      : (it.choices || "");
    if (chosen) bits.push(chosen);
    const ex = Array.isArray(it.extraItems) && it.extraItems.length
      ? it.extraItems.map(e => `${e.n}${money(e.p)}`).join(" · ")
      : (it.extras || "");
    let row = `${it.qty}x ${it.name}`;
    if (bits.length) row += ` — ${bits.join(" · ")}`;
    if (ex) row += ` — إضافات: ${ex}`;
    if (it.isOffer && Array.isArray(it.parts) && it.parts.length) {
      row += ` — العرض فيه: ${it.parts.map(p => `${p.ar}${p.sizeLabel ? ` (${p.sizeLabel})` : ""}`).join(" · ")}`;
    }
    row += ` — ${it.line}`;
    L.push(row);
  }
  L.push(`الإجمالي: ${o.total}`);
  return L.join("\n");
}
async function alertBranch(o, branch) {
  const chats = []
    .concat(Array.isArray(branch.tgChats) ? branch.tgChats : [])
    .concat(Array.isArray(branch.tgShared) ? branch.tgShared : [])
    .map(x => String(x || "").trim()).filter(Boolean)
    .filter((x, i, a) => a.indexOf(x) === i);
  if (!chats.length) return;
  try {
    const tk = await FB.token();
    await fetch("/api/tg", {
      method: "POST",
      headers: { "content-type": "application/json", ...(tk ? { authorization: "Bearer " + tk } : {}) },
      body: JSON.stringify({
        branchId: branch.id,
        chats,
        text: tgOrderText(o, branch),
        photo: o.payment === "instapay" ? (o.proof || "") : "",
        caption: `تحويل طلب #${o.num}`,
      }),
    });
  } catch (e) { /* the order is placed; a quiet alert must never fail it */ }
}

async function submitOrder() {
  const co = state.co;
  const btn = $("#coPlace");
  /* ordering never needs an account: anyone can place an order, and an account
     only adds the profile details and the order history */
  btn.disabled = true; btn.textContent = "بنسجّل طلبك…";
  const branch = state.branches.find(b => b.id === co.branchId) || state.branches[0];
  const placedTotal = orderTotal();
  try {
    const { id, num } = await FB.placeOrder({
      branchId: branch.id,
      branchName: branch.ar,
      type: co.type,
      methodName: methodName(co.type) || "",
      methodField: co.methodField || "",
      pickupIn: co.type === "pickup" ? (Number(co.pickupIn) || 30) : 0,
      zone: co.zone,
      geo: co.geo || null,
      customer: { name: co.name, phone: co.phone, address: co.address, cafe: co.cafe, note: co.note },
      items: state.cart.map(c => ({ id: c.id, name: c.name, en: c.en || "", isOffer: !!c.isOffer, parts: c.parts || null, pct: c.pct || 0, size: c.size, sizeLabel: c.sizeLabel, choices: c.choices, extras: c.extras, qty: c.qty, unit: c.unit, line: c.unit * c.qty, sizeCount: ((state.items.find(i => i.id === c.id) || {}).sizes || []).length, choiceItems: c.choiceItems || null })),
      subtotal: cartTotal(),
      total: placedTotal,
      payment: co.payment,
      payRef: co.payment === "instapay" ? (co.ref || "") : "",
      proof: co.proof || null,
      orderNote: co.orderNote || "",
      queued: branchStatus(branch.id) === "busy"
    });
    alertBranch({ num, type: co.type, pickupIn: Number(co.pickupIn) || 0, customer: { name: co.name, phone: co.phone, address: co.address, cafe: co.cafe, note: co.note }, orderNote: co.orderNote || "", items: state.cart.map(c => ({
      qty: c.qty, name: c.name, sizeLabel: c.sizeLabel,
      /* a waffle is one size and the only real choice is the presentation; a
         tagine has صغير and كبير. The message shows the size only when the item
         itself has more than one, so this stays right when he adds an item */
      sizeCount: ((state.items.find(i => i.id === c.id) || {}).sizes || []).length,
      choices: c.choices || "", choiceItems: c.choiceItems || null,
      extras: c.extras || "", extraItems: c.extraItems || null,
      parts: c.parts || null, isOffer: !!c.isOffer,
      line: c.unit * c.qty
    })), total: placedTotal, payment: co.payment, payRef: co.ref || "", proof: co.proof || "", geo: co.geo || null }, branch);
    FB.notifyOrder("order_new", id).catch(() => {});
    const snap = state.cart.map(c => ({ id: c.id, name: c.name, size: c.size, sizeLabel: c.sizeLabel,
      qty: c.qty, unit: c.unit, extras: c.extras || "", choices: c.choices || "" }));
    state.cart = []; saveCart(); renderCart();
    state.contact = { name: co.name, phone: co.phone };
    try { localStorage.setItem("vitwar_contact", JSON.stringify(state.contact)); } catch {}
    /* the address they just used is the one they will want next time; they can
       still edit it in the field, and an order for pickup does not overwrite a
       delivery address with an empty one */
    try {
      if (co.type === "delivery" && co.address.trim().length >= 6) {
        localStorage.setItem("vitwar_addr", co.address.trim());
      }
    } catch {}
    state.lastOrder = { id, num };
    recordOrder({ id, num, total: placedTotal, at: Date.now() });
    localStorage.setItem("vitwar_last_order", JSON.stringify({ id, num, phone: co.phone, at: Date.now(),
      branchId: branch.id, branchName: branch.ar, total: placedTotal, items: snap }));
    showQuickFab();
    showTracking(id);
    co.step = 1;
  } catch (e) {
    console.error(e);
    toast("حصلت مشكلة، جرّب تاني");
    btn.disabled = false; btn.textContent = `أكّد الطلب · ${egp(cartTotal())}`;
  }
}

/* ---------------- tracking ---------------- */
let unsubTrack = null;
/* A guest's order cannot be watched: the rules will not let their device hold a
   listener on someone else's document. When the lookup came back from the server
   route we draw it straight away and re-ask the route on a slow interval, so the
   stage line still moves without a subscription. */
let trackPoll = null, trackPollStop = 0;
/* true while the sheet is drawing an order that came from the server route, not
   from a document this device is allowed to read: no proof upload there */
let trackPre = false;
/* the phone the customer typed to find a guest order: the tracking route does
   not send it back, and the screen still has to name the order's number */
let trackPhone = "";
function stopTrackPoll() { if (trackPoll) { clearInterval(trackPoll); trackPoll = null; } }
function startTrackPoll(num, phone) {
  stopTrackPoll();
  trackPollStop = Date.now() + 30 * 60 * 1000;
  trackPoll = setInterval(async () => {
    if (Date.now() > trackPollStop) return stopTrackPoll();
    const o = await FB.findOrder(num, phone).catch(() => null);
    if (o) renderTrack(o);
  }, 20000);
}

function showTracking(orderId, preload, phone) {
  if (unsubTrack) unsubTrack();
  stopTrackPoll();
  trackPhone = String(phone || "");
  openSheet("trackSheet");
  trackPre = !!(preload && phone);
  if (preload && phone) { renderTrack(preload); startTrackPoll(preload.num, phone); return; }
  $("#trackBody").innerHTML = `<div class="empty"><b>بنحمّل طلبك…</b></div>`;
  unsubTrack = FB.watchOrder(orderId, (o) => renderTrack(o));
}

function renderTrack(o) {
  markOrderSeen(o);
  /* the shop can remove an order; the customer is told plainly rather than
     watching a stage line that will never move */
  if (o.status === "deleted") {
    $("#trackBody").innerHTML = `<div class="empty">
      <b>الطلب #${esc(o.num)} اتلغى</b>
      <p>الفرع مسح الطلب ده. لو محتاج تعرف السبب أو تحط طلب تاني، كلّمنا على الواتساب أو اطلب من المنيو.</p>
    </div>`;
    $("#trackFoot").innerHTML = `<div style="display:flex;gap:8px">
      <a class="btn btn--line" style="flex:1" href="https://wa.me/${esc(waNumber((state.branches.find(b => b.id === o.branchId) || {}).phone || "01066403999"))}" target="_blank" rel="noopener">واتساب</a>
      <button class="btn btn--maroon" style="flex:1" data-close>تمام</button></div>`;
    const done = $("#trackFoot [data-close]");
    if (done) done.onclick = closeAll;
    return;
  }
  const st = FB.STATUS[o.status] || FB.STATUS.new;
  const autoSec = Number((state.settings || {}).autoAcceptSec) || 0;
  /* the six steps the customer app draws, always all six: a pickup order still
     ends at "تم التسليم", and hiding a step made the line look short rather
     than early */
  const flow = FB.FLOW;
  const idx = flow.indexOf(o.status);
  const steps = flow.map((s, i) => `
    <li class="${i < idx ? "done" : i === idx ? "now" : ""}">
      <i aria-hidden="true"></i><span>${FB.STATUS[s].ar}</span>
    </li>`).join("");
  const branchName = o.branchName || ((state.branches.find(b => b.id === o.branchId) || {}).ar || "");
  const typeAr = o.type === "pickup" ? "استلام من الفرع" : o.type === "cafe" ? "توصيل كافيه" : "توصيل";
  const payAr = o.payment === "instapay" ? "إنستاباي" : o.payment === "cash" ? "كاش" : "";
  /* the name and the phone the order was placed with. A guest's order comes
     back from the tracking route without either on purpose, so the phone the
     customer just typed and the name this device kept are what fill the block;
     a row with nothing to say is left out rather than drawn empty. */
  const nm = String((o.customer && o.customer.name) || (state.contact && state.contact.name) || "").trim();
  const ph = String((o.customer && o.customer.phone) || trackPhone || "").trim();
  const lineSub = (i) => {
    const bits = [];
    const size = String(i.sizeLabel || "").trim();
    const chosen = String(i.choices || "").trim();
    if (chosen) bits.push(chosen);
    else if (size) bits.push(size);
    return bits.join(" · ");
  };

  $("#trackBody").innerHTML = `
    <div class="tk">
      <div class="tk__head">
        ${payAr ? `<span class="tk__pay">${payAr}</span>` : `<span></span>`}
        <div class="tk__id">
          <div class="tk__num">#${o.num}</div>
          <div class="tk__status"><i></i>${st.ar}</div>
        </div>
      </div>
      ${o.status === "new" && autoSec > 0 ? `<div class="tk__auto" id="tkAuto">
        <div class="tk__autoTxt">بيتم تأكيد طلبك خلال <b id="tkAutoN">${autoSec}</b> ثانية</div>
        <div class="tk__autoTrack"><i id="tkAutoBar"></i></div>
      </div>` : ""}

      <section class="tk__card">
        <div class="tk__chips">
          <span class="tk__chip tk__chip--on">${typeAr}</span>
          ${branchName ? `<span class="tk__chip">${esc(branchName)}</span>` : ""}
        </div>
        ${(nm || ph) ? `<dl class="tk__rows">
          ${nm ? `<div><dt>الاسم</dt><dd>${esc(nm)}</dd></div>` : ""}
          ${ph ? `<div><dt>الموبايل</dt><dd dir="ltr">${esc(ph)}</dd></div>` : ""}
        </dl>` : ""}
      </section>

      <section class="tk__card">
        ${(o.items || []).map(i => `<div class="tk__item">
          <span class="tk__qty">${i.qty}</span>
          <div class="tk__itxt"><b>${esc(i.name)}</b>${lineSub(i) ? `<small>${esc(lineSub(i))}</small>` : ""}</div>
          <span class="tk__price">${egp(i.line)}</span>
        </div>`).join("")}
        <div class="tk__sep"></div>
        <div class="tk__row"><span>المجموع</span><b>${egp(o.subtotal != null ? o.subtotal : o.total)}</b></div>
        <div class="tk__row tk__row--total"><span>الإجمالي</span><b>${egp(o.total)}</b></div>
        ${o.payment === "instapay" ? `<div class="tk__row"><span>حالة الدفع</span><b>${
          !(o.proof || o.hasProof) ? "مستني تحويلك" : (o.status === "new" ? "التحويل وصل · الفرع بيراجعه" : "الدفع اتأكد")
        }</b></div>` : ""}
      </section>

      <section class="tk__card">
        <ol class="tk__flow" style="--p:${flow.length > 1 ? (Math.max(0, idx) / (flow.length - 1)).toFixed(3) : 0}">${steps}</ol>
      </section>
    </div>
    ${o.payment === "instapay" && !(o.proof || o.hasProof) && !trackPre ? `<div class="note" style="margin-top:12px">ارفع صورة التحويل عشان الفرع يبدأ التحضير.</div>
      <div class="field" style="margin-top:10px"><input type="file" id="proofNow" accept="image/*"></div>` : ""}
    ${(o.proof || o.hasProof) ? `<div class="note" style="margin-top:12px">صورة التحويل وصلت ✓</div>` : ""}
    ${o.orderNote ? `<div class="note" style="margin-top:12px">ملاحظة الفرع: ${esc(o.orderNote)}</div>` : ""}
    ${o.status === "rejected" ? `<div class="note" style="margin-top:14px;border-color:#A81E2B33;background:#A81E2B0F">الطلب اترفض${o.rejectReason ? `: ${esc(o.rejectReason)}` : ""}. كلّمنا لو محتاج توضيح.</div>` : ""}
    `;

  $("#trackFoot").innerHTML = `
    <div style="display:flex;gap:8px">
      <a class="btn btn--line" style="flex:1" href="tel:${esc((state.branches.find(b => b.id === o.branchId) || {}).phone || "01066403999")}">كلّم الفرع</a>
      <button class="btn btn--maroon" style="flex:1.2" id="tkReceipt">الفاتورة</button>
      <button class="btn btn--line" style="flex:.8" data-close>تم</button>
    </div>`;
  $("#trackFoot [data-close]").onclick = closeAll;
  /* the customer's own receipt is the priced page, not the two-page document:
     the kitchen ticket is the branch's copy and carries no money on it, and it
     was the first thing the customer saw when this opened "both" */
  /* the invoice is two choices now, in the shape of the install prompt: print
     it, or take it as a PDF. Both draw the same customer copy. */
  $("#tkReceipt").onclick = () => {
    const opts = { branches: state.branches, settings: state.settings || {} };
    openSheet("rcptSheet");
    const pBtn = $("#rcptDoPrint"), dBtn = $("#rcptDoPdf");
    if (pBtn) pBtn.onclick = () => { closeAll(); printInvoice(o, opts); };
    if (dBtn) dBtn.onclick = async () => {
      const was = dBtn.innerHTML;
      dBtn.disabled = true; dBtn.textContent = "بنجهّز الملف…";
      try { await saveInvoicePdf(o, opts); closeAll(); }
      catch (e) { dBtn.innerHTML = was; toast("الملف مجهزش، جرّب تاني"); }
      finally { dBtn.disabled = false; if (dBtn.textContent === "بنجهّز الملف…") dBtn.innerHTML = was; }
    };
  };

  /* The customer watches the window run out, and the sheet asks the order for
     its stage while it waits, so the moment the branch accepts it the steps
     move without them having to pull the page down. */
  clearInterval(trackTimer); clearInterval(trackPoll);
  const autoBox = $("#tkAuto");
  if (autoBox && autoSec > 0) {
    /* the order's own created time, from the server, plus the shop's window:
       no timer starts when this screen opens */
    const createdMs = o.createdAt
      ? (o.createdAt.toDate ? o.createdAt.toDate().getTime() : (typeof o.createdAt === "number" ? o.createdAt : Date.parse(o.createdAt)))
      : NaN;
    const created = isFinite(createdMs) ? createdMs : serverNow();
    const deadline = created + autoSec * 1000;
    const total = Math.max(1, autoSec * 1000);
    const tick = () => {
      const n = $("#tkAutoN");
      if (!n) { clearInterval(trackTimer); return; }
      const msLeft = Math.max(0, deadline - serverNow());
      const left = Math.ceil(msLeft / 1000);
      n.textContent = left;
      const bar = $("#tkAutoBar");
      if (bar) bar.style.transform = "scaleX(" + (msLeft / total).toFixed(3) + ")";
      if (left === 0) autoBox.innerHTML = "بيتم تأكيد طلبك تلقائيًا";
    };
    tick();
    trackTimer = setInterval(tick, 1000);
    trackPoll = setInterval(async () => {
      try {
        const fresh = await FB.getOrder(o.id);
        if (!fresh) return;
        if (fresh.status !== o.status) {
          clearInterval(trackTimer); clearInterval(trackPoll);
          renderTrack(fresh);
        }
      } catch (e) {}
    }, 10000);
  }


  const pn = $("#proofNow");
  if (pn) pn.onchange = async () => {
    const f = pn.files[0]; if (!f) return;
    const data = await shrinkImage(f);
    if (data) { await FB.uploadProof(o.id, data); toast("التحويل اتبعت للفرع"); }
  };
}

/* The device's own orders, newest first. A guest keeps theirs in localStorage
   (fb.js writes it at checkout), so this is the only history a guest has. */
function localOrders() {
  try {
    const a = JSON.parse(localStorage.getItem("vitwar_my_orders") || "[]");
    return Array.isArray(a) ? a.filter((o) => o && o.id) : [];
  } catch (e) { return []; }
}
const ORD_SEEN = "vitwar_orders_seen";
function ordersSeen() {
  try { return JSON.parse(localStorage.getItem(ORD_SEEN) || "{}"); } catch (e) { return {}; }
}
function markOrderSeen(o) {
  if (!o || !o.id) return;
  const s = ordersSeen();
  s[o.id] = o.status || "";
  try { localStorage.setItem(ORD_SEEN, JSON.stringify(s)); } catch (e) {}
  paintOrdersDot();
}
/* the dot on "تتبع طلبك" means a status changed since this device last looked */
async function paintOrdersDot() {
  const dot = $("#ordDot");
  if (!dot) return;
  const mine = localOrders().slice(0, 3);
  if (!mine.length) { dot.hidden = true; return; }
  const seen = ordersSeen();
  let fresh = false;
  for (const m of mine) {
    try {
      const o = m.phone ? await FB.findOrder(m.num, m.phone) : await FB.getOrder(m.id);
      if (!o) continue;
      if (seen[o.id] !== (o.status || "")) { fresh = true; break; }
    } catch (e) {}
  }
  dot.hidden = !fresh;
}

async function openTrackLookup() {
  openSheet("trackSheet");
  const mine = localOrders().slice(0, 8);
  $("#trackBody").innerHTML = `
    <div class="acct__sec">طلباتك على الجهاز ده</div>
    <div id="tkList">${mine.length
      ? `<div class="empty"><b>بنحمّل طلباتك…</b></div>`
      : `<div class="empty"><b>مفيش طلبات لسه</b><p>أول ما تطلب من الجهاز ده، طلبك هيظهر هنا وتقدر تشوف هو وصل لفين في أي وقت.</p><button class="btn btn--maroon" type="button" id="tkGoMenu">اتفرج على المنيو</button></div>`}</div>
    <div class="field" style="margin-top:18px"><label>رقم الطلب</label><input id="tkNum" inputmode="numeric" placeholder="مثال 1042"></div>
    <div class="field"><label>رقم الموبايل</label><input id="tkPhone" inputmode="tel" dir="ltr" placeholder="01xxxxxxxxx"></div>
    <div class="note">لو الطلب اتعمل من جهاز تاني، اكتب رقم الطلب والموبايل اللي طلبت بيه.</div>`;
  $("#trackFoot").innerHTML = `<button class="btn btn--maroon btn--block" id="tkGo">افتح الطلب</button>`;
  $("#tkGo").onclick = async () => {
    const num = $("#tkNum").value.trim(), phone = $("#tkPhone").value.trim();
    if (!num || !phone) return toast("اكتب رقم الطلب والموبايل");
    try {
      const o = await FB.findOrder(num, phone);
      if (!o) return toast("مفيش طلب بالبيانات دي");
      showTracking(o.id, o, phone);
    } catch { toast("حصلت مشكلة، جرّب تاني"); }
  };
  const goMenu = $("#tkGoMenu");
  if (goMenu) goMenu.onclick = () => { closeAll(); location.hash = "#menu"; };
  if (!mine.length) return;

  const pre = {};
  const rows = await Promise.all(mine.map(async (m) => {
    let o = null;
    /* a guest cannot read an order document, so the row goes through the
       server route with the number and the phone the device kept at checkout */
    try { o = m.phone ? await FB.findOrder(m.num, m.phone) : await FB.getOrder(m.id); } catch (e) {}
    if (o && o.id) pre[o.id] = o;
    const st = o ? (FB.STATUS[o.status] || FB.STATUS.new).ar : "مش متاح";
    const when = new Date(m.at || Date.now());
    const dateAr = new Intl.DateTimeFormat(isEN() ? "en-GB" : "ar-EG-u-nu-latn", { day: "numeric", month: "short", timeZone: "Africa/Cairo" }).format(when);
    return `<button class="acct__ord" data-tk="${esc(m.id)}" data-num="${esc(m.num)}" data-phone="${esc(m.phone || "")}" type="button">
      <span class="acct__ord-num">#${esc(o ? o.num : m.num)}</span>
      <span class="acct__ord-meta">${esc(dateAr)}${o ? " · " + esc(egp(o.total)) : ""}</span>
      <span class="acct__ord-st">${esc(st)}</span>
    </button>`;
  }));
  const list = $("#tkList");
  if (!list) return;
  list.innerHTML = rows.join("");
  $$("#tkList [data-tk]").forEach((b) => {
    b.onclick = () => {
      /* an order this device placed before it kept the phone: ask for the phone
         and put the number in the field, rather than a row that does nothing */
      if (!b.dataset.phone) {
        const numEl = $("#tkNum"), phoneEl = $("#tkPhone");
        if (numEl) numEl.value = b.dataset.num || "";
        if (phoneEl) { phoneEl.focus({ preventScroll: true }); phoneEl.scrollIntoView({ block: "center" }); }
        return toast("اكتب رقم الموبايل اللي طلبت بيه عشان نفتح الطلب");
      }
      showTracking(b.dataset.tk, pre[b.dataset.tk] || null, b.dataset.phone);
    };
  });
}

/* A pin drawn as SVG, not an emoji: an emoji depends on the phone having a
   colour emoji font and shows as an empty box when it does not. */
const PIN = `<svg class="branch__pin" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2c-3.9 0-7 3.1-7 7 0 5.2 7 13 7 13s7-7.8 7-13c0-3.9-3.1-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z"/></svg>`;

/* ---------------- branches ---------------- */
function renderHeroStats() {
  const n = liveBranches().length;
  const num = $("#statBranches"), lbl = $("#statBranchesLbl");
  if (num && n) num.textContent = String(n);
  if (lbl && n) lbl.textContent = isEN() ? (n === 1 ? "Branch in Tagamoa" : n === 2 ? "Two branches in Tagamoa" : "Branches in Tagamoa") : n === 1 ? "فرع في التجمع" : n === 2 ? "فرعين في التجمع" : "فروع في التجمع";
}

/* The owner's hero background, from the settings document. Empty keeps the
   photograph the site shipped with, so a missing setting never leaves a blank
   hero. A video is muted, loops and never blocks the copy in front of it. */
function applyHeroBackground(settings) {
  const hero = settings && settings.hero;
  const box = document.querySelector(".hero__bg");
  if (!box || !hero || !hero.url) return;
  const url = String(hero.url).replace(/"/g, "");
  if (hero.type === "video") {
    box.innerHTML = `<video src="${esc(url)}" muted loop playsinline autoplay preload="metadata"></video>`;
    const v = box.querySelector("video");
    if (v) { v.muted = true; v.play().catch(() => {}); }
  } else {
    box.innerHTML = `<img src="${esc(url)}" alt="">`;
  }
}

/* The hero says where we deliver, built from the branches that are actually
   open: one name reads "بنوصل X", two read "بنوصل X وY", and a branch that is
   switched off leaves the line by itself. Nobody edits this sentence. */
function heroBranchLine() {
  const names = liveBranches().map((b) => (isEN() ? (b.en || b.ar) : b.ar) || b.name || b.id).filter(Boolean);
  if (!names.length) return "";
  const joined = names.length === 1 ? names[0] : names.slice(0, -1).join(isEN() ? ", " : "، ") + (isEN() ? " and " : " و") + names[names.length - 1];
  return isEN() ? `We deliver in ${joined}` : `بنوصل ${joined}`;
}
function paintHeroBranchLine() {
  const el = document.getElementById("heroDeliv");
  if (!el) return;
  const line = heroBranchLine();
  el.textContent = line;
  el.hidden = !line;
}

function renderBranches(list) {
  renderHeroStats();
  paintHeroBranchLine();
  $("#branchesBox").innerHTML = list.map(b => `
    <div class="branch">
      <h3>${esc(bName(b))}</h3>
      ${mapEmbed(b) ? `<a class="branch__mapframe" href="${esc(mapLink(b))}" target="_blank" rel="noopener" aria-label="${L("افتح موقع الفرع على الخريطة", "Open the branch on the map")}">
        ${mapEmbed(b)}
        <span class="branch__maphint">${L("دوس على الخريطة تفتح في خرائط جوجل", "Tap the map to open Google Maps")}</span>
      </a>` : ""}
      <div class="branch__addr">${PIN}<span>${esc(bAddr(b) || (b.id === "fifth" ? "التجمع الخامس، القاهرة الجديدة" : "التجمع الأول، القاهرة الجديدة"))}</span></div>
      <div class="branch__phone" dir="ltr">${esc(b.phone)}</div>
      <div class="branch__acts">
        <a class="btn btn--maroon" href="tel:${esc(b.phone)}">اتصل</a>
        <a class="btn btn--line" href="https://wa.me/${esc(waNumber(b.phone))}" target="_blank" rel="noopener">واتساب</a>
        <button class="btn btn--line" data-pick="${esc(b.id)}">اطلب من هنا</button>
        ${mapEmbed(b)
          ? `<a class="branch__maplink" href="${esc(mapLink(b))}" target="_blank" rel="noopener">افتح في خرائط جوجل</a>`
          : `<a class="btn btn--line branch__map" href="${esc(mapLink(b))}" target="_blank" rel="noopener">افتح في خرائط جوجل</a>`}
      </div>
    </div>`).join("");
  $$("#branchesBox [data-pick]").forEach(x => x.onclick = () => {
    state.co.branchId = x.dataset.pick;
    document.getElementById("menu").scrollIntoView({ behavior: "smooth" });
  });
  /* the bar is drawn once at boot from the built-in list; when the live list
     arrives it has to be redrawn too, or a branch added from the panel never
     reaches the selector */
  renderOrderbar();
}

/* ---------------- chat ---------------- */
let chatUnsub = null;
let chatThreadUnsub = null;
let chatPushed = false;
/* the chat is a screen, not a card over the menu: it takes the viewport, the
   page behind it stops scrolling, and it puts one entry in the history so the
   phone's back button closes the chat instead of walking out of the site */
function shutChat() {
  const c = $("#chatPanel");
  if (c) c.classList.remove("show");
  unlockPage("chat");
  reconcilePageLock();
}
async function openChat() {
  shutDrawer();
  lockPage("chat");
  $("#chatPanel").classList.add("show");
  if (!chatPushed) {
    try { history.pushState({ vtChat: 1 }, ""); chatPushed = true; } catch (e) {}
  }
  $("#ov").classList.add("show");
  if (!chatUnsub) {
    try {
      const u = await FB.ensureAuth();
      state.uid = u.uid;
      state.chatUid = u.uid;
      chatUnsub = FB.watchChat(u.uid, renderMsgs);
      if (typeof chatThreadUnsub === "function") chatThreadUnsub();
      chatThreadUnsub = FB.watchChatThread(u.uid, (t) => {
        state.chatThread = t || null;
        /* the branch closing the thread reaches the open panel here, not only
           after the next send attempt */
        paintChatLocked(!!(t && t.status === "closed"));
        if (Array.isArray(state.msgs)) renderMsgs(state.msgs);
      });
    } catch { $("#chatMsgs").innerHTML = `<div class="empty"><b>الشات مش متاح دلوقتي</b>كلّمنا على الواتساب</div>`; }
  }
  syncChatGate();
  /* a conversation the branch has closed must say so the moment the panel
     opens: the composer used to look normal, the customer typed, sent, and the
     line vanished with no answer */
  paintChatLocked();
  setTimeout(() => { if ($("#chatId").hidden) $("#chatInput").focus(); }, 300);
}

/* The headset marks a message as coming from support, the same way the orders
   screen marks a support thread. It is a mark, not a control. */
const HEADSET = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="2.5" y="13" width="4.5" height="6.5" rx="2"/><rect x="17" y="13" width="4.5" height="6.5" rx="2"/><path d="M19.2 19.5v.8a2.7 2.7 0 0 1-2.7 2.7H13"/></svg>`;
const QUOTE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 7 4 12l5 5"/><path d="M4 12h9a6 6 0 0 1 6 6v1"/></svg>`;
const PLAY = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>`;
const PAUSE = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="7" y="5" width="3.6" height="14" rx="1"/><rect x="13.4" y="5" width="3.6" height="14" rx="1"/></svg>`;

function mmss(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}

const RX = ["👍", "❤️", "🤗", "❓", "✅", "👋", "🙏"];
const RX_HEART = "❤️";
const SPEAK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6.5 9H3v6h3.5L11 19z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18 6a8.5 8.5 0 0 1 0 12"/></svg>`;
const MIC = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>`;
/* WhatsApp's own two-tick shape in our line weight, and its colours: grey for
   sent and delivered, blue only when a real read wrote the watermark. */
const TICK = `<svg viewBox="0 0 18 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 6.4 4.6 9.6 11 2.6"/><path d="M7.2 6.4 10.3 9.6 16.7 2.6"/></svg>`;
/* one tick for sent: the second checkmark is what the other side's client
   proves, so it is not drawn until there is something to prove */
const TICK_ONE = `<svg viewBox="0 0 18 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 6.4 7.6 9.6 14 2.6"/></svg>`;
const SMILE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M8.6 14.2c.9 1.2 2 1.8 3.4 1.8s2.5-.6 3.4-1.8"/><circle cx="9.2" cy="10" r="1" fill="currentColor" stroke="none"/><circle cx="14.8" cy="10" r="1" fill="currentColor" stroke="none"/></svg>`;

/* the reactions a message carries, grouped, with mine marked */
function rxChips(m, myUid) {
  const r = m.reactions || {};
  const counts = new Map();
  for (const [uid, e] of Object.entries(r)) {
    if (!e || RX.indexOf(e) < 0) continue;
    counts.set(e, (counts.get(e) || 0) + 1);
  }
  if (!counts.size) return "";
  const mine = r[myUid] || null;
  /* a chip we are still flying the emoji onto holds its space in the layout but
     stays invisible, so the bubble never grows mid-travel and nothing shows
     before the emoji gets there */
  const pend = (state.pendingRx || {})[m.id] || null;
  return `<div class="msg__rx">${[...counts.entries()].map(([e, n]) =>
    `<button class="rxchip${e === mine ? " is-mine" : ""}${e === pend ? " is-pending" : ""}" type="button" data-rxemoji="${e}">${e}${n > 1 ? `<b>${n}</b>` : ""}</button>`).join("")}</div>`;
}

/* The pick travels: the emoji lifts out of the popover, arcs, and drops onto
   the message where the chip lands. Transform only, 240ms, and nothing at all
   for anyone who asked the system to reduce motion. */
/* the chip takes over on the frame the emoji lands: the emoji goes, the chip
   appears, no frame where both are on the message */
/* the bubble element is rebuilt on every snapshot, so always look the message
   up again by its id instead of holding the node from the moment of the tap */
function bubbleById(id, fallback) {
  return document.querySelector(`#chatMsgs [data-rxmsg="${id}"]`) || fallback;
}

function revealChip(bubble, emoji, id) {
  if (state.pendingRx) delete state.pendingRx[id];
  const live = bubbleById(id, bubble);
  const chip = [...live.querySelectorAll(".rxchip")]
    .filter((c) => c.textContent.trim().startsWith(emoji)).pop();
  if (chip) chip.classList.remove("is-pending");
  /* floor: nothing in the chat may stay invisible once the flight is over */
  setTimeout(() => document.querySelectorAll("#chatMsgs .rxchip.is-pending")
    .forEach((c) => c.classList.remove("is-pending")), 60);
}

/* reserve the chip's space the moment the tap happens, before the write comes
   back, so the bubble is already the size it will be */
function reserveChip(bubble, emoji) {
  let box = bubble.querySelector(".msg__rx");
  if (!box) {
    box = document.createElement("div");
    box.className = "msg__rx";
    bubble.insertBefore(box, bubble.querySelector("small"));
  }
  const ph = document.createElement("button");
  ph.type = "button";
  ph.className = "rxchip is-pending";
  ph.dataset.rxemoji = emoji;
  ph.textContent = emoji;
  box.appendChild(ph);
  return ph;
}

function flyReaction(fromRect, bubble, emoji, id) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const a = fromRect;
  const cx = a.left + a.width / 2, cy = a.top + a.height / 2;
  const el = document.createElement("div");
  el.className = "rxfly";
  el.textContent = emoji;
  el.style.left = cx + "px";
  el.style.top = cy + "px";
  document.body.appendChild(el);
  const land = (pt) => {
    const dx = pt.x - cx, dy = Math.max(0, pt.y - cy);
    /* a drop, not an arc: every keyframe is at or below the one before it, so
       the emoji never rises above where it started. It lands with a squash
       instead of an overshoot, so the travel stays one way. */
    /* a fall, not an ease: y follows t^2 so it starts slow and arrives fast,
       the impact frame squashes it, and the last frame is already the chip */
    const T = [
      [0,    0,    "scale(.92)"],
      [0.16, 0.02, "scale(1.02)"],
      [0.36, 0.11, "scale(1.08)"],
      [0.55, 0.26, "scale(1.12)"],
      [0.72, 0.46, "scale(1.15)"],
      [0.86, 0.68, "scale(1.15)"],
      [0.94, 0.88, "scale(1.12)"],
      [0.98, 1.00, "scale(1.14,.76)"],
      [1,    1.00, "scale(.62)"]
    ];
    const anim = el.animate(T.map(([o, k, s], i) => ({
      transform: `translate(calc(-50% + ${dx * k}px), calc(-50% + ${dy * k}px)) ${s}`,
      opacity: i === T.length - 1 ? 0 : 1,
      offset: o
    })), { duration: 260, easing: "linear", fill: "forwards" });
    /* hand over on the landing frame; the timer is the floor under a browser
       that throttles the animation's own finish event */
    const done = () => {
      revealChip(bubble, emoji, id);
      if (el.parentNode) el.remove();
      /* the tap lands on the message, so the message moves: 1.6px, once */
      const bub = bubbleById(id, bubble);
      if (bub && bub.animate) {
        bub.animate([
          { transform: "translateY(0)" },
          { transform: "translateY(1.6px)", offset: 0.35 },
          { transform: "translateY(0)" }
        ], { duration: 150, easing: "ease-out" });
      }
    };
    anim.finished.then(done).catch(done);
    setTimeout(done, 320);
  };
  /* where the chip will be, if the chip has not landed yet */
  const predicted = () => {
    const b = bubbleById(id, bubble).getBoundingClientRect();
    const row = bubbleById(id, bubble).querySelector(".msg__rx");
    if (row) { const r = row.getBoundingClientRect(); return { x: r.right - 22, y: r.bottom - 16 }; }
    return { x: b.right - 33, y: b.bottom + 14 };
  };
  /* it lands in the chip's own slot on the message, never on the react control */
  const t0 = performance.now();
  const poll = () => {
    const live = bubbleById(id, bubble);
    const chip = [...live.querySelectorAll(".rxchip")]
      .filter((c) => c.textContent.trim().startsWith(emoji)).pop();
    const r = chip && chip.getBoundingClientRect();
    if (r && r.width) { land({ x: r.left + r.width / 2, y: r.top + r.height / 2 }); return; }
    if (performance.now() - t0 > 280) { land(predicted()); return; }

    requestAnimationFrame(poll);
  };
  poll();
}

/* the bubble that a react control belongs to: the control is a sibling of the
   bubble inside .msgrow, not a child of it */
function bubbleOf(el) {
  const row = el.closest(".msgrow");
  return (row && row.querySelector(".msg")) || el.closest(".msg") || el;
}

let rxPicker = null;
function closeRxPicker() {
  const el = rxPicker;
  rxPicker = null;
  if (!el) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) { el.remove(); return; }
  el.classList.add("is-closing");
  /* long enough for the last emoji in the row to finish going back */
  setTimeout(() => el.remove(), 200);
}
function openRxPicker(anchor, onPick) {
  closeRxPicker();
  const el = document.createElement("div");
  el.className = "rxpick";
  el.innerHTML = RX.map((e) => `<button type="button" data-e="${e}">${e}</button>`).join("");
  document.body.appendChild(el);
  rxPicker = el;
  /* sit above the whole message, not above the little button beside it: the
     control is a sibling of the bubble, so closest(".msg") from it finds
     nothing and the popover was anchoring to the 34px circle */
  const r = bubbleOf(anchor).getBoundingClientRect();
  const w = el.offsetWidth, h = el.offsetHeight;
  let left = r.left + r.width / 2 - w / 2;
  left = Math.max(8, Math.min(window.innerWidth - w - 8, left));
  let top = r.top - h - 8;
  if (top < 8) top = r.bottom + 8;
  el.style.left = left + "px";
  el.style.top = top + "px";
  el.querySelectorAll("[data-e]").forEach((b) => {
    b.onclick = (ev) => {
      ev.stopPropagation();
      /* the row retracts the way it came, then the emoji he tapped leaves it
         and comes down onto the message where its chip lands */
      const from = b.getBoundingClientRect();
      const bubble = bubbleOf(anchor);
      const emoji = b.dataset.e;
      const id = anchor.dataset.rxopen || bubbleOf(anchor).dataset.rxmsg;
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      closeRxPicker();
      state.pendingRx = state.pendingRx || {};
      state.pendingRx[id] = emoji;
      const ph = reserveChip(bubble, emoji);
      onPick(emoji);
      if (still) { state.pendingRx && delete state.pendingRx[id]; if (ph) ph.classList.remove("is-pending"); }
      else {
        setTimeout(() => flyReaction(from, bubble, emoji, id), 140);
        /* if the write never lands, drop the reservation rather than leave an
           invisible chip holding a gap open */
        setTimeout(() => {
          if (state.pendingRx && state.pendingRx[id] === emoji) {
            delete state.pendingRx[id];
            if (ph && ph.parentNode) ph.remove();
            renderMsgs(Object.values(state.msgsById || {}).sort((a, b2) => (a.at || 0) - (b2.at || 0)));
          }
        }, 2500);
      }
    };
  });
  setTimeout(() => {
    const off = (ev) => { if (rxPicker && !rxPicker.contains(ev.target)) { closeRxPicker(); document.removeEventListener("pointerdown", off); } };
    document.addEventListener("pointerdown", off);
  }, 0);
}

async function setReaction(msgId, emoji, chatUid) {
  try {
    const uid = state.uid || (await FB.ensureAuth()).uid;
    await FB.reactMsg(chatUid || uid, msgId, uid, emoji);
  } catch (e) { toast("مقدرناش نسجّل التفاعل"); }
}

function wireReactions(root, chatUid) {
  const myUid = state.uid || null;
  root.querySelectorAll("[data-rxopen]").forEach((btn) => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const id = btn.dataset.rxopen;
      openRxPicker(btn, (e) => setReaction(id, e, chatUid));
    };
  });
  root.querySelectorAll("[data-rxemoji]").forEach((chip) => {
    chip.onclick = (ev) => {
      ev.stopPropagation();
      const id = chip.closest(".msg").dataset.rxmsg;
      const cur = (state.msgsById || {})[id]?.reactions?.[myUid] || null;
      /* the same picker, anchored on the chip: pick the same one again to take
         the reaction off */
      openRxPicker(chip, (e) => setReaction(id, e === cur ? "" : e, chatUid));
    };
  });
  /* double tap on the bubble itself leaves the heart */
  root.querySelectorAll("[data-rxmsg]").forEach((bubble) => {
    let last = 0;
    bubble.addEventListener("pointerup", () => {
      const now = Date.now();
      if (now - last < 320) {
        last = 0;
        const id = bubble.dataset.rxmsg;
        const cur = (state.msgsById || {})[id]?.reactions?.[myUid];
        setReaction(id, cur === RX_HEART ? "" : RX_HEART, chatUid);
      } else last = now;
    });
  });
}

function renderMsgs(msgs) {
  const box = $("#chatMsgs");
  const myUid = state.uid || null;
  /* kept so a thread change (the branch closing or the customer opening a new
     one) can repaint the same list without waiting for a message */
  state.msgs = msgs;
  state.msgsById = {};
  msgs.forEach((m) => { state.msgsById[m.id] = m; });
  /* After the branch closes a thread and the customer opens a new one, the
     screen starts clean: the old conversation is history the branch still has,
     and leaving it on screen made the new thread look like it had not opened. */
  /* Only an OPEN thread starts a new conversation on screen. While it is still
     closed the customer sees the history and one notice - the locked block -
     because the bar and the block were saying opposite things at once. */
  const threadClosed = String((state.chatThread || {}).status || "") === "closed";
  const since = threadClosed ? 0 : Number((state.chatThread || {}).reopenedAt || 0);
  const fresh = since ? msgs.filter((m) => Number(m.at || 0) >= since) : msgs;
  if (!fresh.length) {
    box.innerHTML = since
      ? `<div class="chat__newbar">محادثة جديدة — اكتب من الأول</div><div class="empty"><b>قولنا أي حاجة</b>المحادثة اللي فاتت اتقفلت، دي محادثة جديدة.</div>`
      : `<div class="empty"><b>قولنا أي حاجة</b>اسأل عن الأوردر، أو اطلب حاجة مش في المنيو.</div>`;
    return;
  }
  /* Which messages this screen has already drawn. The list is rebuilt on every
     change, so without this every bubble replayed its entrance animation on
     every new message - thirty animations at once on a weak phone is the
     stutter he felt. Only a message that is genuinely new animates. */
  const seen = state.drawnIds || (state.drawnIds = new Set());
  const firstPaint = seen.size === 0;
  const isNew = (id) => !firstPaint && !seen.has(id);
  box.innerHTML = (since ? `<div class="chat__newbar">محادثة جديدة — اكتب من الأول</div>` : "") + fresh.map(m => {
    const mine = m.from === "customer";
    const entering = isNew(m.id);
    const voice = m.kind === "voice" && m.audio;
    const photo = m.kind === "image" && m.photo;
    const body = voice
      ? `<button class="vmsg" type="button" data-voice="${esc(m.audio)}" data-dur="${Number(m.dur) || 0}">${PLAY}<span class="vmsg__dur">${mmss(m.dur)}</span><span class="vmsg__bar"><i></i></span></button>`
      : photo
      ? `<button class="pmsg" type="button" data-photo="${esc(m.photo)}" aria-label="افتح الصورة"><img src="${esc(m.photo)}" alt="" loading="lazy" decoding="async"${Number(m.w) && Number(m.h) ? ` width="${Number(m.w)}" height="${Number(m.h)}"` : ""}></button>`
      : esc(m.text);
    /* the tick belongs to the customer's own messages, and it is read from the
       shop's watermarks only - never from a local guess */
    const tick = mine ? FB.tickFor(m.at, state.chatThread, "staff", m) : "";
    /* a reply carries the line it answers. older messages have no reply field at
       all, so this renders nothing for them instead of an empty box */
    /* an emoji on its own is the message: drawing it inside a coloured bubble
       put the glyph's own white plate on the pink and read as a broken box */
    const emojiOnly = !voice && !photo && /^[\p{Extended_Pictographic}\uFE0F\u200D\s]+$/u.test(String(m.text || "").trim());
    const rq = m.replyTo && (m.replyTo.text || m.replyTo.kind);
    /* the two labels this site writes itself are stored in Arabic and read
       back in the reader's language; a name the customer typed is left alone */
    const qname = (n) => {
      const v = String(n || "").trim();
      if (v === "الدعم" || v === "Vitwar Support" || v === "Support") return t("الدعم");
      if (v === "العميل" || v === "Customer") return t("العميل");
      return n;
    };
    const quote = rq
      ? `<div class="msg__quote"><b>${esc(qname(m.replyTo.name) || (m.from === "customer" ? t("العميل") : t("الدعم")))}</b><span>${esc(m.replyTo.kind === "voice" ? "🎤 رسالة صوتية" : (m.replyTo.text || ""))}</span></div>`
      : "";
    /* with a reaction on the message the control beside it goes away: the chip
       is the control, and it opens the same picker */
    const chips = rxChips(m, myUid);
    return `
    <div class="msgrow ${mine ? "msgrow--me" : "msgrow--them"}">
      <div class="msg ${mine ? "msg--me" : "msg--them"}${emojiOnly ? " msg--emoji" : ""}${entering ? " msg--new" : ""}" data-rxmsg="${m.id}">
        ${quote}
        ${body}
        ${chips}
        <small>${new Date(m.at || Date.now()).toLocaleTimeString(isEN() ? "en-GB" : "ar-EG-u-nu-latn", { hour: "2-digit", minute: "2-digit" })}${tick ? ` <span class="tick tick--${tick}" aria-label="${tick === "read" ? "اتقريت" : tick === "delivered" ? "وصلت" : "اتبعتت"}">${tick === "sent" ? TICK_ONE : TICK}</span>` : ""}</small>
      </div>
      ${chips ? "" : `<button class="msg__rxbtn" type="button" data-rxopen="${m.id}" aria-label="تفاعل">${SMILE}</button>`}

      ${mine ? "" : `<button class="msg__reply" type="button" data-replytext="${m.id}" aria-label="رد">${QUOTE}</button>`}
      ${mine ? "" : `<button class="msg__mic" type="button" data-replymic="${m.id}" aria-label="رد بصوت">${MIC}</button>`}
    </div>`;
  }).join("");
  fresh.forEach((m) => seen.add(m.id));
  wireVoiceBubbles(box);
  wireReactions(box, state.chatUid);
  wireSay(box);
  wireReplyText(box);
  wireReplyMic(box);
  wirePhotoBubbles(box);
  /* the customer has the thread on screen: one watermark write, throttled and
     forward-only, marks everything up to the newest message as delivered and read */
  const newest = msgs.reduce((t, m) => Math.max(t, Number(m.at) || 0), 0);
  if (newest && state.chatUid) FB.stampChat(state.chatUid, "customer", newest).catch(() => {});
  box.scrollTop = box.scrollHeight;
}

/* ---------------- reading a message aloud ----------------
   The shop's messages can be spoken. Devices do not all carry an Arabic voice,
   so the button never pretends: with no Arabic voice it says so on screen
   instead of doing nothing. */
let sayBtn = null, sayIO = null;
function arabicVoice() {
  if (!("speechSynthesis" in window)) return null;
  const all = speechSynthesis.getVoices() || [];
  const ar = all.filter((v) => /^ar[-_]/i.test(v.lang));
  if (!ar.length) return null;
  return ar.find((v) => /ar[-_]EG/i.test(v.lang)) || ar.find((v) => /ar[-_]SA/i.test(v.lang)) || ar[0];
}
function stopSay() {
  if (sayIO) { sayIO.disconnect(); sayIO = null; }
  if ("speechSynthesis" in window) { try { speechSynthesis.cancel(); } catch (e) {} }
  if (sayBtn) { sayBtn.classList.remove("is-saying"); sayBtn = null; }
}
function speakMsg(id, btn) {
  const m = (state.msgsById || {})[id];
  if (!m) return;
  if (sayBtn === btn) { stopSay(); return; }
  stopSay();
  if (!("speechSynthesis" in window)) { toast("المتصفح ده مش بيقرأ بصوت"); return; }
  const text = String(m.text || "").trim();
  if (!text) { toast("الرسالة دي صوتية — دوس عليها تسمعها"); return; }
  const voice = arabicVoice();
  if (!voice) { toast("الجهاز ده مفيهوش صوت عربي — نزّل صوت عربي من إعدادات الجهاز عشان تسمع الرسائل"); return; }
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice; u.lang = voice.lang; u.rate = 0.95; u.pitch = 1;
  u.onend = () => { if (sayBtn === btn) stopSay(); };
  u.onerror = () => { if (sayBtn === btn) stopSay(); };
  sayBtn = btn; btn.classList.add("is-saying");
  speechSynthesis.speak(u);
  /* scrolled away or closed: stop. a voice that keeps talking from a bubble the
     customer can no longer see is worse than no voice at all */
  if ("IntersectionObserver" in window) {
    const row = btn.closest(".msgrow");
    if (row) {
      sayIO = new IntersectionObserver((ents) => {
        ents.forEach((e) => { if (!e.isIntersecting) stopSay(); });
      }, { threshold: 0.15 });
      sayIO.observe(row);
    }
  }
}
function wireSay(root) {
  root.querySelectorAll("[data-say]").forEach((btn) => {
    btn.addEventListener("click", (ev) => { ev.stopPropagation(); speakMsg(btn.dataset.say, btn); });
  });
}
/* iOS loads voices late: the first call returns an empty list, so warm it up */
if ("speechSynthesis" in window) {
  try { speechSynthesis.getVoices(); } catch (e) {}
  if (speechSynthesis.addEventListener) {
    speechSynthesis.addEventListener("voiceschanged", () => { try { speechSynthesis.getVoices(); } catch (e) {} });
  }
}

/* ---------------- answering one message with a voice note ---------------- */
let pendingReply = null;
let startVoiceNote = null;
function paintReply() {
  const box = $("#chatReply"), txt = $("#chatReplyText");
  if (!box || !txt) return;
  box.hidden = !pendingReply;
  if (pendingReply) txt.textContent = pendingReply.kind === "voice" ? "رسالة صوتية" : String(pendingReply.text || "").slice(0, 90);
}
function clearReply() { pendingReply = null; paintReply(); }
function wireReplyText(root) {
  root.querySelectorAll("[data-replytext]").forEach((btn) => {
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const m = (state.msgsById || {})[btn.dataset.replytext];
      if (!m) return;
      pendingReply = {
        id: m.id,
        text: m.kind === "voice" ? "" : String(m.text || "").slice(0, 120),
        kind: m.kind === "voice" ? "voice" : "text",
        name: m.from === "customer" ? "العميل" : "الدعم"
      };
      paintReply();
      const inp = $("#chatInput");
      if (inp) inp.focus();
    });
  });
}
function wireReplyMic(root) {
  root.querySelectorAll("[data-replymic]").forEach((btn) => {
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const m = (state.msgsById || {})[btn.dataset.replymic];
      if (!m) return;
      if (!startVoiceNote) { toast("التسجيل مش متاح دلوقتي"); return; }
      pendingReply = {
        id: m.id,
        text: m.kind === "voice" ? "" : String(m.text || "").slice(0, 120),
        kind: m.kind === "voice" ? "voice" : "text",
        name: "الدعم"
      };
      paintReply();
      startVoiceNote();
    });
  });
}
if ($("#chatReplyX")) $("#chatReplyX").onclick = () => clearReply();

/* one recording plays at a time, and starting one stops the other */
let voiceAudio = null, voiceBtn = null;
function stopVoice() {
  if (voiceAudio) { voiceAudio.pause(); voiceAudio = null; }
  if (voiceBtn) { voiceBtn.innerHTML = voiceBtn.dataset.keep || voiceBtn.innerHTML; voiceBtn.querySelector("svg")?.replaceWith(new DOMParser().parseFromString(PLAY, "text/html").body.firstChild); voiceBtn = null; }
}
/* a photo in the thread: the bubble shows the picture itself, and a tap opens it
   full screen. The data URL is already inside the message, so there is nothing
   to fetch and nothing to fail. */
function wirePhotoBubbles(root) {
  (root || document).querySelectorAll("[data-photo]").forEach((b) => {
    b.onclick = () => openPhotoView(b.dataset.photo);
  });
}
function openPhotoView(src) {
  if (!src) return;
  let v = document.getElementById("photoView");
  if (!v) {
    v = document.createElement("div");
    v.id = "photoView";
    v.className = "photoview";
    v.innerHTML = `<button type="button" class="photoview__x" aria-label="اقفل">✕</button><img alt="">`;
    document.body.appendChild(v);
    v.querySelector(".photoview__x").onclick = () => v.classList.remove("on");
    v.onclick = (e) => { if (e.target === v) v.classList.remove("on"); };
  }
  v.querySelector("img").src = src;
  v.classList.add("on");
}

/* ---------- sending a photo ----------
   Compressed here, before anything is written: the longest side to 1024 px,
   JPEG at 0.72 (WebP where the browser can, which is smaller), and a hard
   refusal above 400 KB of base64, because a document that size can still fail
   the write and a failed write reads to the customer as a lost message. */
const PHOTO_MAX_SIDE = 1024;
const PHOTO_MAX_B64 = 400000;
function compressPhoto(file) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type)) return reject("not-image");
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      c.getContext("2d").drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      const webp = c.toDataURL("image/webp", 0.72);
      const out = /^data:image\/webp/.test(webp) ? webp : c.toDataURL("image/jpeg", 0.72);
      resolve({ dataUrl: out, w, h, b64: out.length });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject("bad-image"); };
    img.src = url;
  });
}
function pickPhoto() {
  const inp = document.createElement("input");
  inp.type = "file";
  inp.accept = "image/*";
  inp.onchange = async () => {
    const file = (inp.files || [])[0];
    if (!file) return;
    try {
      const { dataUrl, w, h, b64 } = await compressPhoto(file);
      if (b64 > PHOTO_MAX_B64) { toast("الصورة كبيرة أوي — جرّب صورة أصغر"); return; }
      const rep = pendingReply;
      await FB.sendImage(state.uid, dataUrl, w, h, Math.round(b64 * 0.75), "customer", state.contact, rep);
      clearReply();
    } catch (e) { toast("الصورة مبعتتش — جرّب صورة تانية"); }
  };
  inp.click();
}

function wireVoiceBubbles(root) {
  root.querySelectorAll("[data-voice]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (voiceAudio && voiceBtn === btn) { stopVoice(); return; }
      stopVoice();
      const a = new Audio(btn.dataset.voice);
      voiceAudio = a; voiceBtn = btn;
      btn.querySelector("svg")?.replaceWith(new DOMParser().parseFromString(PAUSE, "text/html").body.firstChild);
      const bar = btn.querySelector(".vmsg__bar i");
      a.addEventListener("timeupdate", () => { if (bar && a.duration) bar.style.transform = "scaleX(" + (a.currentTime / a.duration) + ")"; });
      a.addEventListener("ended", () => { stopVoice(); if (bar) bar.style.transform = "scaleX(0)"; });
      a.play().catch(() => { stopVoice(); toast("التسجيل مش عارف يتشغّل"); });
    });
  });
}

/* name and phone before the first message, inside the chat itself */
function syncChatGate() {
  const c = state.contact || {};
  const ready = !!(c.name && c.phone);
  const gate = $("#chatId");
  if (!gate) return;
  gate.hidden = ready;
  $("#chatComposer").hidden = !ready;
  if (!ready) {
    $("#ciName").value = c.name || "";
    $("#ciPhone").value = c.phone || "";
  }
}
function wireChatGate() {
  const save = $("#ciSave");
  if (!save) return;
  save.onclick = async () => {
    const name = $("#ciName").value.trim();
    const phone = $("#ciPhone").value.replace(/[^\d+]/g, "").trim();
    const err = $("#ciErr");
    if (name.length < 2) { err.textContent = "اكتب اسمك الأول"; err.hidden = false; $("#ciName").focus(); return; }
    if (!/^01\d{9}$/.test(phone)) { err.textContent = "رقم الموبايل لازم يبدأ بـ 01 ويكون 11 رقم"; err.hidden = false; $("#ciPhone").focus(); return; }
    err.hidden = true;
    state.contact = { name, phone };
    try { localStorage.setItem("vitwar_contact", JSON.stringify(state.contact)); } catch (e) {}
    save.disabled = true; save.textContent = "ثانية…";
    try {
      const u = await FB.ensureAuth();
      await FB.saveChatProfile(u.uid, state.contact);
    } catch (e) {}
    save.disabled = false; save.textContent = "ابدأ المحادثة";
    syncChatGate();
    $("#chatInput").focus();
  };
}

/* voice notes: the mic asks for permission at the moment it is used, never on
   open, and a refusal leaves the sheet exactly as it was */
function wireVoiceRecorder() {
  const mic = $("#chatMic"), bar = $("#chatRec"), timeEl = $("#chatRecTime");
  if (!mic || !bar) return;
  let rec = null, chunks = [], startedAt = 0, tick = null, stream = null, canceled = false;
  const cleanup = () => {
    clearInterval(tick); tick = null;
    if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
    bar.hidden = true; mic.hidden = false;
  };
  const stop = (send) => {
    if (!rec) return;
    canceled = !send;
    try { rec.stop(); } catch (e) {}
  };
  const start = async () => {
    if (rec) return;
    if (!navigator.mediaDevices || !window.MediaRecorder) { toast("جهازك مش بيسجّل صوت من هنا"); return; }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      toast("المايك مرفوض — اسمح للمتصفح بالمايك وجرّب تاني");
      return;
    }
    const type = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus"
      : MediaRecorder.isTypeSupported("audio/mp4") ? "audio/mp4" : "";
    try { rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined); }
    catch (e) { toast("التسجيل مش متاح على الجهاز ده"); cleanup(); return; }
    chunks = []; startedAt = Date.now(); canceled = false;
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = async () => {
      const secs = (Date.now() - startedAt) / 1000;
      const mine = rec; rec = null;
      cleanup();
      if (canceled || !chunks.length) return;
      const blob = new Blob(chunks, { type: mine.mimeType || "audio/webm" });
      /* the recording rides inside the document as base64, which costs a third
         more again: 300 KB of audio lands near 400 KB written, safely inside
         Firestore's 1 MiB document limit */
      if (blob.size > 300000) { toast("التسجيل طويل أوي — جرّب أقصر من كده"); return; }
      const reader = new FileReader();
      reader.onload = async () => {
        const rep = pendingReply;
        try { await FB.sendVoice(state.uid, reader.result, secs, "customer", state.contact, rep); clearReply(); }
        catch (e) { toast("التسجيل مبعتش"); }
      };
      reader.readAsDataURL(blob);
    };
    rec.start();
    mic.hidden = true; bar.hidden = false;
    timeEl.textContent = "0:00";
    tick = setInterval(() => {
      const s = (Date.now() - startedAt) / 1000;
      timeEl.textContent = mmss(s);
      if (s >= 60) stop(true);
    }, 250);
  };
  startVoiceNote = start;
  mic.onclick = () => { clearReply(); start(); };
  $("#chatRecStop").onclick = () => stop(true);
  $("#chatRecCancel").onclick = () => { clearReply(); stop(false); };
  addEventListener("offline", () => { if (rec) stop(false); });
}

let lastTyping = 0;
(function wireCustomerTyping() {
  const inp = $("#chatInput");
  if (!inp) return;
  inp.addEventListener("input", () => {
    const now = Date.now();
    if (!state.uid || now - lastTyping < 2500) return;
    lastTyping = now;
    FB.setTyping(state.uid, "customer");
  });
})();

async function sendChatMsg() {
  const inp = $("#chatInput");
  const text = inp.value.trim();
  if (!text) return;
  /* a closed conversation refuses the message here as well as in the panel:
     the customer is told why instead of watching a bubble that never lands */
  const st = await FB.chatStatus(state.uid);
  if (st === "closed") { paintChatLocked(true); toast("المحادثة دي مقفولة — افتح محادثة جديدة"); return; }
  inp.value = "";
  const rep = pendingReply;
  try {
    const msgId = await FB.sendChat(state.uid, text, "customer", { ...(state.contact || {}), branchId: (state.co && state.co.branchId) || "" }, rep);
    clearReply();
    if (msgId) FB.notifyDoc("chat", { chatUid: state.uid, messageId: msgId }).catch(() => {});
  } catch { toast("الرسالة مبعتتش"); }
}

/* the closed state, on the customer's side: the composer goes away and a line
   with one way forward takes its place */
async function paintChatLocked(force) {
  const box = $("#chatLocked"), comp = $("#chatComposer");
  if (!box || !comp) return;
  const st = typeof force === "boolean" ? (force ? "closed" : "open") : await FB.chatStatus(state.uid);
  const closed = st === "closed";
  box.hidden = !closed;
  comp.hidden = closed;
}
if ($("#chatReopen")) $("#chatReopen").onclick = async () => {
  try {
    await FB.reopenChat(state.uid);
    if (state.chatThread) state.chatThread.reopenedAt = Date.now();
    if (Array.isArray(state.msgs)) renderMsgs(state.msgs);
    paintChatLocked(false);
    toast("فتحنا محادثة جديدة — اكتب اللي محتاجه");
    const i = $("#chatInput"); if (i) i.focus();
  } catch (e) { toast("مش عارفين نفتح المحادثة دلوقتي"); }
};

/* ---------------- reveal + scroll motion ----------------
 * One motion language for the page. Blocks rise into place as they enter,
 * siblings stagger by 55ms, the story photograph settles back into its frame
 * and the hero drifts and dims as it leaves. Transform and opacity only, one
 * rAF, and all of it off under prefers-reduced-motion.
 */
const REDUCE = matchMedia("(prefers-reduced-motion: reduce)").matches;

function observeReveal() {
  if (REDUCE) return;
  /* A menu section is taller than the phone, so hiding the whole section until
     6% of it is on screen kept every card in it invisible while the customer
     was scrolling through it. The head animates; the grid never waits. */
  const els = $$(".menu__cathead, .cat, .branch, .story > *, .sec__head, .buildcta, .rev");
  const io = ("IntersectionObserver" in window)
    ? new IntersectionObserver((ents) => {
        ents.forEach(e => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } });
      }, { rootMargin: "0px 0px 12% 0px", threshold: 0 })
    : null;
  const fresh = els.filter(el => !el.classList.contains("in"));
  fresh.forEach(el => el.classList.add("rv"));
  fresh.forEach(el => {
    const sibs = [...el.parentElement.children].filter(c => c.classList.contains("rv"));
    const i = Math.min(sibs.indexOf(el), 6);
    if (i > 0) el.style.setProperty("--i", i);
    if (io) io.observe(el); else el.classList.add("in");
  });
}

/* A card's picture used to be requested at the moment the card reached the
   screen, so a fast flick showed a grid of empty plates. The picture is asked
   for and decoded about a screen and a half early instead: same bytes, same
   lazy attribute on the tag, only the moment of the fetch moves. */
function preloadMenuImages(root) {
  const box = root || document.getElementById("menuBody");
  if (!box || typeof IntersectionObserver === "undefined") return;
  if (!box._imgIO) {
    box._imgIO = new IntersectionObserver((rows) => {
      rows.forEach((r) => {
        if (!r.isIntersecting) return;
        const img = r.target;
        box._imgIO.unobserve(img);
        const src = img.currentSrc || img.src;
        if (!src || (img.complete && img.naturalWidth)) return;
        /* warm the cache only: the decode stays where the browser already does
           it, when the tag actually shows. Decoding ahead of the scroll was
           measurably more main-thread work than it saved. */
        const warm = () => {
          const pre = new Image();
          pre.decoding = "async";
          try { pre.fetchPriority = "low"; } catch (e) {}
          pre.src = src;
        };
        if (window.requestIdleCallback) requestIdleCallback(warm, { timeout: 600 }); else setTimeout(warm, 120);
      });
    }, { rootMargin: "150% 0px 150% 0px", threshold: 0 });
  }
  box.querySelectorAll(".card img").forEach((img) => box._imgIO.observe(img));
}

/* the hero: the photograph lags behind the page and the copy lifts and dims,
   so leaving the top of the page feels like leaving a room rather than a cut */
(function heroMotion() {
  if (REDUCE) return;
  const hero = $(".hero"), bg = $(".hero__bg"), inner = $(".hero__in"), badge = $(".hero__badge");
  if (!hero || !bg) return;
  let h = hero.offsetHeight || innerHeight, raf = 0, lit = false;
  const paint = () => {
    raf = 0;
    const y = scrollY;
    if (y > h + 160) {
      if (lit) { lit = false; bg.style.willChange = ""; inner && (inner.style.willChange = ""); }
      return;
    }
    if (!lit) { lit = true; bg.style.willChange = "transform"; inner && (inner.style.willChange = "transform,opacity"); }
    const p = Math.min(1, Math.max(0, y / h));
    bg.style.transform = "translate3d(0," + (p * 46).toFixed(1) + "px,0) scale(" + (1.04 + p * 0.09).toFixed(3) + ")";
    if (inner) {
      inner.style.transform = "translate3d(0," + (-p * 26).toFixed(1) + "px,0)";
      inner.style.opacity = Math.max(0.25, 1 - p * 1.15).toFixed(3);
    }
    if (badge) {
      badge.style.translate = "0 " + (-p * 64).toFixed(1) + "px";
      badge.style.rotate = (p * 9).toFixed(1) + "deg";
    }
  };
  const req = () => { if (!raf) raf = requestAnimationFrame(paint); };
  addEventListener("scroll", req, { passive: true });
  addEventListener("resize", () => { h = hero.offsetHeight || innerHeight; req(); }, { passive: true });
  paint();
})();

/* ---------------- style switcher (الشكل) ----------------
 * One button, two icons, one stored choice. The choice is written before the
 * first paint by the small script in the head, so a reader who picked dark never
 * sees the light page flash past; this only changes it afterwards.
 */
(function () {
  const html = document.documentElement;
  const btn = document.getElementById("hdrTheme");
  if (!btn) return;
  const read = () => { try { return localStorage.getItem("vitwar_style"); } catch (e) { return null; } };
  let current = (() => {
    const s = read();
    if (s === "dark" || s === "cream") return s;
    return html.dataset.style === "dark" ? "dark" : "cream";
  })();
  function sync() {
    const dark = current === "dark";
    btn.setAttribute("aria-pressed", String(dark));
    btn.setAttribute("aria-label", dark ? "الوضع الفاتح" : "الوضع الغامق");
    btn.title = dark ? "فاتح" : "غامق";
  }
  function apply(s) {
    if (s === "cream") html.removeAttribute("data-style"); else html.dataset.style = s;
    try { localStorage.setItem("vitwar_style", s); } catch (e) {}
  }
  function setStyle(s) {
    if (s === current) return;
    current = s; sync();
    const run = () => apply(s);
    if (document.startViewTransition) {
      /* the change blooms out of the button that was pressed */
      const r = btn.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const rad = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
      html.style.setProperty("--vt-x", x + "px");
      html.style.setProperty("--vt-y", y + "px");
      html.style.setProperty("--vt-r", rad + "px");
      document.startViewTransition(run);
    } else run();
  }
  btn.onclick = (e) => { e.stopPropagation(); setStyle(current === "dark" ? "cream" : "dark"); };
  sync();
  /* a device that switches to dark on its own does so only while the reader has
     not chosen a side */
  const mq = window.matchMedia ? matchMedia("(prefers-color-scheme: dark)") : null;
  if (mq && mq.addEventListener) mq.addEventListener("change", (ev) => {
    if (read()) return;
    current = ev.matches ? "dark" : "cream";
    sync(); apply(current);
  });
})();

/* ---------------- liquid glass header ---------------- */
(function () {
  const hdr = document.getElementById("hdr");
  if (!hdr) return;
  hdr.addEventListener("pointermove", (e) => {
    const r = hdr.getBoundingClientRect();
    hdr.style.setProperty("--mx", (e.clientX - r.left) + "px");
    hdr.style.setProperty("--my", (e.clientY - r.top) + "px");
  }, { passive: true });
  let stuck = false;
  const onScroll = () => {
    const s = scrollY > 24;
    if (s !== stuck) { stuck = s; hdr.classList.toggle("is-stuck", s); }
  };
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();
})();

/* deep link from a category page: /?item=<id> opens that item straight away */
function openDeepLinkedItem() {
  const qs = new URLSearchParams(location.search);
  if (qs.get("cart")) {
    // arrived from the builder: say so and open the cart, do not dump them on the menu
    setTimeout(() => { toast("الوافل بتاعك في السلة"); openCart(); }, 260);
    return;
  }
  const id = qs.get("item");
  if (!id) return;
  const it = state.items.find(x => x.id === id)
    || state.items.find(x => (x.slug || "") === id)
    || ITEMS.find(x => x.id === id);
  if (!it) return;
  const el = document.getElementById("menu");
  if (el) el.scrollIntoView({ block: "start" });
  setTimeout(() => openItem(it), 120);
}

/* ---------------- install the app ----------------
 * Two questions before anything happens: which phone, then - on Android - a web
 * app or the Android app. Inside our own app the whole entry disappears, since
 * the app is already installed; that is the only place the button has no job.
 */
(function installFlow() {
  let deferred = null;
  const ua = navigator.userAgent;
  const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const inApp = standalone || /^android-app:\/\//.test(document.referrer || "");

  const IPHONE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><rect x="6.5" y="2.5" width="11" height="19" rx="3"/><path d="M10.5 5.5h3"/><circle cx="12" cy="18" r="1" fill="currentColor" stroke="none"/></svg>`;
  const ANDROID = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><rect x="6" y="7" width="12" height="12" rx="2.5"/><path d="M8.5 4.2 10 6.4M15.5 4.2 14 6.4"/><circle cx="9.7" cy="11" r=".9" fill="currentColor" stroke="none"/><circle cx="14.3" cy="11" r=".9" fill="currentColor" stroke="none"/><path d="M9.5 15.5h5"/></svg>`;
  const WEB = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.4 3.6 5.4 3.6 8.5S14.4 18.1 12 20.5c-2.4-2.4-3.6-5.4-3.6-8.5S9.6 5.9 12 3.5z"/></svg>`;
  const APK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M12 3.5v11M7.5 10 12 14.5 16.5 10"/><path d="M4.5 17.5v1.5a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-1.5"/></svg>`;

  function showBtn() { const b = $("#installApp"); if (b) b.hidden = false; }
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; if (!inApp) showBtn(); });
  window.addEventListener("appinstalled", () => {
    const b = $("#installApp"); if (b) b.hidden = true;
    const d = $("#installDrawer"); if (d) d.hidden = true;
  });

  /* Safari on iOS is the only browser that can add to the home screen there, so
     if he opened the page in anything else the first step is to get to Safari */
  function iosSteps() {
    const safari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
    return `<ol>
      ${safari ? "" : `<li>افتح الصفحة في <b>سفاري</b> الأول (مش من جوه فيسبوك أو كروم)</li>`}
      <li>دوس زرار <b>المشاركة</b> اللي تحت في النص (مربع وسهم لفوق)</li>
      <li>انزل لتحت واختار <b>«إضافة إلى الشاشة الرئيسية»</b></li>
      <li>دوس <b>«إضافة»</b> فوق — وهتلاقي أيقونة ڤيتوار على شاشتك</li>
    </ol>`;
  }
  function androidWebSteps() {
    return `<ol>
      <li>دوس على <b>النقط الثلاثة</b> فوق في المتصفح</li>
      <li>اختار <b>«تثبيت التطبيق»</b> أو <b>«إضافة إلى الشاشة الرئيسية»</b></li>
      <li>دوس <b>«تثبيت»</b> — وهيفتح زي أي تطبيق</li>
    </ol>`;
  }

  let box = null;
  function closeBox() { if (box) { box.remove(); box = null; } }
  function shell() {
    closeBox();
    box = document.createElement("div");
    box.className = "installhint";
    box.innerHTML = `<div class="installhint__box"></div>`;
    document.body.appendChild(box);
    return box.querySelector(".installhint__box");
  }
  function view(name) {
    if (!box) return;
    const inner = box.querySelector(".installhint__box");
    if (name === "phone") {
      inner.innerHTML = `<h4>ثبّت ڤيتوار على موبايلك</h4>
        <p style="margin:0 0 4px;font-size:14px;color:var(--muted)">أنت على أي موبايل؟</p>
        <div class="installpick">
          <button type="button" data-v="ios">${IPHONE}آيفون</button>
          <button type="button" data-v="android">${ANDROID}أندرويد</button>
        </div>
        <button class="installhint__back" type="button" data-x>إلغاء</button>`;
    } else if (name === "ios") {
      inner.innerHTML = `<h4>ثبّت ڤيتوار على الآيفون</h4>${iosSteps()}
        <button class="btn btn--maroon btn--block" type="button" data-x>تمام</button>
        <button class="installhint__back" type="button" data-back>رجوع</button>`;
    } else {
      inner.innerHTML = `<h4>ثبّت ڤيتوار على الأندرويد</h4>
        <p style="margin:0 0 4px;font-size:14px;color:var(--muted)">عايز تطبيق ويب ولا تطبيق أندرويد؟</p>
        <div class="installpick">
          <button type="button" data-v="web">${WEB}تطبيق ويب</button>
          <button type="button" data-v="apk">${APK}تطبيق أندرويد</button>
        </div>
        <button class="installhint__back" type="button" data-back>رجوع</button>`;
    }
  }
  function openChooser() {
    shell();
    view("phone");
    box.onclick = async (e) => {
      if (e.target === box || e.target.closest("[data-x]")) { closeBox(); return; }
      if (e.target.closest("[data-back]")) { view("phone"); return; }
      const v = e.target.closest("[data-v]");
      if (!v) return;
      const which = v.dataset.v;
      if (which === "ios") { view("ios"); return; }
      if (which === "android") { view("android"); return; }
      if (which === "web") {
        if (deferred) {
          const d = deferred; deferred = null;
          closeBox();
          d.prompt();
          try { await d.userChoice; } catch (err) {}
          showBtn();
          return;
        }
        shell();
        box.innerHTML = `<div class="installhint__box"><h4>ثبّت تطبيق الويب</h4>${androidWebSteps()}
          <button class="btn btn--maroon btn--block" type="button" data-x>تمام</button></div>`;
        box.onclick = (ev) => { if (ev.target === box || ev.target.closest("[data-x]")) closeBox(); };
        return;
      }
      if (which === "apk") {
        closeBox();
        /* the customer APK, with the download bar that counts the bytes */
        if ($("#appSheet")) { openSheet("appSheet"); return; }
        location.href = "/apk/";
      }
    };
  }
  window.__openInstallChooser = openChooser;

  function wire() {
    const d = $("#installDrawer");
    if (inApp) {
      if (d) d.hidden = true;
      const b = $("#installApp"); if (b) b.hidden = true;
      return;
    }
    const b = $("#installApp");
    if (b) { b.hidden = false; b.onclick = () => openChooser(); }
    if (d) d.onclick = () => { openChooser(); try { closeDrawer(); } catch (e) {} };
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire); else wire();
})();

/* ---------------- install the customer app ----------------
 * C Rancho's shape: one entry, one app, and a bar that counts the bytes that
 * actually arrive. Cloudflare sends no content-length on the APK over HTTP/2
 * in some paths, so the card carries the file's own size as the fallback; a
 * header, when present, wins. The Android installer that follows is Android's.
 */
(function appInstall() {
  const sheet = $("#appSheet");
  if (!sheet) return;
  const dl = $("#appDl");
  const btn = dl.querySelector(".apkdl__btn");
  const bar = dl.querySelector(".apkdl__bar");
  const fill = dl.querySelector(".apkdl__fill");
  const pctEl = dl.querySelector(".apkdl__pct");
  const mbEl = dl.querySelector(".apkdl__mb");
  const msg = dl.querySelector(".apkdl__msg");
  const cancel = dl.querySelector(".apkdl__x");
  const retry = dl.querySelector(".apkdl__retry");
  const again = dl.querySelector(".apkdl__again");
  const open = dl.querySelector(".apkdl__open");
  const url = btn.getAttribute("href");
  const name = btn.getAttribute("download") || "vitwar-customer-1.0.3.apk";
  /* the total comes from the response content-length; there is no
     hardcoded size to fall out of date after a rebuild */
  let total = 0;
  let ctrl = null, blobUrl = null, got = 0, stall = null, running = false;
  const MB = 1048576, STALL = 20000;
  /* the APK is 251 KB, so a size counted in whole MB reads as "0.2"; below a
     megabyte the label counts in KB, which is the number the file actually is */
  const sizeLabel = (n) => (n < MB ? Math.round(n / 1024) + " ك.ب" : (n / MB).toFixed(1) + " م.ب");

  function state(s) { dl.setAttribute("data-state", s); }
  function paint() {
    const p = total ? Math.min(1, got / total) : 0;
    fill.style.transform = "scaleX(" + p + ")";
    bar.setAttribute("aria-valuenow", String(Math.round(p * 100)));
    pctEl.textContent = Math.round(p * 100) + "%";
    mbEl.textContent = total ? sizeLabel(got) + " من " + sizeLabel(total) : sizeLabel(got);
  }
  function armStall() {
    clearTimeout(stall);
    stall = setTimeout(() => { if (running) { try { ctrl.abort(); } catch (e) {} fail(); } }, STALL);
  }
  function finish(blob) {
    running = false; clearTimeout(stall);
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    blobUrl = URL.createObjectURL(blob);
    open.href = blobUrl;
    got = blob.size || got;
    if (!total) total = got;
    paint(); pctEl.textContent = "100%"; state("done");
    const a = document.createElement("a");
    a.href = blobUrl; a.download = name; a.rel = "noopener";
    document.body.appendChild(a); a.click(); a.remove();
  }
  function fail(canceled) {
    running = false; clearTimeout(stall);
    if (ctrl) { try { ctrl.abort(); } catch (e) {} }
    if (canceled) { got = 0; paint(); state("idle"); return; }
    msg.textContent = "التحميل وقف";
    state("error");
  }
  function start(e) {
    if (e) e.preventDefault();
    if (running) return;
    if (navigator.onLine === false) { state("error"); return; }
    if (!window.fetch || !window.ReadableStream || !window.Blob) return;
    running = true; got = 0;
    msg.textContent = "بيوصل الطلب…";
    state("loading"); paint(); armStall();
    ctrl = new AbortController();
    fetch(url, { cache: "no-store", signal: ctrl.signal })
      .then((res) => {
        if (!res.ok) throw new Error("HTTP " + res.status);
        const len = parseInt(res.headers.get("content-length") || "0", 10);
        if (len > 0) total = len;
        msg.textContent = "بيحمّل…";
        if (!res.body || !res.body.getReader) return res.blob().then(finish);
        const reader = res.body.getReader();
        const chunks = [];
        function pump() {
          return reader.read().then((r) => {
            if (r.done) return;
            got += r.value.length; chunks.push(r.value);
            armStall(); paint();
            return pump();
          });
        }
        return pump().then(() => {
          if (!chunks.length) throw new Error("empty");
          finish(new Blob(chunks, { type: "application/vnd.android.package-archive" }));
        });
      })
      .catch((err) => {
        if (err && err.name === "AbortError") { if (running) fail(); return; }
        fail();
      });
  }
  btn.addEventListener("click", start);
  retry.addEventListener("click", start);
  again.addEventListener("click", start);
  cancel.addEventListener("click", () => fail(true));
  addEventListener("offline", () => { if (running) { try { ctrl.abort(); } catch (e) {} fail(); } });

  /* Shown once, the way C Rancho does it: after the page settles, if nothing
     else is already open. Dismissing it never brings it back. */
  const SEEN = "vitwar_install_sheet_seen";
  const seen = () => { try { return localStorage.getItem(SEEN) === "1"; } catch (e) { return false; } };
  const markSeen = () => { try { localStorage.setItem(SEEN, "1"); } catch (e) {} };
  sheet.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", markSeen));
  window.openAppSheet = () => openSheet("appSheet");
  setTimeout(() => {
    if (seen()) return;
    /* never on top of something the customer is already doing */
    if (document.querySelector(".sheet.show") || document.querySelector("#chatPanel.show") ||
        document.querySelector("#ov.show") || document.body.classList.contains("locked")) return;
    markSeen();
    openSheet("appSheet");
  }, 6500);
})();

/* ---------------- quick order ----------------
   The last order, one tap from the menu, plus any quick sections the branch
   configures. Nothing about the old order is trusted for money: every line is
   re-priced from the live menu, and a line that carried extras or choices
   reopens the item so the customer picks again instead of being charged an
   old unit price. */
const QK_KEY = "vitwar_last_order";
function lastOrder() { try { return JSON.parse(localStorage.getItem(QK_KEY) || "null"); } catch (e) { return null; } }
function quickSections() {
  const b = (state.branches || []).find(x => x.id === state.co.branchId) || {};
  return (Array.isArray(b.quick) ? b.quick : [])
    .map(s => ({ t: String(s.t || ""), ids: Array.isArray(s.ids) ? s.ids.filter(Boolean) : [] }))
    .filter(s => s.ids.length);
}
function showQuickFab() {
  const f = $("#quickFab");
  if (f) f.hidden = !(lastOrder() || quickSections().length);
}
function qkSize(it, k) {
  const sizes = it.sizes || [];
  return sizes.find(s => s.k === k) || sizes[0] || null;
}
function qkAdd(it, sizeK, qty) {
  const s = qkSize(it, sizeK);
  if (!s) return false;
  const key = [it.id, s.k, "", ""].join("|");
  const found = state.cart.find(c => c.key === key);
  if (found) found.qty += qty;
  else state.cart.push({
    key, id: it.id, name: it.ar, cat: it.cat, size: s.k, sizeLabel: s.label || s.k,
    choices: "", extras: "", unit: s.price, qty,
    img: it.img || imgFor(state.cats.find(c => c.id === it.cat) || { id: it.cat })
  });
  return true;
}
function qkRow(it, meta, end) {
  return `<div class="cline">
    <img class="cline__img" src="/assets/${esc(it.img || imgFor({ id: it.cat }))}" alt="${esc(it.ar)}" data-cat="${esc(it.cat)}" onerror="imgFallback(this)" loading="lazy" decoding="async">
    <div class="cline__main"><div class="cline__name">${esc(itemName(it))}</div><div class="cline__meta">${meta}</div></div>
    <div class="cline__end">${end}</div>
  </div>`;
}
function qkWhen(at) {
  if (!at) return "";
  const day = 86400000;
  const diff = Math.floor((Date.now() - at) / day);
  if (diff <= 0) return "النهاردة";
  if (diff === 1) return "امبارح";
  if (diff < 7) return `من ${diff} أيام`;
  return new Date(at).toLocaleDateString(isEN() ? "en-GB" : "ar-EG-u-nu-latn", { day: "numeric", month: "long" });
}
async function openQuick() {
  openSheet("quickSheet");
  const body = $("#quickBody");
  if (!body) return;
  body.innerHTML = `<div class="empty"><b>بنجهّز طلبك…</b></div>`;
  const ref = lastOrder();
  let order = ref && (ref.items || []).length ? ref : null;
  if (!order && ref && ref.id) order = await FB.getOrder(ref.id).catch(() => null);
  renderQuick(order);
}
function renderQuick(order) {
  const body = $("#quickBody");
  if (!body) return;
  const secs = quickSections();
  const out = [];

  if (order && (order.items || []).length) {
    const rows = [];
    let plainTotal = 0, plainCount = 0, needPick = 0, gone = 0;
    (order.items || []).forEach(l => {
      const it = (state.items || []).find(x => x.id === l.id) || null;
      if (!it || it.available === false) {
        gone++;
        rows.push(`<div class="cline">
          <img class="cline__img" src="/assets/${esc((it && it.img) || imgFor({ id: (it && it.cat) || "waffle" }))}" alt="" loading="lazy" decoding="async">
          <div class="cline__main"><div class="cline__name">${esc(l.name || "صنف")}</div><div class="cline__meta">${esc(l.sizeLabel || "")}</div></div>
          <div class="cline__end"><span class="qk__off">مش متاح</span></div>
        </div>`);
        return;
      }
      const s = qkSize(it, l.size);
      const hasOpts = !!(String(l.extras || "").trim() || String(l.choices || "").trim());
      /* quantity times the UNIT price, never quantity times the line total: a
         line reading "2 × 190" beside a 285 total is a number the customer can
         do the sum on and catch us out. The line total sits beside it. */
      const meta = [esc(s.label || s.k), `${l.qty} × ${egp(s.price)}`].filter(Boolean).join(" · ");
      const money = `<span class="cline__price">${egp(s.price * l.qty)}</span>`;
      if (hasOpts) {
        needPick++;
        rows.push(qkRow(it, `${meta} · ${esc(String(l.extras || l.choices))}`, `${money}<button class="favadd" type="button" data-qpick="${esc(it.id)}">اختار</button>`));
      } else {
        plainTotal += s.price * l.qty; plainCount += l.qty;
        rows.push(qkRow(it, meta, `${money}<button class="favadd" type="button" data-qadd="${esc(it.id)}" data-size="${esc(s.k)}" data-qty="${l.qty}">أضف</button>`));
      }
    });
    out.push(`<div class="qk__last">
      <div class="qk__top">
        <span class="qk__num">طلب #${esc(String(order.num || ""))}</span>
        <span class="qk__meta">${esc(order.branchName || branchName(order.branchId) || "")}${order.at ? ` · ${qkWhen(order.at)}` : ""}</span>
      </div>
      ${rows.join("")}
      ${plainCount ? `<button class="btn btn--maroon qk__go" type="button" data-qall>ضيف الكل للسلة · ${egp(plainTotal)}</button>` : ""}
      ${needPick ? `<p class="qk__note" style="margin-top:10px">${needPick === 1 ? "صنف فيه إضافات" : `${needPick} أصناف فيهم إضافات`} — دوس «اختار» تختارهم تاني بالسعر النهاردة.</p>` : ""}
      ${gone ? `<p class="qk__note">${gone === 1 ? "صنف مش متاح دلوقتي" : `${gone} أصناف مش متاحة دلوقتي`}، شيلناه من الطلب.</p>` : ""}
    </div>`);
  }

  secs.forEach((sec) => {
    const pool = sec.ids.map(id => (state.items || []).find(x => x.id === id)).filter(it => it && it.available !== false);
    if (!pool.length) return;
    const pick = pool.slice().sort(() => Math.random() - 0.5).slice(0, 4);
    out.push(`<div class="qk__sec">
      <div class="qk__ttl">${esc(sec.t || "جرّب حاجة")}</div>
      <p class="qk__note">${sec.t ? "اختيارات من الفرع" : "اختيارات عشوائية من المنيو"}</p>
      ${pick.map(it => {
        const s = qkSize(it, "");
        /* the section name alone can repeat inside one menu - two items called نوتيلا
           sat in the same section and read as duplicates - so the row says which
           category it came from before the size and the price */
        const qkCat = ((state.cats.find((c) => c.id === it.cat) || {}).ar || "").trim();
        const qkMeta = [qkCat, s.label || s.k, egp(s.price)].filter(Boolean).join(" · ");
        return qkRow(it, esc(qkMeta), `<button class="favadd" type="button" data-qadd="${esc(it.id)}" data-size="${esc(s.k)}" data-qty="1">أضف</button>`);
      }).join("")}
    </div>`);
  });

  if (!out.length) {
    body.innerHTML = `<div class="empty">
      <b>لسه مفيش طلب تاني</b>
      <p>أول ما تطلب، طلبك هيفضل هنا وتقدر تعيده بضغطة من غير ما تختار تاني.</p>
      <button class="btn btn--maroon" type="button" data-close>اتفرج على المنيو</button>
    </div>`;
    return;
  }

  body.innerHTML = out.join("");
  const done = (msg) => { saveCart(); renderCart(); popCount(); if (navigator.vibrate) navigator.vibrate(12); toast(msg); closeAll(); };
  body.querySelectorAll("[data-qadd]").forEach(b => {
    b.onclick = () => {
      const it = (state.items || []).find(x => x.id === b.dataset.qadd);
      if (!it) return;
      if (qkAdd(it, b.dataset.size, Math.max(1, Number(b.dataset.qty) || 1))) done(L(`اتضاف ${itemName(it)} للسلة`, `${itemName(it)} added to the cart`));
    };
  });
  body.querySelectorAll("[data-qpick]").forEach(b => {
    b.onclick = () => { closeAll(); setTimeout(() => openItem(b.dataset.qpick), 220); };
  });
  const all = body.querySelector("[data-qall]");
  if (all) all.onclick = () => {
    let n = 0;
    body.querySelectorAll("[data-qadd]").forEach(b => {
      const it = (state.items || []).find(x => x.id === b.dataset.qadd);
      if (it && qkAdd(it, b.dataset.size, Math.max(1, Number(b.dataset.qty) || 1))) n++;
    });
    if (n) done(L(`${n === 1 ? "صنف اتضاف" : `${n} أصناف اتضافت`} للسلة`, `${n} ${n === 1 ? "item" : "items"} added to the cart`));
  };
}

/* The floating buttons used to hide themselves when a card's add button was
   under them, on a scroll listener. On a phone that fires constantly: the
   support icon blinked out and back on every scroll, which is what the owner
   saw and reported. A control that comes and goes is worse than one that sits
   over something, so they stay put now and the page keeps room for them at the
   bottom instead. */


/* ---------------- the three home blocks ----------------
   Painted once at boot. Everything here reads state the site already keeps:
   the add-ons come from the same list the item sheet reads, and the again card
   reads the order this device placed last (localStorage "vitwar_last_order",
   written by submitOrder). A re-order rebuilds the lines at TODAY's menu
   prices - never the stored ones - and opens the cart, so the customer sees
   what it costs before they confirm anything. */
const AGAIN_PICKS = ["صوص فستق", "فيريرو روشيه", "ميكس مكسرات", "صوص كيندر", "بولة على الوافل", "مارشميلو", "ميكس فاكهة"];

function againLine(line) {
  const it = state.items.find((i) => i.id === line.id);
  if (!it || !Array.isArray(it.sizes) || !it.sizes.length) return null;
  /* sizes is a list of {k, label, price}; the cart stores the size KEY */
  const s = it.sizes.find((x) => x.k === line.size) || it.sizes[0];
  const parts = String(line.choices || "").split(" · ").filter(Boolean);
  let choiceSum = 0;
  parts.forEach((p) => {
    const hit = (it.choices || []).map((c) => (c.options || []).find((o) => optName(o) === p)).find(Boolean);
    choiceSum += optPrice(hit);
  });
  const extraNames = String(line.extras || "").split(" · ").filter(Boolean);
  let extraSum = 0;
  const missing = [];
  extraNames.forEach((n) => {
    const e = extrasLive.find((x) => x.n === n);
    if (e) extraSum += Number(e.p) || 0; else missing.push(n);
  });
  const unit = (Number(s.price) || 0) + choiceSum + extraSum;
  const choiceTxt = parts.join(" · ");
  const extraTxt = extraNames.filter((n) => !missing.includes(n)).join(" · ");
  return { it, s, unit, choiceTxt, extraTxt, missing, qty: Math.max(1, Number(line.qty) || 1) };
}

/* The menu is where the cards live, so the floating repeat control steps aside
   there: a fixed control that covers a card's title is worse than one that
   waits for you to scroll back up. */
function watchMenuForFab() {
  const menu = document.getElementById("menu");
  if (!menu || typeof IntersectionObserver === "undefined") return;
  const io = new IntersectionObserver((rows) => {
    const any = rows.some((r) => r.isIntersecting);
    document.body.classList.toggle("in-menu", any);
  }, { rootMargin: "-40px 0px -40px 0px", threshold: 0 });
  io.observe(menu);
}

function reorderLast() {
  let last = null;
  try { last = JSON.parse(localStorage.getItem("vitwar_last_order") || "null"); } catch (e) {}
  if (!last || !Array.isArray(last.items) || !last.items.length) { goMenu(); return; }
  let added = 0, dropped = 0;
  last.items.forEach((line) => {
    const r = againLine(line);
    if (!r) { dropped++; return; }
    const key = [r.it.id, r.s.k, r.choiceTxt, r.extraTxt].join("|");
    const found = state.cart.find((c) => c.key === key);
    if (found) found.qty += r.qty;
    else state.cart.push({ key, id: r.it.id, name: r.it.ar, cat: r.it.cat, size: r.s.k, sizeLabel: r.s.label || r.s.k,
      choices: r.choiceTxt, extras: r.extraTxt, unit: r.unit, qty: r.qty,
      img: r.it.img || imgFor(state.cats.find((c) => c.id === r.it.cat) || { id: r.it.cat }) });
    added++;
  });
  saveCart(); renderCart(); popCount();
  if (!added) { toast("الأصناف اللي طلبتها قبل كده مش متاحة دلوقتي — اختار من المنيو"); goMenu(); return; }
  toast(dropped ? `اتضاف ${added} صنف للسلة — ${dropped} مش متاح دلوقتي` : `اتضاف ${added} صنف للسلة`);
  setTimeout(openCart, 240);
}

function goMenu() {
  const m = document.getElementById("menu");
  if (m) m.scrollIntoView({ behavior: "smooth", block: "start" });
}

function paintHomeAdds() {
  const rail = document.getElementById("extrasChips");
  if (rail) {
    rail.innerHTML = AGAIN_PICKS.map((n) => extrasLive.find((e) => e.n === n)).filter(Boolean)
      .map((e) => `<span class="xchip">${esc(e.n)} <b>+${e.p}</b></span>`).join("");
  }
  const title = document.getElementById("againTitle");
  const sub = document.getElementById("againSub");
  const btn = document.getElementById("againBtn");
  if (!title || !btn) return;
  let last = null;
  try { last = JSON.parse(localStorage.getItem("vitwar_last_order") || "null"); } catch (e) {}
  const lines = last && Array.isArray(last.items) ? last.items.length : 0;
  if (last && lines) {
    title.textContent = L(`آخر طلب ليك · #${last.num}`, `Your last order · #${last.num}`);
    sub.textContent = L(`${lines} صنف · ${egp(Number(last.total) || 0)} — دوس كرّره وبنفس الأصناف`,
      `${lines} ${lines === 1 ? "item" : "items"} · ${egp(Number(last.total) || 0)} - tap and you get the same again`);
    btn.textContent = t("كرّره");
    btn.onclick = reorderLast;
  } else {
    title.textContent = t("اطلب اللي طلبته قبل كده");
    sub.textContent = t("أول ما تطلب، طلبك يتحفظ هنا وتقدر تكرره");
    btn.textContent = t("شوف المنيو");
    btn.onclick = goMenu;
  }
}

/* boot last: every top-level const above is initialised by now */
/* The emoji face is 572 KB. Adding its @font-face after the first paint keeps
   it out of the critical path: until this runs the family name resolves to
   nothing and the browser does not fetch it. */
function loadEmojiFace() {
  if (document.getElementById("vt-emoji-face")) return;
  const st = document.createElement("style");
  st.id = "vt-emoji-face";
  st.textContent = "@font-face{font-family:'VitwarEmoji';src:url('/fonts/vitwar-emoji.woff2') format('woff2');"
    + "font-display:swap;font-weight:400;font-style:normal;unicode-range:U+2190-21FF,U+2300-23FF,U+2600-27BF,U+2B00-2BFF,U+1F000-1FAFF}";
  document.head.appendChild(st);
  const fam = "'VitwarEmoji'";
  if (!document.documentElement.style.getPropertyValue("--vt-emoji")) {
    document.documentElement.style.setProperty("--vt-emoji", fam);
  }
}
function scheduleEmojiFace() {
  const go = () => { try { loadEmojiFace(); } catch (e) {} };
  if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 2500 });
  else setTimeout(go, 1200);
}
if (document.readyState === "complete") requestAnimationFrame(scheduleEmojiFace);
else addEventListener("load", () => requestAnimationFrame(scheduleEmojiFace), { once: true });

applyLang();
init().then(openDeepLinkedItem).then(() => { try { paintHomeAdds(); } catch (e) { console.warn("home blocks", e); } }).catch((e) => { document.documentElement.dataset.bootError = String((e && e.message) || e); console.error("boot", e); });

/* ---------------- account ---------------- */
initAccount({ toast, openSheet, closeAll, showTracking, state });
["hdrAcct", "acctDrawer"].forEach((id) => {
  const el = document.getElementById(id);
  if (el) el.onclick = () => {
    shutDrawer();
    openAccount();
  };
});
