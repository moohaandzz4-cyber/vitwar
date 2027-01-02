/* Vitwar — receipts
 *
 * Two documents, one print job, 80mm monochrome, English-led:
 *   page 1  KITCHEN ORDER TICKET — no prices, no payment
 *   page 2  customer copy       — prices, total, payment and its status
 *
 * Wording follows C Rancho's own receipt (js/receipt.js on c-rancho.pages.dev),
 * read by executing it and parsing the built HTML. Item names are English with
 * the Arabic underneath in small type; where the menu has no English name the
 * Arabic is printed alone.
 *
 * Barcode: Code 128 subset B of the order number, inline SVG, pattern table
 * taken from JsBarcode's CODE128 constants so the encoding is not hand-rolled.
 */

import { ITEMS } from "./menu-data.js";

const NUM = (n) => Math.round(Number(n) || 0).toLocaleString("en-US");
const EG = (n) => `${NUM(n)} EGP`;
/* The fee line always shows fils, so a delivery with no fee prints 0.00 EGP
   and never a bare 0 that reads like a missing number. */
const EG2 = (n) => `${(Math.round((Number(n) || 0) * 100) / 100).toFixed(2)} EGP`;

function stamp(v) {
  if (!v) return null;
  if (typeof v.toDate === "function") return v.toDate();
  if (v instanceof Date) return v;
  if (typeof v === "number") return new Date(v);
  if (typeof v === "object" && typeof v.seconds === "number") return new Date(v.seconds * 1000);
  const d = new Date(v);
  return isNaN(d) ? null : d;
}

/* ---------- Code 128 B ---------- */
const C128 = ["11011001100","11001101100","11001100110","10010011000","10010001100","10001001100","10011001000","10011000100","10001100100","11001001000","11001000100","11000100100","10110011100","10011011100","10011001110","10111001100","10011101100","10011100110","11001110010","11001011100","11001001110","11011100100","11001110100","11101101110","11101001100","11100101100","11100100110","11101100100","11100110100","11100110010","11011011000","11011000110","11000110110","10100011000","10001011000","10001000110","10110001000","10001101000","10001100010","11010001000","11000101000","11000100010","10110111000","10110001110","10001101110","10111011000","10111000110","10001110110","11101110110","11010001110","11000101110","11011101000","11011100010","11011101110","11101011000","11101000110","11100010110","11101101000","11101100010","11100011010","11101111010","11001000010","11110001010","10100110000","10100001100","10010110000","10010000110","10000101100","10000100110","10110010000","10110000100","10011010000","10011000010","10000110100","10000110010","11000010010","11001010000","11110111010","11000010100","10001111010","10100111100","10010111100","10010011110","10111100100","10011110100","10011110010","11110100100","11110010100","11110010010","11011011110","11011110110","11110110110","10101111000","10100011110","10001011110","10111101000","10111100010","11110101000","11110100010","10111011110","10111101110","11101011110","11110101110","11010000100","11010010000","11010011100","1100011101011"];
const C128_START_B = 104, C128_STOP = 106;

export function code128(text) {
  const s = String(text == null ? "" : text).replace(/[^\x20-\x7E]/g, "");
  if (!s) return "";
  const vals = [C128_START_B];
  for (const ch of s) vals.push(ch.charCodeAt(0) - 32);
  let sum = C128_START_B;
  for (let i = 1; i < vals.length; i++) sum += vals[i] * i;
  vals.push(sum % 103);
  vals.push(C128_STOP);
  return vals.map((v) => C128[v]).join("");
}

/* Inline SVG. moduleWidth in mm, height in mm. */
export function barcodeSvg(text, { moduleWidth = 0.28, height = 12 } = {}) {
  const bits = code128(text);
  if (!bits) return "";
  const bars = [];
  let x = 0;
  for (let i = 0; i < bits.length; i++) {
    const b = bits[i];
    if (b === "1") {
      let run = 1;
      while (bits[i + run] === "1") run++;
      bars.push(`<rect x="${(x * moduleWidth).toFixed(2)}" y="0" width="${(run * moduleWidth).toFixed(2)}" height="${height}"/>`);
      x += run;
      i += run - 1;
    } else {
      x += 1;
    }
  }
  const w = (x * moduleWidth).toFixed(2);
  return `<svg class="bc" viewBox="0 0 ${w} ${height}" width="${w}mm" height="${height}mm" preserveAspectRatio="none" shape-rendering="crispEdges" role="img" aria-label="${esc(text)}">${bars.join("")}</svg>`;
}

/* ---------- model ---------- */
const EN_BY_ID = new Map(ITEMS.map((i) => [i.id, i.en]));
const EN_BY_AR = new Map(ITEMS.map((i) => [i.ar, i.en]));
/* A size is only worth printing when there was a choice. The mini-classic
   waffle has one size, and "Small" beside it told the kitchen there was a
   decision to make. His own label wins over our English shorthand, and when
   the size is dropped the rest of his label (the piece count) stays. */
const SIZE_WORDS = /^(صغير|وسط|كبير|small|medium|large)$/i;
const SIZE_COUNT_BY_ID = new Map(ITEMS.map((i) => [i.id, (i.sizes || []).length]));
/* the same Arabic name can be a mini and a classic item; the widest choice wins,
   so a real size decision is never hidden by a namesake */
const SIZE_COUNT_BY_AR = new Map();
for (const it of ITEMS) {
  const n = (it.sizes || []).length;
  SIZE_COUNT_BY_AR.set(it.ar, Math.max(SIZE_COUNT_BY_AR.get(it.ar) || 0, n));
}
function sizeMeta(label, count) {
  const parts = String(label || "").split("·").map((x) => x.trim()).filter(Boolean);
  /* only a known one-size item loses its size; an item we cannot find in the
     menu keeps whatever the order says, because guessing wrong hides a choice */
  if (count === 1) return parts.filter((p) => !SIZE_WORDS.test(p)).join(" · ");
  return parts.join(" · ");
}
const SIZE_EN = {
  "صغير": "Small", "كبير": "Large", "وسط": "Medium",
  "صغير · 8 قطع": "Small · 8 pcs", "وسط · 16 قطعة": "Medium · 16 pcs", "كبير · 24 قطعة": "Large · 24 pcs",
  "single": "",
};
const TYPE_EN = { delivery: "DELIVERY", pickup: "PICKUP", cafe: "CAFE" };
const PAY_EN = { cash: "Cash on delivery", instapay: "InstaPay transfer" };
const STATUS_EN = {
  new: "Waiting for the branch to accept", accepted: "Accepted",
  preparing: "Being prepared", ready: "Ready", on_way: "On the way",
  done: "Delivered", rejected: "Not accepted", deleted: "Cancelled"
};

export function receiptModel(order, { branches = [], settings = {} } = {}) {
  const branch = branches.find((b) => b.id === order.branchId) || {};
  const when = stamp(order.createdAt) || new Date();
  const items = (order.items || []).map((i) => {
    const ar = i.name || "";
    const isOffer = !!i.isOffer;
    const en = i.en || (i.id && EN_BY_ID.get(i.id)) || EN_BY_AR.get(ar) || "";
    const sizeCount = (i.id && SIZE_COUNT_BY_ID.get(i.id)) || SIZE_COUNT_BY_AR.get(ar) || 0;
    const sizeEn = sizeMeta(i.sizeLabel, sizeCount);
    /* An offer is one line at one price, but the kitchen still has to know what
       to make, so the line carries its pieces and they print as its modifiers. */
    const metaParts = isOffer
      ? (i.parts || []).map((p) => String((p && (p.en || p.ar)) || "").trim()).filter(Boolean)
      : [sizeEn, i.choices, i.extras].map((x) => String(x || "").trim()).filter(Boolean);
    return { qty: Number(i.qty) || 1, en, ar, isOffer, meta: metaParts.join(" · "), metaParts, line: Number(i.line) || 0, noEnglish: !en };
  });
  const subtotal = Number(order.subtotal) || items.reduce((s, i) => s + i.line, 0);
  const total = Number(order.total) || subtotal;
  const delivery = Math.max(0, total - subtotal);
  const instapay = order.payment === "instapay";
  /* cash is not always "on delivery": a pickup order is paid at the counter and
     a cafe order at the table, and a receipt that says "delivery" on a pickup
     reads as a copy of someone else's order */
  const payMethod = instapay ? PAY_EN.instapay
    : order.type === "pickup" ? "Cash on pickup"
    : order.type === "cafe" ? "Cash at the cafe"
    : PAY_EN.cash;
  const payStatus = !instapay
    ? ""
    : !order.proof
      ? "Awaiting transfer"
      : order.status === "new"
        ? "Transfer received · branch checking"
        : "Payment confirmed";
  const date = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Africa/Cairo" }).format(when);
  const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Africa/Cairo" }).format(when);
  return {
    num: order.num,
    branchEn: branch.en || "",
    branchAr: branch.ar || order.branchName || "ڤيتوار",
    branchPhone: branch.phone || "",
    type: TYPE_EN[order.type] || TYPE_EN.pickup,
    isDelivery: order.type === "delivery",
    date, time,
    name: (order.customer && order.customer.name) || "",
    phone: (order.customer && order.customer.phone) || "",
    address: order.type === "delivery" ? (order.customer && order.customer.address) || "" : "",
    cafe: order.type === "delivery" ? (order.customer && order.customer.cafe) || "" : "",
    note: (order.customer && order.customer.note) || "",
    orderNote: order.orderNote || "",
    items, subtotal, delivery, total,
    statusEn: STATUS_EN[order.status] || STATUS_EN.new,
    payMethod,
    payStatus,
    payRef: (order.payRef || "").trim(),
    official: settings.phone || "01022231335",
    branches: branches.filter((b) => b.phone).map((b) => ({ ar: b.ar, en: b.en || "", phone: b.phone })),
  };
}

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* ---------- the document ---------- */
/* One scale, in millimetres where it matters:
   micro 8.5px caps for labels, 10.5px secondary, 12px body, 13px item name,
   30px order number, 19px total. Rules are 1px hairlines with a single 2px
   rule above the total, so the page reads as a document and not a stack. */
const CSS = `
  /* 4mm of paper margin rather than none: with margin:0 the browser's own
     default margins were applied on top of an 80mm-wide body, so the left of
     every line fell off the sheet. The body is now a percentage of whatever the
     printer can actually print, capped at 80mm, so it cannot overflow. */
  @page{size:80mm auto;margin:4mm}
  .vt{width:80mm;background:#fff;color:#000;font-family:Arial,Helvetica,'IBM Plex Sans Arabic',sans-serif;font-size:12.5px;line-height:1.34;direction:ltr;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .vt *{box-sizing:border-box;margin:0;padding:0;background:transparent;border:0;border-radius:0;box-shadow:none;color:inherit;font-weight:inherit;letter-spacing:inherit}
  .vt .page{width:80mm;padding:5mm 4.5mm 6mm;background:#fff;color:#000}
  .vt .page + .page{margin-top:6mm}
  @media print{
    .vt{width:100%!important;max-width:80mm!important;margin:0 auto!important}
    .vt .page{width:100%!important;padding:0 0 4mm;break-after:page;page-break-after:always;break-inside:avoid}
    /* nothing interactive is ever printed */
    .vt button,.vt .no-print{display:none!important}
    .vt .page:last-child{break-after:auto;page-break-after:auto}
    .vt .page + .page{margin-top:0!important}
  }
  /* Heavy and obvious: five sizes, no tracking on labels, no grey, one rule
     weight (2px) everywhere, and black fills for anything that is a stamp. */
  .vt .logo{display:block;width:62mm;height:auto;margin:0 auto}
  .vt .shopline{text-align:center;font-size:11px;font-weight:700;margin-top:1.6mm}
  .vt .bar{display:block;background:#000;color:#fff;text-align:center;font-weight:800;font-size:13px;padding:2mm 0;margin:3.4mm 0 3.6mm}
  .vt .head{display:flex;align-items:flex-end;justify-content:space-between;gap:3mm;margin-bottom:1mm}
  .vt .head .k{font-size:10px;font-weight:700}
  .vt .ord{font-size:34px;font-weight:900;line-height:.92}
  .vt .type{font-size:12px;font-weight:800;background:#000;color:#fff;padding:1.8mm 3mm;white-space:nowrap}
  .vt .meta{display:flex;justify-content:space-between;gap:2mm;margin:2.6mm 0 0}
  .vt .meta div{flex:1}
  .vt .meta .k{font-size:10px;font-weight:700;display:block;margin-bottom:.5mm}
  .vt .meta .v{font-size:12.5px;font-weight:800}
  .vt .addr{margin-top:2.6mm;font-size:12px;font-weight:600;line-height:1.4;direction:rtl;text-align:right}
  .vt .cust{display:flex;justify-content:space-between;gap:3mm;margin-top:2.6mm;font-size:12px}
  .vt .cust b{font-weight:800}
  .vt .hr{border-top:2px solid #000;margin:2.8mm 0}
  .vt .hr--strong{border-top:2px solid #000;margin:2.8mm 0}
  .vt .hr--tear{border-top:1px dashed #000;margin:3mm 0 0}
  .vt table{width:100%;border-collapse:collapse}
  .vt th{text-align:left;font-size:10px;font-weight:800;padding:0 0 1.4mm;border-bottom:2px solid #000}
  .vt td{vertical-align:top;padding:1.9mm 0}
  .vt tr + tr td{border-top:2px solid #000}
  .vt .q{width:10mm;font-weight:800;font-size:12.5px}
  .vt .r{text-align:right;white-space:nowrap;font-weight:700}
  .vt .nm{font-weight:800;font-size:15px;line-height:1.2}
  .vt .nm--ar{direction:rtl;text-align:left;unicode-bidi:plaintext;font-size:14px}
  .vt .ar{font-size:11.5px;font-weight:700;direction:rtl;text-align:left;unicode-bidi:plaintext;margin-top:.4mm}
  .vt .ex{font-size:11px;font-weight:600;margin-top:.7mm;line-height:1.3}
  .vt .ex span{display:inline-block;max-width:100%;vertical-align:top}
  .vt .ex i{font-style:normal;margin:0 1.3mm}
  .vt .row{display:flex;justify-content:space-between;gap:3mm;font-size:12px;font-weight:600}
  .vt .row + .row{margin-top:1mm}
  .vt .total{display:flex;justify-content:space-between;align-items:baseline;gap:3mm}
  .vt .total .k{font-size:13px;font-weight:800}
  .vt .total .v{font-size:24px;font-weight:900}
  .vt .box{border:2px solid #000;padding:2.2mm 2.4mm;margin:3.2mm 0 0}
  .vt .box .k{font-size:10px;font-weight:700;display:block;margin-bottom:.7mm}
  .vt .box b{font-size:13px;font-weight:800;display:block}
  .vt .box .s{font-size:11px;font-weight:800;margin-top:1mm}
  .vt .box .ref{font-size:11px;font-weight:600;margin-top:.5mm}
  .vt .note{border:2px solid #000;padding:2mm 2.2mm;margin:3.2mm 0 0}
  .vt .note .k{font-size:10px;font-weight:700;display:block;margin-bottom:.7mm}
  .vt .note div.t{font-size:12px;font-weight:700;white-space:pre-wrap;word-break:break-word;direction:rtl;text-align:right}
  .vt .status{display:flex;justify-content:space-between;gap:2mm;margin-top:3.2mm}
  .vt .status span{font-size:10px;font-weight:800;background:#000;color:#fff;padding:1.6mm 0;flex:1;text-align:center}
  .vt .sign{margin-top:3.4mm;font-size:10px;font-weight:800}
  .vt .sign i{display:block;border-bottom:2px solid #000;height:0;margin-top:1.8mm}
  .vt .bcwrap{text-align:center;margin:3.6mm 0 1.6mm}
  .vt .bctext{text-align:center;font-size:10px;font-weight:800;letter-spacing:2px}
  .vt .thanks{text-align:center;font-size:13px;font-weight:800;margin-top:3.2mm}
  .vt .sub{text-align:center;font-size:11px;font-weight:600;margin-top:1mm}
  .vt .site{text-align:center;font-size:11px;font-weight:700;margin-top:2mm}
  .vt .foot{margin-top:3.2mm;border-top:2px solid #000;padding-top:1.8mm}
  .vt .foot .row{font-size:10.5px;font-weight:600}
  .vt .fine{text-align:center;font-size:9.5px;font-weight:700;margin-top:2.4mm}
`;

function logoBlock(m) {
  /* Two scripts on one line: in an RTL run the "5" of "5th Settlement" jumps to
     the front and prints as a stray numeral beside the Arabic name. Each side
     is isolated, so the Arabic stays Arabic and the English stays one word. */
  const both = m.branchEn
    ? `<bdi>${esc(m.branchAr)}</bdi> <span class="shopline__dot">·</span> <bdi dir="ltr">${esc(m.branchEn)}</bdi>`
    : `<bdi>${esc(m.branchAr)}</bdi>`;
  return `<img class="logo" src="/assets/wordmark-print-496.png" alt="VITWAR">
    <div class="shopline">${both}</div>`;
}

/* A modifier line mixes a Latin size with Arabic choices, and as one string the
   bidi algorithm flips the separators around ("Large · · نوتيلا"). Each part is
   its own isolated box, so the order on paper is the order in the data. */
function metaLine(i) {
  const parts = i.metaParts || (i.meta ? [i.meta] : []);
  if (!parts.length) return "";
  return `<div class="ex">${parts.map((p, n) => `<span dir="ltr">${n ? "<i>·</i>" : ""}<bdi>${esc(p)}</bdi></span>`).join("")}</div>`;
}

function itemName(i) {
  /* One column, one left edge. The Arabic used to be pushed to the far side of
     the row, so every line looked like two documents sharing a sheet: English
     on the left, a gap, then Arabic against the right edge. It now sits
     directly under its English, same left edge, one step smaller - the pair
     reads as one item, and a line with no English name no longer floats. */
  if (i.en) return `<div class="nm">${esc(i.en)}</div><div class="ar">${esc(i.ar)}</div>`;
  return `<div class="nm nm--ar">${esc(i.ar)}</div>`;
}

function kitchenPage(m) {
  return `
  <section class="page kitchen">
    ${logoBlock(m)}
    <div class="bar">Kitchen Order Ticket</div>
    <div class="head">
      <div><span class="k">Order</span><div class="ord">#${esc(m.num)}</div></div>
      <div class="type">${esc(m.type)}</div>
    </div>
    <div class="meta">
      <div><span class="k">Date</span><span class="v">${esc(m.date)}</span></div>
      <div><span class="k">Time</span><span class="v">${esc(m.time)}</span></div>
      <div><span class="k">Items</span><span class="v">${m.items.reduce((n, i) => n + i.qty, 0)}</span></div>
    </div>
    <div class="bcwrap">${barcodeSvg(String(m.num), { moduleWidth: 0.3, height: 11 })}</div>
    ${(m.name || m.phone) ? `<div class="cust"><b dir="auto">${esc(m.name || "Customer")}</b><span dir="ltr">${esc(m.phone)}</span></div>` : ""}
    ${m.isDelivery && m.address ? `<div class="addr">${esc(m.address)}${m.cafe ? ` · ${esc(m.cafe)}` : ""}</div>` : ""}
    <div class="hr--strong"></div>
    <table>
      <thead><tr><th class="q">Qty</th><th>Item &amp; Customization</th></tr></thead>
      <tbody>
        ${m.items.map((i) => `
          <tr>
            <td class="q">${i.qty}×</td>
            <td>${itemName(i)}${metaLine(i)}</td>
          </tr>`).join("")}
      </tbody>
    </table>
    ${m.orderNote ? `<div class="note"><span class="k">Order Note</span><div class="t">${esc(m.orderNote)}</div></div>` : ""}
    ${m.note ? `<div class="note"><span class="k">Customer Note</span><div class="t">${esc(m.note)}</div></div>` : ""}
    <div class="sign">Signature<i></i></div>
    <div class="foot">
      <div class="row"><span>Branch</span><span dir="ltr">${esc(m.branchPhone || m.official)}</span></div>
      <div class="row"><span>Order online</span><span>vitwar.pages.dev</span></div>
    </div>
  </section>`;
}

function customerPage(m) {
  return `
  <section class="page customer">
    ${logoBlock(m)}
    <div class="head">
      <div><span class="k">Order</span><div class="ord">#${esc(m.num)}</div></div>
      <div class="type">${esc(m.type)}</div>
    </div>
    <div class="meta">
      <div><span class="k">Date</span><span class="v">${esc(m.date)}</span></div>
      <div><span class="k">Time</span><span class="v">${esc(m.time)}</span></div>
    </div>
    ${(m.name || m.phone) ? `<div class="cust"><b dir="auto">${esc(m.name || "Customer")}</b><span dir="ltr">${esc(m.phone)}</span></div>` : ""}
    ${m.isDelivery && m.address ? `<div class="addr">${esc(m.address)}${m.cafe ? ` · ${esc(m.cafe)}` : ""}</div>` : ""}
    <div class="hr"></div>
    <table>
      <thead><tr><th class="q">Qty</th><th>Item</th><th class="r">Total</th></tr></thead>
      <tbody>
        ${m.items.map((i) => `
          <tr>
            <td class="q">${i.qty}×</td>
            <td>${itemName(i)}${metaLine(i)}</td>
            <td class="r"><b>${EG(i.line)}</b></td>
          </tr>`).join("")}
      </tbody>
    </table>
    <div class="hr"></div>
    <div class="row"><span>Subtotal</span><span>${EG(m.subtotal)}</span></div>
    ${m.delivery > 0 ? `<div class="row"><span>Delivery fee</span><span>${EG2(m.delivery)}</span></div>` : ""}
    <div class="hr--strong"></div>
    <div class="total"><span class="k">Total</span><span class="v">${EG(m.total)}</span></div>
    <div class="row" style="margin-top:3.2mm"><span><b>Order status</b></span><span><b>${esc(m.statusEn)}</b></span></div>
    <div class="box">
      <span class="k">Payment method</span>
      <b>${esc(m.payMethod)}</b>
      ${m.payStatus && m.payStatus !== m.payMethod ? `<div class="s">${esc(m.payStatus)}</div>` : ""}
      ${m.payRef ? `<div class="ref">Transfer reference: <span dir="ltr">${esc(m.payRef)}</span></div>` : ""}
    </div>
    <div class="thanks">Thank you for choosing VITWAR!</div>
    <div class="sub">We hope you love your waffle.</div>
    <div class="site">vitwar.pages.dev</div>
    <div class="hr--tear"></div>
    <div class="foot">
      ${m.branches.map((b) => `<div class="row"><span>${esc(b.ar)}</span><span dir="ltr">${esc(b.phone)}</span></div>`).join("")}
      <div class="row"><span>Hotline</span><span dir="ltr">${esc(m.official)}</span></div>
    </div>
    <div class="fine">All prices in Egyptian pounds</div>
  </section>`;
}

export function receiptHtml(order, opts) {
  const o = opts || {};
  const m = receiptModel(order, o);
  const which = o.only || "both";
  const pages = which === "kitchen" ? kitchenPage(m)
    : which === "customer" ? customerPage(m)
    : kitchenPage(m) + customerPage(m);
  return { model: m, css: CSS, html: `<div class="vt">${pages}</div>` };
}

/* The receipt styles are injected once. Without this the page's own stylesheet
   reaches the receipt's class names and paints its surfaces pink. */
export function mountReceiptStyles() {
  if (document.getElementById("vt-receipt-css")) return;
  const st = document.createElement("style");
  st.id = "vt-receipt-css";
  st.textContent = CSS;
  document.head.appendChild(st);
}

/* ---------- overlay ---------- */
export function openReceipt(order, opts) {
  const host = document.getElementById("receiptView");
  if (!host) return;
  const { html, model } = receiptHtml(order, opts || {});
  mountReceiptStyles();

  host.innerHTML = `
    <div class="rcpt__bar">
      <button class="rcpt__btn" id="rcptPrint" type="button">طباعة</button>
      <button class="rcpt__btn" id="rcptSave" type="button">تنزيل صورة</button>
      <button class="rcpt__btn" id="rcptShare" type="button">مشاركة</button>
      <button class="rcpt__x" id="rcptClose" type="button" aria-label="اقفل">✕</button>
    </div>
    <div class="rcpt__scroll"><div class="rcpt__paper" id="rcptPaper">${html}</div></div>`;

  host.classList.add("show");
  host.setAttribute("aria-hidden", "false");
  document.body.classList.add("rcpt-open");

  const close = () => {
    host.classList.remove("show");
    host.setAttribute("aria-hidden", "true");
    document.body.classList.remove("rcpt-open");
  };
  host.querySelector("#rcptClose").onclick = close;
  host.onclick = (e) => { if (e.target === host) close(); };

  const fileName = `vitwar-${model.num}.png`;

  // print: the two pages, nothing else on the sheet
  host.querySelector("#rcptPrint").onclick = () => window.print();

  const toPng = async (node) => {
    const rect = node.getBoundingClientRect();
    const w = Math.ceil(node.scrollWidth || rect.width);
    const h = Math.ceil(node.scrollHeight || rect.height);
    const clone = node.cloneNode(true);
    clone.style.margin = "0";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject width="100%" height="100%">${new XMLSerializer().serializeToString(clone)}</foreignObject></svg>`;
    const img = new Image();
    const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
    const scale = 3;
    const c = document.createElement("canvas");
    c.width = w * scale; c.height = h * scale;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.drawImage(img, 0, 0, w, h);
    return await new Promise((res) => c.toBlob(res, "image/png"));
  };

  const customerNode = () => host.querySelector("#rcptPaper .customer");

  const download = async () => {
    try {
      const blob = await toPng(customerNode());
      if (!blob) throw new Error("no blob");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = fileName;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) {
      window.print();
    }
  };
  host.querySelector("#rcptSave").onclick = download;
  host.querySelector("#rcptShare").onclick = async () => {
    try {
      const blob = await toPng(customerNode());
      const file = new File([blob], fileName, { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: `فاتورة طلب #${model.num} — ڤيتوار` });
        return;
      }
    } catch (e) {}
    download();
  };
}

/* ---------- the invoice: print, and a real PDF ----------
 * The customer copy is the document both actions use, at 80mm. Print goes
 * through a throwaway frame that holds nothing but the invoice and its own
 * stylesheet, so the site's header, footer and pink surfaces cannot reach the
 * paper. PDF is built from the same node: it is drawn once at 3x into a canvas
 * and wrapped in a one-page PDF, so what opens in a reader is the invoice the
 * customer saw, not a second document written by hand.
 */
function invoiceDoc(order, opts) {
  const { html, model } = receiptHtml(order, { ...(opts || {}), only: "customer" });
  return { html, model };
}

export function printInvoice(order, opts) {
  const { html } = invoiceDoc(order, opts);
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;";
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  doc.open();
  doc.write(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8">
    <style>${CSS}
    @page{size:80mm auto;margin:0}
    html,body{margin:0;padding:0;background:#fff}
    .vt{padding:0}
    </style></head><body>${html}</body></html>`);
  doc.close();
  const go = () => {
    try {
      frame.contentWindow.focus();
      frame.contentWindow.print();
    } catch (e) {}
    setTimeout(() => frame.remove(), 60000);
  };
  if (doc.readyState === "complete") setTimeout(go, 250);
  else frame.onload = () => setTimeout(go, 250);
}

/* one page, the picture of the invoice, at its own proportions */
function pdfFromJpeg(bytes, pxW, pxH) {
  const ptW = 80 / 25.4 * 72;                 // 80mm in points
  const ptH = ptW * (pxH / pxW);
  const enc = new TextEncoder();
  const parts = []; let len = 0;
  const push = (x) => { const b = typeof x === "string" ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const offs = {};
  const obj = (n, head, stream) => {
    offs[n] = len;
    push(`${n} 0 obj\n${head}\n`);
    if (stream) { push("stream\n"); push(stream); push("\nendstream\n"); }
    push("endobj\n");
  };
  push("%PDF-1.4\n");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${ptW.toFixed(2)} ${ptH.toFixed(2)}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  obj(4, `<< /Type /XObject /Subtype /Image /Width ${pxW} /Height ${pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>`, bytes);
  const content = `q ${ptW.toFixed(2)} 0 0 ${ptH.toFixed(2)} 0 0 cm /Im0 Do Q`;
  obj(5, `<< /Length ${content.length} >>`, content);
  const xref = len;
  push("xref\n0 6\n0000000000 65535 f \n");
  for (let i = 1; i <= 5; i++) push(String(offs[i]).padStart(10, "0") + " 00000 n \n");
  push(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: "application/pdf" });
}

export async function saveInvoicePdf(order, opts) {
  const { html, model } = invoiceDoc(order, opts);
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;left:-10000px;top:0;background:#fff;width:80mm;";
  box.innerHTML = html;
  document.body.appendChild(box);
  const node = box.querySelector(".vt") || box;
  try {
    /* a picture referenced by URL does not load inside the drawn SVG, so the
       logo came out as its alt text; inline every image first */
    for (const img of Array.from(node.querySelectorAll("img"))) {
      const src = img.getAttribute("src") || "";
      if (!src || src.startsWith("data:")) continue;
      try {
        const r = await fetch(src, { cache: "force-cache" });
        const b = await r.blob();
        const data = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); });
        img.setAttribute("src", String(data));
      } catch (e) { img.remove(); }
    }
    const w = Math.ceil(node.scrollWidth || 302);
    const h = Math.ceil(node.scrollHeight || 600);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">`
      + `<foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml">`
      + `<style>${CSS}</style>${new XMLSerializer().serializeToString(node)}</div></foreignObject></svg>`;
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); });
    const scale = 3;
    const c = document.createElement("canvas");
    c.width = Math.round(w * scale); c.height = Math.round(h * scale);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.92));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const pdf = pdfFromJpeg(bytes, c.width, c.height);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(pdf);
    a.download = `vitwar-${model.num}.pdf`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    return true;
  } finally {
    box.remove();
  }
}
