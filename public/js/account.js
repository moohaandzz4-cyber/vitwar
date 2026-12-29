/* Vitwar — customer accounts
 * Sign up and sign in with a mobile number or an email, see your orders, and
 * keep the receipt. Guest checkout never goes through here: an account is an
 * offer, not a gate, so nothing in this file is on the path to placing an order.
 */
import * as FB from "./fb.js";
import { t, isEN } from "./i18n.js";

/* One line of English next to the Arabic, for the sentences that are built at
   run time and so can never be a dictionary key on their own. */
const L = (ar, en) => (isEN() && en ? en : ar);

let ctx = null;          // { toast, openSheet, closeAll, showTracking, state }
let mode = "in";         // "in" | "up"
let busy = false;
let profileCache = null;
let unsub = null;
export function initAccount(context) {
  ctx = context;
  if (unsub) return;
  /* a Google sign-in that fell back to a redirect comes back through here */
  FB.googleRedirectResult().then((u) => {
    if (u && document.getElementById("acctSheet").classList.contains("show")) render();
  });
  unsub = FB.watchAccount(async (user) => {
    if (user) {
      /* only load the record when it is a different account. Re-reading it here
         right after a sign-in hands back Firestore's cached copy, which can
         still be the one from before the email was written, and the sheet would
         show "—" for an email the account already has. */
      if (!profileCache || profileCache.id !== user.uid) {
        profileCache = (await FB.getProfile(user.uid)) || null;
      }
      applyProfileToCheckout();
    } else {
      profileCache = null;
    }
    if (document.getElementById("acctSheet").classList.contains("show")) render();
  });
}

/* Prefill checkout from the saved profile. Only fills empty fields: it must
   never overwrite what the customer typed on this screen. */
function applyProfileToCheckout() {
  const co = ctx && ctx.state && ctx.state.co;
  if (!co || !profileCache) return;
  if (!co.name && profileCache.name) co.name = profileCache.name;
  if (!co.phone && profileCache.phone) co.phone = profileCache.phone;
  if (!co.address && profileCache.address) co.address = profileCache.address;
}

export async function openAccount() {
  ctx.openSheet("acctSheet");
  /* the history write at checkout is fire-and-forget, so the sheet reads the
     profile fresh on open instead of trusting what was loaded at sign-in */
  const u = FB.currentAccount();
  if (u && !u.isAnonymous) {
    /* the address and whether it is confirmed live on the auth record, and a
       confirmation can be opened on another device, so read it fresh */
    await FB.refreshAccount();
    try {
      const fresh = await FB.getProfile(u.uid);
      if (fresh) profileCache = fresh;
    } catch (e) { console.warn("profile", e); }
    await loadServerOrders();
  }
  render();
}

export async function recordOrder(entry) {
  const u = FB.currentAccount();
  if (!u) return;
  await FB.addOrderToHistory(u.uid, entry);
  if (profileCache) profileCache.history = [...(Array.isArray(profileCache.history) ? profileCache.history : []), entry];
}

/* ---------- rendering ---------- */
function localPhone(v) {
  let d = FB.digitsOnly(v);
  if (d.startsWith("0020")) d = d.slice(4);
  else if (d.startsWith("20") && d.length > 11) d = d.slice(2);
  if (!d.startsWith("0") && d.length === 10) d = "0" + d;
  return d;
}

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const egp = (n) => `${Math.round(Number(n) || 0).toLocaleString("en-US")} ${isEN() ? "EGP" : "ج.م"}`;
const STATUS_AR = { new: "طلب جديد", accepted: "اتقبل", preparing: "بيتجهّز", ready: "جاهز", on_way: "في الطريق", done: "اتسلّم", rejected: "مرفوض" };
const STATUS_EN = { new: "New", accepted: "Accepted", preparing: "Preparing", ready: "Ready", on_way: "On the way", done: "Delivered", rejected: "Refused" };
const statusText = (st) => (isEN() ? STATUS_EN : STATUS_AR)[st] || st;

function render() {
  const body = document.getElementById("acctBody");
  const foot = document.getElementById("acctFoot");
  const title = document.getElementById("acctTitle");
  if (!body) return;
  const user = FB.currentAccount();
  if (user) {
    title.textContent = t("حسابي");
    renderSignedIn(body, foot, user);
  } else {
    title.textContent = mode === "up" ? t("حساب جديد") : t("دخول");
    renderSignedOut(body, foot);
  }
}

/* Google sign-in opens a window and comes back through storage the two pages
   share. Inside the WebView an app shows when a link is tapped, that storage is
   partitioned per site, so the return trip fails with "missing initial state" -
   an error that reads as a broken site. There is nothing to fix from here, so
   the button is offered only where the flow works, and where the answer is
   unclear it stays hidden: a missing button is a small thing, that error is not. */
/* The native app's own Google sign-in. A WebView cannot run Google's web flow,
   so the app does it natively and hands the page an ID token through this
   interface: VitwarNative.googleSignIn() with no arguments, answered by
   VitwarAuth.googleIdToken(token) or VitwarAuth.googleError(message). Where no
   bridge exists nothing changes and the button stays hidden inside a WebView. */
function nativeGoogle() {
  const n = window.VitwarNative;
  return n && typeof n.googleSignIn === "function" ? n : null;
}

function inAppBrowser() {
  const ua = navigator.userAgent || "";
  if (/FBAN|FBAV|FB_IAB|Instagram|Line\/|Snapchat|TikTok|musical_ly|Twitter|GSA\/|WhatsApp|Pinterest/i.test(ua)) return true;
  if (/;\s*wv\)/i.test(ua) || /Android[^)]*Version\/[\d.]+ Chrome/i.test(ua)) return true;  // Android WebView
  if (/iPhone|iPad|iPod/i.test(ua) && !/Safari/i.test(ua)) return true;                        // iOS WKWebView
  return !/Chrome|CriOS|Firefox|FxiOS|Edg|OPR|SamsungBrowser|Safari/i.test(ua);
}

function renderSignedOut(body, foot) {
  body.innerHTML = `
    <div class="acct__tabs" role="tablist">
      <button class="acct__tab ${mode === "in" ? "is-on" : ""}" data-tab="in" role="tab">${t("دخول")}</button>
      <button class="acct__tab ${mode === "up" ? "is-on" : ""}" data-tab="up" role="tab">${t("حساب جديد")}</button>
    </div>
    ${mode === "up" ? `<div class="field"><label>${t("الاسم")}</label><input id="acctName" autocomplete="name" placeholder="${t("اسمك")}"></div>` : ""}
    <div class="field">
      <label>${t("الموبايل")}</label>
      <input id="acctPhone" type="tel" inputmode="tel" autocomplete="tel" dir="ltr" placeholder="01xxxxxxxxx">
    </div>
    <div class="field">
      <label>${t("الإيميل")}</label>
      <input id="acctEmail" type="email" inputmode="email" autocomplete="email" dir="ltr" placeholder="you@mail.com">
    </div>
    <div class="field">
      <label>${t("الباسورد")}</label>
      <input id="acctPw" type="password" autocomplete="${mode === "up" ? "new-password" : "current-password"}" placeholder="${t("6 حروف على الأقل")}">
    </div>
    ${inAppBrowser() && !nativeGoogle() ? "" : `<div class="acct__or"><span>${t("أو")}</span></div>
    <button class="acct__google" id="acctGoogle" type="button">
      <svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285F4" d="M45.1 24.5c0-1.6-.1-2.8-.4-4.1H24v7.8h11.9c-.2 2-1.5 5-4.3 7l6.6 5.1c3.9-3.6 6.9-8.9 6.9-15.8z"/><path fill="#34A853" d="M24 46c6.2 0 11.4-2 15.2-5.6l-6.6-5.1c-1.8 1.2-4.2 2.1-8.6 2.1-5.9 0-10.9-3.9-12.7-9.2l-6.9 5.3C8.3 41 15.5 46 24 46z"/><path fill="#FBBC05" d="M11.3 28.2c-.5-1.4-.8-2.8-.8-4.2s.3-2.9.8-4.2l-6.9-5.3C2.9 17.5 2 20.6 2 24s.9 6.5 2.4 9.5l6.9-5.3z"/><path fill="#EA4335" d="M24 10.7c4.2 0 7 1.8 8.6 3.3l5.9-5.7C34.9 4.8 29.7 2 24 2 15.5 2 8.3 7 4.4 14.5l6.9 5.3C13.1 14.6 18.1 10.7 24 10.7z"/></svg>
      <span>${t("الدخول بجوجل")}</span>
    </button>`}
    <div class="note" id="acctErr" hidden></div>
    <button class="acct__link" id="acctForgot" type="button">${t("نسيت الباسورد؟")}</button>
    <div class="note">${t("الحساب اختياري — تقدر تطلب كاش عادي من غير ما تسجّل.")}</div>`;
  foot.innerHTML = `<button class="btn btn--maroon btn--block" id="acctGo">${mode === "up" ? t("أنشئ الحساب") : t("دخول")}</button>`;

  body.querySelectorAll("[data-tab]").forEach((b) => {
    b.onclick = () => { mode = b.dataset.tab; render(); };
  });
  foot.querySelector("#acctGo").onclick = () => submit();
  body.querySelector("#acctForgot").onclick = () => forgot();
  const gbtn = body.querySelector("#acctGoogle");
  if (gbtn) gbtn.onclick = () => google();
  const idEl = body.querySelector("#acctPhone");
  if (idEl) idEl.focus();
}

function err(msg) {
  const el = document.getElementById("acctErr");
  if (!el) return ctx.toast(msg);
  el.hidden = false;
  el.textContent = msg;
}

const ERROR_AR = {
  "auth/invalid-credential": "البيانات مش صح. راجع الموبايل والباسورد.",
  "auth/wrong-password": "الباسورد مش صح.",
  "auth/user-not-found": "مفيش حساب بالبيانات دي.",
  "auth/invalid-email": "الموبايل أو الإيميل مش مظبوط.",
  "auth/missing-password": "اكتب الباسورد.",
  "auth/weak-password": "الباسورد قصير — 6 حروف على الأقل.",
  "auth/email-already-in-use": "الرقم أو الإيميل ده عليه حساب بالفعل. جرّب تدخل.",
  "auth/too-many-requests": "محاولات كتير. استنى شوية وجرّب تاني.",
  "auth/network-request-failed": "النت مش مظبوط. جرّب تاني.",
  "acct/email-mismatch": "الإيميل مش مطابق لللي على الحساب. اكتب نفس الإيميل، أو كلّم الفرع على 01022231335.",
};

function errorText(e) {
  const code = (e && e.code) || "";
  return t(ERROR_AR[code] || "حصلت مشكلة، جرّب تاني.");
}

/* One tap, the account appears, and the customer document is written with the
   same shape the address-and-password path writes, so everything downstream
   (the customer book, the profile, the order history) behaves identically. */
async function google() {
  if (busy) return;
  const btn = document.getElementById("acctGoogle");
  busy = true;
  if (btn) { btn.disabled = true; btn.classList.add("is-busy"); }
  try {
    const bridge = nativeGoogle();
    let user;
    if (bridge) {
      /* ask the app for a Google token and wait for it to call back */
      const token = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Object.assign(new Error("timeout"), { code: "auth/timeout" })), 60000);
        window.VitwarAuth = {
          googleIdToken: (t) => { clearTimeout(timer); resolve(String(t || "")); },
          googleError: (m) => { clearTimeout(timer); reject(Object.assign(new Error(String(m || "google")), { code: "auth/google-native" })); },
        };
        try { bridge.googleSignIn(); } catch (e) { clearTimeout(timer); reject(e); }
      });
      user = await FB.signInWithGoogleIdToken(token);
    } else {
      user = await FB.accountSignInWithGoogle();
    }
    if (!user) return; // a redirect is in flight; the page reloads into it
    const name = user.displayName || "";
    const email = String(user.email || "").toLowerCase();
    try { await FB.recordCustomer({ name, email }); } catch (e) { console.warn("customer book", e); }
    try {
      const existing = await FB.getProfile(user.uid);
      if (!existing) await FB.saveProfile(user.uid, { name, email, createdAt: FB.serverTimestamp() });
    } catch (e) { console.warn("profile", e); }
    profileCache = (await FB.getProfile(user.uid)) || { name, email, history: [] };
    applyProfileToCheckout();
    ctx.toast(L(`أهلاً ${name || "بيك"} ✓`, `Welcome ${name || "back"} ✓`));
    mode = "in";
    render();
  } catch (e) {
    console.warn("google", e);
    err(t("مش عارف أدخّلك بجوجل دلوقتي — جرّب تاني أو استخدم الإيميل."));
  } finally {
    busy = false;
    const b2 = document.getElementById("acctGoogle");
    if (b2) { b2.disabled = false; b2.classList.remove("is-busy"); }
  }
}

async function submit() {
  if (busy) return;
  const nameEl = document.getElementById("acctName");
  const name = nameEl ? nameEl.value.trim() : "";
  const phone = (document.getElementById("acctPhone").value || "").trim();
  const email = (document.getElementById("acctEmail").value || "").trim().toLowerCase();
  const pw = document.getElementById("acctPw").value;
  /* One identifier is enough to sign in: the address alone, or the number
     alone. The page used to demand both and then blamed the field that was
     missing, which reads as "you typed it wrong" to somebody who typed it
     right. Signing up still needs the address, because that is what Firebase
     keeps the password against. */
  const okPhone = !!phone && FB.isMobileId(phone);
  const okEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
  if (mode === "up" && !name) return err(t("اكتب اسمك"));
  if (!okPhone && !okEmail) return err(t("اكتب إيميل أو موبايل عشان تدخل"));
  if (mode === "up" && !okEmail) return err(t("التسجيل محتاج إيميل — عشان تدخل بيه بعدين"));
  if (!pw || pw.length < 6) return err(t("الباسورد 6 حروف على الأقل"));

  busy = true;
  const btn = document.getElementById("acctGo");
  if (btn) { btn.disabled = true; btn.textContent = t("لحظة…"); }
  try {
    const user = mode === "up"
      ? await FB.accountSignUp({ phone: okPhone ? phone : "", email, password: pw })
      : (okEmail && !okPhone)
        ? await FB.accountSignInEmail({ email, password: pw })
        : await FB.accountSignIn({ phone: okPhone ? phone : "", email: okEmail ? email : "", password: pw });
    const data = { name: name || (profileCache && profileCache.name) || "", phone: phone ? localPhone(phone) : "", email };
    // the account itself is the important part; a profile write that fails must
    // not turn a successful sign-up into an error the customer sees
    try {
      await FB.recordCustomer({ name: data.name, phone: data.phone, email: data.email });
    } catch (e) { console.warn("customer book", e); }
    try {
      const existing = await FB.getProfile(user.uid);
      if (mode === "up" || !existing) {
        await FB.saveProfile(user.uid, { ...data, createdAt: FB.serverTimestamp() });
      } else {
        /* an account from before this change has no email on it: the one typed
           at sign-in becomes the account's, which is the whole gate */
        const patch = {};
        if (!existing.email && data.email) patch.email = data.email;
        if (!existing.phone && data.phone) patch.phone = data.phone;
        if (Object.keys(patch).length) await FB.saveProfile(user.uid, patch);
      }
    } catch (e) {
      console.warn("profile", e);
    }
    await claimLocalOrders(user, data.phone);
    await loadServerOrders();
    /* what was typed wins over a cached read: the profile write above can come
       back from Firestore's local cache still showing the old record, and the
       account sheet must never show "—" for the email just written */
    const fresh = await FB.getProfile(user.uid);
    /* the typed name wins, but signing in types none: the stored name must not
       be wiped by the empty field, or the sheet greets a known customer as a
       stranger every time */
    profileCache = { ...(fresh || {}), ...data, name: data.name || (fresh && fresh.name) || "", history: (fresh && fresh.history) || [] };
    applyProfileToCheckout();
    if (mode === "up") FB.sendVerifyEmail().catch(() => {});
    ctx.toast(mode === "up" ? t("الحساب اتعمل ✓") : t("أهلاً بيك تاني ✓"));
    mode = "in";
    render();
  } catch (e) {
    console.warn("account", e);
    const code = (e && e.code) || "";
    /* the mismatch is the one refusal that needs a way out, not an error code */
    err(code === "acct/email-mismatch"
      ? t("الباسورد صح، بس الإيميل ده مش الإيميل المسجّل على الرقم. اكتب نفس الإيميل اللي على حسابك، أو كلّم الفرع على 01022231335 وهما يظبطوهولك.")
      : errorText(e));
    if (btn) { btn.disabled = false; btn.textContent = mode === "up" ? t("أنشئ الحساب") : t("دخول"); }
  } finally {
    busy = false;
  }
}

async function forgot() {
  const phone = (document.getElementById("acctPhone").value || "").trim();
  const email = (document.getElementById("acctEmail").value || "").trim().toLowerCase();
  if (!phone || !FB.isMobileId(phone)) return err(t("اكتب رقم الموبايل بتاع الحساب"));
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err(t("اكتب الإيميل اللي على حسابك"));
  let state = "";
  try { state = (await FB.accountCheck({ phone, email })).state || ""; } catch (e) { state = ""; }
  if (state === "ok") {
    await FB.accountReset(email);
    return ctx.toast(t("بعتنالك لينك تغيير الباسورد على ") + email);
  }
  if (state === "no-email") {
    return err(t("الحساب ده لسه مفيش إيميل عليه، فمفيش لينك يتبعت. ادخل بالموبايل والإيميل والباسورد مرة واحدة وهيتحفظ، أو كلّم الفرع على 01022231335 وهما يغيّروهولك."));
  }
  if (state === "email-mismatch") {
    return err(t("الإيميل ده مش الإيميل اللي على الحساب. اكتب نفس الإيميل اللي سجلت بيه، أو كلّم الفرع على 01022231335 وهما يظبطوهولك."));
  }
  if (state === "unknown-number") {
    return err(t("مفيش حساب بالرقم ده. اتأكد من الرقم، أو كلّم الفرع على 01022231335."));
  }
  return err(t("مش عارفين نبعت اللينك دلوقتي. جرّب تاني، أو كلّم الفرع على 01022231335."));
}

/* A customer can order as a guest and only then make an account. The guest
   order was written under the anonymous uid, so it would never appear under the
   account; this copies the orders this device placed with the same mobile
   number into the account's history, once each. */
async function claimLocalOrders(user, phone) {
  const want = FB.digitsOnly(phone || "");
  if (!user || !want) return;
  let local = [];
  try { local = JSON.parse(localStorage.getItem("vitwar_my_orders") || "[]"); } catch (e) { return; }
  if (!Array.isArray(local) || !local.length) return;
  let have = {};
  try {
    const p = await FB.getProfile(user.uid);
    (Array.isArray(p && p.history) ? p.history : []).forEach((h) => { if (h && h.id) have[h.id] = 1; });
  } catch (e) {}
  for (const o of local.slice(0, 20)) {
    if (!o || !o.id || have[o.id]) continue;
    const full = await FB.getOrder(o.id).catch(() => null);
    const ph = full && full.customer ? FB.digitsOnly(full.customer.phone || "") : "";
    if (ph !== want) continue;
    await FB.addOrderToHistory(user.uid, { id: o.id, num: o.num, total: o.total, at: o.at || Date.now() });
  }
}

/* The account's own orders, from two places: the history written at checkout,
   and the server route that also finds the orders this customer placed as a
   guest under the same mobile number (the rules stop the page reading those
   itself). One row per order, newest first. */
let serverOrders = [];
function mergeOrders(history) {
  const seen = {};
  const out = [];
  for (const o of [...(serverOrders || []), ...history]) {
    if (!o || !o.id || seen[o.id]) continue;
    seen[o.id] = 1;
    out.push(o);
  }
  return out.sort((a, b) => (b.at || 0) - (a.at || 0));
}

async function loadServerOrders() {
  try {
    serverOrders = await FB.myOrders();
  } catch (e) { serverOrders = []; }
}

async function renderSignedIn(body, foot, user) {
  const p = profileCache || {};
  const who = p.name || t("أهلاً");
  const contact = p.phone || p.email || "";
  /* the history lives in its own field; an older profile that still carries a
     numeric orders counter must never take the sheet down - it reads as empty */
  const orders = mergeOrders(Array.isArray(p.history) ? p.history : []);

  /* The address is the one thing the customer can prove, so the sheet offers
     the confirmation mail where the account has a real inbox and has not used
     it yet. Nothing here gates an order: an unconfirmed customer checks out
     like anybody else, and the line says only what is true. */
  const em = FB.accountEmail();
  const needsVerify = em.kind === "unconfirmed";
  body.innerHTML = `
    <div class="acct__hi">
      <b>${esc(who)}</b>
      ${contact ? `<span dir="ltr">${esc(contact)}</span>` : ""}
    </div>
    ${p.phone || p.email ? `<div class="note" style="margin:0 0 12px">${t("الموبايل")}: <b dir="ltr">${esc(p.phone || "—")}</b><br>${t("الإيميل")}: <b dir="ltr">${esc(p.email || "—")}</b></div>` : ""}
    ${needsVerify ? `<div class="note" id="acctVerify" style="margin:0 0 12px">${t("الإيميل ده لسه مش متأكد.")} <b dir="ltr">${esc(em.email)}</b><br><button class="acct__link" id="acctVerifyBtn" type="button">${t("ابعت لينك التأكيد")}</button></div>` : ""}
    <div class="acct__sec">${t("طلباتي")}</div>
    <div id="acctOrders">${orders.length ? `<div class="empty"><b>${t("بنحمّل طلباتك…")}</b></div>` : `<div class="empty"><b>${t("مفيش طلبات لسه")}</b>${t("أول ما تطلب، طلبك هيظهر هنا.")}</div>`}</div>`;
  foot.innerHTML = `<button class="btn btn--line btn--block" id="acctOut">${t("تسجيل الخروج")}</button>`;
  const vbtn = document.getElementById("acctVerifyBtn");
  if (vbtn) vbtn.onclick = async () => {
    vbtn.disabled = true;
    const sent = await FB.sendVerifyEmail();
    vbtn.disabled = false;
    ctx.toast(sent ? t("بعتنا لينك التأكيد على إيميلك ✓") : t("مش عارف أبعت اللينك دلوقتي — جرّب تاني."));
  };
  foot.querySelector("#acctOut").onclick = async () => {
    await FB.accountSignOut();
    profileCache = null;
    ctx.toast(t("خرجت من الحساب"));
    mode = "in";
    render();
  };

  if (!orders.length) return;
  const rows = await Promise.all(orders.slice(0, 12).map(async (o) => {
    const full = await FB.getOrder(o.id);
    const status = full ? statusText(full.status) : "—";
    const total = full ? full.total : o.total;
    const when = new Date((o.at || 0) || Date.now());
    const dateAr = new Intl.DateTimeFormat(isEN() ? "en-GB" : "ar-EG-u-nu-latn", { day: "numeric", month: "short", timeZone: "Africa/Cairo" }).format(when);
    return `<button class="acct__ord" data-open="${esc(o.id)}">
      <span class="acct__ord-num">#${esc(o.num)}</span>
      <span class="acct__ord-meta">${esc(dateAr)} · ${esc(egp(total))}</span>
      <span class="acct__ord-st">${esc(status)}</span>
    </button>`;
  }));
  const box = document.getElementById("acctOrders");
  if (!box) return;
  box.innerHTML = rows.join("");
  box.querySelectorAll("[data-open]").forEach((b) => {
    b.onclick = () => { ctx.closeAll(); ctx.showTracking(b.dataset.open); };
  });
}
