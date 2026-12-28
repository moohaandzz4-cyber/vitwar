/* Vitwar — customer accounts
 * Sign up and sign in with a mobile number or an email, see your orders, and
 * keep the receipt. Guest checkout never goes through here: an account is an
 * offer, not a gate, so nothing in this file is on the path to placing an order.
 */
import * as FB from "./fb.js";

let ctx = null;          // { toast, openSheet, closeAll, showTracking, state }
let mode = "in";         // "in" | "up"
let busy = false;
let profileCache = null;
let unsub = null;
let emailForm = false;    // the account sheet is showing the email form instead of the list

/* The address a confirmation link was just sent to. Firebase keeps the account
   on its old address until the link is opened, so this is the only way the page
   can say "waiting on that one" between the send and the click. */
const PENDING_KEY = "vitwar_email_pending";
function pendingEmail() {
  try { return localStorage.getItem(PENDING_KEY) || ""; } catch (e) { return ""; }
}
function setPendingEmail(v) {
  try { if (v) localStorage.setItem(PENDING_KEY, v); else localStorage.removeItem(PENDING_KEY); } catch (e) {}
}

export function initAccount(context) {
  ctx = context;
  if (unsub) return;
  /* a Google sign-in that fell back to a redirect comes back through here */
  FB.googleRedirectResult().then((u) => {
    if (u && document.getElementById("acctSheet").classList.contains("show")) render();
  });
  unsub = FB.watchAccount(async (user) => {
    if (user) {
      profileCache = (await FB.getProfile(user.uid)) || null;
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
const egp = (n) => `${Math.round(Number(n) || 0).toLocaleString("en-US")} ج.م`;
const STATUS_AR = { new: "طلب جديد", accepted: "اتقبل", preparing: "بيتجهّز", ready: "جاهز", on_way: "في الطريق", done: "اتسلّم", rejected: "مرفوض" };

function render() {
  const body = document.getElementById("acctBody");
  const foot = document.getElementById("acctFoot");
  const title = document.getElementById("acctTitle");
  if (!body) return;
  const user = FB.currentAccount();
  if (user) {
    title.textContent = "حسابي";
    renderSignedIn(body, foot, user);
  } else {
    title.textContent = mode === "up" ? "حساب جديد" : "دخول";
    renderSignedOut(body, foot);
  }
}

/* Google sign-in opens a window and comes back through storage the two pages
   share. Inside the WebView an app shows when a link is tapped, that storage is
   partitioned per site, so the return trip fails with "missing initial state" -
   an error that reads as a broken site. There is nothing to fix from here, so
   the button is offered only where the flow works, and where the answer is
   unclear it stays hidden: a missing button is a small thing, that error is not. */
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
      <button class="acct__tab ${mode === "in" ? "is-on" : ""}" data-tab="in" role="tab">دخول</button>
      <button class="acct__tab ${mode === "up" ? "is-on" : ""}" data-tab="up" role="tab">حساب جديد</button>
    </div>
    ${mode === "up" ? `<div class="field"><label>الاسم</label><input id="acctName" autocomplete="name" placeholder="اسمك"></div>` : ""}
    <div class="field">
      <label>الموبايل أو الإيميل</label>
      <input id="acctId" inputmode="text" autocomplete="username" placeholder="01xxxxxxxxx أو you@mail.com">
    </div>
    <div class="field">
      <label>الباسورد</label>
      <input id="acctPw" type="password" autocomplete="${mode === "up" ? "new-password" : "current-password"}" placeholder="6 حروف على الأقل">
    </div>
    ${inAppBrowser() ? "" : `<div class="acct__or"><span>أو</span></div>
    <button class="acct__google" id="acctGoogle" type="button">
      <svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285F4" d="M45.1 24.5c0-1.6-.1-2.8-.4-4.1H24v7.8h11.9c-.2 2-1.5 5-4.3 7l6.6 5.1c3.9-3.6 6.9-8.9 6.9-15.8z"/><path fill="#34A853" d="M24 46c6.2 0 11.4-2 15.2-5.6l-6.6-5.1c-1.8 1.2-4.2 2.1-8.6 2.1-5.9 0-10.9-3.9-12.7-9.2l-6.9 5.3C8.3 41 15.5 46 24 46z"/><path fill="#FBBC05" d="M11.3 28.2c-.5-1.4-.8-2.8-.8-4.2s.3-2.9.8-4.2l-6.9-5.3C2.9 17.5 2 20.6 2 24s.9 6.5 2.4 9.5l6.9-5.3z"/><path fill="#EA4335" d="M24 10.7c4.2 0 7 1.8 8.6 3.3l5.9-5.7C34.9 4.8 29.7 2 24 2 15.5 2 8.3 7 4.4 14.5l6.9 5.3C13.1 14.6 18.1 10.7 24 10.7z"/></svg>
      <span>كمّل بجوجل</span>
    </button>`}
    <div class="note" id="acctErr" hidden></div>
    <button class="acct__link" id="acctForgot" type="button">نسيت الباسورد؟</button>
    <div class="note">الحساب اختياري — تقدر تطلب كضيف عادي من غير ما تسجّل.</div>`;
  foot.innerHTML = `<button class="btn btn--maroon btn--block" id="acctGo">${mode === "up" ? "أنشئ الحساب" : "دخول"}</button>`;

  body.querySelectorAll("[data-tab]").forEach((b) => {
    b.onclick = () => { mode = b.dataset.tab; render(); };
  });
  foot.querySelector("#acctGo").onclick = () => submit();
  body.querySelector("#acctForgot").onclick = () => forgot();
  const gbtn = body.querySelector("#acctGoogle");
  if (gbtn) gbtn.onclick = () => google();
  const idEl = body.querySelector("#acctId");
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
  "mobile-no-reset": "الحساب ده على الموبايل من غير إيميل، فمفيش رسالة تتاعته. كلّم الفرع على واتساب ونظبطها معاك.",
};

function errorText(e) {
  const code = (e && e.code) || "";
  return ERROR_AR[code] || "حصلت مشكلة، جرّب تاني.";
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
    const user = await FB.accountSignInWithGoogle();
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
    ctx.toast(`أهلاً ${name || "بيك"} ✓`);
    mode = "in";
    render();
  } catch (e) {
    console.warn("google", e);
    err("مش عارف أدخّلك بجوجل دلوقتي — جرّب تاني أو استخدم الإيميل.");
  } finally {
    busy = false;
    const b2 = document.getElementById("acctGoogle");
    if (b2) { b2.disabled = false; b2.classList.remove("is-busy"); }
  }
}

async function submit() {
  if (busy) return;
  const id = document.getElementById("acctId").value.trim();
  const pw = document.getElementById("acctPw").value;
  const nameEl = document.getElementById("acctName");
  const name = nameEl ? nameEl.value.trim() : "";
  if (!id) return err("اكتب الموبايل أو الإيميل");
  if (!pw || pw.length < 6) return err("الباسورد 6 حروف على الأقل");
  if (mode === "up" && !name) return err("اكتب اسمك");

  busy = true;
  const btn = document.getElementById("acctGo");
  if (btn) { btn.disabled = true; btn.textContent = "لحظة…"; }
  try {
    const user = mode === "up"
      ? await FB.accountSignUp({ id, password: pw, name })
      : await FB.accountSignIn({ id, password: pw });
    const data = { name: name || (profileCache && profileCache.name) || "" };
    if (FB.isMobileId(id)) data.phone = localPhone(id);
    else data.email = String(id).trim().toLowerCase();
    // the account itself is the important part; a profile write that fails must
    // not turn a successful sign-up into an error the customer sees
    try {
      // the customer book first: it stamps firstSeen only on a fresh record
      await FB.recordCustomer({ name: data.name, phone: data.phone, email: data.email });
    } catch (e) { console.warn("customer book", e); }
    try {
      if (mode === "up") {
        await FB.saveProfile(user.uid, { ...data, createdAt: FB.serverTimestamp() });
      } else {
        const existing = await FB.getProfile(user.uid);
        if (!existing) await FB.saveProfile(user.uid, data);
      }
    } catch (e) {
      console.warn("profile", e);
    }
    await claimLocalOrders(user, data.phone);
    await loadServerOrders();
    profileCache = (await FB.getProfile(user.uid)) || { ...data, history: [] };
    applyProfileToCheckout();
    ctx.toast(mode === "up" ? "الحساب اتعمل ✓" : "أهلاً بيك تاني ✓");
    mode = "in";
    render();
  } catch (e) {
    console.warn("account", e);
    const code = (e && e.code) || "";
    /* an account that has confirmed an email signs in with that email, so a
       mobile number that used to work reads as a wrong password. Say what
       changed instead of leaving them at "البيانات مش صح". */
    const moved = mode === "in" && FB.isMobileId(id) &&
      (code === "auth/invalid-credential" || code === "auth/wrong-password" || code === "auth/user-not-found");
    err(moved
      ? "البيانات مش صح. لو كنت ضفت إيميل على حسابك وأكّدته، الدخول بقى بالإيميل ده بدل الموبايل. أو اضغط نسيت الباسورد."
      : errorText(e));
    if (btn) { btn.disabled = false; btn.textContent = mode === "up" ? "أنشئ الحساب" : "دخول"; }
  } finally {
    busy = false;
  }
}

async function forgot() {
  const id = document.getElementById("acctId").value.trim();
  if (!id) return err("اكتب الموبايل أو الإيميل الأول");
  /* A mobile account's own address is derived from the number and has no
     mailbox. If the customer has confirmed an address on the account, the link
     goes there and the sheet names it; with no confirmed address there is
     nowhere to send it, and the honest answer is the shop's number. */
  if (FB.isMobileId(id)) {
    let r = null;
    try { r = await FB.resetForMobile(id); } catch (e) { r = null; }
    if (r && r.sent) return ctx.toast("بعتنالك لينك على " + r.masked + " تعمل منه باسورد جديد");
    if (r && r.reason === "throttled") return err("بعتنالك لينك قريب. استنى دقيقة وجرّب تاني.");
    if (r && r.reason === "no_email") {
      return err("الحساب على رقم موبايل ومفيش إيميل مؤكد عليه، فمفيش لينك يتبعت. ضيف إيميل من حسابك وأكّده، أو كلّم الفرع على 01022231335 تليفون أو واتساب وهو هيغيّرهولك.");
    }
    return err("مش عارفين نبعت اللينك دلوقتي. جرّب تاني، أو كلّم الفرع على 01022231335.");
  }
  try {
    await FB.accountReset(id);
    ctx.toast("بعتنالك رسالة فيها لينك تغيير الباسورد");
  } catch (e) {
    err(errorText(e));
  }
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
  const who = p.name || "أهلاً";
  const contact = p.phone || p.email || "";
  if (emailForm) return renderEmailForm(body, foot);
  const em = FB.accountEmail();
  const pending = pendingEmail();
  if (pending && em.kind === "confirmed" && em.email === pending) setPendingEmail("");
  const pend = pending && !(em.kind === "confirmed" && em.email === pending) ? pending : "";
  /* the history lives in its own field; an older profile that still carries a
     numeric orders counter must never take the sheet down - it reads as empty */
  const orders = mergeOrders(Array.isArray(p.history) ? p.history : []);

  body.innerHTML = `
    <div class="acct__hi">
      <b>${esc(who)}</b>
      ${contact ? `<span dir="ltr">${esc(contact)}</span>` : ""}
    </div>
    ${emailBlock(em, pend)}
    <div class="acct__sec">طلباتي</div>
    <div id="acctOrders">${orders.length ? `<div class="empty"><b>بنحمّل طلباتك…</b></div>` : `<div class="empty"><b>مفيش طلبات لسه</b>أول ما تطلب، طلبك هيظهر هنا.</div>`}</div>`;
  foot.innerHTML = `<button class="btn btn--line btn--block" id="acctOut">تسجيل الخروج</button>`;
  const emBtn = body.querySelector("#acctEmailBtn");
  if (emBtn) emBtn.onclick = () => { emailForm = true; render(); };
  foot.querySelector("#acctOut").onclick = async () => {
    await FB.accountSignOut();
    profileCache = null;
    ctx.toast("خرجت من الحساب");
    mode = "in";
    render();
  };

  if (!orders.length) return;
  const rows = await Promise.all(orders.slice(0, 12).map(async (o) => {
    const full = await FB.getOrder(o.id);
    const status = full ? (STATUS_AR[full.status] || full.status) : "—";
    const total = full ? full.total : o.total;
    const when = new Date((o.at || 0) || Date.now());
    const dateAr = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { day: "numeric", month: "short", timeZone: "Africa/Cairo" }).format(when);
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

/* The address on the account, and the only thing that makes a reset possible for
   a mobile account: an address the customer has confirmed. A derived
   @mobile.vitwar.app address is not an inbox, so it reads as none. */
function emailBlock(em, pend) {
  if (pend) {
    return `
    <div class="acct__sec">الإيميل</div>
    <div class="note" style="margin:0 0 10px">بعتنالك لينك تأكيد على <b dir="ltr">${esc(pend)}</b>. افتحه، وبعدها الإيميل ده يبقى على حسابك ولينك تغيير الباسورد يتبعت عليه.</div>
    <button class="acct__link" id="acctEmailBtn" type="button">غيّر الإيميل</button>`;
  }
  if (em.kind === "confirmed") {
    return `
    <div class="acct__sec">الإيميل</div>
    <div class="note" style="margin:0 0 10px"><b dir="ltr">${esc(em.email)}</b> — مؤكد ✓<br>لينك تغيير الباسورد بيتبعت على الإيميل ده.</div>
    <button class="acct__link" id="acctEmailBtn" type="button">غيّره</button>`;
  }
  if (em.kind === "unconfirmed") {
    return `
    <div class="acct__sec">الإيميل</div>
    <div class="note" style="margin:0 0 10px"><b dir="ltr">${esc(em.email)}</b> — لسه مش مؤكد. مفيش لينك بيتحسب عليه لحد ما تأكده.</div>
    <button class="acct__link" id="acctEmailBtn" type="button">غيّره</button>`;
  }
  return `
    <div class="acct__sec">الإيميل (اختياري)</div>
    <div class="note" style="margin:0 0 10px">مفيش إيميل على حسابك. ضيفه وأكّده، ولو نسيت الباسورد اللينك يتبعت عليه. من غيره بيتغيّر عن طريق الفرع على 01022231335.</div>
    <button class="acct__link" id="acctEmailBtn" type="button">ضيف إيميل</button>`;
}

function renderEmailForm(body, foot) {
  const em = FB.accountEmail();
  const pend = pendingEmail();
  const cur = (em.kind === "confirmed" || em.kind === "unconfirmed") ? em.email : pend;
  body.innerHTML = `
    <button class="acct__link" id="emBack" type="button">→ رجوع</button>
    <div class="field"><label>الإيميل</label><input id="emAddr" type="email" dir="ltr" autocomplete="email" placeholder="you@mail.com" value="${esc(cur)}"></div>
    <div class="field"><label>الباسورد الحالي</label><input id="emPw" type="password" dir="ltr" autocomplete="current-password" placeholder="للتأكيد"></div>
    <div class="note" id="emMsg">هنبعتلك لينك تأكيد على الإيميل ده. أول ما تفتحه، الإيميل يبقى على حسابك، والدخول يبقى بيه بدل الموبايل، ولو نسيت الباسورد اللينك يتبعت عليه.</div>`;
  foot.innerHTML = `<button class="btn btn--maroon btn--block" id="emGo">ابعت لينك التأكيد</button>`;
  body.querySelector("#emBack").onclick = () => { emailForm = false; render(); };
  foot.querySelector("#emGo").onclick = () => sendEmailChange();
}

async function sendEmailChange() {
  const addr = (document.getElementById("emAddr").value || "").trim().toLowerCase();
  const pw = document.getElementById("emPw").value || "";
  const msg = document.getElementById("emMsg");
  const say = (t) => { if (msg) { msg.textContent = t; msg.style.color = "var(--maroon, #6E0F2A)"; } };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(addr)) return say("اكتب إيميل مظبوط");
  if (pw.length < 6) return say("اكتب الباسورد الحالي للتأكيد");
  const btn = document.getElementById("emGo");
  if (btn) { btn.disabled = true; btn.textContent = "بنبعت…"; }
  try {
    await FB.changeAccountEmail(addr, pw);
    setPendingEmail(addr);
    emailForm = false;
    ctx.toast("بعتنالك لينك تأكيد على " + addr);
    render();
  } catch (e) {
    const code = (e && e.code) || "";
    if (code === "auth/email-already-in-use") say("الإيميل ده مستخدم في حساب تاني.");
    else if (code === "auth/invalid-email") say("الإيميل مش مظبوط.");
    else if (code === "auth/wrong-password" || code === "auth/invalid-credential") say("الباسورد مش صح. جرّب تاني.");
    else if (code === "auth/requires-recent-login") say("لازم تدخل من جديد وبعدها جرّب.");
    else if (code === "auth/too-many-requests") say("محاولات كتير. استنى شوية وجرّب تاني.");
    else say("حصلت مشكلة، جرّب تاني.");
    if (btn) { btn.disabled = false; btn.textContent = "ابعت لينك التأكيد"; }
  }
}
