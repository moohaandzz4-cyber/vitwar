// Vitwar — customer site
import * as FB from "./fb.js";
import { CATEGORIES, ITEMS, EXTRAS, BRANCHES } from "./menu-data.js";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const egp = (n) => `${Math.round(Number(n) || 0).toLocaleString("en-US")} ج.م`;
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let catObserver = null;
const state = {
  cats: CATEGORIES,
  items: ITEMS,
  branches: BRANCHES,
  settings: {},
  cart: [],
  uid: null,
  lastOrder: null,
  contact: null,
  co: { step: 1, type: "delivery", branchId: BRANCHES[0].id, name: "", phone: "", address: "", cafe: "", note: "", payment: "cash", proof: null },
  sheet: null
};

/* ---------------- boot ---------------- */
init();

async function init() {
  loadCart();
  try { state.contact = JSON.parse(localStorage.getItem("vitwar_contact") || "null"); } catch {}
  renderMarquee();
  renderCats(state.cats);
  renderMenu(state.items);
  renderBranches(state.branches);
  $("#yr").textContent = new Date().getFullYear();
  wireChrome();
  observeReveal();

  const cachedS = FB.cachedSettings();
  if (cachedS.branches?.length) { state.branches = cachedS.branches; state.settings = cachedS.settings || {}; renderBranches(state.branches); }

  FB.loadSettings().then(({ settings, branches }) => {
    if (settings) state.settings = settings;
    if (branches?.length) { state.branches = branches; renderBranches(branches); }
    if (state.settings.instapay) state.instapay = state.settings.instapay;
  }).catch(() => {});

  const cm = FB.cachedMenu();
  if (cm?.items?.length) { state.items = cm.items; state.cats = cm.cats?.length ? cm.cats : CATEGORIES; renderCats(state.cats); renderMenu(state.items); }

  FB.loadMenu().then((m) => {
    if (!m?.items?.length) return;
    state.items = m.items;
    state.cats = m.cats?.length ? m.cats : CATEGORIES;
    renderCats(state.cats);
    renderMenu(state.items);
    observeReveal();
  }).catch(() => {});

  FB.ensureAuth().then(u => { state.uid = u.uid; }).catch(() => {});
  renderCart();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

  if (location.pathname.replace(/\/$/, "") === "/track") setTimeout(openTrackLookup, 300);
  const hash = location.hash.replace("#", "");
  if (hash && hash !== "menu") setTimeout(() => document.getElementById(hash)?.scrollIntoView({ behavior: "smooth" }), 400);
}

/* ---------------- chrome ---------------- */
function wireChrome() {
  const hdr = $("#hdr");
  const onScroll = () => {
    hdr.classList.toggle("hdr--solid", window.scrollY > 40);
    document.body.classList.toggle("scrolled", window.scrollY > window.innerHeight * 0.6);
    const nav = $(".mnav");
    if (nav) nav.classList.toggle("mnav--stuck", nav.getBoundingClientRect().top <= 66);
  };
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  $("#hdrCart").onclick = openCart;
  $("#cartbarGo").onclick = openCart;
  $("#ov").onclick = () => closeAll();
  $$("[data-close]").forEach(b => b.onclick = closeAll);
  $$("[data-close-chat]").forEach(b => b.onclick = () => $("#chatPanel").classList.remove("show"));
  $("#chatFab").onclick = openChat;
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

function openSheet(id) {
  closeSheets();
  $("#ov").classList.add("show");
  $("#" + id).classList.add("show");
  document.body.classList.add("locked");
}
function closeSheets() {
  $$(".sheet").forEach(s => s.classList.remove("show"));
  $("#ov").classList.remove("show");
  document.body.classList.remove("locked");
}
function closeAll() { closeSheets(); $("#chatPanel").classList.remove("show"); }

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
function renderCats(cats) {
  $("#catsRail").innerHTML = cats.map(c => `
    <a class="cat" href="#cat-${esc(c.id)}">
      <div class="cat__img"><img src="/assets/${esc(imgFor(c))}" alt="${esc(c.ar)}" loading="lazy"></div>
      <div class="cat__name">${esc(c.ar)}</div>
    </a>`).join("");
}
function imgFor(c) {
  const m = { waffles: "cat-waffles.webp", casseroles: "cat-casseroles.webp", brownies: "cat-brownies.webp", konafa: "cat-konafa.webp", mini: "cat-mini.webp", miniclassic: "cat-mini-classic.webp", classic: "cat-classic.webp", cheesecake: "cat-cheesecake.webp", extras: "cat-extras.webp", drinks: "cat-drinks.webp" };
  return m[c.id] || (c.img || "cat-waffles.webp").replace(".png", ".webp");
}

/* ---------------- menu ---------------- */
function renderMenu(items) {
  const cats = state.cats;
  const nav = cats.map((c, i) => `<button data-jump="cat-${esc(c.id)}" class="${i === 0 ? "on" : ""}">${esc(c.ar)}</button>`).join("");
  const body = cats.map(c => {
    const list = items.filter(i => i.cat === c.id);
    if (!list.length) return "";
    return `
      <section class="menu__cat" id="cat-${esc(c.id)}">
        <div class="menu__cathead"><h3>${esc(c.ar)}</h3><small>${esc(c.en || "")}</small></div>
        <div class="grid">${list.map(cardHTML).join("")}</div>
      </section>`;
  }).join("");

  $("#menuBody").innerHTML = `
    <nav class="mnav"><div class="mnav__in">${nav}</div></nav>
    ${body}`;

  $$("#menuBody .card").forEach(el => {
    el.onclick = () => openItem(el.dataset.id);
  });
  $$("#menuBody [data-jump]").forEach(b => {
    b.onclick = () => {
      const el = document.getElementById(b.dataset.jump);
      const y = el.getBoundingClientRect().top + window.scrollY - 128;
      window.scrollTo({ top: y, behavior: "smooth" });
    };
  });
  trackActiveCat();
}

function cardHTML(it) {
  const prices = it.sizes.map(s => s.price);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const priceTxt = min === max ? egp(min) : `${min} – ${max}`;
  const sold = it.available === false;
  const cat = state.cats.find(c => c.id === it.cat);
  return `
    <article class="card ${sold ? "card--sold" : ""}" data-id="${esc(it.id)}">
      <div class="card__media">
        <img src="/assets/${esc(it.img || imgFor(cat || { id: it.cat }))}" alt="${esc(it.ar)}" loading="lazy">
        ${(it.tags || []).includes("hot") ? `<span class="card__tag">الأكثر طلبًا</span>` : ""}
        <span class="card__price">${priceTxt}</span>
      </div>
      <div class="card__body">
        <h4 class="card__name">${esc(it.ar)}</h4>
        <p class="card__desc">${esc(it.desc || it.en || "")}</p>
        <button class="card__add">${sold ? "خلص دلوقتي" : `أضف · ${egp(min)}`}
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

/* ---------------- item sheet ---------------- */
function openItem(id) {
  const it = state.items.find(i => i.id === id);
  if (!it) return;
  state.sheet = { it, size: 0, choices: {}, extras: [], qty: 1 };
  $("#isTitle").textContent = it.ar;
  renderItemSheet();
  openSheet("itemSheet");
}

function renderItemSheet() {
  const { it, size, choices, extras, qty } = state.sheet;
  const cat = state.cats.find(c => c.id === it.cat);
  const unit = it.sizes[size].price + extras.reduce((s, e) => s + e.p, 0);

  const sizeHTML = it.sizes.length > 1 ? `
    <div class="opt">
      <div class="opt__label">الحجم <em>إجباري</em></div>
      <div class="sizes">
        ${it.sizes.map((s, i) => `
          <button class="size ${i === size ? "on" : ""}" data-size="${i}">
            <b>${esc(s.label || s.k)}</b><span>${egp(s.price)}</span>
          </button>`).join("")}
      </div>
    </div>` : "";

  const choiceHTML = (it.choices || []).map((c, ci) => `
    <div class="opt">
      <div class="opt__label">${esc(c.label)} <em>${c.required ? "إجباري" : "اختياري"}</em></div>
      <div class="chips">
        ${c.options.map(o => `<button class="chip ${choices[ci] === o ? "on" : ""}" data-choice="${ci}" data-val="${esc(o)}">${esc(o)}</button>`).join("")}
      </div>
    </div>`).join("");

  const groups = [...new Set(EXTRAS.map(e => e.g))];
  const activeGroup = state.sheet.group || groups[0];
  const extrasHTML = `
    <div class="opt">
      <div class="opt__label">إضافات <em>اختياري</em></div>
      <div class="chips" style="margin-bottom:10px">
        ${groups.map(g => `<button class="chip ${g === activeGroup ? "on" : ""}" data-eg="${esc(g)}">${esc(g)}</button>`).join("")}
      </div>
      <div class="chips">
        ${EXTRAS.filter(e => e.g === activeGroup).map(e => {
          const on = extras.some(x => x.n === e.n);
          return `<button class="chip ${on ? "on" : ""}" data-extra="${esc(e.n)}">${esc(e.n)} <small>+${e.p}</small></button>`;
        }).join("")}
      </div>
    </div>`;

  $("#isBody").innerHTML = `
    <div class="isheet__hero"><img src="/assets/${esc(it.img || imgFor(cat || { id: it.cat }))}" alt=""></div>
    <p class="isheet__sub" style="font-size:14px">${esc(it.desc || "")}</p>
    ${sizeHTML}${choiceHTML}${extrasHTML}
    <div class="opt" style="display:flex;align-items:center;justify-content:space-between">
      <div class="opt__label" style="margin:0">الكمية</div>
      <div class="qty">
        <button data-q="-1">−</button><span>${qty}</span><button data-q="1">+</button>
      </div>
    </div>`;

  $("#isTotal").textContent = egp(unit * qty);
  $("#isAdd").textContent = `أضف للسلة · ${egp(unit * qty)}`;
  $("#isAdd").disabled = (it.choices || []).some((c, i) => c.required && !choices[i]);

  $$("#isBody [data-size]").forEach(b => b.onclick = () => { state.sheet.size = +b.dataset.size; renderItemSheet(); });
  $$("#isBody [data-choice]").forEach(b => b.onclick = () => { state.sheet.choices[+b.dataset.choice] = b.dataset.val; renderItemSheet(); });
  $$("#isBody [data-eg]").forEach(b => b.onclick = () => { state.sheet.group = b.dataset.eg; renderItemSheet(); });
  $$("#isBody [data-extra]").forEach(b => b.onclick = () => {
    const ex = EXTRAS.find(e => e.n === b.dataset.extra);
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
  const unit = s.price + extras.reduce((a, e) => a + e.p, 0);
  const choiceTxt = Object.entries(choices).map(([i, v]) => v).join(" · ");
  const extraTxt = extras.map(e => e.n).join(" · ");
  const key = [it.id, s.k, choiceTxt, extraTxt].join("|");
  const found = state.cart.find(c => c.key === key);
  if (found) found.qty += qty;
  else state.cart.push({
    key, id: it.id, name: it.ar, cat: it.cat,
    size: s.k, sizeLabel: s.label || s.k, choices: choiceTxt, extras: extraTxt,
    unit, qty, img: it.img || imgFor(state.cats.find(c => c.id === it.cat) || { id: it.cat })
  });
  saveCart(); renderCart(); popCount();
  if (navigator.vibrate) navigator.vibrate(12);
  toast(`اتضاف ${it.ar} للسلة`);
  closeSheets();
  setTimeout(openCart, 260);
}

/* ---------------- cart ---------------- */
function loadCart() {
  try { state.cart = JSON.parse(localStorage.getItem("vitwar_cart") || "[]"); } catch { state.cart = []; }
}
function saveCart() { localStorage.setItem("vitwar_cart", JSON.stringify(state.cart)); }
function cartCount() { return state.cart.reduce((s, c) => s + c.qty, 0); }
function cartTotal() { return state.cart.reduce((s, c) => s + c.unit * c.qty, 0); }

function renderCart() {
  const n = cartCount(), t = cartTotal();
  $("#hdrCount").hidden = n === 0;
  $("#hdrCount").textContent = n;
  $("#cartbar").classList.toggle("show", n > 0);
  $("#cartbarTotal").textContent = egp(t);
  $("#cartbarCount").textContent = `${n} صنف`;
  if ($("#cartSheet").classList.contains("show")) renderCartSheet();
}
function popCount() {
  const el = $("#hdrCount");
  el.classList.add("pop");
  setTimeout(() => el.classList.remove("pop"), 300);
}

function openCart() {
  if (!state.cart.length) { toast("السلة فاضية — اختار من المنيو"); return; }
  renderCartSheet();
  openSheet("cartSheet");
}

function renderCartSheet() {
  $("#cartBody").innerHTML = state.cart.map((c, i) => `
    <div class="cline">
      <img class="cline__img" src="/assets/${esc(c.img)}" alt="">
      <div class="cline__main">
        <div class="cline__name">${esc(c.name)}</div>
        <div class="cline__meta">${esc([c.sizeLabel, c.choices, c.extras].filter(Boolean).join(" · "))}</div>
        <div class="qty" style="margin-top:8px">
          <button data-cq="${i}:-1">−</button><span>${c.qty}</span><button data-cq="${i}:1">+</button>
        </div>
      </div>
      <div class="cline__end">
        <span class="cline__price">${egp(c.unit * c.qty)}</span>
        <button class="cline__del" data-del="${i}">شيل</button>
      </div>
    </div>`).join("");

  $("#cartFoot").innerHTML = `
    <div class="sum" style="margin-bottom:12px">
      <div class="sum__row"><span>المجموع</span><b>${egp(cartTotal())}</b></div>
      <div class="sum__row sum__row--total"><span>الإجمالي</span><b>${egp(cartTotal())}</b></div>
    </div>
    <button class="btn btn--maroon btn--block" id="goCheckout">كمّل الطلب</button>`;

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

/* ---------------- checkout ---------------- */
function renderCheckout() {
  const co = state.co;
  const step = co.step;
  $("#coTitle").textContent = step === 1 ? "طريقة الاستلام" : step === 2 ? "بياناتك" : "الدفع والتأكيد";
  const stepsBar = `<div class="steps">${[1, 2, 3].map(i => `<i class="${i <= step ? "on" : ""}"></i>`).join("")}</div>`;

  let body = "", foot = "";

  if (step === 1) {
    body = `${stepsBar}
      <div class="field"><label>نوع الطلب</label>
        <div class="seg">
          <button data-type="delivery" class="${co.type === "delivery" ? "on" : ""}">
            <svg viewBox="0 0 24 24"><path d="M3 7h11v9H3z"/><path d="M14 10h4l3 3v3h-7z"/><circle cx="6.5" cy="18.5" r="1.6"/><circle cx="17.5" cy="18.5" r="1.6"/></svg>توصيل</button>
          <button data-type="pickup" class="${co.type === "pickup" ? "on" : ""}">
            <svg viewBox="0 0 24 24"><path d="M6 8h12l-1 12H7z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>استلام</button>
          <button data-type="cafe" class="${co.type === "cafe" ? "on" : ""}">
            <svg viewBox="0 0 24 24"><path d="M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M17 9h2a2.5 2.5 0 0 1 0 5h-2"/></svg>كافيه</button>
        </div>
      </div>
      <div class="field"><label>الفرع</label>
        <div class="seg" style="grid-template-columns:1fr 1fr">
          ${state.branches.map(b => `<button data-branch="${esc(b.id)}" class="${co.branchId === b.id ? "on" : ""}">${esc(b.ar)}</button>`).join("")}
        </div>
      </div>
      ${co.type === "cafe" ? `<div class="field"><label>اسم الكافيه</label><input id="coCafe" value="${esc(co.cafe)}" placeholder="اكتب اسم الكافيه"></div>` : ""}
      <div class="note">التوصيل متاح داخل التجمع. لو بره التجمع، هنكلمك نأكد الرسوم قبل التحضير.</div>`;
    foot = `<button class="btn btn--maroon btn--block" id="coNext">التالي</button>`;
  }

  if (step === 2) {
    body = `${stepsBar}
      <div class="field"><label>الاسم</label><input id="coName" value="${esc(co.name)}" placeholder="اسمك" autocomplete="name"></div>
      <div class="field"><label>رقم الموبايل</label><input id="coPhone" value="${esc(co.phone)}" placeholder="01xxxxxxxxx" inputmode="tel" dir="ltr" autocomplete="tel"></div>
      ${co.type === "delivery" ? `<div class="field"><label>العنوان</label><textarea id="coAddr" placeholder="الشارع، رقم العمارة، الدور، علامة مميزة">${esc(co.address)}</textarea></div>` : ""}
      <div class="field"><label>ملاحظات (اختياري)</label><textarea id="coNote" placeholder="أي حاجة تحب نقولها للمطبخ">${esc(co.note)}</textarea></div>`;
    foot = `<div style="display:flex;gap:10px"><button class="btn btn--line" id="coBack">رجوع</button><button class="btn btn--maroon" style="flex:1" id="coNext">التالي</button></div>`;
  }

  if (step === 3) {
    const instapay = state.settings?.instapay || state.instapay || "";
    const branch = state.branches.find(b => b.id === co.branchId) || state.branches[0];
    body = `${stepsBar}
      <div class="field"><label>طريقة الدفع</label>
        <div class="seg" style="grid-template-columns:1fr 1fr">
          <button data-pay="cash" class="${co.payment === "cash" ? "on" : ""}">كاش</button>
          <button data-pay="instapay" class="${co.payment === "instapay" ? "on" : ""}">إنستاباي</button>
        </div>
      </div>
      ${co.payment === "instapay" ? `
        <div class="note">
          ${instapay
            ? `حوّل <b>${egp(cartTotal())}</b> على إنستاباي: <b dir="ltr">${esc(instapay)}</b>، وارفع صورة التحويل.`
            : `اطلب عادي، وهنبعتلك رقم إنستاباي الفرع على واتساب، وبعد التحويل ارفع صورة التحويل من صفحة طلبك.`}
        </div>
        <div class="field" style="margin-top:14px"><label>صورة التحويل ${instapay ? "" : "(اختياري دلوقتي)"}</label>
          <input type="file" id="coProof" accept="image/*">
        </div>` : ""}
      <div class="sum" style="margin-top:8px">
        ${state.cart.map(c => `<div class="sum__row"><span>${c.qty}× ${esc(c.name)} ${c.sizeLabel ? `<small>(${esc(c.sizeLabel)})</small>` : ""}</span><b>${egp(c.unit * c.qty)}</b></div>`).join("")}
        <div class="sum__row sum__row--total"><span>الإجمالي</span><b>${egp(cartTotal())}</b></div>
      </div>
      <div class="note" style="margin-top:12px">
        ${esc(co.type === "delivery" ? "توصيل" : co.type === "pickup" ? "استلام من الفرع" : "توصيل لكافيه")} · ${esc(branch?.ar || "")}
        ${co.type === "delivery" && co.address ? `<br>${esc(co.address)}` : ""}
      </div>`;
    foot = `<div style="display:flex;gap:10px"><button class="btn btn--line" id="coBack">رجوع</button><button class="btn btn--gold" style="flex:1" id="coPlace">أكّد الطلب · ${egp(cartTotal())}</button></div>`;
  }

  $("#coBody").innerHTML = body;
  $("#coFoot").innerHTML = foot;

  $$("#coBody [data-type]").forEach(b => b.onclick = () => { co.type = b.dataset.type; renderCheckout(); });
  $$("#coBody [data-branch]").forEach(b => b.onclick = () => { co.branchId = b.dataset.branch; renderCheckout(); });
  $$("#coBody [data-pay]").forEach(b => b.onclick = () => { co.payment = b.dataset.pay; renderCheckout(); });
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
    toast("الصورة اتضافت");
  };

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

async function submitOrder() {
  const co = state.co;
  const btn = $("#coPlace");
  btn.disabled = true; btn.textContent = "بنسجّل طلبك…";
  const branch = state.branches.find(b => b.id === co.branchId) || state.branches[0];
  try {
    const { id, num } = await FB.placeOrder({
      branchId: branch.id,
      branchName: branch.ar,
      type: co.type,
      customer: { name: co.name, phone: co.phone, address: co.address, cafe: co.cafe, note: co.note },
      items: state.cart.map(c => ({ id: c.id, name: c.name, size: c.size, sizeLabel: c.sizeLabel, choices: c.choices, extras: c.extras, qty: c.qty, unit: c.unit, line: c.unit * c.qty })),
      subtotal: cartTotal(),
      total: cartTotal(),
      payment: co.payment,
      proof: co.proof || null
    });
    state.cart = []; saveCart(); renderCart();
    state.contact = { name: co.name, phone: co.phone };
    try { localStorage.setItem("vitwar_contact", JSON.stringify(state.contact)); } catch {}
    state.lastOrder = { id, num };
    localStorage.setItem("vitwar_last_order", JSON.stringify({ id, num, phone: co.phone }));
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
function showTracking(orderId) {
  if (unsubTrack) unsubTrack();
  openSheet("trackSheet");
  $("#trackBody").innerHTML = `<div class="empty"><b>بنحمّل طلبك…</b></div>`;
  unsubTrack = FB.watchOrder(orderId, (o) => renderTrack(o));
}

function renderTrack(o) {
  const st = FB.STATUS[o.status] || FB.STATUS.new;
  const flow = o.type === "delivery" ? FB.FLOW : FB.FLOW.filter(s => s !== "on_way");
  const idx = flow.indexOf(o.status);
  const steps = flow.map((s, i) => `
    <div class="tstep ${i < idx ? "done" : i === idx ? "now" : ""}">
      <b>${FB.STATUS[s].ar}</b>
      <small>${i <= idx ? "" : "لسه"}</small>
    </div>`).join("");

  $("#trackBody").innerHTML = `
    <div style="display:flex;align-items:flex-end;justify-content:space-between;gap:10px">
      <div>
        <div style="font-size:12px;color:var(--muted);letter-spacing:.1em">رقم الطلب</div>
        <div class="track__num">#${o.num}</div>
      </div>
      <div class="track__status"><i></i>${st.ar}</div>
    </div>
    <div class="tline">${steps}</div>
    ${o.status === "rejected" ? `<div class="note" style="border-color:#A81E2B33;background:#A81E2B0F">الطلب اترفض${o.rejectReason ? `: ${esc(o.rejectReason)}` : ""}. كلّمنا لو محتاج توضيح.</div>` : ""}
    <div class="sum" style="margin-top:16px">
      ${(o.items || []).map(i => `<div class="sum__row"><span>${i.qty}× ${esc(i.name)}</span><b>${egp(i.line)}</b></div>`).join("")}
      <div class="sum__row sum__row--total"><span>الإجمالي</span><b>${egp(o.total)}</b></div>
      <div class="sum__row"><span>الدفع</span><b>${o.payment === "cash" ? "كاش" : "إنستاباي"}</b></div>
    </div>
    ${o.payment === "instapay" && !o.proof ? `<div class="note" style="margin-top:12px">ارفع صورة التحويل عشان الفرع يبدأ التحضير.</div>
      <div class="field" style="margin-top:10px"><input type="file" id="proofNow" accept="image/*"></div>` : ""}
    ${o.proof ? `<div class="note" style="margin-top:12px">صورة التحويل وصلت ✓</div>` : ""}`;

  $("#trackFoot").innerHTML = `
    <div style="display:flex;gap:10px">
      <a class="btn btn--line" style="flex:1" href="tel:${esc((state.branches.find(b => b.id === o.branchId) || {}).phone || "01066403999")}">كلّم الفرع</a>
      <button class="btn btn--maroon" style="flex:1" data-close>تم</button>
    </div>`;
  $("#trackFoot [data-close]").onclick = closeAll;

  const pn = $("#proofNow");
  if (pn) pn.onchange = async () => {
    const f = pn.files[0]; if (!f) return;
    const data = await shrinkImage(f);
    if (data) { await FB.uploadProof(o.id, data); toast("التحويل اتبعت للفرع"); }
  };
}

function openTrackLookup() {
  const last = JSON.parse(localStorage.getItem("vitwar_last_order") || "null");
  if (last?.id) return showTracking(last.id);
  openSheet("trackSheet");
  $("#trackBody").innerHTML = `
    <div class="field"><label>رقم الطلب</label><input id="tkNum" inputmode="numeric" placeholder="مثال 1042"></div>
    <div class="field"><label>رقم الموبايل</label><input id="tkPhone" inputmode="tel" dir="ltr" placeholder="01xxxxxxxxx"></div>
    <div class="note">لو الطلب من نفس الجهاز، هيتفتح لوحده.</div>`;
  $("#trackFoot").innerHTML = `<button class="btn btn--maroon btn--block" id="tkGo">افتح الطلب</button>`;
  $("#tkGo").onclick = async () => {
    const num = $("#tkNum").value.trim(), phone = $("#tkPhone").value.trim();
    if (!num || !phone) return toast("اكتب رقم الطلب والموبايل");
    try {
      const o = await FB.findOrder(num, phone);
      if (!o) return toast("مفيش طلب بالبيانات دي");
      showTracking(o.id);
    } catch { toast("حصلت مشكلة، جرّب تاني"); }
  };
}

/* ---------------- branches ---------------- */
function renderBranches(list) {
  $("#branchesBox").innerHTML = list.map(b => `
    <div class="branch">
      <h3>${esc(b.ar)}</h3>
      <div class="branch__row">📍 ${esc(b.address || (b.id === "fifth" ? "التجمع الخامس، القاهرة الجديدة" : "التجمع الأول، القاهرة الجديدة"))}</div>
      <div class="branch__phone" dir="ltr">${esc(b.phone)}</div>
      <div class="branch__acts">
        <a class="btn btn--maroon" href="tel:${esc(b.phone)}">اتصل</a>
        <a class="btn btn--line" href="https://wa.me/2${esc(String(b.phone).replace(/^0/, ""))}" target="_blank" rel="noopener">واتساب</a>
        <button class="btn btn--line" data-pick="${esc(b.id)}">اطلب من هنا</button>
      </div>
    </div>`).join("");
  $$("#branchesBox [data-pick]").forEach(x => x.onclick = () => {
    state.co.branchId = x.dataset.pick;
    document.getElementById("menu").scrollIntoView({ behavior: "smooth" });
  });
}

/* ---------------- chat ---------------- */
let chatUnsub = null;
async function openChat() {
  $("#chatPanel").classList.add("show");
  $("#ov").classList.add("show");
  if (!chatUnsub) {
    try {
      const u = await FB.ensureAuth();
      state.uid = u.uid;
      chatUnsub = FB.watchChat(u.uid, renderMsgs);
    } catch { $("#chatMsgs").innerHTML = `<div class="empty"><b>الشات مش متاح دلوقتي</b>كلّمنا على الواتساب</div>`; }
  }
  setTimeout(() => $("#chatInput").focus(), 300);
}
function renderMsgs(msgs) {
  const box = $("#chatMsgs");
  if (!msgs.length) { box.innerHTML = `<div class="empty"><b>قولنا أي حاجة</b>اسأل عن الأوردر، أو اطلب حاجة مش في المنيو.</div>`; return; }
  box.innerHTML = msgs.map(m => `
    <div class="msg ${m.from === "customer" ? "msg--me" : "msg--them"}">
      ${esc(m.text)}
      <small>${new Date(m.at || Date.now()).toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" })}</small>
    </div>`).join("");
  box.scrollTop = box.scrollHeight;
}
async function sendChatMsg() {
  const inp = $("#chatInput");
  const text = inp.value.trim();
  if (!text) return;
  inp.value = "";
  try { await FB.sendChat(state.uid, text, "customer", state.contact); } catch { toast("الرسالة مبعتتش"); }
}

/* ---------------- reveal ---------------- */
function observeReveal() {
  const els = $$(".menu__cat, .cat, .branch, .story > *, .sec__head");
  els.forEach(el => el.classList.add("rv"));
  const io = new IntersectionObserver((ents) => {
    ents.forEach(e => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } });
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
  els.forEach(el => io.observe(el));
}
