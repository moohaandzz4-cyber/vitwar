// Vitwar — staff panel (admin + owner). Mode comes from <body data-mode>.
import * as FB from "./fb.js";
import { badgeSvg } from "./badges.js";
import { receiptHtml, mountReceiptStyles } from "./receipt.js";
import * as CUST from "./customers.js";
import { evText } from "./events.js";
import { delivSentence } from "./branchcopy.js";
import { GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, sendPasswordResetEmail, EmailAuthProvider, reauthenticateWithCredential, updatePassword } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

const MODE = document.body.dataset.mode || "admin";
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const egp = (n) => `${Math.round(Number(n) || 0).toLocaleString("en-US")} ج.م`;
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* ---------- the panel's own questions ----------
 * The counter works at arm's length, often one-handed, often with a customer
 * waiting. A browser confirm() is a system box that cannot say which order it
 * is about, cannot be read in the panel's type, and on a phone takes over the
 * whole screen with an OK button where the dangerous answer sits. These are the
 * same questions in the panel's voice: the order named, one line of what will
 * happen, the safe answer first, the irreversible one separated and dark red.
 * Both return a promise, so the calling code reads the same way it did with
 * confirm() and prompt().
 */
function pSheetHost() {
  let h = document.getElementById("psheet");
  if (h) return h;
  h = document.createElement("div");
  h.id = "psheet";
  h.className = "psheet";
  h.hidden = true;
  document.body.appendChild(h);
  return h;
}
/* up to three at once, newest last, each going on its own after a few seconds:
   one slot meant a second event wiped the first before it was read */
function ptoast(msg) {
  let box = document.getElementById("ptoastBox");
  if (!box) {
    box = document.createElement("div");
    box.id = "ptoastBox";
    box.className = "ptoastbox";
    box.setAttribute("role", "status");
    box.setAttribute("aria-live", "polite");
    document.body.appendChild(box);
  }
  const t = document.createElement("div");
  t.className = "ptoast";
  t.textContent = msg;
  box.appendChild(t);
  while (box.children.length > 3) box.firstElementChild.remove();
  setTimeout(() => t.classList.add("on"), 16);
  setTimeout(() => { t.classList.remove("on"); setTimeout(() => t.remove(), 400); }, 6500);
  return t;
}
/* the panel is an Arabic screen: its toasts say the Arabic line whatever the
   page language resolves to, so a shop reading Arabic never gets "Order accepted" */
function pevent(key, extra) { return ptoast(evText(key, extra, "ar").line); }
/* only with ?evdemo, so a screenshot never has to touch a real order */
if (new URLSearchParams(location.search).has("evdemo")) window.__pevent = pevent;
function ptoastOld(msg) {
  let t = document.getElementById("ptoast");
  if (!t) {
    t = document.createElement("div");
    t.id = "ptoast";
    t.className = "ptoast";
    t.setAttribute("role", "status");
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.classList.add("on");
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove("on"), 2800);
}
function pOpen(h, onClose) {
  h.hidden = false;
  requestAnimationFrame(() => h.classList.add("on"));
  const key = (e) => { if (e.key === "Escape") onClose(null); };
  document.addEventListener("keydown", key);
  return () => document.removeEventListener("keydown", key);
}
function pClose(h, off, v, done) {
  off();
  h.classList.remove("on");
  setTimeout(() => { h.hidden = true; h.innerHTML = ""; }, 200);
  done(v);
}
function askSheet({ title, body = "", ok = "تمام", cancel = "إلغاء", danger = false }) {
  return new Promise((done) => {
    const h = pSheetHost();
    h.innerHTML = `
      <div class="psheet__back" data-x></div>
      <div class="psheet__card" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <h3 class="psheet__title">${esc(title)}</h3>
        ${body ? `<p class="psheet__body">${esc(body)}</p>` : ""}
        <div class="psheet__acts">
          <button class="btn btn--line" type="button" data-no>${esc(cancel)}</button>
          <button class="btn ${danger ? "btn--danger" : "btn--maroon"}" type="button" data-ok>${esc(ok)}</button>
        </div>
      </div>`;
    const off = pOpen(h, (v) => pClose(h, off, v, done));
    h.querySelector("[data-ok]").onclick = () => pClose(h, off, true, done);
    h.querySelector("[data-no]").onclick = () => pClose(h, off, null, done);
    h.querySelector("[data-x]").onclick = () => pClose(h, off, null, done);
    h.querySelector("[data-ok]").focus();
  });
}
/* A refusal is a message the customer reads on their own phone, so the panel
   offers the four reasons a branch actually refuses for and takes a typed one
   when none of them fits. It always answers with words, never with null-on-ok. */
function askReason({ title, label = "", options = [], ok = "ارفض الطلب" }) {
  return new Promise((done) => {
    const h = pSheetHost();
    const opts = options.map((o, i) => `
      <label class="psheet__opt"><input type="radio" name="psheetReason" value="${esc(o)}"${i === 0 ? " checked" : ""}><span>${esc(o)}</span></label>`).join("");
    h.innerHTML = `
      <div class="psheet__back" data-x></div>
      <div class="psheet__card" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <h3 class="psheet__title">${esc(title)}</h3>
        ${label ? `<p class="psheet__body">${esc(label)}</p>` : ""}
        <div class="psheet__opts">${opts}</div>
        <label class="psheet__other"><span>سبب تاني</span><input type="text" id="psheetOther" maxlength="120" placeholder="اكتب السبب للعميل"></label>
        <div class="psheet__acts">
          <button class="btn btn--line" type="button" data-no>رجوع</button>
          <button class="btn btn--danger" type="button" data-ok>${esc(ok)}</button>
        </div>
      </div>`;
    const off = pOpen(h, (v) => pClose(h, off, v, done));
    const take = () => {
      const typed = (h.querySelector("#psheetOther").value || "").trim();
      const picked = (h.querySelector('input[name="psheetReason"]:checked') || {}).value || "";
      return typed || picked || "مرفوض";
    };
    h.querySelector("[data-ok]").onclick = () => pClose(h, off, take(), done);
    h.querySelector("[data-no]").onclick = () => pClose(h, off, null, done);
    h.querySelector("[data-x]").onclick = () => pClose(h, off, null, done);
    h.querySelector("#psheetOther").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); pClose(h, off, take(), done); } };
  });
}
const time = (ts) => {
  if (!ts) return "";
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  return d.toLocaleString("ar-EG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};

const state = {
  staff: null,
  orders: [],
  branches: [],
  settings: {},
  chatUid: null,
  chatUnsub: null,
  menu: [],
  cats: [],
  offers: [],
  offersLoaded: false,
  branchesAll: [],
  staffList: [],
  brShowDeleted: false,
  reviews: [],
  customers: [],
  custQuery: "",
  msgs: [],
  seen: new Set(),
  audioReady: false,
  branchStatus: "",
  presence: null,
  accounts: null
};

/* ---------------- auth ---------------- */
/* A branch admin is handed a short handle, not an address - "vitwar1", not
   "first@vitwar.local". The branch document carries the handle and the account
   it belongs to, so the handle is resolved here and the person never has to
   know what address sits behind it. */
async function resolveLogin(raw) {
  const v = String(raw || "").trim();
  if (!v) return "";
  if (v.includes("@")) return v;
  try {
    const list = await FB.listBranches();
    const hit = list.find((b) => String(b.loginUser || "").trim().toLowerCase() === v.toLowerCase());
    if (hit && hit.loginEmail) return String(hit.loginEmail).trim();
  } catch (e) { console.warn("branch lookup failed", e); }
  return "";
}

$("#loginForm").onsubmit = async (e) => {
  e.preventDefault();
  const typed = $("#email").value.trim();
  const pass = $("#pass").value;
  $("#loginErr").textContent = "";
  const email = await resolveLogin(typed);
  if (!email) { $("#loginErr").textContent = "اسم الدخول ده مش معروف"; return; }
  try {
    const cred = await FB.signInWithEmailAndPassword(FB.auth, email, pass);
    await enter(cred.user);
  } catch (err) {
    $("#loginErr").textContent = "الإيميل أو الباسورد غلط";
  }
};

/* The owner panel keeps Google - it is how he gets in. The branch panel has no
   Google button, so this wiring has to survive not finding one. */
if ($("#googleBtn")) $("#googleBtn").onclick = async () => {
  $("#loginErr").textContent = "";
  $("#googleBtn").disabled = true;
  try {
    const cred = await signInWithPopup(FB.auth, new GoogleAuthProvider());
    await enter(cred.user);
  } catch (e) {
    const c = e && e.code ? e.code : "";
    if (c === "auth/popup-blocked" || c === "auth/operation-not-supported-in-this-environment" || c === "auth/cancelled-popup-request") {
      try { await signInWithRedirect(FB.auth, new GoogleAuthProvider()); return; } catch (e2) {}
    }
    if (c !== "auth/popup-closed-by-user") {
      $("#loginErr").textContent = "الدخول بجوجل مافيش دلوقتي — استخدم الإيميل والباسورد تحت";
    }
  } finally {
    $("#googleBtn").disabled = false;
  }
};

$("#forgotBtn").onclick = async () => {
  const email = await resolveLogin($("#email").value || "");
  $("#loginErr").textContent = "";
  if (!email) { $("#loginErr").textContent = "اكتب إيميلك الأول"; $("#email").focus(); return; }
  /* A branch account is vitwar1@vitwar.local, an address that cannot receive
     mail. Telling the person a link went there was a promise the system could
     not keep, and it left a branch with no way back in. Say what is true and
     send them to the one person who can set it: the owner, from the owner
     panel's branch list. */
  if (/@vitwar\.local$/i.test(email)) {
    $("#loginErr").style.color = "";
    $("#loginErr").textContent = "حساب الفرع مالوش إيميل بيستقبل رسائل، فمفيش لينك بيتبعت. كلّم المالك وهو بيعيّنلك باسورد جديد من لوحة المالك ← الفروع.";
    return;
  }
  try {
    await sendPasswordResetEmail(FB.auth, email);
    $("#loginErr").style.color = "var(--ok, #1c7a4a)";
    $("#loginErr").textContent = "بعتنالك لينك على " + email + " تعمل منه باسورد، وبعدها ادخل بيه.";
  } catch (e) {
    $("#loginErr").style.color = "";
    $("#loginErr").textContent = "الإيميل ده مش متسجل — كلّم المالك.";
  }
};

getRedirectResult(FB.auth).then((r) => { if (r && r.user) enter(r.user); }).catch(() => {});

FB.onAuthStateChanged(FB.auth, async (u) => {
  if (u && !u.isAnonymous) enter(u);
});

async function enter(user) {
  try {
    const snap = await FB.getDoc(FB.doc(FB.db, "vitwar_staff", user.uid));
    if (!snap.exists()) {
      $("#loginErr").textContent = "الحساب ده مش مسموح";
      await FB.signOut(FB.auth);
      return;
    }
    state.staff = { uid: user.uid, email: user.email, ...snap.data() };
    if (MODE === "owner" && state.staff.role !== "owner") {
      location.replace("/admin");
      return;
    }
    $("#login").style.display = "none";
    $("#app").classList.add("on");
    /* The select beside this already says which branch, and the staff name in
       the record is the branch name too, so the line used to read
       "فرع التجمع الخامس · فرع" next to a select reading "التجمع الخامس". Only
       the role is information here. */
    $("#who").textContent = state.staff.role === "owner" ? "مالك" : "فرع";
    await boot();
  } catch (e) {
    console.error(e);
    $("#loginErr").textContent = "مشكلة في الاتصال، جرّب تاني";
  }
}

$("#signOut").onclick = async () => { await FB.signOut(FB.auth); location.reload(); };
/* ---------------- my own password ----------------
 * A branch account is vitwar1@vitwar.local: no mailbox, so no reset link can
 * ever reach it. That made a forgotten password a dead end. This is the way
 * out that needs nobody's permission and no server: the person proves they
 * know the current password, then sets a new one. Firebase wants a fresh
 * credential for this, so the current password is asked for every time - the
 * session alone is not enough, and pretending otherwise is how the first
 * attempt at this failed with auth/requires-recent-login.
 */
function suggestPassword() {
  const letters = "abcdefghjkmnpqrstuvwxyz";
  const caps = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const digits = "23456789";
  const all = letters + caps + digits;
  const pick = (s) => s[Math.floor(Math.random() * s.length)];
  let out = pick(caps) + pick(letters) + pick(digits);
  while (out.length < 12) out += pick(all);
  return out.split("").sort(() => Math.random() - 0.5).join("");
}

function pwMsg(t, ok) {
  const el = $("#pwMsg");
  if (!el) return;
  el.textContent = t;
  el.className = "pwsheet__msg" + (ok ? " is-ok" : " is-err");
}

function openMyPassword() {
  if (!FB.auth.currentUser) return;
  let box = $("#pwSheet");
  if (!box) {
    box = document.createElement("div");
    box.id = "pwSheet";
    box.className = "pwsheet";
    box.innerHTML = `
      <div class="pwsheet__card" role="dialog" aria-modal="true" aria-label="تغيير الباسورد">
        <h3>غيّر الباسورد</h3>
        <p class="pwsheet__hint">اكتب الباسورد الحالي مرة واحدة، وبعدها الجديد. حساب الفرع مالوش إيميل بيستقبل رسائل، فده الطريق الوحيد إنك تغيّره بنفسك.</p>
        <div class="field"><label for="pwCur">الباسورد الحالي</label><input id="pwCur" type="password" dir="ltr" autocomplete="current-password"></div>
        <div class="field"><label for="pwNew">الباسورد الجديد</label><input id="pwNew" type="password" dir="ltr" autocomplete="new-password"></div>
        <div class="field"><label for="pwNew2">الجديد تاني</label><input id="pwNew2" type="password" dir="ltr" autocomplete="new-password"></div>
        <div class="pwsheet__acts">
          <button class="btn btn--line" type="button" id="pwSuggest">اقترح باسورد</button>
          <button class="btn btn--maroon" type="button" id="pwSave">احفظ</button>
          <button class="btn btn--line" type="button" id="pwClose">إلغاء</button>
        </div>
        <div class="pwsheet__msg" id="pwMsg" role="status"></div>
      </div>`;
    document.body.appendChild(box);
    box.addEventListener("click", (e) => { if (e.target === box) closeMyPassword(); });
    $("#pwClose", box).onclick = closeMyPassword;
    $("#pwSuggest", box).onclick = () => {
      const s = suggestPassword();
      $("#pwNew").value = s; $("#pwNew2").value = s;
      $("#pwNew").type = "text"; $("#pwNew2").type = "text";
      pwMsg("خد الباسورد ده واكتبه في حتة آمنة قبل ما تحفظ.", true);
    };
    $("#pwSave", box).onclick = async () => {
      const cur = $("#pwCur").value;
      const nw = $("#pwNew").value;
      const nw2 = $("#pwNew2").value;
      const btn = $("#pwSave");
      if (!cur) return pwMsg("اكتب الباسورد الحالي الأول.", false);
      if (nw.length < 6) return pwMsg("الجديد قصير — 6 حروف على الأقل.", false);
      if (nw !== nw2) return pwMsg("الجديد مش زي بعضه.", false);
      btn.disabled = true;
      btn.textContent = "بيتحفظ…";
      try {
        const u = FB.auth.currentUser;
        await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, cur));
        await updatePassword(u, nw);
        pwMsg("اتغيّر. الباسورد الجديد هو اللي هتدخل بيه من دلوقتي.", true);
        $("#pwCur").value = ""; $("#pwNew").value = ""; $("#pwNew2").value = "";
      } catch (e) {
        const c = (e && e.code) || "";
        if (c === "auth/wrong-password" || c === "auth/invalid-credential") pwMsg("الباسورد الحالي غلط.", false);
        else if (c === "auth/weak-password") pwMsg("الجديد ضعيف — طوّله أو خلّي فيه أرقام.", false);
        else if (c === "auth/too-many-requests") pwMsg("محاولات كتير — استنى شوية وجرّب تاني.", false);
        else pwMsg("مش عارف أغيّره دلوقتي، جرّب تاني.", false);
      } finally {
        btn.disabled = false;
        btn.textContent = "احفظ";
      }
    };
  }
  pwMsg("", true);
  box.classList.add("on");
  setTimeout(() => { const i = $("#pwCur"); if (i) i.focus(); }, 60);
}
function closeMyPassword() {
  const box = $("#pwSheet");
  if (box) box.classList.remove("on");
}
if ($("#pwBtn")) $("#pwBtn").onclick = openMyPassword;

const offNewBtn = $("#offNew");if (offNewBtn) offNewBtn.onclick = () => { openOfferEditor(null); $("#offEditor").scrollIntoView({ behavior: "smooth", block: "start" }); };

/* ---------------- boot ---------------- */
async function boot() {
  const { settings, branches } = await FB.loadSettings();
  state.settings = settings || {};
  state.branches = branches?.length ? branches : [{ id: "first", ar: "التجمع الأول", phone: "01066403999" }, { id: "fifth", ar: "التجمع الخامس", phone: "01080802914" }];

  paintBranchSelect();
  /* A branch's own record may be hidden from the site, and the published
     settings carry only the visible branches. So a branch account reads its
     own branch straight from the collection: otherwise its select has no
     options, its status buttons are dead, and every order is filtered away. */
  if (ownBranchId()) {
    FB.getDoc(FB.doc(FB.db, "vitwar_branches", ownBranchId())).then((snap) => {
      if (!snap || !snap.exists()) return;
      const d = { id: snap.id, ...snap.data() };
      state.branchesAll = (state.branchesAll || []).filter(b => b.id !== d.id).concat([d]);
      state.branches = (state.branches || []).filter(b => b.id !== d.id).concat([d]);
      paintBranchSelect();
      renderBranchState();
      renderOrders();
    }).catch(() => {});
  }

  $$(".tabs button").forEach(b => b.onclick = () => {
    /* leaving the chats tab must drop the thread subscription: a listener that
       lives until the next thread is a slow leak on a tab that stays open all
       shift, which is exactly how the shop uses this panel */
    if (b.dataset.tab !== "chats") closeThread();
    if (b.dataset.tab !== "stats" && presenceTimer) { clearInterval(presenceTimer); presenceTimer = null; }
    if (b.dataset.tab === "stats" && $("#pane-stats")) loadStatsAdmin();
    /* the quick-order editor reads the branches and the menu, both of which land
       after the first paint: build it when the tab is opened, not before */
    if (b.dataset.tab === "quick") { try { wireQuick(); } catch (e) { console.warn("quick", e); } }
    if (b.dataset.tab === "methods") { try { wireMethods(); } catch (e) { console.warn("methods", e); } }
    if (b.dataset.tab === "schedule") { try { wireSchedule(); } catch (e) { console.warn("schedule", e); } }
    if (b.dataset.tab === "theme") { try { wireTheme(); } catch (e) { console.warn("theme", e); } }
    $$(".tabs button").forEach(x => x.classList.toggle("on", x === b));
    $$(".pane").forEach(p => p.classList.toggle("on", p.id === "pane-" + b.dataset.tab));
    /* five tabs do not fit a phone, so the row scrolls: bring the chosen one
       into view instead of leaving it half off the edge */
    try { b.scrollIntoView({ inline: "nearest", block: "nearest" }); } catch (e) {}
  });
  try { const onTab = $(".tabs button.on"); if (onTab) onTab.scrollIntoView({ inline: "nearest", block: "nearest" }); } catch (e) {}

  if ($("#brNew")) $("#brNew").onclick = () => openBranchEditor(null);
  if ($("#brShowDel")) $("#brShowDel").onclick = () => { state.brShowDeleted = !state.brShowDeleted; renderBranches(); };

  wireHeaderTools();
  if ($("#addOrderBtn")) $("#addOrderBtn").onclick = openAddOrder;
  if ($("#clearOrders")) $("#clearOrders").onclick = clearAllOrders;
  if ($("#msgClearAll")) $("#msgClearAll").onclick = clearAllMsgs;
  renderBranchState();
  if ($("#pane-stats")) loadStatsAdmin();

  watchOrders();
  loadChats();
  loadMenu();
  loadReviews();
  loadMsgsAdmin();
  loadOffers();
  if (MODE === "owner") { loadStats(); loadSettingsForm(); wireBrand(); wireHero(); wireAbout(); wireCafes(); wirePay(); loadCustomers(); loadBranches(); }
  if (MODE === "owner") { try { wireQuick(); } catch (e) { console.warn("quick", e); } }
  if (MODE !== "owner") wireBranchTg();
  wireSettingsExtras();
  paintServices();
  unlockAudio();
}

/* ---------------- branch alerts ----------------
   The chat IDs are the branch's own data, so the branch can move a chat or add
   one without anyone touching code. The bot token is not here: the send goes
   through the site's own route, which holds it. */
function wireBranchTg() {
  const save = $("#tgSave");
  if (!save) return;
  const id = String((state.staff && state.staff.branchId) || "");
  const b = (state.branches || []).find((x) => x.id === id) || {};
  const box = $("#tgChats");
  const stateEl = $("#tgState");
  const show = (t) => { if (stateEl) stateEl.textContent = t; };
  const read = () => String((box && box.value) || "")
    .split(/[\s,]+/).map((x) => x.trim())
    .filter((x) => /^-?\d{4,}$/.test(x) || /^@[A-Za-z][A-Za-z0-9_]{3,}$/.test(x))
    .filter((x, i, a) => a.indexOf(x) === i);
  if (box) box.value = (Array.isArray(b.tgChats) ? b.tgChats : []).join("\n");
  save.onclick = async () => {
    if (!id) return show("الحساب ده مش مربوط بفرع");
    save.disabled = true;
    try {
      const chats = read();
      /* written straight to the branch doc: saveBranch also stamps updatedAt,
         and the rule that lets a branch change its own alert chats allows that
         one field only. */
      await FB.setDoc(FB.doc(FB.db, "vitwar_branches", id), { tgChats: chats }, { merge: true });
      if (b) b.tgChats = chats;
      show(chats.length ? `اتحفظ. الطلبات هتتبعت على ${chats.length} شات.` : "اتحفظ. مفيش شاتات، فمفيش رسائل هتتبعت.");
      ptoast("الإعدادات اتحفظت");
    } catch (e) {
      show("مش عارف أحفظ — جرّب تاني");
    }
    save.disabled = false;
  };
  const test = $("#tgTest");
  if (test) test.onclick = async () => {
    const chats = read();
    if (!chats.length) return show("اكتب رقم شات الأول");
    test.disabled = true;
    show("بنبعت…");
    try {
      const tk = await FB.token();
      const r = await fetch("/api/tg", {
        method: "POST",
        headers: { "content-type": "application/json", ...(tk ? { authorization: "Bearer " + tk } : {}) },
        body: JSON.stringify({ branchId: id, chats, text: `رسالة تجريبية من ڤيتوار — ${b.ar || id}\nلو وصلتك، التنبيهات شغالة.` }),
      });
      const j = await r.json().catch(() => ({}));
      if (j.error === "no-token") show("البوت بتاع الفرع ده مش متظبط لسه");
      else if (j.error === "no-chat") show("رقم الشات مش مقروء");
      else {
        const all = j.results || [];
        const bad = all.filter((x) => !x.ok);
        /* Telegram answers in English; a branch admin should not have to read
           "Bad Request: chat not found" to understand what to do. */
        const why = (d) => {
          const t = String(d || "");
          if (/chat not found/i.test(t)) return "رقم الشات ده مش متاح للبوت — لازم حد يفتح البوت ويدوس /start من الحساب أو الجروب ده";
          if (/blocked by the user/i.test(t)) return "الحساب ده قافل البوت";
          if (/not a member|not enough rights/i.test(t)) return "البوت مش عضو في الشات أو مش معاه صلاحية يكتب فيه";
          if (/unauthorized/i.test(t)) return "توكن البوت مش مظبوط";
          return t || "مش عارف أبعت";
        };
        show(!bad.length ? "الرسالة التجريبية وصلت" : `وصلت ${all.length - bad.length} من ${all.length} — ${why(bad[0].desc)}`);
      }
    } catch (e) {
      show("مش عارف أبعت دلوقتي");
    }
    test.disabled = false;
  };
}

function unlockAudio() {
  const go = () => {
    state.audioReady = true;
    document.removeEventListener("pointerdown", go);
    /* the first snapshot can arrive before the browser lets a page make noise;
       the counter's first tap is the permission, so the alarm starts there */
    if (alertAudio) { try { alertAudio.play().catch(() => {}); } catch (e) {} }
  };
  document.addEventListener("pointerdown", go);
}

/* The sound of a shop working — and it is C Rancho's own sound, not an
   imitation. He asked for "نفس صوت اللي هو", so these are his files, taken
   unchanged from his repo: sounds/pickup.mp3, delivery.mp3 and cafe.mp3 are the
   three the C Rancho order popup loops by order type, notification.mp3 is its
   single ping. The loop runs until the order is decided, exactly as theirs
   does, and only one sound plays at a time. */
const SOUND_FOR_TYPE = {
  delivery: "/sounds/delivery.mp3",
  pickup: "/sounds/pickup.mp3",
  cafe: "/sounds/cafe.mp3"
};
let alertAudio = null;
let alertType = null;
function soundOn() { try { return localStorage.getItem((MODE === "owner" ? "vitwar_sound_owner" : "vitwar_sound_admin")) !== "off"; } catch (e) { return true; } }
function setSound(on) { try { localStorage.setItem((MODE === "owner" ? "vitwar_sound_owner" : "vitwar_sound_admin"), on ? "on" : "off"); } catch (e) {} syncSoundBtn(); if (!on) stopOrderAlert(); }
function syncSoundBtn() {
  const b = $("#soundBtn");
  if (!b) return;
  b.textContent = soundOn() ? "الصوت شغّال" : "الصوت مقفول";
  b.classList.toggle("is-off", !soundOn());
}
function startOrderAlert(type) {
  if (!soundOn()) return;
  const src = SOUND_FOR_TYPE[type] || "/sounds/notification.mp3";
  /* the three order sounds are loops that run until the counter decides; the
     plain ping is a single note, used to prove the speaker works */
  const loop = !!SOUND_FOR_TYPE[type];
  const key = type || "notification";
  if (alertAudio && alertType === key) {
    if (alertAudio.paused) alertAudio.play().catch(() => {});
    return;
  }
  /* a delivery arriving while a pickup is still ringing has to take over: the
     counter cannot hear two alarms and cannot hear the wrong one */
  stopOrderAlert();
  try {
    alertAudio = new Audio(src);
    alertAudio.loop = loop;
    alertAudio.volume = 1;
    alertType = key;
    alertAudio.play().catch(() => {});
  } catch (e) { alertAudio = null; alertType = null; }
}
function stopOrderAlert() {
  if (!alertAudio) { alertType = null; return; }
  try { alertAudio.pause(); alertAudio.currentTime = 0; } catch (e) {}
  alertAudio = null; alertType = null;
}

/* ---------------- the header: which branch, its state, and a reload ----------------
 * The counter opens this panel on one branch and stays there all shift. These
 * three controls are the only ones that change what the whole page is about:
 * the branch list (a branch added from the owner panel has to be pickable
 * without a reload), the branch's own state, and a plain refresh for a phone
 * that has been asleep.
 */

/* ---------------- push for the panel apps ----------------
   The panels run inside the admin and owner apps, which are WebViews: the page
   cannot ask for web push, so the native side hands its FCM token over the same
   bridge the customer page uses. Without this block the panels never registered
   a device at all, so the server had no phone to send an order alert to and the
   app stayed silent with the panel closed.
   The platform string comes from the shell, so the server can tell a customer
   phone from a staff phone without guessing from the account. */
const NATIVE_KEY = "vitwar_native_token";
const nativeHasBridge = () => { try { return !!window.VitwarNative; } catch (e) { return false; } };
function nativeToken() {
  try {
    const b = window.VitwarNative;
    if (!b || typeof b.getFcmToken !== "function") return "";
    const v = b.getFcmToken();
    return typeof v === "string" ? v.trim() : "";
  } catch (e) { return ""; }
}
function nativePlatform() {
  try {
    const b = window.VitwarNative;
    if (b && typeof b.platform === "function") {
      const p = String(b.platform() || "").trim();
      if (p === "android-customer" || p === "android-admin" || p === "android-owner") return p;
    }
  } catch (e) {}
  return document.body.getAttribute("data-panel") === "owner" ? "android-owner" : "android-admin";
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
    if (prev && prev !== token) { try { await nativePushCall("unregister", { token: prev }); } catch (e) {} }
    const res = await nativePushCall("register", { token, platform: nativePlatform(), branchId: ownBranchId() });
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
  window.addEventListener("vitwar:fcm-token", (e) => {
    const t = e && e.detail && (e.detail.token || e.detail);
    if (t) registerNativePush(String(t)).catch(() => {});
  });
  let tries = 0;
  const poll = setInterval(() => {
    tries++;
    const t = nativeToken();
    if (t) { registerNativePush(t).catch(() => {}); clearInterval(poll); return; }
    if (tries >= 20) clearInterval(poll);
  }, 1500);
}

function ownBranchId() {
  return state.staff && state.staff.role !== "owner" ? String(state.staff.branchId || "") : "";
}

/* one branch in the list for a branch admin: a select that offers branches the
   account cannot read is an invitation to a page that looks empty */
function paintBranchSelect() {
  const sel = $("#branchSel");
  if (!sel) return;
  const own = ownBranchId();
  /* A branch account gets its own branch even when that branch is hidden from
     the site: hidden is a storefront decision, not a reason for the counter to
     lose its own branch. Read from the full list, not the visible one, or the
     select comes up with no options and every order is filtered away. */
  const pool = own ? ((state.branchesAll && state.branchesAll.length) ? state.branchesAll : state.branches) : state.branches;
  const shown = own ? pool.filter(b => b.id === own && !b.deleted) : pool;
  const was = sel.value;
  sel.innerHTML = (own ? "" : `<option value="all">كل الفروع</option>`) + shown.map(b => `<option value="${esc(b.id)}">${esc(b.ar)}</option>`).join("");
  if (own) sel.value = own;
  else sel.value = (was && shown.some(b => b.id === was)) ? was : "all";
  sel.onchange = () => { renderOrders(); renderBranchState(); paintServices(); if ($("#pane-stats")) loadStatsAdmin(); };

  /* a branch admin sends to their own branch only; the owner picks */
  const mb = $("#msgBranch");
  if (mb) {
    const wasMsg = mb.value;
    mb.innerHTML = (own ? "" : `<option value="all">كل الفروع</option>`) + shown.map(b => `<option value="${esc(b.id)}">${esc(b.ar)}</option>`).join("");
    /* a branch admin sends to their own branch, and the field says so instead
       of sitting there greyed out as if it were broken */
    if (own) { mb.value = own; mb.disabled = shown.length < 2; }
    else if (wasMsg && shown.some(b => b.id === wasMsg)) mb.value = wasMsg;
  }
}

const BSTATE = {
  open:   { ar: "مفتوح",   line: "العملاء بيطلبوا عادي." },
  busy:   { ar: "مشغول",   line: "الطلب بيتسجل، وبيتنفّذ أول ما الفرع يفضى." },
  closed: { ar: "مغلق",    line: "الموقع مش هيقبل طلبات على الفرع ده." }
};

function currentBranchDoc() {
  const id = $("#branchSel") ? $("#branchSel").value : "all";
  if (id === "all") return null;
  return (state.branches || []).find(b => b.id === id)
    || (state.branchesAll || []).find(b => b.id === id)
    || null;
}

function renderBranchState() {
  const box = $("#bstate");
  if (!box) return;
  const b = currentBranchDoc();
  const off = !b;
  box.dataset.off = off ? "1" : "";
  const st = b ? (b.status || "open") : "";
  state.branchStatus = st;
  $$("#bstate [data-bstate]").forEach(btn => {
    btn.classList.toggle("on", !!st && btn.dataset.bstate === st);
    btn.setAttribute("aria-pressed", String(!!st && btn.dataset.bstate === st));
    btn.disabled = off;
  });
  const label = box.querySelector(".bstate__label");
  if (label) label.textContent = off ? "حالة الفرع — اختار فرع" : "حالة الفرع";
}

/* ---------- push, inert ----------
   PUSH_SEND turns the send on; pushOn mirrors the box the owner ticks on each
   message. Both have to be true before anything leaves the building. */
const PUSH_SEND = true;
let pushOn = false;
/* ---------- the day's takings, sent when a branch closes ----------
   Marking a branch مغلق asks the revenue route for that branch's day. The route
   owns the numbers and the words: it reads the orders, counts accepted money
   only, keeps rejected orders apart, and sends one message to this branch's own
   Telegram chats. The panel only asks.

   The ask is fired without await, so a slow report can never hold up a close,
   and a close that went through never depends on it. Sending exactly once a day
   is the route's job: it claims a marker document before it sends. */
async function sendCloseReport(branch) {
  if (!branch || !branch.id) return;
  try {
    const u = FB.auth && FB.auth.currentUser;
    if (!u) return;
    const token = await u.getIdToken();
    await fetch("/api/revenue", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + token },
      body: JSON.stringify({ branchId: branch.id, action: "daily" })
    });
  } catch (e) { /* the close stands; a quiet report must not fail it */ }
}

async function setBranchState(next) {
  const b = currentBranchDoc();
  if (!b || !BSTATE[next]) return;
  if ((b.status || "open") === next) return;
  const sure = await askSheet({
    title: `حالة ${b.ar} تبقى «${BSTATE[next].ar}»؟`,
    body: BSTATE[next].line,
    ok: "غيّرها",
    danger: next === "closed"
  });
  if (!sure) return;
  const prev = b.status || "open";
  b.status = next;                       /* optimistic: the button answers the thumb */
  renderBranchState();
  try {
    await FB.saveBranch(b.id, { status: next, statusAt: Date.now(), statusBy: (state.staff && state.staff.email) || "" });
    ptoast(`الفرع بقى ${BSTATE[next].ar}`);
    /* the day's takings go out when the branch closes, once */
    if (next === "closed") sendCloseReport(b);
  } catch (e) {
    b.status = prev;
    renderBranchState();
    ptoast("مش عارف أغيّر الحالة، جرّب تاني");
  }
}

function wireHeaderTools() {
  $$("#bstate [data-bstate]").forEach(btn => btn.onclick = () => setBranchState(btn.dataset.bstate));

  /* rebuild the branch list from Firestore: a branch opened in the owner panel
     this morning has to be reachable from this phone without a reload */
  const bf = $("#branchRefresh");
  if (bf) bf.onclick = async () => {
    bf.disabled = true;
    const was = bf.textContent;
    bf.textContent = "بيجيب…";
    try {
      const list = await FB.listBranches();
      const live = list.filter(b => !b.deleted && !b.hidden);
      if (live.length) state.branches = live;
      paintBranchSelect();
      renderBranchState();
      ptoast("قايمة الفروع اتحدّثت");
    } catch (e) {
      ptoast("مش عارف أجيب الفروع دلوقتي");
    } finally { bf.disabled = false; bf.textContent = was; }
  };

  const rb = $("#reloadBtn");
  if (rb) rb.onclick = () => reloadEverything(rb);
}

async function reloadEverything(btn) {
  const was = btn ? btn.textContent : "";
  if (btn) { btn.disabled = true; btn.textContent = "بيحدّث…"; }
  try {
    const { settings, branches } = await FB.loadSettings();
    state.settings = settings || {};
    if (branches && branches.length) state.branches = branches;
    paintBranchSelect();
    renderBranchState();
    if (chatsUnsub) { try { chatsUnsub(); } catch (e) {} chatsUnsub = null; }
    watchOrders();
    loadChats();
    loadMenu();
    loadReviews();
    loadMsgsAdmin();
    if ($("#pane-stats")) loadStatsAdmin();
    ptoast("اتحدّث");
  } catch (e) {
    ptoast("مش عارف أحدّث دلوقتي — النت؟");
  } finally { if (btn) { btn.disabled = false; btn.textContent = was; } }
}

/* ---------------- الإحصائيات ----------------
 * Four figures and the log, the same shape as C Rancho's admin: how many people
 * have an account, how many are on the site this minute, what the day has taken
 * and what the branch has ever taken, then every order in one flat list.
 * Revenue counts accepted orders only - a rejected order never became money -
 * and each figure says so when it could not be read instead of showing a zero
 * that reads as "nothing sold today".
 */
let presenceTimer = null;

function statsFail(what) {
  const el = $("#stErr");
  if (!el) return;
  el.hidden = false;
  el.textContent = what + " — جرّب «تحديث» فوق.";
}

function revenueOf(orders) {
  const accepted = (o) => !["new", "rejected", "deleted"].includes(o.status);
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const when = (o) => (o.createdAt && o.createdAt.toDate) ? o.createdAt.toDate() : new Date(o.createdAt || 0);
  let today = 0, total = 0;
  for (const o of orders || []) {
    if (!accepted(o)) continue;
    const v = Number(o.total) || 0;
    total += v;
    if (when(o) >= start) today += v;
  }
  return { today, total };
}

async function loadStatsAdmin() {
  const accEl = $("#stAccounts");
  if (!accEl) return;
  const err = $("#stErr");
  if (err) { err.hidden = true; err.textContent = ""; }

  accEl.textContent = "…";
  try {
    const c = await FB.countAccounts();
    state.accounts = c;
    accEl.textContent = Number(c.accounts || 0).toLocaleString("en-US");
    accEl.title = `${Number(c.total || 0).toLocaleString("en-US")} في دفتر العملاء، منهم ${Number(c.accounts || 0).toLocaleString("en-US")} بحساب`;
  } catch (e) { accEl.textContent = "—"; statsFail("الحسابات مش عارفة تتقرا"); }

  await paintPresence();
  clearInterval(presenceTimer);
  presenceTimer = setInterval(() => {
    const pane = $("#pane-stats");
    if (pane && pane.classList.contains("on") && document.visibilityState !== "hidden") paintPresence();
  }, 30000);

  renderStatsAdmin();
}

async function paintPresence() {
  const el = $("#stOnline");
  if (!el) return;
  const b = currentBranchDoc();
  try {
    const n = await FB.countPresence(b ? b.id : "");
    state.presence = n;
    el.textContent = Number(n || 0).toLocaleString("en-US");
  } catch (e) { el.textContent = "—"; statsFail("اللي على الموقع مش عارفين نعدّهم"); }
}

function renderStatsAdmin() {
  if (!$("#stToday")) return;
  const b = currentBranchDoc();
  const list = (state.orders || []).filter(o => !b || o.branchId === b.id);
  const { today, total } = revenueOf(list);
  $("#stToday").textContent = egp(today);
  $("#stTotal").textContent = egp(total);
  if (state.orders && state.orders.length >= 500) {
    $("#stTotal").title = "فيه 500 طلب أو أكتر — الرقم من اللي اتحمّل بس";
  }

  const rows = list.slice().sort((a, b2) => {
    const at = (o) => (o.createdAt && o.createdAt.toDate) ? o.createdAt.toDate().getTime() : 0;
    return at(b2) - at(a);
  });
  const cnt = $("#logCount");
  if (cnt) cnt.textContent = rows.length ? `${rows.length} أوردر` : "";
  const box = $("#ordLog");
  if (!box) return;
  if (!rows.length) {
    box.innerHTML = `<div class="empty empty--soft"><b>مفيش أوردرات لسه</b></div>`;
    return;
  }
  const customM = (((state.settings || {}).orderMethods || {}).list || []).find((m) => m && m.id === o.type);
  const typeAr = (t) => customM ? (customM.name || "طريقة") : t === "delivery" ? "توصيل" : t === "pickup" ? "استلام" : "كافيه";
  box.innerHTML = rows.map(o => {
    const st = FB.STATUS[o.status] || FB.STATUS.new;
    return `<div class="logrow${o.status === "rejected" ? " logrow--rej" : ""}">
      <span class="logrow__num">#${esc(o.num)}</span>
      <span class="logrow__when">${time(o.createdAt)}</span>
      <span class="logrow__type">${typeAr(o.type)}</span>
      <span class="logrow__tot">${egp(o.total)}</span>
      <span class="logrow__st">${esc(st.ar)}${o.rejectReason ? " · " + esc(o.rejectReason) : ""}</span>
    </div>`;
  }).join("");
}

/* ---------------- an order from the counter ----------------
 * C Rancho's add-order, in this panel's clothes: the same shape of question
 * (what kind of order, where it goes, who it is for, what is in it), the same
 * rule that it lands already accepted, and the same refusal to save a delivery
 * with no address. The prices come from the menu and can be typed over, because
 * the counter negotiates and the panel is not the place to argue.
 */
let aoState = null;

function aoItems() {
  return (state.menu || []).filter(i => i.available !== false);
}

function aoSheet() {
  let host = document.getElementById("aoSheet");
  if (host) return host;
  host = document.createElement("div");
  host.id = "aoSheet";
  host.className = "psheet";
  host.setAttribute("role", "dialog");
  host.setAttribute("aria-modal", "true");
  host.setAttribute("aria-labelledby", "aoTitle");
  host.hidden = true;
  host.innerHTML = `
    <div class="psheet__back" data-ao-close></div>
    <div class="psheet__card aocard">
      <div class="psheet__head"><h3 id="aoTitle">إضافة أوردر</h3><button class="psheet__x" type="button" data-ao-close aria-label="اقفل">✕</button></div>
      <div class="ao__type seg" id="aoType">
        <button type="button" data-aotype="delivery" class="on">توصيل</button>
        <button type="button" data-aotype="pickup">استلام</button>
        <button type="button" data-aotype="cafe">كافيه</button>
      </div>
      <div id="aoTypeFields"></div>
      <div class="ao__two">
        <label class="field"><span>الاسم</span><input id="aoName" maxlength="40" placeholder="اسم العميل"></label>
        <label class="field"><span>الموبايل</span><input id="aoPhone" dir="ltr" inputmode="numeric" maxlength="11" placeholder="01xxxxxxxxx"></label>
      </div>
      <div class="ao__type seg" id="aoPay">
        <button type="button" data-aopay="cash" class="on">كاش</button>
        <button type="button" data-aopay="instapay">إنستاباي</button>
      </div>
      <div class="ao__items" id="aoRows"></div>
      <button class="btn btn--line btn--sm" type="button" id="aoAddRow">صنف جديد</button>
      <label class="field"><span>تعليق (اختياري)</span><input id="aoNote" maxlength="120" placeholder="مثلاً: من غير سكر"></label>
      <p class="ao__total">الإجمالي: <b id="aoTotal">0 ج.م</b></p>
      <p class="err" id="aoErr"></p>
      <div class="psheet__acts">
        <button class="btn btn--line" type="button" data-ao-close>إلغاء</button>
        <button class="btn btn--maroon" type="button" id="aoSave">حفظ الأوردر</button>
      </div>
    </div>`;
  document.body.appendChild(host);
  host.querySelectorAll("[data-ao-close]").forEach(b => b.addEventListener("click", closeAddOrder));
  host.querySelectorAll("[data-aotype]").forEach(b => b.onclick = () => {
    aoState.type = b.dataset.aotype;
    host.querySelectorAll("[data-aotype]").forEach(x => x.classList.toggle("on", x === b));
    paintAoType();
  });
  host.querySelectorAll("[data-aopay]").forEach(b => b.onclick = () => {
    aoState.payment = b.dataset.aopay;
    host.querySelectorAll("[data-aopay]").forEach(x => x.classList.toggle("on", x === b));
  });
  host.querySelector("#aoAddRow").onclick = () => { aoState.rows.push({ id: "", size: "", qty: 1, price: 0 }); paintAoRows(); };
  host.querySelector("#aoSave").onclick = saveAddOrder;
  return host;
}

function paintAoType() {
  const box = document.querySelector("#aoTypeFields");
  if (!box) return;
  const t = aoState.type;
  box.innerHTML = t === "delivery"
    ? `<label class="field"><span>العنوان</span><input id="aoAddress" maxlength="160" placeholder="الشارع والعمارة"></label>`
    : t === "cafe"
      ? `<label class="field"><span>اسم الكافيه</span><input id="aoCafe" maxlength="60" placeholder="كافيه ..."></label>`
      : `<label class="field"><span>هيستلم بعد</span><select id="aoPickup">${[15, 30, 45, 60].map(m => `<option value="${m}"${m === 30 ? " selected" : ""}>${m} دقيقة</option>`).join("")}</select></label>`;
}

function paintAoRows() {
  const box = document.querySelector("#aoRows");
  if (!box) return;
  const items = aoItems();
  box.innerHTML = aoState.rows.map((r, i) => {
    const it = items.find(x => x.id === r.id);
    const sizes = (it && it.sizes) || [];
    return `<div class="aorow" data-i="${i}">
      <select data-aoitem="${i}" aria-label="الصنف">
        <option value="">— اختار صنف —</option>
        ${items.map(x => `<option value="${esc(x.id)}"${x.id === r.id ? " selected" : ""}>${esc(x.ar)}</option>`).join("")}
      </select>
      <select data-aosize="${i}" aria-label="الحجم"${sizes.length ? "" : " disabled"}>
        ${sizes.length ? sizes.map(s => `<option value="${esc(s.k)}"${s.k === r.size ? " selected" : ""}>${esc(s.label || s.k)} · ${s.price}</option>`).join("") : `<option>—</option>`}
      </select>
      <input data-aoqty="${i}" type="number" min="1" max="99" value="${r.qty}" aria-label="الكمية">
      <input data-aoprice="${i}" type="number" min="0" step="1" value="${r.price}" aria-label="سعر الوحدة">
      <button class="aorow__x" type="button" data-aodel="${i}" aria-label="امسح السطر">✕</button>
    </div>`;
  }).join("");
  box.querySelectorAll("[data-aoitem]").forEach(sel => sel.onchange = () => {
    const i = +sel.dataset.aoitem;
    const it = items.find(x => x.id === sel.value);
    aoState.rows[i].id = sel.value;
    const s = it && it.sizes && it.sizes[0];
    aoState.rows[i].size = s ? s.k : "";
    aoState.rows[i].price = s ? Number(s.price) || 0 : 0;
    paintAoRows();
  });
  box.querySelectorAll("[data-aosize]").forEach(sel => sel.onchange = () => {
    const i = +sel.dataset.aosize;
    const it = items.find(x => x.id === aoState.rows[i].id);
    const s = (it && it.sizes || []).find(x => x.k === sel.value);
    aoState.rows[i].size = sel.value;
    if (s) aoState.rows[i].price = Number(s.price) || 0;
    paintAoRows();
  });
  box.querySelectorAll("[data-aoqty]").forEach(inp => inp.oninput = () => {
    aoState.rows[+inp.dataset.aoqty].qty = Math.max(1, Math.min(99, parseInt(inp.value, 10) || 1));
    paintAoTotal();
  });
  box.querySelectorAll("[data-aoprice]").forEach(inp => inp.oninput = () => {
    aoState.rows[+inp.dataset.aoprice].price = Math.max(0, Math.round(Number(inp.value) || 0));
    paintAoTotal();
  });
  box.querySelectorAll("[data-aodel]").forEach(b => b.onclick = () => {
    aoState.rows.splice(+b.dataset.aodel, 1);
    if (!aoState.rows.length) aoState.rows.push({ id: "", size: "", qty: 1, price: 0 });
    paintAoRows();
  });
  paintAoTotal();
}

function aoTotal() {
  return aoState.rows.reduce((s, r) => s + (r.id ? r.qty * r.price : 0), 0);
}
function paintAoTotal() {
  const el = document.querySelector("#aoTotal");
  if (el) el.textContent = egp(aoTotal());
}

function openAddOrder() {
  const b = currentBranchDoc();
  if (!b) { ptoast("اختار فرع الأول — كل أوردر بيتسجل على فرع"); return; }
  aoState = { type: "delivery", payment: "cash", rows: [{ id: "", size: "", qty: 1, price: 0 }] };
  const host = aoSheet();
  host.hidden = false;
  requestAnimationFrame(() => host.classList.add("on"));
  host.querySelectorAll("[data-aotype]").forEach(x => x.classList.toggle("on", x.dataset.aotype === "delivery"));
  host.querySelectorAll("[data-aopay]").forEach(x => x.classList.toggle("on", x.dataset.aopay === "cash"));
  const nm = host.querySelector("#aoName"); if (nm) nm.value = "";
  const ph = host.querySelector("#aoPhone"); if (ph) ph.value = "";
  const nt = host.querySelector("#aoNote"); if (nt) nt.value = "";
  const er = host.querySelector("#aoErr"); if (er) er.textContent = "";
  paintAoType();
  paintAoRows();
  setTimeout(() => { const i = host.querySelector("#aoName"); if (i) i.focus(); }, 220);
}

function closeAddOrder() {
  const host = document.getElementById("aoSheet");
  if (!host) return;
  host.classList.remove("on");
  setTimeout(() => { host.hidden = true; }, 180);
}

async function saveAddOrder() {
  const host = document.getElementById("aoSheet");
  const err = (t) => { const el = host.querySelector("#aoErr"); if (el) el.textContent = t || ""; };
  err("");
  const b = currentBranchDoc();
  if (!b) return err("اختار فرع الأول");
  const items = aoState.rows.filter(r => r.id);
  if (!items.length) return err("ضيف صنف واحد على الأقل");
  const name = (host.querySelector("#aoName").value || "").trim();
  const phone = (host.querySelector("#aoPhone").value || "").replace(/[^\d]/g, "");
  if (phone && !/^01\d{9}$/.test(phone)) return err("رقم الموبايل لازم 11 رقم ويبدأ بـ 01");
  let address = "", cafe = "", pickupIn = 0;
  if (aoState.type === "delivery") {
    address = (host.querySelector("#aoAddress").value || "").trim();
    if (!address) return err("اكتب العنوان — التوصيل محتاجه");
  } else if (aoState.type === "cafe") {
    cafe = (host.querySelector("#aoCafe").value || "").trim();
    if (!cafe) return err("اكتب اسم الكافيه");
  } else {
    pickupIn = Number((host.querySelector("#aoPickup") || {}).value) || 30;
  }
  const menuItems = state.menu || [];
  const lines = items.map(r => {
    const it = menuItems.find(x => x.id === r.id) || {};
    const sz = (it.sizes || []).find(s => s.k === r.size) || (it.sizes || [])[0] || {};
    return { id: r.id, name: it.ar || "", size: r.size, sizeLabel: sz.label || r.size || "", qty: r.qty, unit: r.price, line: r.qty * r.price };
  });
  const subtotal = lines.reduce((s, l) => s + l.line, 0);
  const fee = aoState.type === "delivery" ? (Number((state.settings || {}).deliveryFee) || 0) : 0;
  const btn = host.querySelector("#aoSave");
  btn.disabled = true;
  btn.textContent = "بيسجّل…";
  try {
    const { num } = await FB.adminPlaceOrder({
      branchId: b.id, branchName: b.ar, type: aoState.type, pickupIn,
      customer: { name, phone, address, cafe, note: "" },
      items: lines, subtotal, deliveryFee: fee, total: subtotal + fee,
      payment: aoState.payment, paymentStatus: aoState.payment === "cash" ? "cod" : "unpaid",
      orderNote: (host.querySelector("#aoNote").value || "").trim(),
      queued: false
    });
    closeAddOrder();
    ptoast(`اتسجّل أوردر #${num}`);
  } catch (e) {
    console.error(e);
    err("مش عارف أسجّل الأوردر — جرّب تاني");
  } finally {
    btn.disabled = false;
    btn.textContent = "حفظ الأوردر";
  }
}

/* ---------------- مسح كل الطلبات ----------------
 * The one action that really drops documents instead of moving them to
 * «المسحوبة». It names how many it is about to remove and which branch, and it
 * deletes only what the list in front of the counter is showing - a branch
 * admin cannot clear the other branch by accident, because those orders are not
 * in their list to begin with.
 */
async function clearAllOrders() {
  const b = currentBranchDoc();
  const list = (state.orders || []).filter(o => !b || o.branchId === b.id);
  if (!list.length) { ptoast("مفيش أوردرات تمسحها"); return; }
  const sure = await askSheet({
    title: `مسح ${list.length} أوردر نهائي؟`,
    body: `${b ? "فرع " + b.ar + " بس. " : "كل الفروع. "}ده بيمسح الأوردرات من قاعدة البيانات نفسها، ومش هينفع ترجّعها — غير «امسح» على أوردر واحد، اللي بيخليها في «المسحوبة».`,
    ok: "امسح الكل",
    danger: true
  });
  if (!sure) return;
  const btn = $("#clearOrders");
  if (btn) { btn.disabled = true; btn.textContent = "بيمسح…"; }
  let done = 0, failed = 0;
  for (const o of list) {
    try { await FB.deleteOrderDoc(o.id); done++; }
    catch (e) { failed++; }
  }
  if (btn) { btn.disabled = false; btn.textContent = "مسح كل الطلبات"; }
  ptoast(failed ? `اتمسح ${done}، وفشل ${failed}` : `اتمسح ${done} أوردر`);
}

/* ---------------- orders ---------------- */
let ordersUnsub = null;
function watchOrders() {
  if (ordersUnsub) ordersUnsub();
  /* A branch admin reads their own branch and nothing else. The filter is in
     the query, not in the list on screen: before this, the browser downloaded
     the last 150 orders of every branch and the UI hid the ones it did not
     show. The rules now refuse the other branch as well, so the filter is a
     promise the server keeps and not a habit of this page. */
  const ownBranch = state.staff && state.staff.role !== "owner" ? String(state.staff.branchId || "") : "";
  const q = ownBranch
    /* No orderBy here on purpose: branchId + orderBy(createdAt) is a composite
       index, and the account this project hands me cannot create one (403 from
       the Firestore Admin API). One equality filter needs no composite index,
       so the branch filter ships today and the sort happens on this side. The
       limit is high enough that it is the whole history of a branch this size;
       if a branch ever reaches it, the panel says so instead of quietly
       showing a slice. */
    ? FB.query(FB.collection(FB.db, "vitwar_orders"), FB.where("branchId", "==", ownBranch), FB.limit(500))
    : FB.query(FB.collection(FB.db, "vitwar_orders"), FB.orderBy("createdAt", "desc"), FB.limit(150));
  ordersUnsub = FB.onSnapshot(q, (snap) => {
    const list = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      /* the branch query arrives in document-id order, so it is sorted here;
         the owner's query is already newest-first from Firestore */
      .sort((a, b) => (b.createdAt && b.createdAt.seconds ? b.createdAt.seconds : 0) - (a.createdAt && a.createdAt.seconds ? a.createdAt.seconds : 0));
    if (ownBranch && list.length >= 500) {
      const c = $("#conn");
      if (c) c.title = "فيه أكتر من 500 طلب للفرع ده — الطلبات الأقدم مش ظاهرة";
    }
    const fresh = list.filter(o => o.status === "new" && !state.seen.has(o.id));
    /* anything still waiting keeps the sound going; the moment the last one is
       accepted it stops. Only this branch counts: the query reads every order,
       so an unanswered order at the other branch used to keep this counter
       ringing - a siren that never stops is worse than no siren. */
    const sel = ($("#branchSel") && $("#branchSel").value) || "all";
    const mine = sel === "all" ? list : list.filter(o => o.branchId === sel);
    const waiting = mine.filter(o => o.status === "new");
    if (waiting.length) startOrderAlert(waiting[0].type); else stopOrderAlert();
    if (state.orders.length && fresh.length) {
      if (window.Notification && Notification.permission === "granted") {
        const ev = evText("order_new", `#${fresh[0].num} · ${egp(fresh[0].total)}`);
        new Notification(ev.text, { body: ev.line, tag: "vitwar-order" });
      }
    }
    fresh.forEach(o => state.seen.add(o.id));
    /* the backlog that was already waiting when the panel opened is not the
       panel's to decide: the clock only runs for an order that arrived while
       the counter was watching, so nothing is accepted on its own unseen */
    const firstLoad = !state.orders.length;
    if (!firstLoad) fresh.forEach(o => { if (o.status === "new") liveArrivals.add(o.id); });
    state.orders = list;
    $("#conn").className = "dot";
    renderOrders();
    if (MODE === "owner") renderStats();
    if ($("#pane-stats")) renderStatsAdmin();
  }, (e) => { $("#conn").className = "dot off"; console.warn(e); });
}

function visibleOrders() {
  /* an empty select means "no branch filter", never "an empty branch" */
  const b = ($("#branchSel") && $("#branchSel").value) || "all";
  const filter = ($("#ordFilter input:checked") || {}).value || "active";
  return state.orders.filter(o => {
    if (b !== "all" && o.branchId !== b) return false;
    /* a deleted order is gone from every list except the one that looks for it */
    if (filter !== "deleted" && o.status === "deleted") return false;
    if (filter === "active") return !["done", "rejected"].includes(o.status);
    if (filter === "new") return o.status === "new";
    if (filter === "done") return ["done", "rejected"].includes(o.status);
    if (filter === "deleted") return o.status === "deleted";
    return true;
  });
}


/* ---------- one order, opened ----------
 * The card answers the counter's one question - what do I do with this next -
 * and keeps two controls: the state action and اطبع. Everything else lives
 * here: the phone, the two prints, the money, the fee and the delete. A card
 * with eight buttons makes the counter read before it can act.
 */
/* The status flow, the same for every order type. A pickup order used to go
   from "جاهز" straight to "تم التسليم", so "في الطريق إليك" never happened on
   those orders at all - and the customer's screen, which draws all six steps,
   sat on جاهز until it jumped to delivered. Each step now has its own button in
   order, and only the next one is pressable, so nothing can skip a step. */
const FLOW = ["accepted", "preparing", "ready", "on_way", "done"];
function nextOf(o) {
  if (!o || o.status === "new") return "accepted";
  const i = FLOW.indexOf(o.status);
  return i >= 0 && i < FLOW.length - 1 ? FLOW[i + 1] : null;
}
function stepsRow(o, attr) {
  const nx = nextOf(o);
  const i = FLOW.indexOf(o.status);
  return `<div class="odt__steps">` + FLOW.map((s, k) => {
    const isNext = s === nx;
    const isNow = s === o.status;
    const was = i >= 0 && k < i;
    const a = isNext ? `${attr === "d" ? `data-dnext="${s}"` : `data-act="next" data-id="${o.id}" data-next="${s}"`}` : "disabled";
    return `<button class="btn btn--sm ${isNext ? "btn--gold" : "btn--line"}${was ? " is-done" : ""}${isNow ? " is-now" : ""}" type="button" ${a}${isNow ? ' aria-current="step"' : ""}>${FB.STATUS[s].ar}</button>`;
  }).join("") + `</div>`;
}

function openOrderDetail(id) {
  const o = state.orders.find((x) => x.id === id);
  if (!o) return;
  const st = FB.STATUS[o.status] || FB.STATUS.new;
  const h = pSheetHost();
  h.innerHTML = `
    <div class="psheet__back" data-x></div>
    <div class="psheet__card psheet__card--wide" role="dialog" aria-modal="true" aria-label="الطلب #${o.num}">
      <div class="odt__top">
        <span class="odt__num">#${o.num}</span>
        <span class="pill" style="background:${st.color}">${st.ar}</span>
        <button class="odt__x" type="button" data-x aria-label="اقفل">✕</button>
      </div>
      <div class="odt__meta">${time(o.createdAt)} · ${o.type === "delivery" ? "توصيل" : o.type === "pickup" ? "استلام" : "كافيه"} · ${esc(o.branchName || "")}</div>
      <div class="odt__cust">${esc(o.customer?.name || "")} · <span dir="ltr">${esc(o.customer?.phone || "")}</span></div>
      ${o.customer?.address ? `<div class="odt__line">${esc(o.customer.address)}</div>` : ""}
      ${o.orderNote ? `<div class="odt__line">🗒 ${esc(o.orderNote)}</div>` : ""}
      ${o.status === "rejected" && o.rejectReason ? `<div class="odt__line" style="color:#A81E2B">✕ اترفض بسبب: ${esc(o.rejectReason)}</div>` : ""}
      ${o.customer?.note ? `<div class="odt__line">📝 ${esc(o.customer.note)}</div>` : ""}
      <div class="ord__items odt__items">
        ${(o.items || []).map(i => `<div><span>${i.qty}× ${esc(i.name)} ${ordSize(i) ? `<small style="color:var(--muted)">(${esc(ordSize(i))})</small>` : ""}${i.choices ? `<small style="color:var(--muted)"> · ${esc(i.choices)}</small>` : ""}${i.extras ? `<small style="color:var(--muted)"> + ${esc(i.extras)}</small>` : ""}</span><span>${egp(i.line)}</span></div>`).join("")}
      </div>
      ${feeRow(o)}
      ${payRow(o)}
      ${proofRow(o)}
      <div class="ord__tot"><b>${egp(o.total)}</b><span class="ord__meta">${o.payment === "cash" ? "طريقة الدفع: كاش" : "طريقة الدفع: إنستاباي"}</span></div>
      <div class="odt__acts">
        <a class="btn btn--line btn--sm" href="tel:${esc(o.customer?.phone || "")}">اتصل</a>
        <button class="btn btn--line btn--sm" type="button" data-dprint="kitchen">المطبخ</button>
        <button class="btn btn--line btn--sm" type="button" data-dprint="customer">العميل</button>
        <button class="btn btn--line btn--sm" type="button" data-dprint="both">الاتنين</button>
        ${o.status === "new" ? `<button class="btn btn--line btn--sm" type="button" data-drefuse>رفض</button>` : ""}
        ${o.status === "rejected" ? `<button class="btn btn--line btn--sm" type="button" data-dunreject>رجّعه</button>` : ""}
        ${o.status !== "deleted" ? stepsRow(o, "d") : ""}
        ${o.status === "deleted"
          ? `<button class="btn btn--line btn--sm" type="button" data-drestore>رجّعه</button>`
          : `<button class="btn btn--line btn--sm" type="button" data-ddel>امسح</button>`}
      </div>
    </div>`;
  const off = pOpen(h, close);
  function close() { off(); h.classList.remove("on"); setTimeout(() => { h.hidden = true; h.innerHTML = ""; }, 200); }
  h.querySelectorAll("[data-x]").forEach((b) => { b.onclick = close; });
  h.querySelectorAll("[data-dprint]").forEach((b) => { b.onclick = () => act("print", o.id, null, b.dataset.dprint); });
  const nx = h.querySelector("[data-dnext]");
  if (nx) nx.onclick = async () => { close(); act("next", o.id, nx.dataset.dnext); };
  const ur = h.querySelector("[data-dunreject]");
  if (ur) ur.onclick = async () => { close(); act("unreject", o.id); };
  const rf = h.querySelector("[data-drefuse]");
  if (rf) rf.onclick = async () => { close(); act("reject", o.id); };
  const rs = h.querySelector("[data-drestore]");
  if (rs) rs.onclick = async () => { close(); act("restore", o.id); };
  const dl = h.querySelector("[data-ddel]");
  if (dl) dl.onclick = async () => { close(); act("del", o.id); };
  const fs = h.querySelector("[data-feesave]");
  if (fs) fs.onclick = () => { const inp = h.querySelector(`[data-feein="${o.id}"]`); if (inp) saveFee(o, inp); };
  const fi = h.querySelector("[data-feein]");
  if (fi) fi.oninput = () => {
    const sub = Number(fi.dataset.sub) || 0;
    const fee = Math.max(0, Math.round(Number(fi.value) || 0));
    const sum = h.querySelector(`[data-feesum="${fi.dataset.feein}"]`);
    if (sum) sum.innerHTML = `${egp(sub)} + ${egp(fee)} = <b>${egp(sub + fee)}</b>`;
  };
  h.querySelectorAll("[data-pay]").forEach((b) => { b.onclick = () => { setPayment(o, b.dataset.payv); }; });
}

function renderOrders() {
  const list = visibleOrders();
  const box = $("#ordersBox");
  /* The chips are wired before the empty case returns. Bound below it, an empty
     list left them dead: a branch whose orders were all finished sat on
     «الشغّالة» showing nothing, and pressing «الكل» did nothing at all. */
  $$("#ordFilter input").forEach(r => r.onchange = renderOrders);
  if (!list.length) {
    box.innerHTML = `<div class="empty"><b>مفيش طلبات هنا</b>الطلبات بتظهر لوحدها أول ما تنزل.</div>`;
    return;
  }
  /* Two stacks, the way a counter works: what is still waiting for a yes, and
     what has been taken on. On a phone they stack - waiting on top - and on a
     laptop they sit side by side, waiting on the right because he reads right
     to left. */
  const waiting = list.filter(o => o.status === "new");
  const taken = list.filter(o => o.status !== "new");
  const card = (o) => {
    const st = FB.STATUS[o.status] || FB.STATUS.new;
      return `
    <article class="ord ord--open s-${o.status}" data-ord="${esc(o.id)}" data-open="${esc(o.id)}" style="border-inline-start-color:${st.color}" tabindex="0" role="button" aria-label="افتح الطلب #${o.num}">
      <div class="ord__top">
        <span class="ord__num">#${o.num}</span>
        <span class="ord__meta">${time(o.createdAt)}</span>
        <span class="ord__spacer"></span>
        ${(o.proof || (o.receipts || []).some((r) => r && r.image)) ? `<span class="pill pill--proof" title="في إثبات تحويل مرفوع">🧾 إثبات</span>` : ""}
        <span class="pill" style="background:${st.color}">${st.ar}</span>
      </div>
      <div class="ord__cust">${esc(o.customer?.name || "")} · <span dir="ltr">${esc(o.customer?.phone || "")}</span></div>
      <div class="ord__addr">
        ${o.type === "delivery" ? "توصيل" : o.type === "pickup" ? "استلام" : "كافيه" + (o.customer?.cafe ? ` · ${esc(o.customer.cafe)}` : "")}
        · ${esc(o.branchName || "")}
        ${o.customer?.address ? `<br>${esc(o.customer.address)}` : ""}
        ${o.orderNote ? `<br>🗒 ${esc(o.orderNote)}` : ""}
        ${o.customer?.note ? `<br>📝 ${esc(o.customer.note)}` : ""}
      </div>
      <div class="ord__items">
        ${(o.items || []).map(i => `<div><span>${i.qty}× ${esc(i.name)} ${ordSize(i) ? `<small style="color:var(--muted)">(${esc(ordSize(i))})</small>` : ""}${i.choices ? `<small style="color:var(--muted)"> · ${esc(i.choices)}</small>` : ""}</span><span>${egp(i.line)}</span></div>`).join("")}
      </div>
      <div class="ord__tot">
        <b>${egp(o.total)}</b>
        <span class="ord__meta">${o.payment === "cash" ? "طريقة الدفع: كاش" : "طريقة الدفع: إنستاباي"}${o.queued ? " · اتحفظ والفرع كان مشغول" : ""}</span>
      </div>
      ${o.status === "new" && AUTO_SEC() > 0 ? (() => {
        const at = o.createdAt && o.createdAt.toDate ? o.createdAt.toDate().getTime()
          : (typeof o.createdAt === "number" ? o.createdAt : Date.parse(o.createdAt || ""));
        return `<div class="ord__auto" data-auto="${esc(o.id)}" data-created="${isFinite(at) ? at : ""}" data-sec="${AUTO_SEC()}">
          <span>بيتقبل تلقائيًا خلال <b>—</b></span>
          <span class="ord__autoTrack"><i></i></span>
        </div>`;
      })() : ""}
      <div class="ord__acts">
        ${o.status === "new" ? `<button class="btn btn--maroon btn--sm" data-act="accept" data-id="${o.id}">قبول</button>` : ""}
        ${o.status !== "new" && o.status !== "deleted" && o.status !== "rejected" ? stepsRow(o, "c") : ""}
        ${o.status === "new" ? `<button class="btn btn--line btn--sm" data-act="reject" data-id="${o.id}">رفض</button>` : ""}
        ${o.status === "deleted" ? `<button class="btn btn--line btn--sm" data-act="restore" data-id="${o.id}">رجّعه</button>` : ""}
        ${o.status === "rejected" ? `<button class="btn btn--line btn--sm" data-act="unreject" data-id="${o.id}">رجّعه</button>` : ""}
        ${o.status !== "deleted" ? `<button class="btn btn--line btn--sm" data-act="del" data-id="${o.id}">مسح</button>` : ""}
        <button class="btn btn--line btn--sm" data-act="print" data-what="kitchen" data-id="${o.id}">اطبع</button>
      </div>
    </article>`;
  };
  const col = (key, title, rows) => `
    <section class="board__col" data-col="${key}">
      <h3 class="board__head">${title}<b>${rows.length}</b></h3>
      ${rows.length ? rows.map(card).join("") : `<div class="empty empty--soft"><b>مفيش حاجة هنا</b></div>`}
    </section>`;
  box.innerHTML = `<div class="board">
    ${col("waiting", "مستنية القبول", waiting)}
    ${col("taken", "مقبولة وشغّالة", taken)}
  </div>`;

  $$("#ordersBox [data-act]").forEach(b => b.onclick = () => act(b.dataset.act, b.dataset.id, b.dataset.next, b.dataset.what));
  /* the card is the third target: it opens the order, and a tap on a control
     inside it still belongs to that control */
  $$("#ordersBox [data-open]").forEach(el => {
    el.onclick = (e) => { if (e.target.closest("button, a, input, label, textarea")) return; openOrderDetail(el.dataset.open); };
    el.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openOrderDetail(el.dataset.open); } };
  });
  $$("#ordersBox [data-pay]").forEach(b => b.onclick = () => {
    const o = state.orders.find(x => x.id === b.dataset.pay);
    if (o) setPayment(o, b.dataset.payv);
  });
  $$("#ordersBox [data-feesave]").forEach(b => b.onclick = () => {
    const o = state.orders.find(x => x.id === b.dataset.feesave);
    const inp = document.querySelector(`[data-feein="${b.dataset.feesave}"]`);
    if (o && inp) saveFee(o, inp);
  });
  /* the sum under the fee field follows the typing, before anything is saved */
  $$("#ordersBox [data-feein]").forEach(inp => inp.oninput = () => {
    const sub = Number(inp.dataset.sub) || 0;
    const fee = Math.max(0, Math.round(Number(inp.value) || 0));
    const sum = document.querySelector(`[data-feesum="${inp.dataset.feein}"]`);
    if (sum) sum.innerHTML = `${egp(sub)} + ${egp(fee)} = <b>${egp(sub + fee)}</b>`;
  });
}

/* ---------- the money on the card ----------
 * Three chips, because a counter needs to answer one question at a glance:
 * has this been paid? مستحق is the default; كاش عند التسليم is what a cash
 * order says until the driver comes back with the money. The chip writes the
 * order document, and the customer's own tracking page reads the same document,
 * so nothing has to be mirrored to a second copy.
 */
const PAY_STATES = [["unpaid", "مستحق"], ["paid", "مدفوع"], ["cod", "كاش عند التسليم"]];
const payStateOf = (o) => o.paymentStatus || (o.payment === "cash" ? "cod" : "unpaid");

function payRow(o) {
  const cur = payStateOf(o);
  return `<div class="paychips" role="group" aria-label="حالة الدفع">
    ${PAY_STATES.map(([k, l]) => `<button type="button" class="pchip${cur === k ? " on" : ""}" data-pay="${esc(o.id)}" data-payv="${k}">${l}</button>`).join("")}
    ${o.paymentRef ? `<span class="paychips__ref" dir="ltr">${esc(o.paymentRef)}</span>` : ""}
  </div>`;
}

/* every image the customer sent as proof, not only the first one */
function proofRow(o) {
  const list = [...((o.receipts || []).map((r) => r && r.image).filter(Boolean)), o.proof].filter(Boolean);
  if (!list.length) return "";
  return `<div class="proofs">
    <span class="proofs__lbl">إثبات الدفع (${list.length})</span>
    <div class="proofs__row">${list.map((src, i) => `<a class="proofs__one" href="${esc(src)}" target="_blank" rel="noopener" aria-label="إثبات ${i + 1}"><img src="${esc(src)}" alt=""></a>`).join("")}</div>
  </div>`;
}

/* ---------- the delivery fee, on the order it belongs to ----------
 * The fee is part of what the customer pays, so it is edited on the order and
 * not in a settings screen: the shop decides per order when a delivery is
 * further out. The line under the field does the arithmetic out loud, so the
 * counter sees the new total before saving it, and the customer's tracking page
 * shows the same number the moment it is saved.
 */
const feeOf = (o) => Number(o.deliveryFee != null ? o.deliveryFee : (state.settings || {}).deliveryFee || 0) || 0;
const subOf = (o) => Number(o.subtotal != null ? o.subtotal : (Number(o.total) || 0) - feeOf(o)) || 0;

function feeRow(o) {
  if (o.type !== "delivery") return "";
  const sub = subOf(o), fee = feeOf(o);
  return `<div class="feeedit">
    <label class="feeedit__lbl" for="fee-${esc(o.id)}">توصيل</label>
    <input id="fee-${esc(o.id)}" class="feeedit__in" type="number" min="0" step="1" inputmode="numeric" value="${fee}" data-feein="${esc(o.id)}" data-sub="${sub}" aria-label="رسوم التوصيل">
    <button class="btn btn--line btn--sm" type="button" data-feesave="${esc(o.id)}">حفظ</button>
    <span class="feeedit__sum" data-feesum="${esc(o.id)}">${egp(sub)} + ${egp(fee)} = <b>${egp(sub + fee)}</b></span>
  </div>`;
}

/* the same rule the customer's checkout uses: a size the shop never offered as
   a choice is not printed on the order card either */
function ordSize(i) {
  if (!i) return "";
  const it = (state.menu || []).find((m) => m.id === i.id);
  const n = it ? (it.sizes || []).length : 0;
  if (n === 1) return "";
  return i.sizeLabel || "";
}

async function setPayment(o, next) {
  const before = payStateOf(o);
  if (before === next) return;
  o.paymentStatus = next;                 /* the chip answers the thumb */
  paintPay(o);
  try {
    await FB.updateDoc(FB.doc(FB.db, "vitwar_orders", o.id), {
      paymentStatus: next, paymentStatusAt: Date.now(),
      paymentStatusBy: (state.staff && state.staff.email) || "",
      updatedAt: FB.serverTimestamp()
    });
    ptoast(next === "paid" ? `#${o.num} اتدفع` : next === "cod" ? `#${o.num} كاش عند التسليم` : `#${o.num} رجع مستحق`);
  } catch (e) {
    o.paymentStatus = before;
    paintPay(o);
    ptoast("مش عارف أسجّل حالة الدفع");
  }
}

function paintPay(o) {
  const row = document.querySelector(`.paychips [data-pay="${o.id}"]`);
  if (!row) return;
  const cur = payStateOf(o);
  $$(`.paychips [data-pay="${o.id}"]`).forEach((b) => b.classList.toggle("on", b.dataset.payv === cur));
}

async function saveFee(o, input) {
  const raw = Math.max(0, Math.round(Number(input.value) || 0));
  const sub = subOf(o);
  const total = sub + raw;
  const btn = document.querySelector(`[data-feesave="${o.id}"]`);
  if (btn) btn.disabled = true;
  try {
    await FB.updateDoc(FB.doc(FB.db, "vitwar_orders", o.id), {
      subtotal: sub, deliveryFee: raw, deliveryFeeAt: Date.now(), total,
      deliveryFeeBy: (state.staff && state.staff.email) || "",
      updatedAt: FB.serverTimestamp()
    });
    o.subtotal = sub; o.deliveryFee = raw; o.total = total;
    const sum = document.querySelector(`[data-feesum="${o.id}"]`);
    if (sum) sum.innerHTML = `${egp(sub)} + ${egp(raw)} = <b>${egp(total)}</b>`;
    const tot = document.querySelector(`article.ord[data-ord="${o.id}"] .ord__tot b`);
    if (tot) tot.textContent = egp(total);
    ptoast(`التوصيل بقى ${egp(raw)} — الإجمالي ${egp(total)}`);
  } catch (e) {
    ptoast("مش عارف أحفظ رسوم التوصيل");
  } finally { if (btn) btn.disabled = false; }
}

async function act(kind, id, next, what) {
  const o = state.orders.find(x => x.id === id);
  if (!o) return;
  try {
    if (kind === "accept") await setStatus(o, "accepted");
    if (kind === "next") {
      /* one step at a time, always: a stale card, a double tap or a button that
         names a later step cannot jump over "في الطريق إليك" */
      const nx = nextOf(o);
      if (nx) await setStatus(o, nx);
    }
    if (kind === "reject") {
      const reason = await askReason({
        title: `رفض الطلب #${o.num}`,
        label: "العميل بيشوف السبب، فخليه واضح ومحترم.",
        options: ["الفرع مقفول", "الصنف خلص", "خارج نطاق التوصيل", "مش قادرين نوصّل دلوقتي"]
      });
      if (reason === null) return;
      await FB.updateDoc(FB.doc(FB.db, "vitwar_orders", id), {
        status: "rejected", rejectReason: reason, updatedAt: FB.serverTimestamp(),
        history: [...(o.history || []), { status: "rejected", at: Date.now(), reason }]
      });
      FB.notifyOrder("order_status", id, "rejected").catch(() => {});
      pevent("order_rejected", `#${o.num} · ${reason}`);
    }
    if (kind === "print") return printReceipt(o, what || "both");
    /* Deleting is a state, not a hole: the document stays, the order leaves
       every list, and the owner can bring it back. A shop that cannot undo a
       deletion ends up keeping a paper copy of everything. */
    if (kind === "del") {
      pevent("order_delete_try", `#${o.num}`);
      const sure = await askSheet({ title: `مسح الطلب #${o.num}؟`, body: "هيختفي من القوايم، وتقدر ترجّعه من فلتر «المسحوبة».", ok: "امسح", danger: true });
      if (!sure) return;
      await FB.updateDoc(FB.doc(FB.db, "vitwar_orders", id), {
        status: "deleted", deletedAt: Date.now(), deletedBy: (state.staff && state.staff.email) || "",
        updatedAt: FB.serverTimestamp(),
        history: [...(o.history || []), { status: "deleted", at: Date.now(), by: (state.staff && state.staff.email) || "" }]
      });
      pevent("order_deleted", `#${o.num}`);
      FB.notifyDoc("order_delete", { orderId: id }).catch(() => {});
    }
    if (kind === "unreject") {
      /* a refused order is not a hole: the branch can take it back, and it goes
         back to the top of the queue as a new order rather than staying refused */
      const sure = await askSheet({ title: `ترجّع الطلب #${o.num}؟`, body: "هيرجع للطلبات الجديدة، والعميل هيشوفه مستني القبول تاني.", ok: "رجّعه" });
      if (!sure) return;
      await FB.updateDoc(FB.doc(FB.db, "vitwar_orders", id), {
        status: "new", rejectReason: null, seen: false, updatedAt: FB.serverTimestamp(),
        history: [...(o.history || []), { status: "new", at: Date.now(), restored: true, by: (state.staff && state.staff.email) || "" }]
      });
      FB.notifyOrder("order_status", id, "new").catch(() => {});
      pevent("order_restored");
    }
    if (kind === "restore") {
      const back = (o.history || []).slice().reverse().find((h) => h.status && h.status !== "deleted");
      await FB.updateDoc(FB.doc(FB.db, "vitwar_orders", id), {
        status: back ? back.status : "new", updatedAt: FB.serverTimestamp(),
        history: [...(o.history || []), { status: back ? back.status : "new", at: Date.now(), restored: true }]
      });
      pevent("order_restored", `#${o.num}`);
    }
  } catch (e) { console.error(e); pevent("order_failed", `#${o.num}`); }
}

/* ---------- auto-accept ----------
 * The shop runs with a clock: a new order is accepted on its own after the
 * window the owner sets, so a quiet branch never leaves a customer waiting on
 * a screen that says "new" for ten minutes. The clock starts at the order's
 * createdAt, not at the moment the panel happened to notice it.
 *
 * Only an order that arrived while this panel was open is ever accepted on its
 * own. An order that was already waiting when the panel loaded is a backlog the
 * counter has not seen, and it waits for a human: the panel never quietly
 * accepts an order nobody was ever shown.
 */
const liveArrivals = new Set();
const autoTried = new Set();
/* The counter and the customer's screen must hit zero together, so the wait is
   measured on the server's clock: the offset comes from the Date header of our
   own response, once at load and again when the tab wakes. */
let serverSkew = 0;
const serverNow = () => Date.now() + serverSkew;
async function syncServerClock() {
  try {
    const r = await fetch("/", { method: "HEAD", cache: "no-store" });
    const d = r.headers.get("date");
    if (d) { const t = Date.parse(d); if (isFinite(t)) serverSkew = t - Date.now(); }
  } catch (e) {}
}
const AUTO_SEC = () => {
  const raw = (state.settings || {}).autoAcceptSec;
  if (raw === undefined || raw === null || raw === "") return 60;
  return Math.max(0, Number(raw) || 0);
};
/* one ticker for every waiting card, one second, text and a scaleX only */
setInterval(() => {
  try {
    if (document.hidden) return;
    const now = serverNow();
    $$("[data-auto]").forEach((el) => {
      const created = Number(el.dataset.created);
      const sec = Number(el.dataset.sec) || 0;
      const b = el.querySelector("b");
      const bar = el.querySelector(".ord__autoTrack i");
      if (!created || !sec) { if (b) b.textContent = "—"; return; }
      const msLeft = Math.max(0, created + sec * 1000 - now);
      const left = Math.ceil(msLeft / 1000);
      if (b) b.textContent = left;
      if (bar) bar.style.transform = "scaleX(" + (msLeft / (sec * 1000)).toFixed(3) + ")";
      el.classList.toggle("is-due", left === 0);
    });
  } catch (e) {}
}, 1000);
syncServerClock();

async function autoAcceptTick() {
  const sec = AUTO_SEC();
  if (!sec) return;
  const now = serverNow();
  for (const o of state.orders || []) {
    if (o.status !== "new" || autoTried.has(o.id) || !liveArrivals.has(o.id)) continue;
    const at = o.createdAt && o.createdAt.toDate ? o.createdAt.toDate().getTime() : (o.createdAt ? new Date(o.createdAt).getTime() : 0);
    if (!at || now - at < sec * 1000) continue;
    autoTried.add(o.id);
    try { await setStatus(o, "accepted"); } catch (e) { autoTried.delete(o.id); }
  }
}
setInterval(() => { if (state.staff) autoAcceptTick(); }, 5000);
/* a background tab throttles its timers, so catch up the moment it is back */
document.addEventListener("visibilitychange", () => { if (!document.hidden && state.staff) autoAcceptTick(); });

const STATUS_EVENT = {
  accepted: "order_accepted", preparing: "order_preparing", ready: "order_ready",
  on_way: "order_on_way", done: "order_delivered"
};
async function setStatus(o, status) {
  await FB.updateDoc(FB.doc(FB.db, "vitwar_orders", o.id), {
    status, seen: true, updatedAt: FB.serverTimestamp(),
    history: [...(o.history || []), { status, at: Date.now() }]
  });
  FB.notifyOrder("order_status", o.id, status).catch(() => {});
  pevent(STATUS_EVENT[status] || "order_accepted", `#${o.num}`);
  if (navigator.vibrate) navigator.vibrate(10);
}

/* The counter prints the same two documents the customer gets: the kitchen
   ticket and the customer copy, in one job, from one button. The panel's own
   single-copy receipt is gone - it was a different document with prices on it,
   so the counter and the customer could not compare what they were holding. */
function printReceipt(o, what = "both") {
  const host = $("#receipt");
  const { html } = receiptHtml(o, { branches: state.branches || [], settings: state.settings || {}, only: what });
  mountReceiptStyles();
  host.innerHTML = `${html}
    <div class="no-print rp-acts">
      <button class="btn btn--maroon" type="button" onclick="window.print()">اطبع</button>
      <button class="btn btn--line" type="button" onclick="document.getElementById('receipt').classList.remove('on')">اقفل</button>
    </div>`;
  host.classList.add("on");
  /* one tap should end in paper, not in a preview the counter has to close */
  setTimeout(() => { try { window.print(); } catch (e) {} }, 300);
}

/* ---------------- chats ---------------- */
let chatsUnsub = null;
/* A chat the shop has finished with does not vanish: it moves to المقفولة and
   stays readable, and the customer writing again brings it back to the open
   list. Nothing is deleted, so the history is always there. */
let chatFilterMode = "open";
function renderChats() {
  const list = state.chats || [];
  const show = list.filter(c => chatFilterMode === "all"
    ? true
    : chatFilterMode === "closed" ? c.status === "closed" : c.status !== "closed");
  $("#chatList").innerHTML = show.length ? show.map(c => `
    <button data-uid="${esc(c.id)}" class="${c.status === "closed" ? "is-closed" : ""}">
      <b>${esc(c.name || c.phone || "عميل")}${c.status === "closed" ? ` <i class="ctag">مقفولة</i>` : ""}</b>
      <small>${esc(c.lastText || "")}</small>
    </button>`).join("") : `<div class="empty"><b>${chatFilterMode === "closed" ? "مفيش محادثات مقفولة" : "مفيش رسائل"}</b></div>`;
  $$("#chatList [data-uid]").forEach(b => b.onclick = () => openThread(b.dataset.uid));
}
function syncThreadClose() {
  const btn = $("#threadClose");
  const del = $("#threadDel");
  if (!btn) return;
  const c = (state.chats || []).find(x => x.id === state.chatUid);
  if (!c) { btn.hidden = true; if (del) del.hidden = true; return; }
  const closed = c.status === "closed";
  btn.hidden = false;
  btn.textContent = closed ? "افتحها تاني" : "اقفل";
  btn.classList.toggle("is-closed", closed);
  delete btn.dataset.armed;
  if (del) { del.hidden = false; delete del.dataset.armed; del.textContent = "امسح الشات"; }
  /* the customer is typing, and the counter can see it before they send */
  const t = Number(c.typingAt || 0);
  const typing = t && Date.now() - t < 7000 && c.typingBy === "customer";
  const title = $("#threadTitle");
  if (title) {
    const name = state.chatNames?.[state.chatUid] || "محادثة";
    title.innerHTML = typing ? `${esc(name)} <i class="typingdot">بيكتب…</i>` : esc(name);
  }
}

/* مسح الشات: the conversation and every message in it. Two taps, and it says
   what it cannot undo. */
if ($("#threadDel")) $("#threadDel").onclick = async (e) => {
  const b = e.currentTarget, uid = state.chatUid;
  if (!uid) return;
  if (!b.dataset.armed) {
    b.dataset.armed = "1";
    b.textContent = "متأكد؟";
    setTimeout(() => { if (b.dataset.armed) syncThreadClose(); }, 3500);
    return;
  }
  delete b.dataset.armed;
  const c = (state.chats || []).find(x => x.id === uid);
  const who = (c && (c.name || c.phone)) || "المحادثة";
  b.disabled = true;
  try {
    await FB.deleteChatThread(uid);
    closeThread();
    ptoast(`اتمسح شات ${who}`);
  } catch (err) {
    console.error(err);
    ptoast("مش عارف أمسح الشات — يمكن القواعد مش سامحة بالمسح");
    b.disabled = false;
    syncThreadClose();
  }
};
function loadChats() {
  chatsUnsub = FB.onSnapshot(FB.query(FB.collection(FB.db, "vitwar_chats"), FB.orderBy("lastAt", "desc"), FB.limit(40)), (snap) => {
    const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    state.chats = list;
    state.chatNames = Object.fromEntries(list.map(c => [c.id, c.name || c.phone || "عميل"]));
    renderChats();
    syncThreadClose();
  }, (e) => console.warn(e));
}
$$("#chatFilter button").forEach(b => b.onclick = () => {
  chatFilterMode = b.dataset.cf;
  $$("#chatFilter button").forEach(x => x.classList.toggle("on", x === b));
  renderChats();
});

/* Closing is two taps, like every other destructive control in these panels. */
if ($("#threadClose")) $("#threadClose").onclick = async (e) => {
  const b = e.currentTarget, uid = state.chatUid;
  if (!uid) return;
  if (!b.dataset.armed) {
    b.dataset.armed = "1";
    b.textContent = "متأكد؟";
    b.classList.add("is-armed");
    setTimeout(() => { if (b.dataset.armed) syncThreadClose(); }, 3500);
    return;
  }
  delete b.dataset.armed;
  b.classList.remove("is-armed");
  const c = (state.chats || []).find(x => x.id === uid);
  const closed = c && c.status === "closed";
  await FB.updateDoc(FB.doc(FB.db, "vitwar_chats", uid), closed
    ? { status: "open", closedAt: null, reopenedAt: Date.now(), reopenedBy: (state.staff && state.staff.email) || "" }
    : { status: "closed", closedAt: Date.now(), closedBy: (state.staff && state.staff.email) || "" });
  syncThreadClose();
};

/* staff react to a customer's message with the same seven, and the write is
   their own uid key only - the rule enforces the same shape server-side */
/* The customer keeps the small set of seven; the shop reacts with whatever it
   likes, so the counter gets a real picker instead of the same seven. */
const TRX = ["👍", "❤️", "🤗", "❓", "✅", "👋", "🙏"];
const TRX_ALL = [
  "👍","👎","❤️","🧡","🧡","💛","💚","💙","🤍","🔥","🎉","✨",
  "🤗","🙏","👏","💪","😍","🥰","😘","😊","😂","🤣","😅","🙂",
  "😉","😎","🤔","🧐","😮","😢","😭","😡","🤬","😴","🤤","🤯",
  "❓","❗","✅","❌","⏰","⏳","🚀","🛵","🍽️","☕","🎁","💰",
  "👋","🤝","🙌","👌","✌️","🤞","⭐","💯"
];
const TRX_SMILE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M8.6 14.2c.9 1.2 2 1.8 3.4 1.8s2.5-.6 3.4-1.8"/><circle cx="9.2" cy="10" r="1" fill="currentColor" stroke="none"/><circle cx="14.8" cy="10" r="1" fill="currentColor" stroke="none"/></svg>`;
let trxPicker = null;
function closeTrxPicker() { if (trxPicker) { trxPicker.remove(); trxPicker = null; } }
function wireThreadReactions(root) {
  root.querySelectorAll("[data-trx]").forEach((btn) => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      closeTrxPicker();
      const el = document.createElement("div");
      el.className = "trxpick";
      el.classList.add("trxpick--all");
      el.innerHTML = TRX_ALL.map((e) => `<button type="button" data-e="${e}">${e}</button>`).join("");
      document.body.appendChild(el);
      trxPicker = el;
      const row = btn.closest(".tmsgrow");
      const r = ((row && row.querySelector(".tmsg")) || btn).getBoundingClientRect();
      const w = el.offsetWidth, h = el.offsetHeight;
      el.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + "px";
      el.style.top = (r.top - h - 8 < 8 ? r.bottom + 8 : r.top - h - 8) + "px";
      el.querySelectorAll("[data-e]").forEach((b) => {
        b.onclick = async (e2) => {
          e2.stopPropagation();
          closeTrxPicker();
          try {
            const uid = FB.auth.currentUser && FB.auth.currentUser.uid;
            await FB.reactMsg(state.chatUid, btn.dataset.trx, uid, b.dataset.e);
          } catch (e) { ptoast("مقدرناش نسجّل التفاعل"); }
        };
      });
      setTimeout(() => {
        const off = (e3) => { if (trxPicker && !trxPicker.contains(e3.target)) { closeTrxPicker(); document.removeEventListener("pointerdown", off); } };
        document.addEventListener("pointerdown", off);
      }, 0);
    };
  });
}

/* detach the thread listener and forget which thread was open */
function closeThread() {
  if (state.threadUnsub) { try { state.threadUnsub(); } catch (e) {} state.threadUnsub = null; }
  state.chatThread = null;
  if (state.chatUnsub) { try { state.chatUnsub(); } catch (e) {} state.chatUnsub = null; }
  state.chatUid = null;
  const box = $("#threadMsgs");
  if (box) box.innerHTML = "";
  const t = $("#threadTitle");
  if (t) t.textContent = "اختار محادثة";
}

/* A reply carries the name of the side it quotes, and the customer's site
   writes that name in its own language. «الدعم» was showing up in the branch's
   thread as if it were a person's name; the panel says what the side is, in the
   language the branch reads, whichever language wrote the message. */
function quoteName(n) {
  const s = String(n || "").trim();
  if (!s) return "";
  if (s === "الدعم" || s === "Vitwar Support" || s === "Support") return "فيتوار";
  if (s === "العميل" || s === "Customer") return "العميل";
  return s;
}

function openThread(uid) {
  state.chatUid = uid;
  if (state.chatUnsub) { try { state.chatUnsub(); } catch (e) {} state.chatUnsub = null; }
  let seenMsgIds = null;
  /* the thread document itself carries the customer's two watermarks; the ticks
     on their messages come from it, never from a local guess */
  if (state.threadUnsub) { try { state.threadUnsub(); } catch (e) {} state.threadUnsub = null; }
  state.chatThread = null;
  state.threadUnsub = FB.watchChatThread(uid, (doc) => { state.chatThread = doc; paintThreadTicks(); });
  state.chatUnsub = FB.onSnapshot(FB.query(FB.collection(FB.db, "vitwar_chats", uid, "messages"), FB.orderBy("at", "asc"), FB.limit(200)), (snap) => {
    const msgs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    /* the first snapshot is what was already there; after that, anything new is
       an event worth saying out loud */
    if (seenMsgIds) {
      const fresh = msgs.filter((m) => !seenMsgIds.has(m.id));
      const incoming = fresh.find((m) => m.from !== "staff");
      if (incoming) pevent("chat_message", state.chatNames?.[uid] || "");
      const nowRx = msgs.flatMap((m) => Object.values(m.reactions || {})).filter(Boolean);
      const wasRx = new Set(msgs.filter((m) => seenMsgIds.has(m.id)).flatMap((m) => Object.values(m.reactions || {})).filter(Boolean));
      const newRx = nowRx.find((e) => !wasRx.has(e));
      if (newRx) pevent("reaction", newRx);
    }
    seenMsgIds = new Set(msgs.map((m) => m.id));
    state.msgsNow = msgs;
    /* the customer's app draws its ✓✓ from two fields on the message itself, so
       the panel writes them as well as the thread watermark: delivered the
       moment the branch opens the thread, read when it is really on screen.
       Once per message, one batch, never on a timer. */
    FB.stampThreadMessages(uid, msgs, { read: document.visibilityState === "visible" }).catch(() => {});
    $("#threadMsgs").innerHTML = msgs.map(m => {
      const voice = m.kind === "voice" && m.audio;
      const photo = m.kind === "image" && m.photo;
      const body = voice
        ? `<button class="tvmsg" type="button" data-voice="${esc(m.audio)}">${TICON_PLAY}<span>${tmmss(m.dur)}</span></button>`
        : photo
        ? `<button class="tpmsg" type="button" data-tphoto="${esc(m.photo)}" aria-label="افتح الصورة"><img src="${esc(m.photo)}" alt="" loading="lazy"></button>`
        : esc(m.text);
      /* the tick belongs on the shop's own reply, and it says what the
         customer's client has written down: delivered when their client has the
         thread up to this point, read when it has. A tick on the customer's own
         message would tell the branch something it already knows - it is reading
         it right now - so those stay bare. */
      const tick = m.from === "staff" ? FB.tickFor(m.at, state.chatThread, "customer", m) : "";
      /* what the customer left on this message, so the branch sees it too */
      /* a reply carries the line it answers; messages from before this existed
         have no replyTo, and must render exactly as they did */
      const rq = m.replyTo && (m.replyTo.text || m.replyTo.kind);
      const quote = rq
        ? `<div class="tmsg__quote"><b>${esc(quoteName(m.replyTo.name) || (m.from === "staff" ? "الفرع" : "العميل"))}</b><span>${esc(m.replyTo.kind === "voice" ? "🎤 رسالة صوتية" : (m.replyTo.text || ""))}</span></div>`
        : "";
      const rx = m.reactions || {};
      const counts = new Map();
      for (const e of Object.values(rx)) { if (e) counts.set(e, (counts.get(e) || 0) + 1); }
      const chips = counts.size
        ? `<div class="tmsg__rx">${[...counts.entries()].map(([e, n]) => `<span class="trx">${e}${n > 1 ? `<b>${n}</b>` : ""}</span>`).join("")}</div>`
        : "";
      return `<div class="tmsgrow ${m.from === "staff" ? "tmsgrow--out" : "tmsgrow--in"}">
        <div class="tmsg ${m.from === "staff" ? "tmsg--out" : "tmsg--in"}">${quote}${body}${chips}
          <small>${new Date(m.at || Date.now()).toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" })}${tick ? ` <span class="tick tick--${tick}">${tick === "sent" ? TICK_ONE : TICK_TWO}</span>` : ""}</small>
        </div>
        <button class="tmsg__rxbtn" type="button" data-trx="${esc(m.id)}" aria-label="تفاعل">${TRX_SMILE}</button>
      </div>`;
    }).join("");
    wireThreadVoice($("#threadMsgs"));
    wireThreadReactions($("#threadMsgs"));
    wireThreadPhoto($("#threadMsgs"));
    /* staff have the thread on screen: mark it delivered and read for the
       customer's side, one throttled forward-only write */
    const newest = msgs.reduce((t, m) => Math.max(t, Number(m.at) || 0), 0);
    if (newest && uid) FB.stampChat(uid, "staff", newest).catch(() => {});
    const box = $("#threadMsgs");
    box.scrollTop = box.scrollHeight;
  });
  $("#threadTitle").textContent = state.chatNames?.[uid] || "محادثة";
  syncThreadClose();
}

/* a thread opened in a background tab is delivered, not read: the read stamp
   lands when the tab comes back to the front, once, for the messages on screen */
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || !state.chatUid) return;
  FB.stampThreadMessages(state.chatUid, state.msgsNow || [], { read: true }).catch(() => {});
});

const chatPhotoBtn = document.getElementById("threadPhoto");
if (chatPhotoBtn) chatPhotoBtn.onclick = pickPhotoP;
$("#soundBtn").onclick = () => { setSound(!soundOn()); if (soundOn()) startOrderAlert(); };
syncSoundBtn();

/* voice in the thread: play what the customer sent, record a reply */
const TICK_TWO = `<svg viewBox="0 0 18 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 6.4 4.6 9.6 11 2.6"/><path d="M7.2 6.4 10.3 9.6 16.7 2.6"/></svg>`;
const TICK_ONE = `<svg viewBox="0 0 18 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 6.4 7.6 9.6 14 2.6"/></svg>`;
const TICON_PLAY = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>`;
const TICON_PAUSE = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="7" y="5" width="3.6" height="14" rx="1"/><rect x="13.4" y="5" width="3.6" height="14" rx="1"/></svg>`;
function tmmss(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}
let tAudio = null, tBtn = null;
function tStop() {
  if (tAudio) { tAudio.pause(); tAudio = null; }
  if (tBtn) { tBtn.innerHTML = TICON_PLAY; tBtn = null; }
}
function paintThreadTicks() {
  const box = $("#threadMsgs");
  if (!box || !state.chatThread) return;
  const rows = box.querySelectorAll(".tmsgrow");
  if (!rows.length) return;
  const msgs = state.msgsNow || [];
  rows.forEach((row, i) => {
    const m = msgs[i];
    if (!m || m.from !== "staff") return;
    const small = row.querySelector(".tmsg small");
    if (!small) return;
    const tick = FB.tickFor(m.at, state.chatThread, "customer", m);
    let el = small.querySelector(".tick");
    if (!el) { el = document.createElement("span"); small.appendChild(el); }
    el.className = "tick tick--" + tick;
    el.innerHTML = tick === "sent" ? TICK_ONE : TICK_TWO;
  });
}

/* a photo in the shop's thread: shown in the bubble, tap for full size */
function wireThreadPhoto(root) {
  (root || document).querySelectorAll("[data-tphoto]").forEach((b) => {
    b.onclick = () => {
      let v = document.getElementById("photoView");
      if (!v) {
        v = document.createElement("div");
        v.id = "photoView"; v.className = "photoview";
        v.innerHTML = `<button type="button" class="photoview__x" aria-label="اقفل">✕</button><img alt="">`;
        document.body.appendChild(v);
        v.querySelector(".photoview__x").onclick = () => v.classList.remove("on");
        v.onclick = (e) => { if (e.target === v) v.classList.remove("on"); };
      }
      v.querySelector("img").src = b.dataset.tphoto;
      v.classList.add("on");
    };
  });
}

/* the shop sends a photo the same way the customer does: compressed here,
   refused above the ceiling, written with the same message shape */
const PHOTO_MAX_SIDE = 1024;
const PHOTO_MAX_B64 = 400000;
function compressPhotoP(file) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type)) return reject("not-image");
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale)), h = Math.max(1, Math.round(img.height * scale));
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
function pickPhotoP() {
  const uid = state.chatUid;
  if (!uid) { ptoast("افتح محادثة الأول"); return; }
  if (threadClosed()) { ptoast("المحادثة مقفولة — افتحها الأول"); return; }
  const inp = document.createElement("input");
  inp.type = "file"; inp.accept = "image/*";
  inp.onchange = async () => {
    const file = (inp.files || [])[0];
    if (!file) return;
    try {
      const { dataUrl, w, h, b64 } = await compressPhotoP(file);
      if (b64 > PHOTO_MAX_B64) { ptoast("الصورة كبيرة أوي — جرّب صورة أصغر"); return; }
      await FB.sendImage(uid, dataUrl, w, h, Math.round(b64 * 0.75), "staff", { branchId: (state.staff && state.staff.branchId) || "" });
    } catch (e) { ptoast("الصورة مبعتتش — جرّب صورة تانية"); }
  };
  inp.click();
}

function wireThreadVoice(root) {
  root.querySelectorAll("[data-voice]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (tAudio && tBtn === btn) { tStop(); return; }
      tStop();
      const a = new Audio(btn.dataset.voice);
      tAudio = a; tBtn = btn;
      btn.innerHTML = TICON_PAUSE;
      a.addEventListener("ended", () => { tStop(); });
      a.play().catch(() => { tStop(); ptoast("التسجيل مش عارف يتشغّل"); });
    });
  });
}

/* record a reply from the panel: permission is asked on the press, never on open */
(function threadMic() {
  const mic = $("#threadMic");
  if (!mic) return;
  let rec = null, chunks = [], started = 0, timer = null, stream = null, canceled = false;
  const reset = () => {
    clearInterval(timer); timer = null;
    if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
    mic.classList.remove("is-rec");
    mic.setAttribute("aria-label", "سجّل رد صوتي");
  };
  const stop = (send) => { if (!rec) return; canceled = !send; try { rec.stop(); } catch (e) {} };
  mic.onclick = async () => {
    if (rec) { stop(true); return; }
    if (!state.chatUid) { ptoast("افتح محادثة الأول"); return; }
    if (threadClosed()) { ptoast("المحادثة مقفولة — افتحها الأول"); return; }
    if (!navigator.mediaDevices || !window.MediaRecorder) { ptoast("الجهاز ده مش بيسجّل من هنا"); return; }
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (e) { ptoast("المايك مرفوض — اسمح للمتصفح وجرّب تاني"); return; }
    const type = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus"
      : MediaRecorder.isTypeSupported("audio/mp4") ? "audio/mp4" : "";
    try { rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined); }
    catch (e) { ptoast("التسجيل مش متاح"); reset(); return; }
    chunks = []; started = Date.now(); canceled = false;
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      const secs = (Date.now() - started) / 1000;
      rec = null; reset();
      if (canceled || !chunks.length) return;
      const blob = new Blob(chunks, { type: "audio/webm" });
      if (blob.size > 900000) { ptoast("التسجيل طويل — جرّب أقصر"); return; }
      const r = new FileReader();
      r.onload = async () => {
        try { await FB.sendVoice(state.chatUid, r.result, secs, "staff", { branchId: (state.staff && state.staff.branchId) || "" }); ptoast("اتبعت"); }
        catch (e) { ptoast("التسجيل مبعتش"); }
      };
      r.readAsDataURL(blob);
    };
    rec.start();
    mic.classList.add("is-rec");
    mic.setAttribute("aria-label", "اقفل التسجيل وابعته");
    timer = setInterval(() => { if ((Date.now() - started) / 1000 >= 60) stop(true); }, 500);
  };
})();

function threadClosed() {
  const c = (state.chats || []).find(x => x.id === state.chatUid);
  return !!(c && c.status === "closed");
}

$("#threadSend").onclick = async () => {
  const inp = $("#threadInput");
  const text = inp.value.trim();
  if (!text || !state.chatUid) return;
  /* a closed conversation does not take a reply: it has to be opened first,
     which is one tap and leaves a record of who opened it */
  if (threadClosed()) { ptoast("المحادثة مقفولة — افتحها الأول عشان ترد"); return; }
  inp.value = "";
  try {
    const msgId = await FB.sendChat(state.chatUid, text, "staff", { branchId: (state.staff && state.staff.branchId) || "" });
    if (msgId) FB.notifyDoc("chat", { chatUid: state.chatUid, messageId: msgId }).catch(() => {});
  }
  catch (e) { ptoast("الرسالة مبعتتش"); }
};

/* ---------------- menu editor ---------------- */
async function loadMenu() {
  const full = await FB.loadMenu().catch(() => null);
  if (full && full.items && full.items.length) {
    state.menu = full.items;
    state.cats = full.cats || [];
    renderCats();
    renderMenuEditor();
    loadExtrasEditor();
    if (state.offersLoaded) renderOffers();
    return;
  }
  const snap = await FB.getDocs(FB.collection(FB.db, "vitwar_menu"));
  state.menu = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  renderMenuEditor();
}

async function loadExtrasEditor() {
  try {
    const list = await FB.loadExtras();
    if (list) {
      state.extras = list;
      renderExtras();
      /* the per-item checklist is drawn inside the menu editor, which was
         already rendered before the library arrived */
      if (state.menu && state.menu.length && $("#menuEditor")) renderMenuEditor();
    }
  } catch (e) { console.warn("extras", e); }
}

const KEYS = ["S", "M", "L"];

function variantRows(it) {
  const vs = (it.variants && it.variants.length) ? it.variants : [{ key: "S", ar: "", en: "", price: 0 }];
  return vs.map((v, n) => `
    <div class="vrow" data-n="${n}">
      <b class="vrow__k">${esc(v.key || KEYS[n] || "")}</b>
      <input class="vrow__ar" value="${esc(v.ar || "")}" placeholder="صغير" aria-label="الحجم بالعربي">
      <input class="vrow__en" dir="ltr" value="${esc(v.en || "")}" placeholder="Small" aria-label="Size in English">
      <span class="vcell vcell--pr"><i>السعر</i><input class="vrow__price" type="number" min="0" step="1" value="${Number(v.price) || 0}" placeholder="السعر" aria-label="السعر"></span>
      <span class="vcell vcell--pc"><i>قطع</i><input class="vrow__pieces" type="number" min="0" step="1" value="${v.pieces || ""}" placeholder="قطع" aria-label="عدد القطع (اختياري)"></span>
      ${vs.length > 1 ? `<button class="vrow__del" type="button" data-del="${n}" aria-label="امسح">✕</button>` : ""}
    </div>`).join("");
}

function readVariants(box) {
  return $$(".vrow", box).map((r, n) => {
    const pieces = Number($(".vrow__pieces", r).value);
    return {
      key: (($(".vrow__k", r) || {}).textContent || KEYS[n] || "").trim(),
      ar: $(".vrow__ar", r).value.trim(),
      en: $(".vrow__en", r).value.trim(),
      price: Number($(".vrow__price", r).value) || 0,
      ...(pieces ? { pieces } : {}),
    };
  });
}

function wireVariantRows(id) {
  const box = $("#vedit-" + id + " .vedit__rows");
  if (!box) return;
  $$("[data-del]", box).forEach(b => b.onclick = () => {
    const rows = $$(".vrow", box);
    if (rows.length <= 1) return;
    rows[Number(b.dataset.del)].remove();
    $$(".vrow", box).forEach((r, n) => { r.dataset.n = n; const k = $(".vrow__k", r); if (k) k.textContent = KEYS[n] || ""; });
    if ($$(".vrow", box).length === 1) { const d = $("[data-del]", box); if (d) d.remove(); }
  });
}

/* ---------------- categories ----------------
 * The shop's menu is sections: وافل، طواجن، إضافات. They already live in
 * vitwar_cats and the site reads them, but nothing could write them, so a new
 * section meant a code change. This is the owner's list, in the order the site
 * shows it, with the name in both languages and the order number.
 */
function slugify(s) {
  return String(s || "").toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
}

function renderCats() {
  const box = $("#catEditor");
  if (!box) return;
  const cats = (state.cats && state.cats.length) ? state.cats : [];
  box.innerHTML = `
    <div class="catrow catrow--head">
      <b>الأقسام</b>
      <span class="catrow__hint">الترتيب هنا هو ترتيب المنيو على الموقع</span>
      <button class="btn btn--maroon btn--sm" type="button" id="catNew">قسم جديد</button>
    </div>
    ${cats.map((c, n) => `
      <div class="catrow" data-cat="${esc(c.id)}">
        <span class="catrow__n">${n + 1}</span>
        <input class="catrow__ar" value="${esc(c.ar || "")}" placeholder="اسم القسم" aria-label="اسم القسم">
        <input class="catrow__en" dir="ltr" value="${esc(c.en || "")}" placeholder="Section name" aria-label="Section name in English">
        <input class="catrow__order" type="number" value="${Number(c.order) || n + 1}" aria-label="الترتيب">
        <button class="btn btn--line btn--sm" type="button" data-catsave="${esc(c.id)}">حفظ</button>
        <button class="btn btn--line btn--sm" type="button" data-catdel="${esc(c.id)}">مسح</button>
      </div>`).join("")}
    <div class="catrow catrow--new" id="catNewRow" hidden>
      <span class="catrow__n"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></span>
      <input class="catrow__ar" placeholder="اسم القسم الجديد" aria-label="اسم القسم الجديد">
      <input class="catrow__en" dir="ltr" placeholder="New section name" aria-label="New section name in English">
      <input class="catrow__order" type="number" placeholder="الترتيب" aria-label="الترتيب">
      <button class="btn btn--maroon btn--sm" type="button" id="catCreate">أضف</button>
      <button class="btn btn--line btn--sm" type="button" id="catCancel">إلغاء</button>
    </div>`;

  if ($("#catNew")) $("#catNew").onclick = () => { const r = $("#catNewRow"); if (r) { r.hidden = false; const i = $(".catrow__ar", r); if (i) i.focus(); } };
  if ($("#catCancel")) $("#catCancel").onclick = () => { const r = $("#catNewRow"); if (r) r.hidden = true; };
  if ($("#catCreate")) $("#catCreate").onclick = async () => {
    const row = $("#catNewRow");
    const ar = $(".catrow__ar", row).value.trim();
    const en = $(".catrow__en", row).value.trim();
    const order = Number($(".catrow__order", row).value) || (state.cats || []).length + 1;
    if (!ar) return ptoast("اكتب اسم القسم");
    const id = slugify(en) || slugify(ar) || ("cat-" + Date.now());
    if ((state.cats || []).some((c) => c.id === id)) return ptoast("فيه قسم بنفس الاسم الإنجليزي");
    const btn = $("#catCreate");
    btn.disabled = true;
    try {
      await FB.saveCat(id, { ar, en, order, img: "cat-" + id + ".png" });
      state.cats = [...(state.cats || []), { id, ar, en, order, img: "cat-" + id + ".png" }]
        .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
      ptoast("القسم اتضاف");
      renderCats();
      renderMenuEditor();
    } catch (e) { console.error(e); ptoast("مش عارف أحفظ القسم"); btn.disabled = false; }
  };
  $$("#catEditor [data-catsave]").forEach((b) => b.onclick = async () => {
    const row = b.closest(".catrow");
    const id = b.dataset.catsave;
    const ar = $(".catrow__ar", row).value.trim();
    const en = $(".catrow__en", row).value.trim();
    const order = Number($(".catrow__order", row).value) || 0;
    if (!ar) return ptoast("اكتب اسم القسم");
    b.disabled = true;
    try {
      await FB.saveCat(id, { ar, en, order });
      const c = (state.cats || []).find((x) => x.id === id);
      if (c) { c.ar = ar; c.en = en; c.order = order; }
      state.cats.sort((a, b2) => (Number(a.order) || 0) - (Number(b2.order) || 0));
      ptoast("اتحفظ");
      renderCats();
      renderMenuEditor();
    } catch (e) { ptoast("مش عارف أحفظ"); b.disabled = false; }
  });
  $$("#catEditor [data-catdel]").forEach((b) => b.onclick = async () => {
    const id = b.dataset.catdel;
    const used = (state.menu || []).filter((i) => i.cat === id).length;
    if (used) return ptoast("القسم فيه " + used + " صنف — انقلهم الأول");
    if (!b.dataset.armed) {
      b.dataset.armed = "1";
      b.textContent = "متأكد؟";
      b.classList.add("btn--maroon");
      setTimeout(() => { if (!b.dataset.armed) return; delete b.dataset.armed; b.textContent = "مسح"; b.classList.remove("btn--maroon"); }, 4000);
      return;
    }
    delete b.dataset.armed;
    b.disabled = true;
    try {
      await FB.deleteCat(id);
      state.cats = (state.cats || []).filter((c) => c.id !== id);
      ptoast("القسم اتمسح");
      renderCats();
      renderMenuEditor();
    } catch (e) { ptoast("مش عارف أمسح"); b.disabled = false; }
  });
}

/* ---------------- add-ons ----------------
 * The إضافات list the item sheet offers. It used to be a constant in
 * menu-data.js: the owner could see a price he wanted to change and had no way
 * to change it. It is a collection now (vitwar_extras) and this is the editor.
 */
function renderExtras() {
  const box = $("#extraEditor");
  if (!box) return;
  const list = state.extras || [];
  const groups = [...new Set(list.map((e) => e.g || "أخرى"))];
  box.innerHTML = `
    <div class="catrow catrow--head">
      <b>الإضافات <small style="font-weight:400;color:var(--muted)">(${list.length})</small></b>
      <span class="catrow__hint">الأسعار والمجموعات اللي بتظهر للعميل جوه أي صنف</span>
      <button class="btn btn--maroon btn--sm" type="button" id="exNew">إضافة جديدة</button>
    </div>
    <div class="catrow catrow--new" id="exNewRow" hidden>
      <span class="catrow__n"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></span>
      <input class="catrow__ar" id="exGroup" list="exGroups" placeholder="المجموعة (فاكهة، صوص…)" aria-label="المجموعة">
      <datalist id="exGroups">${groups.map((g) => `<option value="${esc(g)}"></option>`).join("")}</datalist>
      <input class="catrow__en" id="exName" placeholder="اسم الإضافة" aria-label="اسم الإضافة">
      <input class="catrow__order" id="exPrice" type="number" min="0" placeholder="السعر" aria-label="السعر">
      <button class="btn btn--maroon btn--sm" type="button" id="exCreate">أضف</button>
      <button class="btn btn--line btn--sm" type="button" id="exCancel">إلغاء</button>
    </div>
    ${groups.map((g) => `
      <div class="exgroup">
        <div class="exgroup__t">${esc(g)}</div>
        ${list.filter((e) => (e.g || "أخرى") === g).map((e) => {
          const st = e.stock || (e.available === false ? "out" : "unlimited");
          return `
          <div class="exrow" data-ex="${esc(e.id)}">
            <span class="exrow__n">${esc(e.n)}</span>
            <input class="exrow__p" type="number" min="0" value="${Number(e.p) || 0}" aria-label="سعر ${esc(e.n)}">
            <div class="exstate" role="group" aria-label="حالة ${esc(e.n)}">
              <button type="button" class="${st === "unlimited" ? "on" : ""}" data-exst="unlimited" data-ex="${esc(e.id)}">غير محدود</button>
              <button type="button" class="${st === "limited" ? "on" : ""}" data-exst="limited" data-ex="${esc(e.id)}">كمية</button>
              <button type="button" class="${st === "out" ? "on" : ""}" data-exst="out" data-ex="${esc(e.id)}">خلص</button>
            </div>
            <input class="exrow__qty" type="number" min="0" step="1" value="${Number(e.qty) || 0}" data-exqty="${esc(e.id)}" aria-label="الكمية المتبقية" ${st === "limited" ? "" : "hidden"}>
            <button class="btn btn--line btn--sm" type="button" data-exdel="${esc(e.id)}">مسح</button>
          </div>`;}).join("")}
      </div>`).join("")}`;

  if ($("#exNew")) $("#exNew").onclick = () => { const r = $("#exNewRow"); if (r) { r.hidden = false; const i = $("#exGroup"); if (i) i.focus(); } };
  if ($("#exCancel")) $("#exCancel").onclick = () => { const r = $("#exNewRow"); if (r) r.hidden = true; };
  if ($("#exCreate")) $("#exCreate").onclick = async () => {
    const g = ($("#exGroup").value || "").trim() || "أخرى";
    const n = ($("#exName").value || "").trim();
    const p = Number($("#exPrice").value) || 0;
    if (!n) return ptoast("اكتب اسم الإضافة");
    const btn = $("#exCreate");
    btn.disabled = true;
    try {
      const order = (state.extras || []).length + 1;
      const id = await FB.saveExtra(null, { g, n, p, order, available: true, stock: "unlimited" });
      state.extras = [...(state.extras || []), { id, g, n, p, order, available: true, stock: "unlimited" }];
      ptoast("الإضافة اتضافت");
      renderExtras();
    } catch (e) { console.error(e); ptoast("مش عارف أحفظ"); btn.disabled = false; }
  };
  $$("#extraEditor [data-exst]").forEach((b) => b.onclick = async () => {
    const it = (state.extras || []).find((x) => x.id === b.dataset.ex);
    if (!it) return;
    const next = b.dataset.exst;
    const before = { stock: it.stock, available: it.available };
    it.stock = next;
    it.available = next !== "out";
    try {
      await FB.saveExtra(it.id, { stock: next, available: it.available });
      ptoast(next === "out" ? "الإضافة خلصت" : next === "limited" ? "بكمية محدودة" : "غير محدودة");
      renderExtras();
    } catch (e) { Object.assign(it, before); ptoast("مش عارف أحفظ"); }
  });
  $$("#extraEditor .exrow__qty").forEach((inp) => inp.onchange = async () => {
    const it = (state.extras || []).find((x) => x.id === inp.dataset.exqty);
    if (!it) return;
    const q = Math.max(0, Number(inp.value) || 0);
    const before = it.qty;
    it.qty = q;
    try { await FB.saveExtra(it.id, { qty: q }); ptoast("الكمية اتحفظت"); }
    catch (e) { it.qty = before; inp.value = before; ptoast("مش عارف أحفظ"); }
  });
  $$("#extraEditor .exrow__p").forEach((inp) => inp.onchange = async () => {
    const row = inp.closest(".exrow");
    const it = (state.extras || []).find((x) => x.id === row.dataset.ex);
    if (!it) return;
    const p = Number(inp.value) || 0;
    const before = it.p;
    it.p = p;
    try { await FB.saveExtra(it.id, { p }); ptoast("السعر اتحفظ"); }
    catch (e) { it.p = before; inp.value = before; ptoast("مش عارف أحفظ"); }
  });
  $$("#extraEditor [data-exdel]").forEach((b) => b.onclick = async () => {
    const id = b.dataset.exdel;
    if (!b.dataset.armed) {
      b.dataset.armed = "1";
      b.textContent = "متأكد؟";
      b.classList.add("btn--maroon");
      setTimeout(() => { if (!b.dataset.armed) return; delete b.dataset.armed; b.textContent = "مسح"; b.classList.remove("btn--maroon"); }, 4000);
      return;
    }
    delete b.dataset.armed;
    b.disabled = true;
    try {
      await FB.deleteExtra(id);
      state.extras = (state.extras || []).filter((x) => x.id !== id);
      ptoast("اتمسحت");
      renderExtras();
    } catch (e) { ptoast("مش عارف أمسح"); b.disabled = false; }
  });
}

/* ---------- the option groups, in Vitwar's own model ----------
 * The site already understands choices: [{ label, required, options }], where an
 * option is a name or { n, p }. One builder covers both of C Rancho's, because
 * an option with no price IS the free group - a second array would have meant
 * two shapes for one idea, and the site would have had to read both.
 */
function choiceGroupsHTML(it) {
  const gs = it.choices || [];
  if (!gs.length) return `<p class="chg__empty">مفيش مجموعات — الصنف بيتطلب زي ما هو.</p>`;
  return gs.map((g, gi) => `
    <div class="chgroup" data-g="${gi}">
      <div class="chgroup__top">
        <input class="chgroup__label" value="${esc(g.label || "")}" placeholder="اسم المجموعة (مثلاً: الحجم)">
        <label class="chgroup__req"><input type="checkbox" class="chgroup__required"${g.required ? " checked" : ""}><span>إجباري</span></label>
        <button class="chgroup__x" type="button" data-chdel="${gi}" aria-label="امسح المجموعة">✕</button>
      </div>
      <div class="chgroup__opts">
        ${(g.options || []).map((o, oi) => {
          const nm = typeof o === "string" ? o : (o && (o.n || o.label)) || "";
          const pr = typeof o === "string" ? "" : (o && o.p ? Number(o.p) : "");
          return `<div class="chrow" data-o="${oi}">
            <input class="chrow__n" value="${esc(nm)}" placeholder="اسم الاختيار">
            <input class="chrow__p" type="number" min="0" step="1" value="${pr}" placeholder="+سعر">
            <button class="chrow__x" type="button" data-chodel="${gi}:${oi}" aria-label="امسح">✕</button>
          </div>`;
        }).join("")}
      </div>
      <button class="btn btn--line btn--sm" type="button" data-choadd="${gi}">اختيار جديد</button>
    </div>`).join("");
}

function readChoiceGroups(box) {
  return $$(".chgroup", box).map((g) => {
    const label = ($(".chgroup__label", g).value || "").trim();
    const required = $(".chgroup__required", g).checked;
    const options = $$(".chrow", g).map((r) => {
      const n = ($(".chrow__n", r).value || "").trim();
      const pv = $(".chrow__p", r).value;
      const p = pv === "" ? 0 : Math.max(0, Math.round(Number(pv) || 0));
      return p ? { n, p } : n;      /* no price is a plain name, the shape the site already reads */
    }).filter((o) => (typeof o === "string" ? o : o.n));
    return { label, required, options };
  }).filter((g) => g.label && g.options.length);
}

/* the shared library, ticked per item: an item offers the add-ons it makes
   sense with, and the customer is never forced to pick one */
function extrasChecklistHTML(it) {
  const list = state.extras || [];
  if (!list.length) return `<p class="chg__empty">مكتبة الإضافات فاضية.</p>`;
  const on = new Set(it.extras || []);
  return list.map((x) => `<label class="exchk__row"><input type="checkbox" data-ex="${esc(x.id)}"${on.has(x.id) ? " checked" : ""}><span>${esc(x.n)}</span><b>${egp(x.p)}</b></label>`).join("");
}

function renderMenuEditor() {
  const byCat = {};
  state.menu.forEach(i => (byCat[i.cat] = byCat[i.cat] || []).push(i));
  const catOpts = (sel) => (state.cats || []).map((c) => `<option value="${esc(c.id)}"${c.id === sel ? " selected" : ""}>${esc(c.ar || c.id)}</option>`).join("");
  $("#menuEditor").innerHTML = `
    <div class="catrow catrow--head">
      <b>المنيو</b>
      <span class="catrow__hint">${state.menu.length} صنف · السعر هنا أول حجم، والأحجام كلها تحت زر الأحجام</span>
      <button class="btn btn--maroon btn--sm" type="button" id="itNew">صنف جديد</button>
    </div>
    <div class="offerform" id="itNewRow" hidden>
      <div class="field"><label>اسم الصنف بالعربي</label><input id="itAr" placeholder="وافل نوتيلا"></div>
      <div class="field"><label>Name in English</label><input id="itEn" dir="ltr" placeholder="Nutella Waffle"></div>
      <div class="field"><label>الوصف (المكونات اللي بتظهر تحت الاسم)</label><input id="itDesc" placeholder="نوتيلا · لوتس"></div>
      <div class="field"><label>القسم</label><select id="itCat">${catOpts((state.cats && state.cats[0] && state.cats[0].id) || "")}</select></div>
      <div class="field"><label>اسم الحجم الأول</label><input id="itSize" value="صغير"></div>
      <div class="field"><label>سعره</label><input id="itPrice" type="number" min="0" placeholder="95"></div>
      <div class="iedit__acts">
        <button class="btn btn--maroon" type="button" id="itCreate">أضف الصنف</button>
        <button class="btn btn--line" type="button" id="itCancel">إلغاء</button>
      </div>
    </div>
    ` + Object.entries(byCat).map(([cat, items]) => `
    <h3 style="margin:18px 0 10px;font-size:17px;color:var(--maroon)">${esc(items[0].catName || cat)}</h3>
    <div class="mlist">
      ${items.map(i => `
        <div class="mrow">
          <div class="mrow__name">${esc(i.ar)}<div class="mrow__cat">${esc(i.en || "")}</div></div>
          <input type="number" value="${i.sizes?.[0]?.price ?? 0}" data-price="${esc(i.id)}" aria-label="السعر">
          <button class="btn btn--line mrow__sz" type="button" data-sz="${esc(i.id)}">الأحجام</button>
          <button class="sw ${i.available === false ? "" : "on"}" data-avail="${esc(i.id)}" aria-label="متاح"></button>
          <button class="btn btn--line mrow__sz" type="button" data-iedit="${esc(i.id)}">تعديل</button>
        </div>
        <div class="iedit" id="iedit-${esc(i.id)}" hidden>
          <div class="field"><label>الاسم بالعربي</label><input class="iedit__ar" value="${esc(i.ar || "")}"></div>
          <div class="field"><label>Name in English</label><input class="iedit__en" dir="ltr" value="${esc(i.en || "")}"></div>
          <div class="field"><label>الوصف</label><input class="iedit__desc" value="${esc(i.desc || "")}"></div>
          <div class="field"><label>القسم</label><select class="iedit__cat">${catOpts(i.cat)}</select></div>
          <div class="field"><label>الرابط (إنجليزي، من غير مسافات)</label>
            <input class="iedit__slug" dir="ltr" value="${esc(i.slug || "")}" placeholder="nutella-waffle" autocapitalize="off">
            <span class="field__hint">بيستخدم في اللينك المباشر للصنف: <span dir="ltr">/?item=${esc(i.slug || i.id)}</span></span>
          </div>
          <div class="field"><label>ملاحظة على الصنف (اختياري)</label>
            <input class="iedit__note" maxlength="120" value="${esc(i.note || "")}" placeholder="مثال: متاح من ١٢ الضهر">
            <span class="field__hint">لو كتبتها بتظهر للعميل تحت وصف الصنف.</span>
          </div>
          <div class="field"><label>الصورة — لينك أو مسار</label>
            <input class="iedit__img" dir="ltr" value="${esc(i.img || "")}" placeholder="/assets/it-x.webp أو https://…">
            <label class="filepick" for="ifile-${esc(i.id)}"><span>أو صورة من الموبايل</span><input class="iedit__file" id="ifile-${esc(i.id)}" type="file" accept="image/*"></label>
            <div class="imgprev" id="iprev-${esc(i.id)}" hidden><img alt=""></div>
            <div class="imgerr" id="ierr-${esc(i.id)}"></div>
          </div>
          <div class="field"><label>الكمية المتاحة (سيبها فاضية لو مش محدودة)</label>
            <input class="iedit__stock" type="number" min="0" step="1" value="${i.stock == null ? "" : Number(i.stock)}">
            <span class="field__hint">صفر معناها خلص، والفاضي معناه مفتوح.</span>
          </div>
          <div class="iedit__flags">
            <label class="flagrow"><input type="checkbox" class="iedit__hot"${((i.tags || []).includes("hot")) ? " checked" : ""}><span>الأكثر طلبًا (HOT)</span></label>
            <label class="flagrow"><input type="checkbox" class="iedit__off"${i.isOffer ? " checked" : ""}><span>عرض خاص</span></label>
          </div>
          <div class="field"><label>مجموعات الاختيارات (اختياري)</label>
            <div class="chg" id="chg-${esc(i.id)}">${choiceGroupsHTML(i)}</div>
            <button class="btn btn--line btn--sm" type="button" data-chadd="${esc(i.id)}">مجموعة اختيارات جديدة</button>
            <span class="field__hint">كل اختيار ليه سعر — سيب السعر فاضي لو الاختيار مش بيغيّر السعر (طبق / ساندوتش).</span>
          </div>
          <div class="field"><label>الإضافات المتاحة للصنف</label>
            <div class="exchk" id="exchk-${esc(i.id)}">${extrasChecklistHTML(i)}</div>
            <span class="field__hint">العميل مش مجبر يختار حاجة. الإضافات نفسها وأسعارها في مكتبة الإضافات.</span>
          </div>
          <div class="iedit__acts">
            <button class="btn btn--maroon" type="button" data-isave="${esc(i.id)}">حفظ</button>
            <button class="btn btn--line" type="button" data-idel="${esc(i.id)}">امسح الصنف</button>
          </div>
        </div>
        <div class="vedit" id="vedit-${esc(i.id)}" hidden>
          <div class="vedit__head"><span>الحجم</span><span>عربي</span><span>English</span><span>السعر</span><span>قطع</span><span></span></div>
          <div class="vedit__rows">${variantRows(i)}</div>
          <div class="vedit__acts">
            <button class="btn btn--line" type="button" data-addsz="${esc(i.id)}">+ حجم</button>
            <button class="btn btn--maroon" type="button" data-savesz="${esc(i.id)}">حفظ الأحجام</button>
          </div>
        </div>`).join("")}
    </div>`).join("");

  $$("#menuEditor [data-avail]").forEach(b => b.onclick = async () => {
    const it = state.menu.find(x => x.id === b.dataset.avail);
    const next = it.available === false;
    b.classList.toggle("on", next);
    it.available = next;
    await FB.updateDoc(FB.doc(FB.db, "vitwar_menu", it.id), { available: next });
  });
  $$("#menuEditor [data-sz]").forEach(b => b.onclick = () => {
    const box = $("#vedit-" + b.dataset.sz);
    if (box) { box.hidden = !box.hidden; if (!box.hidden) wireVariantRows(b.dataset.sz); }
  });
  $$("#menuEditor [data-addsz]").forEach(b => b.onclick = () => {
    const box = $("#vedit-" + b.dataset.addsz + " .vedit__rows");
    const rows = $$(".vrow", box);
    if (rows.length >= 3) return ptoast("٣ أحجام هي الحد الأقصى");
    const cur = readVariants(box);
    box.innerHTML = variantRows({ variants: [...cur, { key: KEYS[rows.length] || "", ar: "", en: "", price: 0 }] });
    wireVariantRows(b.dataset.addsz);
  });
  $$("#menuEditor [data-savesz]").forEach(b => b.onclick = async () => {
    const id = b.dataset.savesz;
    const box = $("#vedit-" + id + " .vedit__rows");
    const variants = readVariants(box).filter((v) => v.ar || v.en);
    if (!variants.length) return ptoast("لازم حجم واحد على الأقل");
    if (variants.some((v) => !v.price)) return ptoast("فيه حجم من غير سعر");
    const it = state.menu.find(x => x.id === id);
    const sizes = variants.map((v) => ({
      k: v.key,
      label: v.pieces ? `${v.ar} · ${v.pieces} قطع` : v.ar,
      labelEn: v.pieces ? `${v.en || v.ar} · ${v.pieces} pcs` : (v.en || v.ar),
      price: v.price,
      ...(v.pieces ? { pieces: v.pieces } : {}),
    }));
    b.disabled = true;
    try {
      await FB.updateDoc(FB.doc(FB.db, "vitwar_menu", id), { variants, sizes });
      it.variants = variants; it.sizes = sizes;
      ptoast("الأحجام اتحفظت");
      renderMenuEditor();
      const again = $("#vedit-" + id); if (again) again.hidden = false;
    } catch (e) {
      console.error(e); ptoast("مش عارف أحفظ، جرّب تاني"); b.disabled = false;
    }
  });
  if ($("#itNew")) $("#itNew").onclick = () => { const r = $("#itNewRow"); if (r) { r.hidden = false; const i = $("#itAr"); if (i) i.focus(); } };
  if ($("#itCancel")) $("#itCancel").onclick = () => { const r = $("#itNewRow"); if (r) r.hidden = true; };
  if ($("#itCreate")) $("#itCreate").onclick = async () => {
    const ar = ($("#itAr").value || "").trim();
    const en = ($("#itEn").value || "").trim();
    const desc = ($("#itDesc").value || "").trim();
    const cat = $("#itCat").value;
    const sizeAr = ($("#itSize").value || "صغير").trim();
    const price = Number($("#itPrice").value) || 0;
    if (!ar) return ptoast("اكتب اسم الصنف");
    if (!price) return ptoast("اكتب السعر");
    const btn = $("#itCreate");
    btn.disabled = true;
    try {
      const order = (state.menu || []).reduce((m, x) => Math.max(m, Number(x.order) || 0), 0) + 1;
      const id = slugify(en) || ("item-" + Date.now());
      const variants = [{ key: "S", ar: sizeAr, en: "", price }];
      const sizes = [{ k: "S", label: sizeAr, labelEn: sizeAr, price }];
      await FB.saveItem(id, { ar, en, desc, cat, order, available: true, variants, sizes });
      state.menu.push({ id, ar, en, desc, cat, order, available: true, variants, sizes });
      ptoast("الصنف اتضاف");
      renderMenuEditor();
    } catch (e) { console.error(e); ptoast("مش عارف أضيف الصنف"); btn.disabled = false; }
  };
  /* the option groups: add a group, add an option, remove either */
  $$("#menuEditor [data-chadd]").forEach((b) => b.onclick = () => {
    const id = b.dataset.chadd;
    const it = state.menu.find((x) => x.id === id);
    const box = $("#chg-" + id);
    if (!it || !box) return;
    it.choices = [...(it.choices || []), { label: "", required: false, options: [""] }];
    box.innerHTML = choiceGroupsHTML(it);
    wireChoiceGroups(id);
  });
  $$("#menuEditor [data-iedit]").forEach((b) => b.onclick = () => {
    const box = $("#iedit-" + b.dataset.iedit);
    if (box) { box.hidden = !box.hidden; if (!box.hidden) wireChoiceGroups(b.dataset.iedit); }
  });

  /* the image field: a path or a phone photo, previewed, and checked for real
     before it is saved - a broken photo on a card is worse than no photo */
  $$("#menuEditor .iedit__file").forEach((inp) => inp.onchange = async () => {
    const id = inp.id.replace("ifile-", "");
    const f = inp.files && inp.files[0];
    if (!f) return;
    try {
      const dataUrl = await shrinkPanelImage(f, 1200, 0.72);
      const box = $("#iedit-" + id);
      $(".iedit__img", box).value = dataUrl;
      paintItemImage(id);
      ptoast("الصورة اتظبطت — اضغط حفظ");
    } catch (e) { ptoast("الصورة دي مش مقروءة، جرّب صورة تانية"); }
  });
  $$("#menuEditor .iedit__img").forEach((inp) => inp.oninput = () => {
    const id = inp.closest(".iedit").id.replace("iedit-", "");
    paintItemImage(id);
  });

  $$("#menuEditor [data-isave]").forEach((b) => b.onclick = async () => {
    const id = b.dataset.isave;
    const box = $("#iedit-" + id);
    const it = state.menu.find((x) => x.id === id);
    if (!box || !it) return;
    const ar = $(".iedit__ar", box).value.trim();
    const en = $(".iedit__en", box).value.trim();
    const desc = $(".iedit__desc", box).value.trim();
    const cat = $(".iedit__cat", box).value;
    const slug = slugify($(".iedit__slug", box).value || en || ar);
    const note = $(".iedit__note", box).value.trim();
    const img = $(".iedit__img", box).value.trim();
    const stockRaw = $(".iedit__stock", box).value;
    const stock = stockRaw === "" ? null : Math.max(0, Math.round(Number(stockRaw) || 0));
    const hot = $(".iedit__hot", box).checked;
    const isOffer = $(".iedit__off", box).checked;
    const choices = readChoiceGroups($("#chg-" + id));
    const extras = $$("#exchk-" + id + " [data-ex]").filter((c) => c.checked).map((c) => c.dataset.ex);
    if (!ar) return ptoast("اكتب اسم الصنف");
    if (slug && (state.menu || []).some((x) => x.id !== id && x.cat === cat && slugify(x.slug || "") === slug)) {
      return ptoast("فيه صنف تاني في نفس القسم بنفس الرابط");
    }
    /* the picture has to actually draw before it is saved - but only when the
       picture is what changed: an old photo that has since moved must not stop
       the shop correcting a price */
    if (img && img !== (it.img || "")) {
      const ok = await imageLoads(img);
      if (!ok) { paintItemImage(id, "الصورة دي مش بتفتح — صلّح اللينك أو اختار صورة تانية"); return ptoast("الصورة مش بتفتح"); }
    }
    const tags = (it.tags || []).filter((t) => t !== "hot");
    if (hot) tags.push("hot");
    b.disabled = true;
    try {
      const patch = { ar, en, desc, cat, slug, note, img, stock, isOffer, tags, choices, extras };
      await FB.saveItem(id, patch);
      Object.assign(it, patch);
      ptoast("اتحفظ");
      renderMenuEditor();
    } catch (e) { ptoast("مش عارف أحفظ"); b.disabled = false; }
  });
  $$("#menuEditor [data-idel]").forEach((b) => b.onclick = async () => {
    const id = b.dataset.idel;
    if (!b.dataset.armed) {
      b.dataset.armed = "1";
      b.textContent = "متأكد؟";
      b.classList.add("btn--maroon");
      setTimeout(() => { if (!b.dataset.armed) return; delete b.dataset.armed; b.textContent = "امسح الصنف"; b.classList.remove("btn--maroon"); }, 4000);
      return;
    }
    delete b.dataset.armed;
    b.disabled = true;
    try {
      await FB.deleteItem(id);
      state.menu = (state.menu || []).filter((x) => x.id !== id);
      ptoast("الصنف اتمسح");
      renderMenuEditor();
    } catch (e) { ptoast("مش عارف أمسح"); b.disabled = false; }
  });
  $$("#menuEditor [data-price]").forEach(inp => inp.onchange = async () => {
    const it = state.menu.find(x => x.id === inp.dataset.price);
    const val = Number(inp.value);
    if (!val) return;
    /* the quick price field is the first variant: keep the variant model and the
       mirrored sizes array in step, or the site would ignore the edit. */
    const variants = (it.variants || []).map((v, idx) => idx === 0 ? { ...v, price: val } : v);
    const sizes = (it.sizes || []).map((s, idx) => idx === 0 ? { ...s, price: val } : s);
    it.variants = variants; it.sizes = sizes;
    await FB.updateDoc(FB.doc(FB.db, "vitwar_menu", it.id), { variants, sizes });
  });
}

/* ---------- the item picture ---------- */
function paintItemImage(id, errText) {
  const box = $("#iedit-" + id);
  if (!box) return;
  const src = ($(".iedit__img", box).value || "").trim();
  const prev = $("#iprev-" + id), err = $("#ierr-" + id);
  if (err) { err.textContent = errText || ""; err.hidden = !errText; }
  if (!prev) return;
  if (!src) { prev.hidden = true; prev.innerHTML = ""; return; }
  const url = /^(data:|https?:|\/)/.test(src) ? src : `/assets/${src}`;
  prev.hidden = false;
  prev.innerHTML = `<img src="${esc(url)}" alt="">`;
}

/* does the picture actually draw? The panel refuses to save one that does not,
   with a different sentence when it is a Drive link that is not shared. */
function imageLoads(src) {
  return new Promise((done) => {
    const url = /^(data:|https?:|\/)/.test(src) ? src : `/assets/${src}`;
    const im = new Image();
    im.onload = () => done(true);
    im.onerror = () => done(false);
    im.src = url;
    setTimeout(() => done(false), 8000);
  });
}

function wireChoiceGroups(id) {
  const box = $("#chg-" + id);
  const it = state.menu.find((x) => x.id === id);
  if (!box || !it) return;
  box.querySelectorAll("[data-chdel]").forEach((b) => b.onclick = () => {
    const cur = readChoiceGroups(box);
    cur.splice(+b.dataset.chdel, 1);
    it.choices = cur;
    box.innerHTML = choiceGroupsHTML(it);
    wireChoiceGroups(id);
  });
  box.querySelectorAll("[data-chodel]").forEach((b) => b.onclick = () => {
    const [gi, oi] = b.dataset.chodel.split(":").map(Number);
    const cur = readChoiceGroups(box);
    if (!cur[gi]) return;
    cur[gi].options.splice(oi, 1);
    it.choices = cur;
    box.innerHTML = choiceGroupsHTML(it);
    wireChoiceGroups(id);
  });
  box.querySelectorAll("[data-choadd]").forEach((b) => b.onclick = () => {
    const gi = +b.dataset.choadd;
    const cur = readChoiceGroups(box);
    if (!cur[gi]) return;
    cur[gi].options.push("");
    it.choices = cur;
    box.innerHTML = choiceGroupsHTML(it);
    wireChoiceGroups(id);
  });
}

/* ---------------- reviews ----------------
 * Every review is already public when it lands here. This list is the only
 * moderation there is: the delete button. No approve, no reject, no waiting.
 */
async function loadReviews() {
  const box = $("#revList");
  if (!box) return;
  try {
    state.reviews = await FB.listReviews();
  } catch (e) {
    console.warn("reviews", e);
    box.innerHTML = `<div class="empty"><b>مش عارف أقرأ التقييمات دلوقتي</b></div>`;
    return;
  }
  renderReviews();
}

function renderReviews() {
  const box = $("#revList");
  if (!box) return;
  const rs = state.reviews || [];
  $("#revCount").textContent = rs.length;
  const avg = rs.length ? rs.reduce((t, r) => t + (Number(r.rating) || 0), 0) / rs.length : 0;
  const mini = $("#revAvgMini");
  if (mini) mini.textContent = rs.length ? `متوسط ${avg.toFixed(1)} من 5` : "";
  box.innerHTML = rs.length ? rs.map((r) => {
    const d = r.at && r.at.toDate ? r.at.toDate() : (r.atMs ? new Date(r.atMs) : null);
    const when = d ? d.toLocaleDateString("ar-EG", { day: "2-digit", month: "short" }) : "";
    return `
      <div class="rrow" data-rev="${esc(r.id)}">
        <div class="rrow__main">
          <div class="rrow__top"><b>${esc(r.name || "عميل")}</b><span class="rrow__stars">${"★".repeat(Number(r.rating) || 0)}${"☆".repeat(Math.max(0, 5 - (Number(r.rating) || 0)))}</span>${r.num ? `<span class="rrow__num">طلب #${esc(r.num)}</span>` : ""}<span class="rrow__when">${esc(when)}</span></div>
          ${r.text ? `<p class="rrow__text">${esc(r.text)}</p>` : ""}
          ${r.items ? `<div class="rrow__items">${esc(r.items)}</div>` : ""}
        </div>
        <button class="btn btn--line btn--sm" data-revdel="${esc(r.id)}">امسح</button>
      </div>`;
  }).join("") : `<div class="empty"><b>مفيش تقييمات لسه</b><span>أول ما عميل يقيّم طلب على الموقع، هيظهر هنا وعلى الموقع على طول.</span></div>`;

  $$("#revList [data-revdel]").forEach((b) => b.onclick = async () => {
    if (!(await askSheet({ title: "مسح التقييم؟", body: "هيختفي من الموقع على طول.", ok: "امسح", danger: true }))) return;
    try {
      await FB.deleteReview(b.dataset.revdel);
      state.reviews = state.reviews.filter((x) => x.id !== b.dataset.revdel);
      renderReviews();
    } catch (e) {
      console.error(e);
      ptoast("مش عارف أمسح التقييم، جرّب تاني");
    }
  });
}

/* ---------------- messages: the shop's voice ----------------
 * One document per message, read by every visitor, so this tab is the only
 * place a message is written. There is no per-customer targeting beyond the
 * branch, and no delete on the customer side: "مسح الكل" in the site hides
 * what that customer has read on that device and never touches these docs. */
const msgDraft = { emoji: "", img: "", cover: "" };

function msgErr(text) {
  const el = $("#msgErr");
  if (el) el.textContent = text || "";
}

async function loadMsgsAdmin() {
  try { state.msgs = await FB.listMsgs(); } catch (e) { state.msgs = []; }
  renderMsgsAdmin();
}

function renderMsgsAdmin() {
  const box = $("#msgList");
  if (!box) return;
  const list = state.msgs || [];
  if (!list.length) {
    box.innerHTML = `<p class="cust__note">مفيش رسائل مبعوتة لسه. أول رسالة تكتبها هنا هي اللي هتفتح صندوق الرسائل عند العملاء.</p>`;
    return;
  }
  box.innerHTML = list.map((m) => `
    <div class="msgrow">
      <div class="msgrow__top">
        <b>${m.emoji ? `<span class="msgem">${badgeSvg(m.emoji) || esc(m.emoji)}</span>` : ""}${esc(m.title || "")}</b>
        <time>${time(m.atMs)}</time>
      </div>
      ${m.body ? `<p>${esc(m.body)}</p>` : ""}
      ${m.img ? `<img class="msgrow__img" src="${esc(m.img)}" alt="">` : ""}
      <div class="msgrow__foot">
        <span class="msgrow__meta">${m.branch && m.branch !== "all" ? "فرع: " + esc(m.branch) : "كل الفروع"}${m.untilMs ? " · لحد " + time(m.untilMs) : ""}</span>
        <span class="top__spacer"></span>
        <button class="btn btn--line btn--sm" data-delmsg="${esc(m.id)}" type="button">امسح</button>
      </div>
    </div>`).join("");
  $$("#msgList [data-delmsg]").forEach((b) => b.onclick = async () => {
    if (!(await askSheet({ title: "مسح الرسالة؟", body: "هتختفي من عند كل العملاء.", ok: "امسح", danger: true }))) return;
    b.disabled = true;
    try {
      await FB.deleteMsg(b.dataset.delmsg);
      await loadMsgsAdmin();
    } catch (e) {
      b.disabled = false;
      ptoast("مش عارف أمسح الرسالة، جرّب تاني");
    }
  });
}

function resetMsgForm() {
  msgDraft.emoji = ""; msgDraft.img = ""; msgDraft.cover = "";
  if ($("#msgTitle")) $("#msgTitle").value = "";
  if ($("#msgBody")) $("#msgBody").value = "";
  if ($("#msgImg")) $("#msgImg").value = "";
  const prev = $("#msgImgPrev");
  if (prev) { prev.hidden = true; prev.innerHTML = ""; }
  const cprev = $("#msgCoverPrev");
  if (cprev) { cprev.hidden = true; cprev.innerHTML = ""; }
  if ($("#msgCover")) $("#msgCover").value = "";
  if ($("#msgWinN")) $("#msgWinN").value = "";
  if ($("#msgWinU")) $("#msgWinU").value = "h";
  if ($("#msgPush")) $("#msgPush").checked = true;
  $$("#msgEmojiRow button").forEach((x) => x.classList.toggle("on", !x.dataset.emoji));
  msgErr("");
}

(function wireMsgs() {
  const row = $("#msgEmojiRow");
  if (!row) return;
  row.onclick = (e) => {
    const b = e.target.closest("button[data-emoji]");
    if (!b) return;
    $$("#msgEmojiRow button").forEach((x) => x.classList.toggle("on", x === b));
    msgDraft.emoji = b.dataset.emoji || "";
  };

  const imgInput = $("#msgImg");
  imgInput.onchange = async () => {
    const f = imgInput.files && imgInput.files[0];
    const prev = $("#msgImgPrev");
    if (!f) { msgDraft.img = ""; if (prev) { prev.hidden = true; prev.innerHTML = ""; } return; }
    try {
      msgDraft.img = await shrinkPanelImage(f, 900, 0.7);
      if (prev) { prev.hidden = false; prev.innerHTML = `<img src="${msgDraft.img}" alt="">`; }
      msgErr("");
    } catch (e) {
      msgDraft.img = "";
      if (prev) { prev.hidden = true; prev.innerHTML = ""; }
      msgErr("الصورة دي مش مقروءة، جرّب صورة تانية");
    }
  };

  const coverInput = $("#msgCover");
  if (coverInput) coverInput.onchange = async () => {
    const f = coverInput.files && coverInput.files[0];
    const prev = $("#msgCoverPrev");
    if (!f) { msgDraft.cover = ""; if (prev) { prev.hidden = true; prev.innerHTML = ""; } return; }
    try {
      msgDraft.cover = await shrinkPanelImage(f, 1400, 0.74);
      if (prev) { prev.hidden = false; prev.innerHTML = `<img src="${msgDraft.cover}" alt="">`; }
      msgErr("");
    } catch (e) {
      msgDraft.cover = "";
      if (prev) { prev.hidden = true; prev.innerHTML = ""; }
      msgErr("الصورة الكبيرة دي مش مقروءة، جرّب صورة تانية");
    }
  };

  $("#msgSend").onclick = async () => {
    const title = ($("#msgTitle").value || "").trim();
    const body = ($("#msgBody").value || "").trim();
    if (!title) { msgErr("اكتب عنوان للرسالة"); $("#msgTitle").focus(); return; }
    if (!body) { msgErr("اكتب نص الرسالة"); $("#msgBody").focus(); return; }
    /* the window: a number and a unit, capped at thirty days. Empty means the
       notification behaves exactly as it does today - it shows once and is gone. */
    const unit = ($("#msgWinU") || {}).value || "h";
    const nRaw = (($("#msgWinN") || {}).value || "").trim();
    const per = unit === "m" ? 60000 : unit === "d" ? 86400000 : 3600000;
    const maxMs = 30 * 86400000;
    let win = 0;
    if (nRaw !== "") {
      const n = Number(nRaw);
      if (!isFinite(n) || n <= 0) { msgErr("اكتب مدة أكبر من صفر، أو سيبها فاضية"); return; }
      win = Math.round(n * per);
      if (win > maxMs) { msgErr("أقصى مدة ٣٠ يوم"); return; }
    }
    const branch = $("#msgBranch").value || "all";
    pushOn = !!($("#msgPush") && $("#msgPush").checked);
    const btn = $("#msgSend");
    btn.disabled = true;
    msgErr("");
    try {
      const msgId = await FB.addMsg({
        title, body,
        emoji: msgDraft.emoji || "",
        img: msgDraft.img || "",
        cover: msgDraft.cover || "",
        untilMs: win ? Date.now() + win : 0,
        push: !!($("#msgPush") && $("#msgPush").checked),
        branch,
        by: state.staff.email || "",
        kind: "broadcast"
      });
      resetMsgForm();
      await loadMsgsAdmin();
      /* the push that reaches a phone with the app closed. Inert until a real
         device has been proven to receive one: flipping PUSH_SEND is the last
         step, not this one. */
      if (PUSH_SEND && pushOn && msgId) {
        const tok = await FB.auth.currentUser.getIdToken().catch(() => "");
        if (tok) fetch("/api/push", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: "Bearer " + tok },
          body: JSON.stringify({ action: "broadcast", messageId: msgId })
        }).catch(() => {});
      }
    } catch (e) {
      console.error(e);
      msgErr("مش عارف أبعت الرسالة دلوقتي، جرّب تاني");
    } finally {
      btn.disabled = false;
    }
  };
})();

/* مسح كل الرسائل: the sent list, not the customers' inboxes. A message already
   read on a phone is gone from the panel but was never the panel's to unsend. */
async function clearAllMsgs() {
  const list = state.msgs || [];
  if (!list.length) { ptoast("مفيش رسائل مبعوتة"); return; }
  const sure = await askSheet({
    title: `مسح ${list.length} رسالة من القايمة؟`,
    body: "بيمسحهم من القايمة اللي هنا. الرسائل اللي وصلت للعملاء بالفعل مش بتتمسح من عندهم.",
    ok: "امسح",
    danger: true
  });
  if (!sure) return;
  let done = 0, failed = 0;
  for (const m of list) {
    try { await FB.deleteMsg(m.id); done++; } catch (e) { failed++; }
  }
  ptoast(failed ? `اتمسح ${done}، وفشل ${failed}` : `اتمسح ${done}`);
  await loadMsgsAdmin();
}

/* ---------------- owner: offers ----------------
 * An offer is built here and nowhere else: a name in both languages, one image,
 * a discount, and the items that go in it. The site shows it first in the menu
 * and puts the discount strip on every item's card. The price is not typed in -
 * it is the items' own prices minus the discount, so it can never drift.
 */
async function loadOffers() {
  const box = $("#offList");
  if (!box) return;
  try {
    state.offers = await FB.listOffers();
  } catch (e) {
    console.warn("offers", e);
    box.innerHTML = `<div class="empty"><b>مش عارف أقرأ العروض دلوقتي</b></div>`;
    return;
  }
  state.offersLoaded = true;
  renderOffers();
}

function offerSum(items) {
  return (items || []).reduce((t, m) => {
    const it = state.menu.find((x) => x.id === m.id);
    if (!it) return t;
    const sz = (it.sizes || []).find((s) => s.k === m.size) || (it.sizes || [])[0];
    return t + (sz ? Number(sz.price) || 0 : 0);
  }, 0);
}
function offerFinal(sum, pct) {
  const p = Math.max(0, Math.min(90, Math.round(Number(pct) || 0)));
  return { pct: p, price: Math.round((sum * (100 - p)) / 100) };
}
function offerImgSrc(o) {
  const v = String((o && o.img) || "");
  return /^(data:|https?:|\/)/.test(v) ? v : `/assets/${v}`;
}

function renderOffers() {
  const box = $("#offList");
  if (!box) return;
  const n = state.offers.length;
  $("#offCount").textContent = n;
  box.innerHTML = n ? state.offers.map((o) => {
    const sum = offerSum(o.items);
    const { pct, price } = offerFinal(sum, o.pct);
    const names = (o.items || []).map((m) => (state.menu.find((x) => x.id === m.id) || {}).ar || m.id).join(" · ");
    return `
      <div class="orow" data-off="${esc(o.id)}">
        <span class="orow__ph"><img class="orow__img" src="${esc(offerImgSrc(o))}" alt="" onerror="this.style.visibility='hidden'"></span>
        <div class="orow__main">
          <div class="orow__name">${esc(o.ar || "عرض")}${o.active === false ? ` <span class="orow__off">متوقف</span>` : ""}</div>
          <div class="orow__sub">${esc(o.en || "")}</div>
          <div class="orow__items">${esc(names)}</div>
          <div class="orow__price"><b>${egp(price)}</b> <s>${egp(sum)}</s> <span>خصم ${pct}٪</span></div>
        </div>
        <div class="orow__acts">
          <button class="sw ${o.active === false ? "" : "on"}" data-offon="${esc(o.id)}" aria-label="ظاهر"></button>
          <button class="btn btn--line btn--sm" data-offedit="${esc(o.id)}">تعديل</button>
          <button class="btn btn--line btn--sm" data-offdel="${esc(o.id)}">مسح</button>
        </div>
      </div>`;
  }).join("") : `<div class="empty"><b>مفيش عروض لسه</b><span>اعمل عرض من فوق: اختار أصناف، حدد الخصم، وحط صورة.</span></div>`;

  $$("#offList [data-offedit]").forEach((b) => b.onclick = () => openOfferEditor(b.dataset.offedit));
  $$("#offList [data-offdel]").forEach((b) => b.onclick = async () => {
    const o = state.offers.find((x) => x.id === b.dataset.offdel);
    if (!o) return;
    if (!(await askSheet({ title: `مسح عرض «${o.ar}»؟`, body: "هيختفي من الموقع.", ok: "امسح", danger: true }))) return;
    await FB.deleteOffer(o.id);
    state.offers = state.offers.filter((x) => x.id !== o.id);
    renderOffers();
  });
  $$("#offList [data-offon]").forEach((b) => b.onclick = async () => {
    const o = state.offers.find((x) => x.id === b.dataset.offon);
    const next = o.active === false;
    o.active = next;
    b.classList.toggle("on", next);
    await FB.saveOffer(o.id, { active: next });
    renderOffers();
  });
}

function openOfferEditor(id) {
  const o = id ? state.offers.find((x) => x.id === id) : null;
  const chosen = new Map(((o && o.items) || []).map((m) => [m.id, m.size]));
  const catOrder = new Map((state.cats || []).map((c) => [c.id, Number(c.order ?? 999)]));
  const cats = [...new Set(state.menu.map((i) => i.cat))]
    .sort((a, b) => (catOrder.get(a) ?? 999) - (catOrder.get(b) ?? 999));
  const rows = cats.map((cat) => {
    const list = state.menu.filter((i) => i.cat === cat)
      .sort((a, b) => (Number(a.order ?? 9999) - Number(b.order ?? 9999)));
    if (!list.length) return "";
    return `<div class="offeritems__cat">${esc(list[0].catName || cat)}</div>` + list.map((i) => {
      const sizes = i.sizes || [];
      const on = chosen.has(i.id);
      const sel = chosen.get(i.id) || (sizes[0] || {}).k || "";
      return `<label class="offeritem">
        <input type="checkbox" data-offpick="${esc(i.id)}" ${on ? "checked" : ""}>
        <span class="offeritem__n">${esc(i.ar)}<small>${esc(i.en || "")}</small>
          <span class="offeritem__row">${sizes.length > 1
            ? `<select data-offsize="${esc(i.id)}">${sizes.map((s) => `<option value="${esc(s.k)}" ${s.k === sel ? "selected" : ""}>${esc(s.label || s.k)} · ${egp(s.price)}</option>`).join("")}</select>`
            : `<b class="offeritem__p">${egp((sizes[0] || {}).price || 0)}</b>`}</span>
        </span>
      </label>`;
    }).join("");
  }).join("");

  $("#offEditor").innerHTML = `
    <div class="offerform" data-editing="${esc(id || "")}">
      <h3>${o ? "تعديل عرض" : "عرض جديد"}</h3>
      <div class="field"><label>اسم العرض بالعربي</label><input id="ofAr" value="${esc(o ? o.ar : "")}" placeholder="مثال: عرض الوافل العائلي"></div>
      <div class="field"><label>Offer name in English</label><input id="ofEn" dir="ltr" value="${esc(o ? o.en : "")}" placeholder="Family waffle deal"></div>
      <div class="field"><label>الخصم ٪</label><input id="ofPct" type="number" min="0" max="90" step="1" value="${esc(o ? o.pct : 20)}"></div>
      <div class="field"><label>مناسبة العرض</label>
        <select id="ofOcc">${[["","بدون مناسبة"],["ramadan","رمضان"],["eid","العيد"],["moulid","المولد"],["mothers","عيد الأم"],["newyear","سنة جديدة"],["winter","الشتاء"]].map(([k,l])=>`<option value="${k}"${((o && o.occasion) || "")===k?" selected":""}>${l}</option>`).join("")}</select>
        <span class="field__hint">المناسبة بتغيّر شكل كارت العرض على الموقع: الإطار، الختم، ولون السعر — مش بس لافتة.</span>
      </div>
      <div class="field"><label>صورة العرض</label>
        <input id="ofImg" type="file" accept="image/*">
        <div class="offerprev" id="ofPrev">${o && o.img ? `<img src="${esc(offerImgSrc(o))}" alt="">` : ""}</div>
      </div>
      <div class="field"><label>الأصناف اللي جوه العرض</label><div class="offeritems">${rows}</div></div>
      <div class="offersum" id="ofSum"></div>
      <div class="offererr" id="ofErr" hidden></div>
      <div class="offerform__acts">
        <button class="btn btn--maroon" id="ofSave" type="button">احفظ العرض</button>
        <button class="btn btn--line" id="ofCancel" type="button">إلغاء</button>
      </div>
    </div>`;

  let imgData = o && /^data:/.test(String(o.img || "")) ? o.img : (o ? o.img : "");

  const picked = () => $$("#offEditor [data-offpick]").filter((c) => c.checked).map((c) => ({
    id: c.dataset.offpick,
    size: ($(`#offEditor [data-offsize="${c.dataset.offpick}"]`) || {}).value || ((state.menu.find((x) => x.id === c.dataset.offpick) || {}).sizes || [{}])[0].k || ""
  }));

  const sum = () => {
    const items = picked();
    const raw = offerSum(items);
    const { pct, price } = offerFinal(raw, $("#ofPct").value);
    $("#ofSum").innerHTML = items.length
      ? `<div><span>${items.length} صنف · ${egp(raw)}</span><b>${egp(price)}</b><span>خصم ${pct}٪ · توفير ${egp(raw - price)}</span></div>`
      : `<div><span>اختار صنفين على الأقل</span></div>`;
    return { items, raw, pct, price };
  };

  $$("#offEditor [data-offpick]").forEach((c) => c.onchange = sum);
  $$("#offEditor [data-offsize]").forEach((sel) => sel.onchange = sum);
  $("#ofPct").oninput = sum;
  sum();

  $("#ofImg").onchange = async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    imgData = await shrinkPanelImage(f, 760, 0.7, "image/webp");
    $("#ofPrev").innerHTML = `<img src="${esc(imgData)}" alt="">`;
  };

  $("#ofCancel").onclick = () => { $("#offEditor").innerHTML = ""; };
  /* A toast is the wrong place for "you cannot save yet": it floats at the
     bottom of the screen, it fades on its own, and in a background tab it never
     paints at all. The reason now sits in the form itself, next to the button
     that refused, and the field it is about is outlined. */
  const ofErr = (msg, fieldSel) => {
    const e = $("#ofErr");
    if (e) {
      e.textContent = msg;
      e.hidden = false;
      e.scrollIntoView({ block: "center", behavior: "smooth" });
    }
    $$("#offEditor .field--bad").forEach((f) => f.classList.remove("field--bad"));
    if (fieldSel) {
      const f = $(fieldSel);
      const wrap = f && f.closest(".field");
      if (wrap) wrap.classList.add("field--bad");
      if (f && f.focus) f.focus({ preventScroll: true });
    }
    ptoast(msg);
  };
  const ofClearErr = () => { const e = $("#ofErr"); if (e) { e.hidden = true; e.textContent = ""; } $$("#offEditor .field--bad").forEach((f) => f.classList.remove("field--bad")); };
  ["#ofAr", "#ofEn", "#ofImg"].forEach((sel) => { const el = $(sel); if (el) el.addEventListener("input", ofClearErr); });
  $$("#offEditor [data-offpick]").forEach((c) => c.addEventListener("change", ofClearErr));
  $("#ofSave").onclick = async () => {
    ofClearErr();
    const { items } = sum();
    const ar = $("#ofAr").value.trim();
    const en = $("#ofEn").value.trim();
    if (!ar) { ofErr("العرض محتاج اسم بالعربي", "#ofAr"); return; }
    if (!en) { ofErr("العرض محتاج اسم بالإنجليزي — كل حاجة بتتضاف بتبقى بلغتين", "#ofEn"); return; }
    if (items.length < 2) { ofErr("العرض محتاج صنفين على الأقل — اختار صنفين من القايمة تحت"); return; }
    if (!imgData) { ofErr("العرض محتاج صورة — اختار صورة من «صورة العرض» قبل الحفظ", "#ofImg"); return; }
    const btn = $("#ofSave");
    btn.disabled = true; btn.textContent = "بيتحفظ…";
    try {
      const data = { ar, en, pct: Math.round(Number($("#ofPct").value) || 0), items, img: imgData, occasion: String(($("#ofOcc") || {}).value || ""), active: o ? o.active !== false : true, sort: o ? (o.sort || 0) : state.offers.length };
      const id2 = await FB.saveOffer(o ? o.id : null, data);
      const saved = { id: id2, ...data };
      state.offers = o ? state.offers.map((x) => (x.id === o.id ? saved : x)) : [...state.offers, saved];
      $("#offEditor").innerHTML = "";
      renderOffers();
    } catch (e) {
      console.error(e);
      ptoast("مش عارف أحفظ العرض — جرّب تاني");
      btn.disabled = false; btn.textContent = "احفظ العرض";
    }
  };
}

/* A panel image is stored on the offer document itself, so it has to be small:
   900px on the long edge, JPEG, which lands around 80KB and still looks clean
   at card size. */
function shrinkPanelImage(file, max, q, type) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      /* The offer photo is stored inside the offer document, so it rides along
         with the offers list on every page load: webp where the browser can
         encode it, jpeg where it cannot. */
      const want = type || "image/jpeg";
      let out = c.toDataURL(want, q);
      if (want !== "image/jpeg" && !out.startsWith("data:" + want)) out = c.toDataURL("image/jpeg", q);
      resolve(out);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("image")); };
    img.src = url;
  });
}

/* ---------------- owner: branches ----------------
 * A branch is a row the site reads, so everything the customer sees about a
 * shop lives on one document: its two names, its number, its address, its map
 * link, whether it is showing at all, and which of them the site treats as the
 * main one. Deleting is a flag, not a hole, so a branch can be brought back
 * with its number and its orders intact.
 */
/* A read that fails or hangs must never look like "no branches": an owner who
   sees 0 here thinks his shop is gone. Slow reads time out, and a failed read
   says so and offers a retry. */
async function loadBranches() {
  const slow = (pr, ms) => Promise.race([pr, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  state.brLoading = true;
  renderBranches();
  let failed = false, got = [];
  /* the first read on a cold start can come back empty while Firestore is
     still connecting, and an empty list here reads as "the shop is gone".
     Ask again before believing it. */
  for (let attempt = 0; attempt < 3; attempt++) {
    try { got = await slow(FB.listBranches(), 12000); failed = false; }
    catch { failed = true; got = state.branchesAll || []; }
    if (!failed && got.length) break;
    if (attempt < 2) await wait(1200);
  }
  state.branchesAll = got;
  state.brLoadFailed = failed && !got.length;
  state.brLoading = false;
  try { state.staffList = await slow(FB.listStaff(), 12000); }
  catch { state.staffList = state.staffList || []; }
  renderBranches();
}

function branchStaff(id) {
  return (state.staffList || []).filter((s) => (s.branchId || s.branch || "") === id);
}

function renderBranches() {
  const box = $("#brList");
  if (!box) return;
  const all = state.branchesAll || [];
  const live = all.filter((b) => !b.deleted);
  if ($("#brCount")) $("#brCount").textContent = live.length;
  if ($("#brShowDel")) {
    $("#brShowDel").textContent = state.brShowDeleted ? "الشغالة" : "المحذوفة";
    $("#brShowDel").classList.toggle("btn--maroon", !!state.brShowDeleted);
    $("#brShowDel").classList.toggle("btn--line", !state.brShowDeleted);
  }
  const list = all.filter((b) => (state.brShowDeleted ? b.deleted : !b.deleted));
  if (!list.length && state.brLoading) {
    if ($("#brCount")) $("#brCount").textContent = "…";
    box.innerHTML = `<div class="brow"><div class="orow__main"><div class="orow__name">بنجيب الفروع…</div></div></div>`;
    return;
  }
  if (!list.length && state.brLoadFailed) {
    if ($("#brCount")) $("#brCount").textContent = "—";
    box.innerHTML = `<div class="brow"><div class="orow__main">
      <div class="orow__name">مش عارفين نحمّل الفروع دلوقتي</div>
      <div class="orow__sub">الفروع موجودة، المشكلة في التحميل نفسه. جرّب تاني.</div>
    </div><button class="btn btn--maroon" id="brRetry">حاول تاني</button></div>`;
    const rt = $("#brRetry");
    if (rt) rt.onclick = () => { state.brLoadFailed = false; renderBranches(); loadBranches(); };
    return;
  }
  box.innerHTML = list.length ? list.map((b) => {
    const staff = branchStaff(b.id);
    const badge = (t) => `<span class="orow__off">${t}</span>`;
    return `
      <div class="brow${b.hidden ? " is-hidden" : ""}" data-br="${esc(b.id)}">
        <div class="orow__main">
          <div class="orow__name">${esc(b.ar || "فرع")}
            ${b.primary ? badge("رئيسي") : ""}
            ${b.hidden ? badge("مخفي") : ""}
            ${b.deleted ? badge("محذوف") : ""}
          </div>
          <div class="orow__sub">${esc([b.en, b.phone].filter(Boolean).join(" · "))}</div>
          <div class="orow__items">${esc(b.addr || b.map || "")}</div>
          <div class="orow__items">${
            staff.length
              ? "حساب الفرع: " + staff.map((s) => esc([s.username || "", s.email || ""].filter(Boolean).join(" · "))).join(" / ")
              : "مفيش حساب مربوط بالفرع ده"
          }</div>
        </div>
        <div class="orow__acts">
          ${b.deleted ? "" : `<span class="brow__state" role="group" aria-label="حالة الفرع">
            ${[["open", "مفتوح"], ["busy", "مشغول"], ["closed", "مغلق"]].map(([k, label]) =>
              `<button class="btn btn--sm ${(b.status || "open") === k ? "btn--maroon" : "btn--line"}" type="button" data-brstate="${esc(b.id)}" data-to="${k}">${label}</button>`
            ).join("")}
          </span>`}
          ${b.deleted ? "" : `<button class="sw ${b.hidden ? "" : "on"}" data-brhide="${esc(b.id)}" aria-label="ظاهر على الموقع"></button>`}
          ${MODE === "owner" && staff.length ? `<button class="btn btn--line btn--sm" data-brreset="${esc(b.id)}">لينك باسورد</button>` : ""}
          <button class="btn btn--line btn--sm" data-bredit="${esc(b.id)}">تعديل</button>
          <button class="btn btn--line btn--sm" data-brdel="${esc(b.id)}">${b.deleted ? "رجّعه" : "مسح"}</button>
        </div>
      </div>`;
  }).join("") : `<div class="empty"><b>${state.brShowDeleted ? "مفيش فروع ممسوحة" : "مفيش فروع"}</b><span>${state.brShowDeleted ? "" : "ضيف فرع من فوق عشان يظهر على الموقع."}</span></div>`;

  $$("#brList [data-brhide]").forEach((b) => b.onclick = async () => {
    const br = state.branchesAll.find((x) => x.id === b.dataset.brhide);
    if (!br) return;
    b.disabled = true;
    try { await FB.saveBranch(br.id, { hidden: !br.hidden }); br.hidden = !br.hidden; renderBranches(); }
    catch (e) { b.disabled = false; ptoast("مش عارف أحفظ — جرّب تاني"); }
  });
  /* The owner cannot set a branch password from a browser - that needs admin
     rights the page does not have, and a service-account key is a Google Cloud
     errand the owner does not want. What the owner CAN do is ask Firebase to
     mail a reset link to an address the branch really owns: that is the
     contact email in the branch editor, and it is why that field exists. */
  $$("#brList [data-brreset]").forEach((b) => b.onclick = async () => {
    const br = state.branchesAll.find((x) => x.id === b.dataset.brreset);
    if (!br) return;
    const staff = branchStaff(br.id);
    const real = staff.map((s) => String(s.contactEmail || "").trim())
      .find((e) => /@/.test(e) && !/@vitwar\.local$/i.test(e));
    if (!real) { ptoast("مفيش إيميل حقيقي للفرع ده — ضيفه من تعديل الفرع الأول"); return; }
    b.disabled = true;
    try {
      await sendPasswordResetEmail(FB.auth, real);
      ptoast("بعتنا لينك إعادة الباسورد على " + real);
    } catch (e) {
      ptoast("مش عارف أبعت اللينك دلوقتي — جرّب تاني");
    }
    b.disabled = false;
  });
  /* The owner runs two branches and cannot be standing in both. Opening, marking
     busy or closing a branch from here writes the same status the branch panel
     writes, so the site, the customer and the counter all read one field. */
  $$("#brList [data-brstate]").forEach((btn) => {
    btn.onclick = async () => {
      {
        const id = btn.dataset.brstate;
        const status = btn.dataset.to;
        const was = (state.branchesAll || []).find((x) => x.id === id);
        if (!was || was.status === status) return;
        const before = was.status;
        was.status = status;
        renderBranches();
        try {
          await FB.saveBranch(id, { status, statusAt: Date.now(), statusBy: "owner" });
          ptoast(status === "closed" ? "الفرع اتقفل — الموقع هيقول للعميل مقفول" : status === "busy" ? "الفرع بقى مشغول" : "الفرع مفتوح");
          /* closing the branch is the one moment the owner wants the day's
             number: one notice with the closure and that branch's takings */
          if (status === "closed") FB.notifyDoc("branch_closed", { branchId: id }).catch(() => {});
        } catch (e) {
          const back = (state.branchesAll || []).find((x) => x.id === id);
          if (back) back.status = before;
          renderBranches();
          ptoast("مش عارف أغيّر حالة الفرع — جرّب تاني");
        }
      }
    };
  });
  $$("#brList [data-bredit]").forEach((b) => b.onclick = () => openBranchEditor(b.dataset.bredit));
  $$("#brList [data-brdel]").forEach((b) => b.onclick = async () => {
    const br = state.branchesAll.find((x) => x.id === b.dataset.brdel);
    if (!br) return;
    /* Removing a shop from the site is a two-tap action, in the panel's own
       language: the first tap asks, the second does it, and it forgets after
       four seconds. No browser dialog - it stops the page, it cannot be styled,
       and on a phone it looks like the site broke. */
    if (!br.deleted && !b.dataset.armed) {
      b.dataset.armed = "1";
      b.textContent = "متأكد؟";
      b.classList.add("btn--maroon");
      setTimeout(() => {
        if (!b.dataset.armed) return;
        delete b.dataset.armed;
        b.textContent = "مسح";
        b.classList.remove("btn--maroon");
      }, 4000);
      return;
    }
    b.disabled = true;
    try { await FB.saveBranch(br.id, { deleted: !br.deleted }); br.deleted = !br.deleted; renderBranches(); }
    catch (e) { b.disabled = false; ptoast("مش عارف أحفظ — جرّب تاني"); }
  });
}

function openBranchEditor(id) {
  const b = id ? state.branchesAll.find((x) => x.id === id) : null;
  const v = (k, d = "") => esc(b && b[k] != null ? b[k] : d);
  const staff = b ? branchStaff(b.id) : [];
  $("#brEditor").innerHTML = `
    <div class="offerform">
      <h3>${b ? "تعديل فرع" : "فرع جديد"}</h3>
      <div class="field"><label>اسم الفرع بالعربي</label><input id="brAr" value="${v("ar")}" placeholder="التجمع الأول"></div>
      <div class="field"><label>Branch name in English</label><input id="brEn" dir="ltr" value="${v("en")}" placeholder="Tagamoa First"></div>
      <div class="field"><label>الموبايل</label><input id="brPhone" dir="ltr" value="${v("phone")}" placeholder="01000000000"></div>
      <div class="field"><label>واتساب</label><input id="brWa" dir="ltr" value="${v("wa")}" placeholder="لو فاضي بيستخدم الموبايل"></div>
      <div class="field"><label>العنوان بالعربي</label><input id="brAddr" value="${v("addr")}"></div>
      <div class="field"><label>Address in English</label><input id="brAddrEn" dir="ltr" value="${v("addrEn")}"></div>
      <div class="field"><label>منطقة الفرع (اللي بتتكتب في جملة التوصيل)</label><input id="brArea" value="${v("area")}" placeholder="التجمع الخامس"></div>
      <div class="field"><label>Area in English (used in the English delivery sentence)</label><input id="brAreaEn" dir="ltr" value="${v("areaEn")}" placeholder="Fifth Settlement"></div>
      <div class="field"><label>جملة التوصيل للفرع</label>
        <input id="brDeliv" value="${v("deliv")}" maxlength="120" placeholder="">
        <span class="field__hint" id="brDelivHint"></span></div>
      <div class="field"><label>Delivery sentence in English</label>
        <input id="brDelivEn" dir="ltr" value="${v("delivEn")}" maxlength="160" placeholder="We deliver inside Tagamoa First, up to the Fourth Gate.">
        <span class="field__hint">الموقع بالإنجليزي بياخد الجملة دي. لو سبتها فاضية، هيوريك الجملة العربي — مبيبقاش فيه سطر فاضي.</span></div>
      <div class="field"><label>مكان الدبوس على الخريطة</label>
        <div class="brmap" id="brPick">
          <div class="brmap__tiles" id="brTiles"></div>
          <div class="brmap__pin" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2c-3.9 0-7 3.1-7 7 0 5.2 7 13 7 13s7-7.8 7-13c0-3.9-3.1-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z"/></svg></div>
          <span class="brmap__credit">© OpenStreetMap</span>
        </div>
        <span class="field__hint">دوس على الخريطة أو اسحبها عشان تحدد مكان الفرع بالظبط. الرقمين بيتغيروا لوحدهم.</span>
        <div class="staffrow">
          <input id="brLat" dir="ltr" inputmode="decimal" value="${v("lat")}" placeholder="30.000000">
          <input id="brLng" dir="ltr" inputmode="decimal" value="${v("lng")}" placeholder="31.000000">
          <button type="button" class="btn btn--line" id="brGeo">استخدم موقعي الحالي</button>
        </div>
        <div class="brmap__prev" id="brPrev"></div>
      </div>
      <div class="field"><label>مواعيد الفرع</label>
        <select id="brHoursMode">
          <option value="auto"${(b && b.hoursMode) === "manual" ? "" : " selected"}>تلقائي — مواعيد المحل</option>
          <option value="manual"${(b && b.hoursMode) === "manual" ? " selected" : ""}>يدوي — أنا أكتبها</option>
        </select>
        <div class="brhours" id="brHoursBox"${(b && b.hoursMode) === "manual" ? "" : " hidden"}>
          <label class="brhours__f"><span>من</span><input id="brHoursFrom" type="time" dir="ltr" value="${v("hoursFrom")}"></label>
          <label class="brhours__f"><span>إلى</span><input id="brHoursTo" type="time" dir="ltr" value="${v("hoursTo")}"></label>
        </div>
        <span class="field__hint" id="brHoursPrev"></span>
      </div>
      <div class="field"><label>لينك الخريطة</label><input id="brMap" dir="ltr" value="${v("map")}" placeholder="https://maps.app.goo.gl/...">
        <span class="field__hint" id="brMapHint" hidden></span>
      </div>
      <div class="field"><label>اسم الدخول بتاع الفرع</label><input id="brUser" dir="ltr" value="${v("loginUser")}" placeholder="vitwar1" autocapitalize="none">
        <span class="field__hint">حروف إنجليزي وأرقام، 3 على الأقل. الفرع بيدخل بيها لوحة الفرع.</span>
      </div>
      ${b ? "" : `<div class="field"><label>كلمة مرور الفرع</label><input id="brPass" type="password" dir="ltr" placeholder="6 حروف على الأقل" autocomplete="new-password">
        <span class="field__hint">بتتحفظ كحساب دخول حقيقي للفرع — اكتبها مرة واحدة وسلّمها لصاحب الفرع.</span>
      </div>`}
      ${staff.length ? `<div class="field"><label>إيميل التواصل والاستعادة</label>${staff.map((s) => `
        <div class="staffrow">
          <span class="staffrow__id" dir="ltr">${esc(s.username || s.email || s.uid)}</span>
          <input data-staffmail="${esc(s.uid)}" dir="ltr" value="${esc(s.contactEmail || "")}" placeholder="إيميل بيستقبل رسائل">
        </div>`).join("")}
        <span class="field__hint">الإيميل ده بيتحفظ على الحساب للتواصل واستعادة الباسورد. إيميل الدخول نفسه مبيتغيرش من هنا.</span>
      </div>` : ""}
      <div class="offerform__acts">
        <button class="btn btn--maroon" id="brSave" type="button">احفظ الفرع</button>
        <button class="btn btn--line" id="brCancel" type="button">إلغاء</button>
      </div>
    </div>`;

  $("#brCancel").onclick = () => { $("#brEditor").innerHTML = ""; };
  /* The owner pastes the maps link; we pull the coordinates out of it and show
     the pin, so nobody hand-types a latitude. The numbers stay editable. */
  const parseLL = (url) => {
    const s0 = String(url || "").trim();
    const pats = [
      /@(-?\d{1,3}\.\d{3,}),(-?\d{1,3}\.\d{3,})/,
      /!3d(-?\d{1,3}\.\d{3,})!4d(-?\d{1,3}\.\d{3,})/,
      /[?&](?:q|query|ll|sll|center|destination|daddr)=(-?\d{1,3}\.\d{3,}),(-?\d{1,3}\.\d{3,})/,
      /^\s*(-?\d{1,3}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})\s*$/
    ];
    for (const re of pats) { const m = s0.match(re); if (m) return [m[1], m[2]]; }
    return null;
  };
  /* a maps.app.goo.gl link is a redirect, so the coordinates are not in the text
     the owner pastes. /api/maplink follows it and hands back the numbers. */
  const isShortMap = (u) => /^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|maps\.app\.google\.com)/i.test(String(u).trim());
  const setHint = (msg) => { const h = $("#brMapHint"); if (h) { h.textContent = msg || ""; h.hidden = !msg; } };
  let mapTimer = null, mapSeq = 0;
  const resolveShort = async (u) => {
    const seq = ++mapSeq;
    setHint("بندور على مكان الدبوس جوه اللينك…");
    try {
      const r = await fetch("/api/maplink?u=" + encodeURIComponent(u));
      const j = await r.json();
      if (seq !== mapSeq) return;
      if (j && j.lat && j.lng) { setLL(j.lat, j.lng); setHint(""); }
      else setHint("اللينك المختصر ده مش شايل إحداثيات. افتحه، استنى الخريطة تحمّل، وانسخ اللينك الطويل اللي فيه @ وأرقام، والصقه هنا.");
    } catch (e) {
      if (seq === mapSeq) setHint("مش عارفين نفتح اللينك ده. الصق اللينك الطويل اللي فيه @ وأرقام.");
    }
  };
  /* A map the owner can touch, with no API key: plain OpenStreetMap tiles, the
     pin stays in the middle and the numbers follow it. Google's bot check can
     refuse a short link, but it can never refuse a finger on a map. */
  const Z = 16, TS = 256;
  const lon2x = (lon, z) => ((lon + 180) / 360) * Math.pow(2, z);
  const lat2y = (lat, z) => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * Math.pow(2, z); };
  const x2lon = (x, z) => (x / Math.pow(2, z)) * 360 - 180;
  const y2lat = (y, z) => { const n = Math.PI - 2 * Math.PI * y / Math.pow(2, z); return 180 / Math.PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))); };
  const pick = $("#brPick"), tiles = $("#brTiles");
  const drawMap = () => {
    if (!pick || !tiles) return;
    const la = Number($("#brLat").value), ln = Number($("#brLng").value);
    if (!Number.isFinite(la) || !Number.isFinite(ln) || !la || !ln) { tiles.innerHTML = ""; pick.classList.add("brmap--empty"); return; }
    pick.classList.remove("brmap--empty");
    const W = pick.clientWidth || 320, H = pick.clientHeight || 190;
    const wx = lon2x(ln, Z) * TS, wy = lat2y(la, Z) * TS;
    const tlx = wx - W / 2, tly = wy - H / 2;
    if (!Number.isFinite(tlx) || !Number.isFinite(tly)) return;
    const max = Math.pow(2, Z);
    let x0 = Math.floor(tlx / TS), x1 = Math.floor((tlx + W) / TS);
    let y0 = Math.max(0, Math.floor(tly / TS)), y1 = Math.min(max - 1, Math.floor((tly + H) / TS));
    if (!Number.isFinite(x0) || !Number.isFinite(x1)) return;
    /* never ask for more than a screenful, whatever the numbers say */
    if (x1 - x0 > 6) x1 = x0 + 6;
    if (y1 - y0 > 6) y1 = y0 + 6;
    let html = "";
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        if (y < 0 || y >= max) continue;
        const tx = ((x % max) + max) % max;
        html += `<img src="https://tile.openstreetmap.org/${Z}/${tx}/${y}.png" alt="" draggable="false" style="left:${Math.round(x * TS - tlx)}px;top:${Math.round(y * TS - tly)}px">`;
      }
    }
    tiles.innerHTML = html;
  };
  let drawTimer = null, prevTimer = null;
  const setLL = (la, ln) => {
    $("#brLat").value = Number(la).toFixed(7);
    $("#brLng").value = Number(ln).toFixed(7);
    /* dragging fires this on every pointer move: redraw at most ~8 times a
       second so a slow tile or a heavy page cannot block the drag */
    clearTimeout(drawTimer); drawTimer = setTimeout(drawMap, 120);
    clearTimeout(prevTimer); prevTimer = setTimeout(prev, 320);
  };
  let drag = null;
  if (pick) {
    pick.addEventListener("pointerdown", (ev) => {
      const la = Number($("#brLat").value), ln = Number($("#brLng").value);
      if (!la || !ln) { setLL(30.05, 31.45); return; }
      drag = { x: ev.clientX, y: ev.clientY, lat: la, lng: ln, moved: false };
      try { pick.setPointerCapture(ev.pointerId); } catch (e) {}
    });
    pick.addEventListener("pointermove", (ev) => {
      if (!drag) return;
      const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) < 4) return;
      drag.moved = true;
      const wx = lon2x(drag.lng, Z) * TS - dx, wy = lat2y(drag.lat, Z) * TS - dy;
      setLL(y2lat(wy / TS, Z), x2lon(wx / TS, Z));
    });
    pick.addEventListener("pointerup", (ev) => {
      if (!drag) return;
      if (!drag.moved) {
        const c = pick.getBoundingClientRect();
        const wx = lon2x(drag.lng, Z) * TS + (ev.clientX - c.left - c.width / 2);
        const wy = lat2y(drag.lat, Z) * TS + (ev.clientY - c.top - c.height / 2);
        setLL(y2lat(wy / TS, Z), x2lon(wx / TS, Z));
      }
      drag = null;
    });
    pick.addEventListener("pointercancel", () => { drag = null; });
  }
  const geoBtn = $("#brGeo");
  if (geoBtn) geoBtn.onclick = () => {
    if (!navigator.geolocation) { ptoast("المتصفح ده مش بيدعم تحديد الموقع"); return; }
    geoBtn.disabled = true;
    navigator.geolocation.getCurrentPosition(
      (pos) => { geoBtn.disabled = false; setLL(pos.coords.latitude, pos.coords.longitude); ptoast("اتحطّ الدبوس على مكانك"); },
      () => { geoBtn.disabled = false; ptoast("مقدرناش نعرف مكانك — دوس على الخريطة بنفسك"); },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const prev = () => {
    const box = $("#brPrev"); if (!box) return;
    const la = Number($("#brLat").value), ln = Number($("#brLng").value);
    if (!Number.isFinite(la) || !Number.isFinite(ln) || !la || !ln) { box.innerHTML = ""; return; }
    box.innerHTML = `<iframe src="https://maps.google.com/maps?q=${la},${ln}&z=16&hl=ar&output=embed" loading="lazy" title="معاينة مكان الفرع" referrerpolicy="no-referrer-when-downgrade"></iframe>`;
  };
  $("#brMap").addEventListener("input", () => {
    const val = $("#brMap").value.trim();
    const ll = parseLL(val);
    if (ll) { setLL(ll[0], ll[1]); setHint(""); return; }
    clearTimeout(mapTimer);
    if (isShortMap(val)) mapTimer = setTimeout(() => resolveShort(val), 450);
    else if (val) setHint("اللينك ده مش فيه إحداثيات — الرقمين تحت هما اللي بيحددوا مكان الدبوس.");
    else setHint("");
  });
  const paintDeliv = () => {
    const hint = $("#brDelivHint");
    if (!hint) return;
    const typed = $("#brDeliv").value.trim();
    const def = delivSentence($("#brArea").value.trim() || $("#brAr").value.trim());
    hint.textContent = typed ? `اللي هيتكتب للعميل: ${typed}` : (def ? `اللي هيتكتب للعميل افتراضيًا: ${def}` : "اكتب منطقة الفرع أو اكتب الجملة بنفسك");
  };
  ["#brArea", "#brAr", "#brDeliv"].forEach((sel) => { const el = $(sel); if (el) el.addEventListener("input", paintDeliv); });
  paintDeliv();
  $("#brLat").addEventListener("input", () => { drawMap(); prev(); });
  $("#brLng").addEventListener("input", () => { drawMap(); prev(); });
  prev(); drawMap();
  /* the panel shows exactly what the site will print: nothing when the manual
     window is half-typed, and never both lines at once */
  const hoursPaint = () => {
    const manual = ($("#brHoursMode") || {}).value === "manual";
    const box = $("#brHoursBox");
    if (box) box.hidden = !manual;
    const prev = $("#brHoursPrev");
    if (!prev) return;
    if (!manual) { prev.textContent = "الموقع هيوريك مواعيد المحل زي ما هي."; return; }
    const f = ($("#brHoursFrom") || {}).value || "", t = ($("#brHoursTo") || {}).value || "";
    prev.textContent = (f && t)
      ? "الموقع هيكتب: من " + f + " لـ " + t
      : "لو سبت واحد منهم فاضي، السطر مش هيظهر على الموقع خالص.";
  };
  ["brHoursMode", "brHoursFrom", "brHoursTo"].forEach((id) => {
    const el = $("#" + id);
    if (el) { el.onchange = hoursPaint; el.oninput = hoursPaint; }
  });
  hoursPaint();
  $("#brSave").onclick = async () => {
    const ar = $("#brAr").value.trim();
    const en = $("#brEn").value.trim();
    if (!ar) { ptoast("الفرع محتاج اسم بالعربي"); return; }
    if (!en) { ptoast("الفرع محتاج اسم بالإنجليزي — الموقع بيتكلم لغتين"); return; }
    const btn = $("#brSave");
    btn.disabled = true; btn.textContent = "بيتحفظ…";
    try {
      const data = {
        ar, en,
        phone: $("#brPhone").value.trim(),
        wa: $("#brWa").value.trim(),
        addr: $("#brAddr").value.trim(),
        addrEn: $("#brAddrEn").value.trim(),
        map: $("#brMap").value.trim(),
        lat: Number($("#brLat").value) || null,
        lng: Number($("#brLng").value) || null,
        area: $("#brArea").value.trim(),
        areaEn: $("#brAreaEn").value.trim(),
        deliv: $("#brDeliv").value.trim(),
        delivEn: $("#brDelivEn").value.trim(),
        loginUser: $("#brUser").value.trim(),
        hoursMode: ($("#brHoursMode") || {}).value === "manual" ? "manual" : "auto",
        hoursFrom: ($("#brHoursFrom") || {}).value || "",
        hoursTo: ($("#brHoursTo") || {}).value || "",
        sort: b ? (Number(b.sort) || 0) : (state.branchesAll || []).length
      };
      /* A branch that cannot sign in is not a branch: the login is created in
         the same save, and the branch document remembers which address it is so
         the login screen can turn the short name into it. */
      let newId = null;
      if (!b) {
        const user = ($("#brUser").value || "").trim().toLowerCase();
        const pass = (($("#brPass") || {}).value || "");
        const err = (m) => { ptoast(m); throw new Error("branch-login"); };
        if (!/^[a-z0-9._-]{3,30}$/.test(user)) err("اسم الدخول: حروف إنجليزي وأرقام، 3 على الأقل");
        if ((state.branchesAll || []).some((x) => String(x.loginUser || "").toLowerCase() === user)) err("اسم الدخول ده مستخدم في فرع تاني");
        if (pass.length < 6) err("كلمة المرور 6 حروف على الأقل");
        const loginEmail = user + "@vitwar.local";
        let uid = "";
        try {
          uid = await FB.createStaffAccount(loginEmail, pass);
        } catch (e) {
          const why = String((e && e.code) || "");
          ptoast(why.includes("email-already-in-use") ? "الإيميل ده مستخدم بالفعل — غيّر اسم الدخول" : "مش عارف أعمل حساب دخول للفرع — جرّب تاني");
          throw e;
        }
        data.loginUser = user;
        data.loginEmail = loginEmail;
        data.hidden = false;
        data.deleted = false;
        data.createdAt = Date.now();
        newId = user;
        await FB.saveBranch(newId, data);
        await FB.saveStaff(uid, { branchId: newId, email: loginEmail, role: "branch" });
      } else {
        await FB.saveBranch(b.id, data);
      }
      for (const inp of $$("#brEditor [data-staffmail]")) {
        const uid = inp.dataset.staffmail;
        const cur = (state.staffList || []).find((x) => x.uid === uid);
        const next = inp.value.trim();
        if (cur && (cur.contactEmail || "") !== next) await FB.saveStaff(uid, { contactEmail: next });
      }
      state.branchesAll = await FB.listBranches();
      try { state.staffList = await FB.listStaff(); } catch (e) {}
      $("#brEditor").innerHTML = "";
      renderBranches();
    } catch (e) {
      console.error(e);
      /* a validation message already named the field; do not bury it under a
         generic failure a second later */
      if (String(e && e.message) !== "branch-login") ptoast("مش عارف أحفظ الفرع — جرّب تاني");
      btn.disabled = false; btn.textContent = "احفظ الفرع";
    }
  };
}

/* ---------------- owner: stats + settings ---------------- */
async function loadStats() {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  try {
    const snap = await FB.getDocs(FB.query(FB.collection(FB.db, "vitwar_orders"),
      FB.where("createdAt", ">=", FB.Timestamp.fromDate(monthStart)), FB.limit(500)));
    state.monthOrders = snap.docs.map(d => d.data());
  } catch { state.monthOrders = []; }
  renderStats();
}

function renderStats() {
  const all = state.monthOrders || [];
  const accepted = (o) => o.status !== "new" && o.status !== "rejected";
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const inDay = (o) => { const d = o.createdAt?.toDate ? o.createdAt.toDate() : new Date(o.createdAt || 0); return d >= today; };

  const rev = all.filter(accepted).reduce((s, o) => s + (o.total || 0), 0);
  const revToday = all.filter(o => accepted(o) && inDay(o)).reduce((s, o) => s + (o.total || 0), 0);
  const rej = all.filter(o => o.status === "rejected");
  const cnt = all.filter(accepted).length;

  $("#stats").innerHTML = `
    <div class="stat"><b>${egp(revToday)}</b><span>إيراد النهاردة</span></div>
    <div class="stat"><b>${egp(rev)}</b><span>إيراد الشهر</span></div>
    <div class="stat"><b>${cnt}</b><span>أوردرات مقبولة (الشهر)</span></div>
    <div class="stat stat--gold"><b>${rej.length}</b><span>مرفوض · ${egp(rej.reduce((s, o) => s + (o.total || 0), 0))}</span></div>`;

  const per = {};
  all.filter(accepted).forEach(o => { per[o.branchName || o.branchId] = (per[o.branchName || o.branchId] || 0) + (o.total || 0); });
  $("#branchStats").innerHTML = Object.entries(per).map(([n, v]) =>
    `<div class="mrow"><div class="mrow__name">${esc(n)}</div><b style="font-family:var(--f-display);color:var(--maroon)">${egp(v)}</b></div>`).join("")
    || `<div class="empty"><b>مفيش بيانات لسه</b></div>`;
}

/* ---------------- the customer book ---------------- */
async function loadCustomers() {
  const box = $("#custList");
  if (!box) return;
  box.innerHTML = `<div class="cust__empty">بنقرأ دفتر العملاء…</div>`;
  try {
    const docs = await FB.listCustomers();
    state.customers = CUST.groupCustomers(docs);
  } catch (e) {
    console.warn("customers", e);
    box.innerHTML = `<div class="cust__empty">مش عارف أقرأ دفتر العملاء دلوقتي. جرّب تحديث الصفحة.</div>`;
    return;
  }
  renderCustomers();
}

function custFiltered() {
  return CUST.filterCustomers(state.customers, state.custQuery);
}

function renderCustomers() {
  const box = $("#custList");
  if (!box) return;
  const rows = custFiltered();
  $("#custCount").textContent = rows.length;
  box.innerHTML = CUST.customerRowsHtml(rows);
  const dis = rows.length === 0;
  ["custXlsx", "custVcf", "custPdf"].forEach((id) => { const b = $("#" + id); if (b) b.disabled = dis; });
}

if ($("#custSearch")) {
  $("#custSearch").oninput = (e) => { state.custQuery = e.target.value; renderCustomers(); };
}
if ($("#custXlsx")) {
  $("#custXlsx").onclick = () => {
    const rows = custFiltered();
    CUST.saveBlob(`vitwar-customers-${CUST.stamp()}.xlsx`, CUST.toXlsx(rows), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  };
  $("#custVcf").onclick = () => {
    const rows = custFiltered();
    CUST.saveBlob(`vitwar-customers-${CUST.stamp()}.vcf`, CUST.toVcf(rows), "text/vcard;charset=utf-8");
  };
  $("#custPdf").onclick = async () => {
    const rows = custFiltered();
    const btn = $("#custPdf");
    btn.disabled = true;
    try {
      const bytes = await CUST.toPdf(rows, { title: "عملاء ڤيتوار" });
      CUST.saveBlob(`vitwar-customers-${CUST.stamp()}.pdf`, bytes, "application/pdf");
    } catch (e) {
      console.warn("pdf", e);
      ptoast("تعذّر تجهيز الـ PDF. جرّب تاني.");
    } finally {
      btn.disabled = false;
    }
  };
}

/* اسم المكان: the owner's own name for the shop, shown where the name is a
   label rather than a sentence. The preview is the footer line itself. */
/* عننا: a short text plus the ways to reach the shop. One row per link with a
   show/hide eye, because a link that is out of use is not the same as deleted. */
/* Reading the rows back before any re-render: adding a second link used to throw
   away what was already typed in the first one. */
/* الكافيهات: a short list of names, each with a show/hide eye. */
function harvestCafes() {
  const rows = [...document.querySelectorAll("#cafeRows [data-crow]")];
  if (!rows.length) return;
  const prev = (state.settings || {}).cafes || [];
  state.settings.cafes = rows.map((r, i) => ({
    n: (r.querySelector(".crow__n").value || "").trim(),
    on: prev[i] ? prev[i].on !== false : true,
  }));
}
function renderCafes() {
  const box = $("#cafeRows");
  if (!box) return;
  const list = (state.settings || {}).cafes || [];
  box.innerHTML = list.length ? list.map((c, i) => `
    <div class="crow" data-crow="${i}">
      <input class="crow__n" value="${esc(c.n || "")}" placeholder="اسم الكافيه" aria-label="اسم الكافيه">
      <button class="sw ${c.on === false ? "" : "on"}" type="button" data-con="${i}" aria-label="ظاهر"></button>
      <button class="btn btn--line btn--sm" type="button" data-cdel="${i}">مسح</button>
    </div>`).join("") : `<p class="cust__note" style="margin:0">مفيش كافيهات لسه — العميل بيكتب الاسم بنفسه.</p>`;
  $$("#cafeRows [data-con]").forEach((b) => b.onclick = () => {
    harvestCafes();
    const i = +b.dataset.con; const list2 = (state.settings.cafes || []).slice();
    list2[i] = { ...list2[i], on: list2[i].on === false };
    state.settings.cafes = list2;
    b.classList.toggle("on", list2[i].on !== false);
  });
  $$("#cafeRows [data-cdel]").forEach((b) => b.onclick = () => {
    harvestCafes();
    const i = +b.dataset.cdel; const list2 = (state.settings.cafes || []).slice();
    list2.splice(i, 1); state.settings.cafes = list2; renderCafes();
  });
}
function wireCafes() {
  if (!$("#saveCafes")) return;
  renderCafes();
  if ($("#cafeAdd")) $("#cafeAdd").onclick = () => {
    harvestCafes();
    const list = ((state.settings || {}).cafes || []).slice();
    list.push({ n: "", on: true }); state.settings.cafes = list; renderCafes();
  };
  $("#saveCafes").onclick = async () => {
    harvestCafes();
    const cafes = ((state.settings || {}).cafes || []).filter((c) => c.n);
    const btn = $("#saveCafes");
    btn.disabled = true;
    try {
      await FB.setDoc(FB.doc(FB.db, "vitwar_settings", "app"), { cafes }, { merge: true });
      FB.republish();   /* the site reads the published copy, so a settings save republishes it */
      state.settings = { ...state.settings, cafes };
      ptoast("الكافيهات اتحفظت");
      renderCafes();
    } catch (e) { ptoast("مش عارف أحفظ — جرّب تاني"); }
    btn.disabled = false;
  };
}
function harvestAbout() {
  const rows = [...document.querySelectorAll("#aboutRows [data-abrow]")];
  if (!rows.length) return;
  const prev = ((state.settings || {}).about || {}).links || [];
  state.settings.about = {
    ...(state.settings.about || {}),
    links: rows.map((r, i) => ({
      l: (r.querySelector(".abrow__l").value || "").trim(),
      u: (r.querySelector(".abrow__u").value || "").trim(),
      on: prev[i] ? prev[i].on !== false : true,
    })),
  };
}
function renderAbout() {
  const box = $("#aboutRows");
  if (!box) return;
  const a = (state.settings || {}).about || {};
  const links = Array.isArray(a.links) ? a.links : [];
  box.innerHTML = links.length ? links.map((l, i) => `
    <div class="abrow" data-abrow="${i}">
      <input class="abrow__l" value="${esc(l.l || "")}" placeholder="الاسم" aria-label="اسم الطريقة">
      <input class="abrow__u" value="${esc(l.u || "")}" placeholder="https أو @user أو 01…" dir="ltr" aria-label="اللينك">
      <button class="sw ${l.on === false ? "" : "on"}" type="button" data-abon="${i}" aria-label="ظاهر"></button>
      <button class="btn btn--line btn--sm" type="button" data-abdel="${i}">مسح</button>
    </div>`).join("") : `<p class="cust__note" style="margin:0">مفيش طرق تواصل لسه.</p>`;
  $$("#aboutRows [data-abon]").forEach((b) => b.onclick = () => {
    harvestAbout();
    const i = +b.dataset.abon; const list = ((state.settings.about || {}).links || []).slice();
    list[i] = { ...list[i], on: list[i].on === false };
    state.settings.about = { ...(state.settings.about || {}), links: list };
    b.classList.toggle("on", list[i].on !== false);
  });
  $$("#aboutRows [data-abdel]").forEach((b) => b.onclick = () => {
    harvestAbout();
    const i = +b.dataset.abdel; const list = ((state.settings.about || {}).links || []).slice();
    list.splice(i, 1);
    state.settings.about = { ...(state.settings.about || {}), links: list };
    renderAbout();
  });
}
function wireAbout() {
  if (!$("#saveAbout")) return;
  renderAbout();
  if ($("#aboutTextIn")) $("#aboutTextIn").value = ((state.settings || {}).about || {}).text || "";
  if ($("#aboutAdd")) $("#aboutAdd").onclick = () => {
    harvestAbout();
    const list = (((state.settings || {}).about || {}).links || []).slice();
    list.push({ l: "", u: "", on: true });
    state.settings.about = { ...(state.settings.about || {}), links: list };
    renderAbout();
  };
  $("#saveAbout").onclick = async () => {
    harvestAbout();
    const links = (((state.settings || {}).about || {}).links || []).filter((x) => x.l && x.u);
    const payload = { about: { text: ($("#aboutTextIn").value || "").trim(), links } };
    const btn = $("#saveAbout");
    btn.disabled = true;
    try {
      await FB.setDoc(FB.doc(FB.db, "vitwar_settings", "app"), payload, { merge: true });
      FB.republish();   /* the site reads the published copy, so a settings save republishes it */
      state.settings = { ...state.settings, about: payload.about };
      ptoast("«عننا» اتحفظ");
      renderAbout();
    } catch (e) { ptoast("مش عارف أحفظ — جرّب تاني"); }
    btn.disabled = false;
  };
}
function wirePay() {
  if (!$("#savePay")) return;
  ["#payCashSw", "#payIpSw"].forEach((sel) => {
    const b = $(sel);
    if (b) b.onclick = () => b.classList.toggle("on");
  });
  $("#savePay").onclick = async () => {
    const cashOn = $("#payCashSw").classList.contains("on");
    const ipOn = $("#payIpSw").classList.contains("on");
    if (!cashOn && !ipOn) { ptoast("سيب طريقة دفع واحدة مفتوحة على الأقل"); return; }
    const payload = {
      pay: {
        cash: { on: cashOn, note: $("#payCashNote").value.trim(), img: $("#payCashImg").value.trim() },
        instapay: {
          on: ipOn,
          handle: $("#payIpH").value.trim(),
          link: $("#payIpLink").value.trim(),
          img: $("#payIpImg").value.trim(),
          note: $("#payIpNote").value.trim(),
        },
      },
      instapay: $("#payIpH").value.trim(),
      instapayLink: $("#payIpLink").value.trim(),
      updatedAt: FB.serverTimestamp(),
    };
    const btn = $("#savePay");
    btn.disabled = true;
    try {
      await FB.setDoc(FB.doc(FB.db, "vitwar_settings", "app"), payload, { merge: true });
      FB.republish();   /* the site reads the published copy, so a settings save republishes it */
      state.settings = { ...state.settings, ...payload };
      ptoast("طرق الدفع اتحفظت");
    } catch (e) { ptoast("مش عارف أحفظ — جرّب تاني"); }
    btn.disabled = false;
  };
}
function paintBrandPreview() {
  const ar = ($("#brandAr") ? $("#brandAr").value : "").trim() || "ڤيتوار";
  const a = $("#brandPreviewAr");
  if (a) a.textContent = `${ar} — وافل، بان كيك، براونيز وكنافة.`;
}
/* ---------------- لون الموقع ----------------
 * C Rancho gives the owner the light / dark decision. Vitwar already had the two
 * palettes and the visitor's own switch; what was missing was the owner saying
 * which one wins. Empty means the visitor chooses, "cream" forces light, "dark"
 * forces dark - and a forced choice hides the header switch so the visitor is
 * not offered a control that does nothing.
 */
function paintThemeChoice() {
  const mode = String((state.settings || {}).style || "").trim().toLowerCase();
  $$("#pane-theme [data-theme-pick]").forEach((b) => {
    const mine = (b.dataset.themePick || "").trim().toLowerCase();
    b.classList.toggle("on", (mine === "" && mode !== "cream" && mode !== "dark") || mine === mode);
  });
  const now = $("#themeNow");
  if (now) now.textContent = mode === "dark" ? "الموقع غامق للكل دلوقتي، وزرار التبديل مخفي."
    : mode === "cream" ? "الموقع فاتح للكل دلوقتي، وزرار التبديل مخفي."
    : "الزائر بيختار، والزرار ظاهر في الهيدر.";
}
function wireTheme() {
  if (!$("#pane-theme")) return;
  paintThemeChoice();
  $$("#pane-theme [data-theme-pick]").forEach((b) => b.onclick = async () => {
    const pick = b.dataset.themePick || "";
    b.disabled = true;
    try {
      await FB.setDoc(FB.doc(FB.db, "vitwar_settings", "app"), { style: pick }, { merge: true });
      FB.republish();   /* the site reads the published copy, so a settings save republishes it */
      state.settings = { ...state.settings, style: pick };
      paintThemeChoice();
      ptoast(pick === "dark" ? "الموقع بقى غامق للكل" : pick === "cream" ? "الموقع بقى فاتح للكل" : "الزائر بيختار دلوقتي");
    } catch (e) { ptoast("مش عارف أحفظ — جرّب تاني"); }
    b.disabled = false;
  });
}

/* ---------------- الجدولة ----------------
 * C Rancho opens and closes a branch on a window of the clock. Vitwar only ever
 * read the status a human set, so a branch that forgot to close stayed open all
 * night. The window is per branch, the times are Cairo wall-clock, and a manual
 * status always wins: the schedule only decides when nobody has said otherwise.
 */
function scheduleBranch() {
  const sel = $("#scBranch");
  return (state.branchesAll || []).find((b) => b.id === (sel ? sel.value : "")) || null;
}
function schedulePaint() {
  const b = scheduleBranch();
  if (!b) return;
  const a = b.autoOpen || {};
  if ($("#scOn")) $("#scOn").classList.toggle("on", a.on === true);
  if ($("#scFrom")) $("#scFrom").value = a.from || "16:00";
  if ($("#scTo")) $("#scTo").value = a.to || "03:00";
  const now = $("#scNow");
  if (now) {
    const manual = b.statusBy ? `الفرع متظبط بإيد ${b.statusBy === "owner" ? "المالك" : "الفرع"} (${b.status || ""})` : "";
    /* the two controls used to disagree: the button said the schedule was back
       in charge while the line above it said it was off. One sentence now, and
       it names the state that actually reaches the customer - including the
       case where nothing is set and the shop therefore shows as open. */
    now.textContent = a.on
      ? `الجدولة شغّالة من ${a.from || "16:00"} لـ ${a.to || "03:00"}${manual ? " · " + manual : ""}`
      : manual
        ? `الجدولة مقفولة · ${manual}`
        : "الجدولة مقفولة ومفيش حالة يدوية — الفرع هيبان مفتوح على الموقع. فعّل الجدولة أو ظبّط الحالة بإيد.";
  }
}
function wireSchedule() {
  if (!$("#scBranch")) return;
  const sel = $("#scBranch");
  const live = (state.branchesAll || []).filter((b) => !b.deleted);
  sel.innerHTML = live.map((b) => `<option value="${esc(b.id)}">${esc(b.ar || b.en || b.id)}</option>`).join("");
  sel.onchange = schedulePaint;
  if ($("#scOn")) $("#scOn").onclick = () => {
    const b = scheduleBranch();
    if (!b) return;
    b.autoOpen = { ...(b.autoOpen || {}), on: !(b.autoOpen && b.autoOpen.on === true) };
    schedulePaint();
  };
  schedulePaint();
  $("#scSave").onclick = async () => {
    const b = scheduleBranch();
    if (!b) { ptoast("اختار فرع الأول"); return; }
    const from = ($("#scFrom").value || "").trim();
    const to = ($("#scTo").value || "").trim();
    if (!/^\d{2}:\d{2}$/.test(from) || !/^\d{2}:\d{2}$/.test(to)) { ptoast("اكتب الوقتين"); return; }
    const on = $("#scOn").classList.contains("on");
    const btn = $("#scSave");
    btn.disabled = true;
    try {
      await FB.saveBranch(b.id, { autoOpen: { on, from, to } });
      b.autoOpen = { on, from, to };
      ptoast(on ? `الجدولة شغّالة: من ${from} لـ ${to}` : "الجدولة اتقفلت للفرع ده");
    } catch (e) { ptoast("مش عارف أحفظ — جرّب تاني"); }
    btn.disabled = false;
    schedulePaint();
  };
  $("#scClear").onclick = async () => {
    const b = scheduleBranch();
    if (!b) return;
    try {
      await FB.saveBranch(b.id, { statusBy: null, statusAt: null });
      delete b.statusBy; delete b.statusAt;
      /* say what the shop will actually do next, not what the button hoped */
      const onNow = !!(b.autoOpen && b.autoOpen.on === true);
      ptoast(onNow
        ? "الحالة اليدوية اتمسحت — الجدولة شغّالة"
        : "الحالة اليدوية اتمسحت، والجدولة مقفولة — الفرع هيبان مفتوح لحد ما تفعّل الجدولة");
    } catch (e) { ptoast("مش عارف أمسح — جرّب تاني"); }
    schedulePaint();
  };
}

/* ---------------- طرق الطلب ----------------
 * C Rancho lets the owner add order methods beyond delivery, pickup and cafe,
 * each with its own name and an optional field the customer fills. The three
 * built-ins stay where they are - they carry the delivery fee, the zone and the
 * pickup time, and Vitwar's checkout is built around them - so this adds the
 * extra ones beside them instead of replacing them.
 */
function methodsDraft() {
  if (!state.orderMethods) {
    const om = (state.settings || {}).orderMethods || {};
    state.orderMethods = (Array.isArray(om.list) ? om.list : []).map((m) => ({
      id: m.id, name: m.name || "", nameEn: m.nameEn || "", field: m.field || "",
      fieldEn: m.fieldEn || "", emoji: m.emoji || "", enabled: m.enabled !== false
    }));
  }
  return state.orderMethods;
}
function renderMethods() {
  const box = $("#mList");
  if (!box) return;
  const list = methodsDraft();
  if (!list.length) {
    box.innerHTML = `<div class="empty"><b>مفيش طرق زيادة</b><span>التلات المعتادة شغّالة من خدمات الطلب. ضيف طريقة من فوق لو محتاج.</span></div>`;
    return;
  }
  box.innerHTML = list.map((m, i) => `
    <div class="offerform" data-mrow="${i}">
      <div class="cust__bar" style="margin-bottom:6px">
        <b style="font-size:15px">${esc((m.emoji ? m.emoji + " " : "") + (m.name || "طريقة"))}</b>
        <span class="orow__sub">${esc(m.nameEn || "")}</span>
        <span class="top__spacer"></span>
        <button class="sw ${m.enabled ? "on" : ""}" type="button" data-mtoggle="${i}" aria-label="ظاهرة في الشيك أوت"></button>
        <button class="btn btn--line btn--sm" type="button" data-mdel="${i}">مسح</button>
      </div>
      ${m.field ? `<div class="orow__sub">بتسأل العميل: ${esc(m.field)}${m.fieldEn ? " · " + esc(m.fieldEn) : ""}</div>` : ""}
    </div>`).join("");
  box.querySelectorAll("[data-mtoggle]").forEach((b) => b.onclick = () => {
    const m = methodsDraft()[Number(b.dataset.mtoggle)];
    if (m) { m.enabled = !m.enabled; renderMethods(); }
  });
  box.querySelectorAll("[data-mdel]").forEach((b) => b.onclick = () => {
    methodsDraft().splice(Number(b.dataset.mdel), 1);
    renderMethods();
  });
}
function wireMethods() {
  if (!$("#mList")) return;
  renderMethods();
  $("#mAdd").onclick = () => {
    const name = ($("#mName").value || "").trim();
    if (!name) { ptoast("اكتب اسم الطريقة الأول"); return; }
    const list = methodsDraft();
    if (list.some((m) => m.name === name)) { ptoast("فيه طريقة بنفس الاسم"); return; }
    list.push({
      id: "m" + Date.now().toString(36),
      name,
      nameEn: ($("#mNameEn").value || "").trim(),
      field: ($("#mField").value || "").trim(),
      fieldEn: ($("#mFieldEn").value || "").trim(),
      emoji: ($("#mEmoji").value || "").trim(),
      enabled: true
    });
    ["#mName", "#mNameEn", "#mField", "#mFieldEn", "#mEmoji"].forEach((sel) => { const el = $(sel); if (el) el.value = ""; });
    renderMethods();
  };
  $("#mSave").onclick = async () => {
    const list = methodsDraft().filter((m) => m.name);
    const btn = $("#mSave");
    btn.disabled = true;
    try {
      await FB.setDoc(FB.doc(FB.db, "vitwar_settings", "app"), { orderMethods: { list } }, { merge: true });
      FB.republish();   /* the site reads the published copy, so a settings save republishes it */
      state.settings = { ...state.settings, orderMethods: { list } };
      ptoast(list.length ? `اتحفظت ${list.length} طريقة` : "اتحفظ — مفيش طرق زيادة");
    } catch (e) { ptoast("مش عارف أحفظ — جرّب تاني"); }
    btn.disabled = false;
  };
}

/* ---------------- الطلب السريع ----------------
 * The site already has the customer side of this: a «طلب سريع» button that adds
 * a whole section to the cart in one tap, read from `branch.quick`. What was
 * missing was a way to build those sections. C Rancho keeps them per branch,
 * each with a name and a list of items; this is the same shape, in this panel.
 */
function quickDraft() {
  if (!state.quick) state.quick = { branchId: "", sections: [] };
  return state.quick;
}
/* What the draft looked like when it was loaded, so a branch switch can tell
   whether there is work on screen that has not been saved. Without it, changing
   the select threw away a section he had just typed and said nothing. */
let quickBase = "";
function quickSnapshot(q) {
  return JSON.stringify((q.sections || []).map((s) => ({ t: (s.t || "").trim(), ids: [...(s.ids || [])].sort() })));
}
function quickDirty() {
  return quickSnapshot(quickDraft()) !== quickBase;
}
function quickLoad(branchId) {
  const b = (state.branchesAll || []).find((x) => x.id === branchId) || {};
  const list = Array.isArray(b.quick) ? b.quick : [];
  state.quick = { branchId, sections: list.map((s) => ({ t: String(s.t || ""), ids: (Array.isArray(s.ids) ? s.ids : []).filter(Boolean) })) };
  quickBase = quickSnapshot(state.quick);
  renderQuick();
}
function quickBranchName(id) {
  const b = (state.branchesAll || []).find((x) => x.id === id);
  return b ? (b.ar || b.en || b.id) : (id || "");
}
function quickItemName(id) {
  const it = (state.menu || []).find((m) => m.id === id);
  return it ? (it.ar || it.en || id) : id;
}
function renderQuick() {
  const box = $("#qSections");
  if (!box) return;
  const q = quickDraft();
  const menu = state.menu || [];
  /* Which branch these sections belong to, on the screen and not only in the
     select above: the save writes whatever branch the draft was loaded from, so
     the one thing he must see while typing is whose sections he is typing into. */
  const head = `<div style="font-size:13px;color:var(--muted);margin:0 0 10px">بتعدّل أقسام: <b style="color:var(--ink,inherit)">${esc(quickBranchName(q.branchId) || "—")}</b></div>`;
  if (!q.sections.length) {
    box.innerHTML = head + `<div class="empty"><b>مفيش أقسام للفرع ده</b><span>ضيف قسم، حط فيه أصناف، والعميل هيلاقيه في زر «طلب سريع».</span></div>`;
    return;
  }
  box.innerHTML = head + q.sections.map((sec, i) => `
    <div class="offerform" data-qsec="${i}">
      <div class="cust__bar" style="margin-bottom:8px">
        <input class="qtitle" data-qtitle="${i}" value="${esc(sec.t)}" placeholder="اسم القسم — مثال: طلب البيت" maxlength="40" style="flex:1;min-width:150px">
        <span class="orow__sub" style="white-space:nowrap">${sec.ids.length} ${sec.ids.length >= 3 && sec.ids.length <= 10 ? "أصناف" : "صنف"}</span>
        <button class="btn btn--line btn--sm" type="button" data-qpick="${i}">اختار الأصناف</button>
        <button class="btn btn--line btn--sm" type="button" data-qdel="${i}">مسح القسم</button>
      </div>
      <div class="qpick" data-qbox="${i}" hidden>
        ${menu.length ? menu.map((m) => `
          <label class="qpick__row"><input type="checkbox" data-qitem="${i}" value="${esc(m.id)}"${sec.ids.includes(m.id) ? " checked" : ""}>
            <span>${esc(m.ar || m.en || m.id)}</span>
            <small>${esc(m.cat || "")}</small></label>`).join("") : `<div class="empty"><b>المنيو لسه مش محمّل</b></div>`}
      </div>
    </div>`).join("");

  box.querySelectorAll("[data-qtitle]").forEach((inp) => inp.oninput = () => {
    quickDraft().sections[Number(inp.dataset.qtitle)].t = inp.value;
  });
  box.querySelectorAll("[data-qpick]").forEach((b) => b.onclick = () => {
    const i = Number(b.dataset.qpick);
    const panel = box.querySelector(`[data-qbox="${i}"]`);
    if (panel) panel.hidden = !panel.hidden;
  });
  box.querySelectorAll("[data-qdel]").forEach((b) => b.onclick = () => {
    quickDraft().sections.splice(Number(b.dataset.qdel), 1);
    renderQuick();
  });
  box.querySelectorAll("[data-qitem]").forEach((cb) => cb.onchange = () => {
    const i = Number(cb.dataset.qitem);
    const sec = quickDraft().sections[i];
    if (!sec) return;
    if (cb.checked) { if (!sec.ids.includes(cb.value)) sec.ids.push(cb.value); }
    else sec.ids = sec.ids.filter((x) => x !== cb.value);
    const count = box.querySelector(`[data-qsec="${i}"] .orow__sub`);
    if (count) count.textContent = `${sec.ids.length} ${sec.ids.length >= 3 && sec.ids.length <= 10 ? "أصناف" : "صنف"}`;
  });
}
function wireQuick() {
  if (!$("#qSections")) return;
  const sel = $("#qBranch");
  if (sel) {
    const live = (state.branchesAll || []).filter((b) => !b.deleted);
    sel.innerHTML = live.map((b) => `<option value="${esc(b.id)}">${esc(b.ar || b.en || b.id)}</option>`).join("");
    sel.onchange = async () => {
      const going = sel.value;
      if (going !== quickDraft().branchId && quickDirty()) {
        const here = quickBranchName(quickDraft().branchId);
        const sure = await askSheet({
          title: `تغيّر الفرع من ${here}؟`,
          body: "فيه تعديلات على الأقسام لسه ما اتحفظتش، وهتضيع لو غيّرت الفرع.",
          ok: "غيّر الفرع",
          danger: true
        });
        if (!sure) { sel.value = quickDraft().branchId; return; }
      }
      quickLoad(going);
    };
    if (!live.length) { const box = $("#qSections"); if (box) box.innerHTML = `<div class="empty"><b>بنجيب الفروع…</b><span>لو فضلت كده، مفيش فرع محمّل — اعمل تحديث للصفحة.</span></div>`; return; }
  }
  $("#qAddSec").onclick = () => {
    const q = quickDraft();
    q.sections.push({ t: "", ids: [] });
    renderQuick();
    const inputs = document.querySelectorAll("[data-qtitle]");
    const last = inputs[inputs.length - 1];
    if (last) last.focus();
  };
  $("#qSave").onclick = async () => {
    const q = quickDraft();
    if (!q.branchId) { ptoast("اختار فرع الأول"); return; }
    const clean = q.sections
      .map((s) => ({ t: (s.t || "").trim(), ids: s.ids.filter(Boolean) }))
      .filter((s) => s.ids.length);
    const btn = $("#qSave");
    btn.disabled = true;
    try {
      await FB.saveBranch(q.branchId, { quick: clean });
      const b = (state.branchesAll || []).find((x) => x.id === q.branchId);
      if (b) b.quick = clean;
      q.sections = clean;
      quickBase = quickSnapshot(q);
      renderQuick();
      const where = quickBranchName(q.branchId);
      ptoast(clean.length
        ? `اتحفظ — ${clean.length} قسم على ${where}`
        : `اتحفظ — مفيش أقسام على ${where}، الزر مش هيظهر`);
    } catch (e) { ptoast("مش عارف أحفظ — جرّب تاني"); }
    btn.disabled = false;
  };
  $("#qReset").onclick = () => {
    quickDraft().sections = [];
    renderQuick();
    ptoast("امسحوا من الشاشة — دوس احفظ عشان يتمسحوا من الموقع");
  };
  const first = (state.branchesAll || []).filter((b) => !b.deleted)[0];
  if (first) quickLoad(first.id);
}

/* ---------------- الواجهة: the hero background ----------------
 * C Rancho lets the owner set the hero from the panel; Vitwar's was one file in
 * the deploy. The owner picks an image or a video, sees it before saving, and
 * the site reads the same settings document it already reads for everything
 * else. Empty means the photograph the site shipped with - never a blank hero.
 */
function heroPreviewPaint() {
  const url = ($("#heroUrl") ? $("#heroUrl").value : "").trim();
  const type = ($("#heroType") ? $("#heroType").value : "image") || "image";
  const img = $("#heroPrevImg"), vid = $("#heroPrevVid"), empty = $("#heroPrevEmpty");
  if (!img || !vid || !empty) return;
  img.style.display = "none"; vid.style.display = "none"; empty.style.display = "";
  if (!url) return;
  empty.style.display = "none";
  if (type === "video") { vid.src = url; vid.style.display = ""; vid.play().catch(() => {}); }
  else { img.src = url; img.style.display = ""; }
}
function wireHero() {
  if (!$("#saveHero")) return;
  const s0 = (state.settings || {}).hero || {};
  if ($("#heroType")) $("#heroType").value = s0.type === "video" ? "video" : "image";
  if ($("#heroUrl")) $("#heroUrl").value = s0.url || "";
  heroPreviewPaint();
  ["#heroUrl", "#heroType"].forEach((sel) => { const el = $(sel); if (el) el.oninput = el.onchange = heroPreviewPaint; });
  $("#saveHero").onclick = async () => {
    const url = ($("#heroUrl").value || "").trim();
    const type = ($("#heroType").value || "image") === "video" ? "video" : "image";
    if (url && !/^https?:\/\//i.test(url)) { ptoast("اللينك لازم يبدأ بـ https://"); return; }
    const btn = $("#saveHero");
    btn.disabled = true;
    try {
      const payload = { hero: url ? { type, url, at: Date.now() } : null };
      await FB.setDoc(FB.doc(FB.db, "vitwar_settings", "app"), payload, { merge: true });
      FB.republish();   /* the site reads the published copy, so a settings save republishes it */
      state.settings = { ...state.settings, hero: payload.hero };
      ptoast(url ? "الواجهة اتحفظت — هتظهر على الموقع" : "الواجهة رجعت للأصلية");
    } catch (e) { ptoast("مش عارف أحفظ — جرّب تاني"); }
    btn.disabled = false;
  };
  $("#resetHero").onclick = async () => {
    if ($("#heroUrl")) $("#heroUrl").value = "";
    heroPreviewPaint();
    try {
      await FB.setDoc(FB.doc(FB.db, "vitwar_settings", "app"), { hero: null }, { merge: true });
      FB.republish();   /* the site reads the published copy, so a settings save republishes it */
      state.settings = { ...state.settings, hero: null };
      ptoast("الواجهة رجعت للأصلية");
    } catch (e) { ptoast("مش عارف أرجعها — جرّب تاني"); }
  };
}
function wireBrand() {
  if (!$("#saveBrand")) return;
  ["#brandAr", "#brandEn"].forEach((sel) => { const el = $(sel); if (el) el.oninput = paintBrandPreview; });
  $("#saveBrand").onclick = async () => {
    const payload = { brandAr: ($("#brandAr").value || "").trim(), brandEn: ($("#brandEn").value || "").trim() };
    const btn = $("#saveBrand");
    btn.disabled = true;
    try {
      await FB.setDoc(FB.doc(FB.db, "vitwar_settings", "app"), payload, { merge: true });
      FB.republish();   /* the site reads the published copy, so a settings save republishes it */
      state.settings = { ...state.settings, ...payload };
      ptoast("الاسم اتحفظ");
    } catch (e) { ptoast("مش عارف أحفظ — جرّب تاني"); }
    btn.disabled = false;
  };
}
function loadSettingsForm() {
  const s = state.settings || {};
  if ($("#brandAr")) $("#brandAr").value = s.brandAr || "";
  if ($("#brandEn")) $("#brandEn").value = s.brandEn || "";
  paintBrandPreview();
  if ($("#setInstapay")) $("#setInstapay").value = s.instapay || "";
  const pay = s.pay || {};
  const cash = pay.cash || {}, ip = pay.instapay || {};
  if ($("#payCashSw")) {
    $("#payCashSw").classList.toggle("on", cash.on !== false);
    $("#payCashNote").value = cash.note || "";
    $("#payCashImg").value = cash.img || "";
    $("#payIpSw").classList.toggle("on", ip.on !== false);
    $("#payIpH").value = ip.handle || s.instapay || "";
    $("#payIpLink").value = ip.link || s.instapayLink || "";
    $("#payIpImg").value = ip.img || "";
    $("#payIpNote").value = ip.note || "";
  }
  $("#setDelivery").value = s.deliveryFee ?? 0;
  $("#setHours").value = s.hours || "";
  if ($("#setAutoAccept")) $("#setAutoAccept").value = (s.autoAcceptSec === undefined || s.autoAcceptSec === null || s.autoAcceptSec === "") ? 60 : (Number(s.autoAcceptSec) || 0);
  const m = s.methods || {};
  const setSw = (id, on) => { const b = $(id); if (b) b.classList.toggle("on", !!on); };
  setSw("#mDelivery", m.delivery !== false);
  setSw("#mPickup", m.pickup !== false);
  setSw("#mCafe", m.cafe === true);
}

/* The settings form is the owner's. On /admin/ these nodes do not exist, and
   an unguarded onclick here threw at module level, which silently killed every
   statement below it on the branch panel - including the install sheet. */
["#mDelivery", "#mPickup", "#mCafe"].forEach((id) => {
  const b = $(id);
  if (b) b.onclick = () => b.classList.toggle("on");
});

const saveSettingsBtn = $("#saveSettings");
if (saveSettingsBtn) saveSettingsBtn.onclick = async () => {
  const payload = {
    ...($("#setInstapay") ? { instapay: $("#setInstapay").value.trim() } : {}),
    deliveryFee: Number($("#setDelivery").value) || 0,
    hours: $("#setHours").value.trim(),
    autoAcceptSec: Math.max(0, Math.min(900, Number($("#setAutoAccept") ? $("#setAutoAccept").value : 0) || 0)),
    methods: {
      delivery: $("#mDelivery") ? $("#mDelivery").classList.contains("on") : true,
      pickup: $("#mPickup") ? $("#mPickup").classList.contains("on") : true,
      cafe: $("#mCafe") ? $("#mCafe").classList.contains("on") : false,
    },
    updatedAt: FB.serverTimestamp()
  };
  await FB.setDoc(FB.doc(FB.db, "vitwar_settings", "app"), payload, { merge: true });
  FB.republish();   /* the site reads the published copy, so a settings save republishes it */
  state.settings = { ...state.settings, ...payload };
  ptoast("اتحفظ");
};

/* notifications permission */
if (window.Notification && Notification.permission === "default") {
  $("#notifBtn")?.addEventListener("click", () => Notification.requestPermission());
}

/* ---------------- خدمات الطلب, per branch ---------------- */
const SVC = [
  ["delivery", "#svcDelivery", "deliveryEnabled", "التوصيل"],
  ["cafe", "#svcCafe", "cafeEnabled", "الكافيه"],
  ["pickup", "#svcPickup", "pickupEnabled", "الاستلام"]
];

function paintServices() {
  const b = currentBranchDoc();
  const box = $("#svcState");
  if (!b) { if (box) box.textContent = "اختار فرع عشان تظبط خدماته."; return; }
  SVC.forEach(([key, sel, field]) => {
    const btn = $(sel);
    if (!btn) return;
    const on = typeof b[field] === "boolean" ? b[field] : (key === "cafe" ? false : true);
    btn.classList.toggle("on", on);
    btn.setAttribute("aria-pressed", String(on));
  });
  if (box) box.textContent = `الخدمات دي على فرع ${b.ar} بس.`;
}

async function toggleService(key, sel, field, label) {
  const b = currentBranchDoc();
  if (!b) { ptoast("اختار فرع الأول"); return; }
  const btn = $(sel);
  const was = btn.classList.contains("on");
  const next = !was;
  btn.classList.toggle("on", next);
  btn.setAttribute("aria-pressed", String(next));
  try {
    await FB.saveBranch(b.id, { [field]: next, [field + "At"]: Date.now() });
    b[field] = next;
    ptoast(`${label} ${next ? "اتفتح" : "اتقفل"} على ${b.ar}`);
  } catch (e) {
    btn.classList.toggle("on", was);
    btn.setAttribute("aria-pressed", String(was));
    ptoast("مش عارف أحفظ الخدمة");
  }
}

/* ---------------- نسخة احتياطية ---------------- */
function bkSay(t) { const el = $("#bkState"); if (el) el.textContent = t || ""; }

async function exportBackup() {
  const b = currentBranchDoc();
  if (!b) { ptoast("اختار فرع الأول"); return; }
  const btn = $("#bkExport");
  if (btn) { btn.disabled = true; btn.textContent = "بيجهّز…"; }
  try {
    const [cats, menuFull, extras, offers] = await Promise.all([
      FB.getDocs(FB.collection(FB.db, "vitwar_cats")),
      FB.loadMenu(),
      FB.loadExtras(),
      FB.listOffers()
    ]);
    const payload = {
      vitwarBackup: 2,
      exportedAt: new Date().toISOString(),
      branchId: b.id,
      branch: { ...b },
      cats: cats.docs.map(d => ({ id: d.id, ...d.data() })),
      menu: (menuFull && menuFull.items) || [],
      extras: extras || [],
      offers: offers || []
    };
    const blob = new Blob([JSON.stringify(payload, null, 1)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vitwar-backup-${b.id}-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    bkSay(`اتصدّر: ${payload.cats.length} قسم · ${payload.menu.length} صنف · ${payload.extras.length} إضافة · ${payload.offers.length} عرض.`);
  } catch (e) {
    console.error(e);
    bkSay("مش عارف أجهّز النسخة دلوقتي.");
  } finally { if (btn) { btn.disabled = false; btn.textContent = "تصدير نسخة"; } }
}

async function importBackup(file) {
  const b = currentBranchDoc();
  if (!b) { ptoast("اختار فرع الأول"); return; }
  let data;
  try { data = JSON.parse(await file.text()); }
  catch (e) { bkSay("الملف ده مش JSON مقروء."); return; }
  const cats = data.cats || data.categories || [];
  const menu = data.menu || data.products || [];
  const extras = data.extras || data.addons || [];
  const offers = data.offers || [];
  if (!cats.length && !menu.length && !extras.length && !offers.length) { bkSay("الملف مفيهوش أقسام ولا أصناف ولا إضافات."); return; }
  const now = { cats: (state.cats || []).length, menu: (state.menu || []).length, extras: (state.extras || []).length, offers: (state.offers || []).length };
  const sure = await askSheet({
    title: "استيراد النسخة؟",
    body: `هيتكتب: ${cats.length} قسم (عندك ${now.cats})، ${menu.length} صنف (عندك ${now.menu})، ${extras.length} إضافة (عندك ${now.extras})، ${offers.length} عرض (عندك ${now.offers}). اللي في الملف بيضاف، واللي بنفس الـ id بيتحدّث، ومش بيمسح حاجة مش موجودة في الملف.`,
    ok: "استورد",
    danger: true
  });
  if (!sure) return;
  bkSay("بيستورد…");
  let ok = 0, failed = 0;
  for (const c of cats) { try { await FB.saveCat(c.id, { ar: c.ar, en: c.en, order: c.order, img: c.img }); ok++; } catch (e) { failed++; } }
  for (const m of menu) { try { await FB.saveItem(m.id, m); ok++; } catch (e) { failed++; } }
  for (const x of extras) { try { await FB.saveExtra(x.id, { n: x.n, g: x.g, p: x.p, order: x.order, stock: x.stock ?? null }); ok++; } catch (e) { failed++; } }
  for (const o of offers) { try { await FB.saveOffer(o.id, o); ok++; } catch (e) { failed++; } }
  if (data.branch && data.branch.status) {
    try { await FB.saveBranch(b.id, { status: data.branch.status, deliveryEnabled: data.branch.deliveryEnabled, cafeEnabled: data.branch.cafeEnabled, pickupEnabled: data.branch.pickupEnabled }); } catch (e) { failed++; }
  }
  bkSay(failed ? `اتكتب ${ok} وفشل ${failed}.` : `اتكتب ${ok}.`);
  await reloadEverything(null);
}

function wireSettingsExtras() {
  SVC.forEach(([key, sel, field, label]) => {
    const btn = $(sel);
    if (btn) btn.onclick = () => toggleService(key, sel, field, label);
  });
  const ex = $("#bkExport"); if (ex) ex.onclick = exportBackup;
  const inp = $("#bkFile");
  if (inp) inp.onchange = () => { const f = inp.files && inp.files[0]; if (f) importBackup(f); inp.value = ""; };
}

/* ---------------- install this panel's own app ----------------
   One sheet, one app, real bytes. Each panel has its own "seen" flag so the
   branch dismissing its sheet never suppresses the owner's or the customer's.
   The sheet is shown once, after the panel has actually been entered - never
   over the login screen. */
(function appInstall() {
  const sheet = $("#appSheet");
  const dl = $("#appDl");
  if (!sheet || !dl) return;
  const btn = dl.querySelector(".pdl__btn");
  const bar = dl.querySelector(".pdl__bar");
  const fill = dl.querySelector(".pdl__fill");
  const pctEl = dl.querySelector(".pdl__pct");
  const mbEl = dl.querySelector(".pdl__mb");
  const msg = dl.querySelector(".pdl__msg");
  const cancel = dl.querySelector(".pdl__x");
  const retry = dl.querySelector(".pdl__retry");
  const again = dl.querySelector(".pdl__again");
  const open = dl.querySelector(".pdl__open");
  const url = dl.getAttribute("data-apk") || btn.getAttribute("href");
  const name = btn.getAttribute("download") || "app.apk";
  const FLAG = dl.getAttribute("data-flag") || "vitwar_install_seen";
  /* the version and the size on the card are read from the same file the
     download pages read, so a rebuild can never leave a number behind that
     disagrees with the bytes on the other side of the button */
  const spec = document.querySelector("[data-appspec]");
  if (spec) {
    fetch("/apk/version.json", { cache: "no-store" }).then((r) => r.json()).then((j) => {
      const key = spec.getAttribute("data-appspec");
      const app = j && j.apps && j.apps[key];
      if (!app) return;
      spec.textContent = `الإصدار ${app.versionName} · ${(Number(app.bytes) / 1048576).toFixed(1)} م.ب · أندرويد 7.0+`;
    }).catch(() => {});
  }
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
    /* Inside the app the panel runs in a WebView, and a blob download there is
       invisible: the click on the generated link does nothing and the button
       looks dead, which is exactly what it did in the admin and owner apps.
       The shell's own downloader takes the file by URL, so hand it the URL. */
    if (window.VitwarNative) {
      msg.textContent = "بيبدأ التحميل…";
      state("loading");
      try { window.location.href = url; } catch (err) {}
      setTimeout(() => { if (dl.getAttribute("data-state") === "loading") state("done"); }, 1500);
      return;
    }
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

  const seen = () => { try { return localStorage.getItem(FLAG) === "1"; } catch (e) { return false; } };
  const markSeen = () => { try { localStorage.setItem(FLAG, "1"); } catch (e) {} };
  function close() { sheet.hidden = true; markSeen(); }
  function openSheet() { sheet.hidden = false; }
  sheet.querySelectorAll("[data-close-app]").forEach((b) => b.addEventListener("click", close));
  const ib = $("#installBtn"); if (ib) ib.addEventListener("click", openSheet);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !sheet.hidden) close(); });

  function schedule() {
    if (seen()) return;
    setTimeout(() => { if (seen()) return; markSeen(); openSheet(); }, 5000);
  }
  const appEl = $("#app");
  /* the panel's own push registration runs as soon as the app shell is here */
  try { initNativePush(); } catch (e) {}
  if (appEl && appEl.classList.contains("on")) schedule();
  else if (appEl) new MutationObserver((_, o) => {
    if (appEl.classList.contains("on")) { o.disconnect(); schedule(); }
  }).observe(appEl, { attributes: true, attributeFilter: ["class"] });
})();
