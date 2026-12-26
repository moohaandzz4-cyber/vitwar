// Vitwar — staff panel (admin + owner). Mode comes from <body data-mode>.
import * as FB from "./fb.js";
import { GoogleAuthProvider, signInWithPopup } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

const MODE = document.body.dataset.mode || "admin";
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const egp = (n) => `${Math.round(Number(n) || 0).toLocaleString("en-US")} ج.م`;
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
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
  seen: new Set(),
  audioReady: false
};

/* ---------------- auth ---------------- */
$("#loginForm").onsubmit = async (e) => {
  e.preventDefault();
  const email = $("#email").value.trim();
  const pass = $("#pass").value;
  $("#loginErr").textContent = "";
  try {
    const cred = await FB.signInWithEmailAndPassword(FB.auth, email, pass);
    await enter(cred.user);
  } catch (err) {
    $("#loginErr").textContent = "الإيميل أو الباسورد غلط";
  }
};

$("#googleBtn").onclick = async () => {
  $("#loginErr").textContent = "";
  try {
    const cred = await signInWithPopup(FB.auth, new GoogleAuthProvider());
    await enter(cred.user);
  } catch (e) {
    $("#loginErr").textContent = "الدخول بجوجل مافيش، جرّب الإيميل والباسورد";
  }
};

FB.onAuthStateChanged(FB.auth, async (u) => {
  if (u && !u.isAnonymous) enter(u);
});

async function enter(user) {
  try {
    const snap = await FB.getDoc(FB.doc(FB.db, "vitwar_staff", user.uid));
    if (!snap.exists()) {
      $("#loginErr").textContent = "الحساب ده مش متسجل في فريق فيتوار";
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
    $("#who").textContent = `${state.staff.name || user.email} · ${state.staff.role === "owner" ? "مالك" : "فرع"}`;
    await boot();
  } catch (e) {
    console.error(e);
    $("#loginErr").textContent = "مشكلة في الاتصال، جرّب تاني";
  }
}

$("#signOut").onclick = async () => { await FB.signOut(FB.auth); location.reload(); };

/* ---------------- boot ---------------- */
async function boot() {
  const { settings, branches } = await FB.loadSettings();
  state.settings = settings || {};
  state.branches = branches?.length ? branches : [{ id: "first", ar: "التجمع الأول", phone: "01066403999" }, { id: "fifth", ar: "التجمع الخامس", phone: "01080802914" }];

  const sel = $("#branchSel");
  sel.innerHTML = `<option value="all">كل الفروع</option>` + state.branches.map(b => `<option value="${esc(b.id)}">${esc(b.ar)}</option>`).join("");
  if (state.staff.role !== "owner" && state.staff.branchId) sel.value = state.staff.branchId;
  else if (state.staff.role === "owner") sel.value = "all";
  sel.onchange = renderOrders;

  $$(".tabs button").forEach(b => b.onclick = () => {
    $$(".tabs button").forEach(x => x.classList.toggle("on", x === b));
    $$(".pane").forEach(p => p.classList.toggle("on", p.id === "pane-" + b.dataset.tab));
  });

  watchOrders();
  loadChats();
  loadMenu();
  if (MODE === "owner") { loadStats(); loadSettingsForm(); }
  unlockAudio();
}

function unlockAudio() {
  const go = () => { state.audioReady = true; document.removeEventListener("pointerdown", go); };
  document.addEventListener("pointerdown", go);
}

function beep() {
  if (!state.audioReady) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.connect(g); g.connect(ctx.destination);
    o.type = "sine"; o.frequency.value = 880;
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.45);
    o.start(); o.stop(ctx.currentTime + 0.5);
    setTimeout(() => ctx.close(), 700);
  } catch {}
}

/* ---------------- orders ---------------- */
let ordersUnsub = null;
function watchOrders() {
  if (ordersUnsub) ordersUnsub();
  const q = FB.query(FB.collection(FB.db, "vitwar_orders"), FB.orderBy("createdAt", "desc"), FB.limit(150));
  ordersUnsub = FB.onSnapshot(q, (snap) => {
    const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    const fresh = list.filter(o => o.status === "new" && !state.seen.has(o.id));
    if (state.orders.length && fresh.length) {
      beep();
      if (window.Notification && Notification.permission === "granted") {
        new Notification("طلب جديد على فيتوار", { body: `#${fresh[0].num} · ${egp(fresh[0].total)}` });
      }
    }
    fresh.forEach(o => state.seen.add(o.id));
    state.orders = list;
    $("#conn").className = "dot";
    renderOrders();
    if (MODE === "owner") renderStats();
  }, (e) => { $("#conn").className = "dot off"; console.warn(e); });
}

function visibleOrders() {
  const b = $("#branchSel").value;
  const filter = $("#ordFilter")?.value || "active";
  return state.orders.filter(o => {
    if (b !== "all" && o.branchId !== b) return false;
    if (filter === "active") return !["done", "rejected"].includes(o.status);
    if (filter === "new") return o.status === "new";
    if (filter === "done") return ["done", "rejected"].includes(o.status);
    return true;
  });
}

function renderOrders() {
  const list = visibleOrders();
  const box = $("#ordersBox");
  if (!list.length) {
    box.innerHTML = `<div class="empty"><b>مفيش طلبات هنا</b>أول ما يجي طلب هيظهر لوحده.</div>`;
    return;
  }
  box.innerHTML = list.map(o => {
    const st = FB.STATUS[o.status] || FB.STATUS.new;
    const nextStatus = { new: "accepted", accepted: "preparing", preparing: "ready", ready: o.type === "delivery" ? "on_way" : "done", on_way: "done" }[o.status];
    return `
    <article class="ord s-${o.status}">
      <div class="ord__top">
        <span class="ord__num">#${o.num}</span>
        <span class="ord__meta">${time(o.createdAt)}</span>
        <span class="ord__spacer"></span>
        <span class="pill" style="background:${st.color}">${st.ar}</span>
      </div>
      <div class="ord__cust">${esc(o.customer?.name || "")} · <span dir="ltr">${esc(o.customer?.phone || "")}</span></div>
      <div class="ord__addr">
        ${o.type === "delivery" ? "توصيل" : o.type === "pickup" ? "استلام" : "كافيه" + (o.customer?.cafe ? ` · ${esc(o.customer.cafe)}` : "")}
        · ${esc(o.branchName || "")}
        ${o.customer?.address ? `<br>${esc(o.customer.address)}` : ""}
        ${o.customer?.note ? `<br>📝 ${esc(o.customer.note)}` : ""}
      </div>
      <div class="ord__items">
        ${(o.items || []).map(i => `<div><span>${i.qty}× ${esc(i.name)} ${i.sizeLabel ? `<small style="color:var(--muted)">(${esc(i.sizeLabel)})</small>` : ""}${i.choices ? `<small style="color:var(--muted)"> · ${esc(i.choices)}</small>` : ""}</span><span>${egp(i.line)}</span></div>`).join("")}
      </div>
      <div class="ord__tot">
        <b>${egp(o.total)}</b>
        <span class="ord__meta">${o.payment === "cash" ? "كاش" : "إنستاباي"}${o.payment === "instapay" ? (o.proof ? " · صورة ✓" : " · بدون صورة") : ""}</span>
      </div>
      ${o.proof ? `<details class="proof"><summary>شوف صورة التحويل</summary><img src="${o.proof}" alt="proof"></details>` : ""}
      <div class="ord__acts">
        ${o.status === "new" ? `<button class="btn btn--maroon btn--sm" data-act="accept" data-id="${o.id}">قبول</button>
          <button class="btn btn--line btn--sm" data-act="reject" data-id="${o.id}">رفض</button>` : ""}
        ${nextStatus && o.status !== "new" ? `<button class="btn btn--gold btn--sm" data-act="next" data-id="${o.id}" data-next="${nextStatus}">${FB.STATUS[nextStatus].ar}</button>` : ""}
        <a class="btn btn--line btn--sm" href="tel:${esc(o.customer?.phone || "")}">اتصل</a>
        <button class="btn btn--line btn--sm" data-act="print" data-id="${o.id}">طباعة</button>
      </div>
    </article>`;
  }).join("");

  $$("#ordersBox [data-act]").forEach(b => b.onclick = () => act(b.dataset.act, b.dataset.id, b.dataset.next));
  const f = $("#ordFilter");
  if (f) f.onchange = renderOrders;
}

async function act(kind, id, next) {
  const o = state.orders.find(x => x.id === id);
  if (!o) return;
  try {
    if (kind === "accept") await setStatus(o, "accepted");
    if (kind === "next") await setStatus(o, next);
    if (kind === "reject") {
      const reason = prompt("سبب الرفض؟", "الفرع مقفول");
      if (reason === null) return;
      await FB.updateDoc(FB.doc(FB.db, "vitwar_orders", id), {
        status: "rejected", rejectReason: reason, updatedAt: FB.serverTimestamp(),
        history: [...(o.history || []), { status: "rejected", at: Date.now(), reason }]
      });
    }
    if (kind === "print") return printReceipt(o);
  } catch (e) { console.error(e); alert("مش عارف أنفّذ، جرّب تاني"); }
}

async function setStatus(o, status) {
  await FB.updateDoc(FB.doc(FB.db, "vitwar_orders", o.id), {
    status, seen: true, updatedAt: FB.serverTimestamp(),
    history: [...(o.history || []), { status, at: Date.now() }]
  });
  if (navigator.vibrate) navigator.vibrate(10);
}

function printReceipt(o) {
  const r = $("#receipt");
  r.innerHTML = `
    <h2>Vitwar · ${esc(o.branchName || "")}</h2>
    <div style="color:#777;font-size:13px;margin-bottom:14px">طلب #${o.num} · ${time(o.createdAt)}</div>
    <div class="r-line"><span>العميل</span><span>${esc(o.customer?.name || "")}</span></div>
    <div class="r-line"><span>الموبايل</span><span dir="ltr">${esc(o.customer?.phone || "")}</span></div>
    <div class="r-line"><span>النوع</span><span>${o.type === "delivery" ? "توصيل" : o.type === "pickup" ? "استلام" : "كافيه"}</span></div>
    ${o.customer?.address ? `<div class="r-line"><span>العنوان</span><span>${esc(o.customer.address)}</span></div>` : ""}
    ${(o.items || []).map(i => `<div class="r-line"><span>${i.qty}× ${esc(i.name)} ${esc(i.sizeLabel || "")} ${esc(i.choices || "")} ${esc(i.extras || "")}</span><span>${egp(i.line)}</span></div>`).join("")}
    <div class="r-total"><span>الإجمالي</span><span>${egp(o.total)}</span></div>
    <div class="r-line" style="margin-top:10px"><span>الدفع</span><span>${o.payment === "cash" ? "كاش" : "إنستاباي"}</span></div>
    <button class="btn btn--maroon no-print" style="margin-top:20px" onclick="window.print()">اطبع</button>
    <button class="btn btn--line no-print" style="margin-top:10px" onclick="document.getElementById('receipt').classList.remove('on')">اقفل</button>`;
  r.classList.add("on");
}

/* ---------------- chats ---------------- */
let chatsUnsub = null;
function loadChats() {
  chatsUnsub = FB.onSnapshot(FB.query(FB.collection(FB.db, "vitwar_chats"), FB.orderBy("lastAt", "desc"), FB.limit(40)), (snap) => {
    const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    state.chatNames = Object.fromEntries(list.map(c => [c.id, c.name || c.phone || "عميل"]));
    $("#chatList").innerHTML = list.length ? list.map(c => `
      <button data-uid="${esc(c.id)}">
        <b>${esc(c.name || c.phone || "عميل")}</b>
        <small>${esc(c.lastText || "")}</small>
      </button>`).join("") : `<div class="empty"><b>مفيش رسايل</b></div>`;
    $$("#chatList [data-uid]").forEach(b => b.onclick = () => openThread(b.dataset.uid));
  }, (e) => console.warn(e));
}

function openThread(uid) {
  state.chatUid = uid;
  if (state.chatUnsub) state.chatUnsub();
  state.chatUnsub = FB.onSnapshot(FB.query(FB.collection(FB.db, "vitwar_chats", uid, "messages"), FB.orderBy("at", "asc"), FB.limit(200)), (snap) => {
    const msgs = snap.docs.map(d => d.data());
    $("#threadMsgs").innerHTML = msgs.map(m => `
      <div class="tmsg ${m.from === "staff" ? "tmsg--out" : "tmsg--in"}">${esc(m.text)}
        <small>${new Date(m.at || Date.now()).toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" })}</small>
      </div>`).join("");
    const box = $("#threadMsgs");
    box.scrollTop = box.scrollHeight;
  });
  $("#threadTitle").textContent = state.chatNames?.[uid] || "محادثة";
}

$("#threadSend").onclick = async () => {
  const inp = $("#threadInput");
  const text = inp.value.trim();
  if (!text || !state.chatUid) return;
  inp.value = "";
  await FB.sendChat(state.chatUid, text, "staff");
};

/* ---------------- menu editor ---------------- */
async function loadMenu() {
  const snap = await FB.getDocs(FB.collection(FB.db, "vitwar_menu"));
  state.menu = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  renderMenuEditor();
}

function renderMenuEditor() {
  const byCat = {};
  state.menu.forEach(i => (byCat[i.cat] = byCat[i.cat] || []).push(i));
  $("#menuEditor").innerHTML = Object.entries(byCat).map(([cat, items]) => `
    <h3 style="margin:18px 0 10px;font-size:17px;color:var(--maroon)">${esc(items[0].catName || cat)}</h3>
    <div class="mlist">
      ${items.map(i => `
        <div class="mrow">
          <div class="mrow__name">${esc(i.ar)}<div class="mrow__cat">${esc(i.en || "")}</div></div>
          <input type="number" value="${i.sizes?.[0]?.price ?? 0}" data-price="${esc(i.id)}" aria-label="السعر">
          <button class="sw ${i.available === false ? "" : "on"}" data-avail="${esc(i.id)}" aria-label="متاح"></button>
        </div>`).join("")}
    </div>`).join("");

  $$("#menuEditor [data-avail]").forEach(b => b.onclick = async () => {
    const it = state.menu.find(x => x.id === b.dataset.avail);
    const next = it.available === false;
    b.classList.toggle("on", next);
    it.available = next;
    await FB.updateDoc(FB.doc(FB.db, "vitwar_menu", it.id), { available: next });
  });
  $$("#menuEditor [data-price]").forEach(inp => inp.onchange = async () => {
    const it = state.menu.find(x => x.id === inp.dataset.price);
    const val = Number(inp.value);
    if (!val) return;
    const sizes = (it.sizes || []).map((s, idx) => idx === 0 ? { ...s, price: val } : s);
    it.sizes = sizes;
    await FB.updateDoc(FB.doc(FB.db, "vitwar_menu", it.id), { sizes });
  });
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

function loadSettingsForm() {
  const s = state.settings || {};
  $("#setInstapay").value = s.instapay || "";
  $("#setVodafone").value = s.vodafone || "";
  $("#setDelivery").value = s.deliveryFee ?? 0;
  $("#setHours").value = s.hours || "";
}

$("#saveSettings").onclick = async () => {
  const payload = {
    instapay: $("#setInstapay").value.trim(),
    vodafone: $("#setVodafone").value.trim(),
    deliveryFee: Number($("#setDelivery").value) || 0,
    hours: $("#setHours").value.trim(),
    updatedAt: FB.serverTimestamp()
  };
  await FB.setDoc(FB.doc(FB.db, "vitwar_settings", "app"), payload, { merge: true });
  state.settings = { ...state.settings, ...payload };
  alert("اتحفظ");
};

/* notifications permission */
if (window.Notification && Notification.permission === "default") {
  $("#notifBtn")?.addEventListener("click", () => Notification.requestPermission());
}
