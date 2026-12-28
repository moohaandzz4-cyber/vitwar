// Vitwar — the customer book the owner works from.
// One row per person: records are stored one per uid (so the rules let a customer
// write only their own), and this module folds guests and accounts that share a
// phone number into a single row for the owner.
//
// Nothing here invents data. A field that was never given stays empty.

const digits = (p) => String(p || "").replace(/\D/g, "");
export const phoneKey = (p) => {
  const d = digits(p);
  return d.length > 9 ? d.slice(-9) : d;
};
const asDate = (v) => {
  if (!v) return null;
  if (v.toDate) return v.toDate();
  const d = new Date(v);
  return isNaN(d) ? null : d;
};
const arNum = (n) => Number(n || 0).toLocaleString("en-US");
const fmtDate = (d) => d ? d.toLocaleDateString("ar-EG", { day: "numeric", month: "short", year: "numeric" }) : "";
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* ---------------- grouping ---------------- */
export function groupCustomers(docs) {
  const map = new Map();
  for (const d of docs || []) {
    if (!d) continue;
    const key = phoneKey(d.phone) || "uid:" + d.id;
    const row = map.get(key);
    const name = String(d.name || "").trim();
    const phone = String(d.phone || "").trim();
    const email = String(d.email || "").trim();
    /* orderCount is the counter now; older records still carry it as orders */
    const orders = Number(d.orderCount != null ? d.orderCount : d.orders) || 0;
    const spent = Number(d.spent) || 0;
    const last = asDate(d.lastOrderAt);
    const first = asDate(d.firstSeen) || asDate(d.createdAt);
    const branch = d.lastBranchName || d.lastBranch || "";
    if (!row) {
      map.set(key, {
        key, name, phone, email, orders, spent, last, first, branch,
        accounts: d.account ? 1 : 0, sources: 1
      });
      continue;
    }
    row.orders += orders;
    row.spent += spent;
    row.accounts += d.account ? 1 : 0;
    row.sources += 1;
    if (last && (!row.last || last > row.last)) { row.last = last; row.branch = branch || row.branch; }
    if (first && (!row.first || first < row.first)) row.first = first;
    if (!row.name && name) row.name = name;
    if (!row.phone && phone) row.phone = phone;
    if (!row.email && email) row.email = email;
  }
  const rows = [...map.values()];
  rows.sort((a, b) => {
    const at = a.last ? a.last.getTime() : -1;
    const bt = b.last ? b.last.getTime() : -1;
    if (bt !== at) return bt - at;
    return (b.first ? b.first.getTime() : 0) - (a.first ? a.first.getTime() : 0);
  });
  return rows;
}

export function filterCustomers(rows, q) {
  const s = String(q || "").trim().toLowerCase();
  if (!s) return rows;
  const sd = digits(s);
  return rows.filter((r) =>
    String(r.name || "").toLowerCase().includes(s) ||
    String(r.email || "").toLowerCase().includes(s) ||
    (sd && digits(r.phone).includes(sd))
  );
}

/* ---------------- rendering ---------------- */
export function customerRowsHtml(rows) {
  if (!rows.length) {
    return `<div class="cust__empty">مفيش عميل بالاسم أو الرقم ده.</div>`;
  }
  return rows.map((r) => {
    const tel = digits(r.phone);
    const meta = [
      r.orders ? `${arNum(r.orders)} طلب` : "من غير طلبات",
      r.spent ? `${arNum(r.spent)} ج.م` : "",
      r.branch ? esc(r.branch) : ""
    ].filter(Boolean).join(" · ");
    return `<div class="cust__row">
      <div class="cust__main">
        <b>${esc(r.name) || "من غير اسم"}</b>
        <span class="cust__meta">${meta}</span>
        ${r.last ? `<span class="cust__meta">آخر طلب: ${fmtDate(r.last)}</span>` : (r.first ? `<span class="cust__meta">اتسجّل: ${fmtDate(r.first)}</span>` : "")}
      </div>
      <div class="cust__side">
        ${tel ? `<a class="cust__tel" href="tel:${esc(tel)}" dir="ltr">${esc(tel)}</a>` : `<span class="cust__tel cust__tel--none">من غير رقم</span>`}
        ${r.accounts ? `<span class="cust__tag">حساب</span>` : `<span class="cust__tag cust__tag--guest">زائر</span>`}
      </div>
    </div>`;
  }).join("");
}

/* ---------------- CSV / Excel ---------------- */
const HEAD = ["الاسم", "الموبايل", "الإيميل", "عدد الطلبات", "إجمالي المصروف", "أول مرة", "آخر طلب", "الفرع"];

function tableRows(rows) {
  return rows.map((r) => [
    r.name || "", r.phone || "", r.email || "",
    r.orders || 0, r.spent || 0,
    r.first ? fmtDate(r.first) : "", r.last ? fmtDate(r.last) : "", r.branch || ""
  ]);
}

export function toCsv(rows) {
  const q = (v) => {
    const s = String(v == null ? "" : v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [HEAD, ...tableRows(rows)].map((r) => r.map(q).join(","));
  return "\ufeff" + lines.join("\r\n") + "\r\n";
}

/* A real .xlsx, written by hand: a zip of the four XML parts Excel needs.
   Stored (uncompressed) entries are valid zip, so no deflate library is needed. */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function zipStore(files) {
  const enc = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  const u16 = (v) => [v & 255, (v >>> 8) & 255];
  const u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = typeof f.data === "string" ? enc.encode(f.data) : f.data;
    const crc = crc32(data);
    const local = [...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0),
      ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0)];
    parts.push(new Uint8Array(local), name, data);
    central.push({ name, crc, size: data.length, offset });
    offset += local.length + name.length + data.length;
  }
  const cdStart = offset;
  let cdSize = 0;
  for (const e of central) {
    const head = [...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0),
      ...u32(e.crc), ...u32(e.size), ...u32(e.size), ...u16(e.name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0),
      ...u32(0), ...u32(e.offset)];
    parts.push(new Uint8Array(head), e.name);
    cdSize += head.length + e.name.length;
  }
  parts.push(new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(central.length), ...u16(central.length),
    ...u32(cdSize), ...u32(cdStart), ...u16(0)]));
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

const xmlEsc = (s) => String(s == null ? "" : s)
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
  .replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c]));

export function toXlsx(rows, sheetName = "العملاء") {
  const cols = ["A", "B", "C", "D", "E", "F", "G", "H"];
  const cell = (v, ref) => {
    if (typeof v === "number" && isFinite(v)) return `<c r="${ref}"><v>${v}</v></c>`;
    return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
  };
  const line = (vals, i) => `<row r="${i}">` + vals.map((v, j) => cell(v, cols[j] + i)).join("") + `</row>`;
  const body = [HEAD, ...tableRows(rows)].map((vals, i) => line(vals, i + 1)).join("");
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>
<col min="1" max="1" width="26" customWidth="1"/><col min="2" max="2" width="16" customWidth="1"/>
<col min="3" max="3" width="26" customWidth="1"/><col min="4" max="4" width="12" customWidth="1"/>
<col min="5" max="5" width="16" customWidth="1"/><col min="6" max="8" width="16" customWidth="1"/></cols>
<sheetData>${body}</sheetData></worksheet>`;
  const files = [
    { name: "[Content_Types].xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>` },
    { name: "_rels/.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>` },
    { name: "xl/workbook.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="${xmlEsc(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>` },
    { name: "xl/worksheets/sheet1.xml", data: sheet }
  ];
  return zipStore(files);
}

/* ---------------- VCF ---------------- */
export function toVcf(rows) {
  const crlf = (s) => String(s || "").replace(/\r?\n/g, " ");
  const out = [];
  for (const r of rows) {
    const name = crlf(r.name).trim();
    const tel = digits(r.phone);
    if (!name && !tel) continue;
    const intl = tel.startsWith("0") ? "+20" + tel.slice(1) : tel;
    out.push("BEGIN:VCARD", "VERSION:3.0");
    out.push(`FN;CHARSET=UTF-8:${name || tel}`);
    out.push(`N;CHARSET=UTF-8:${name || ""};;;;`);
    if (tel) out.push(`TEL;TYPE=CELL:${intl}`);
    if (r.email) out.push(`EMAIL;TYPE=INTERNET:${crlf(r.email)}`);
    if (r.branch || r.orders) out.push(`NOTE;CHARSET=UTF-8:${crlf([r.orders ? r.orders + " طلب" : "", r.spent ? r.spent + " ج.م" : "", r.branch].filter(Boolean).join(" · "))}`);
    out.push("END:VCARD");
  }
  return out.join("\r\n") + "\r\n";
}

/* ---------------- PDF ----------------
   Arabic cannot be written into a PDF by hand without embedding a shaped font,
   so each page is drawn by the browser (which does shape Arabic correctly) and
   wrapped as a JPEG inside a minimal PDF. Text stays sharp at 150dpi and the
   file opens in any reader. */
const A4 = { w: 595.28, h: 841.89 };
const PX = { w: 1240, h: 1754 }; // A4 at ~150dpi

function wrapJpegPdf(pages) {
  const enc = new TextEncoder();
  const chunks = [];
  let len = 0;
  const offsets = {};
  const push = (u) => { chunks.push(u); len += u.length; };
  const put = (s) => push(typeof s === "string" ? enc.encode(s) : s);
  const obj = (n, body, stream) => {
    offsets[n] = len;
    put(`${n} 0 obj\n${body}\n`);
    if (stream) { put("stream\n"); put(stream); put("\nendstream\n"); }
    put("endobj\n");
  };
  const n = pages.length;
  const pageIds = pages.map((_, i) => 3 + i * 3);
  put("%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, `<< /Type /Pages /Count ${n} /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] >>`);
  pages.forEach((pg, i) => {
    const pageId = 3 + i * 3, contentId = pageId + 1, imageId = pageId + 2;
    obj(pageId, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.w} ${A4.h}] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`);
    const content = `q\n${A4.w} 0 0 ${A4.h} 0 0 cm\n/Im0 Do\nQ\n`;
    obj(contentId, `<< /Length ${content.length} >>`, content);
    offsets[imageId] = len;
    put(`${imageId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pg.w} /Height ${pg.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pg.bytes.length} >>\nstream\n`);
    push(pg.bytes);
    put("\nendstream\nendobj\n");
  });
  const xref = len;
  let x = `xref\n0 ${3 + n * 3}\n0000000000 65535 f \n`;
  for (let id = 1; id < 3 + n * 3; id++) x += String(offsets[id] || 0).padStart(10, "0") + " 00000 n \n";
  put(x);
  put(`trailer\n<< /Size ${3 + n * 3} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(len);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

async function jpegBytes(canvas) {
  const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.92));
  return new Uint8Array(await blob.arrayBuffer());
}

export async function toPdf(rows, meta = {}) {
  const fontStack = '"IBM Plex Sans Arabic","Segoe UI",Arial,sans-serif';
  try { await document.fonts.ready; } catch {}
  const perPage = 26;
  const pagesCount = Math.max(1, Math.ceil(rows.length / perPage));
  const pages = [];
  const title = meta.title || "عملاء ڤيتوار";
  const stamp = new Date().toLocaleString("ar-EG", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
  for (let p = 0; p < pagesCount; p++) {
    const canvas = document.createElement("canvas");
    canvas.width = PX.w; canvas.height = PX.h;
    const c = canvas.getContext("2d");
    c.fillStyle = "#fff"; c.fillRect(0, 0, PX.w, PX.h);
    c.direction = "rtl"; c.textBaseline = "middle";
    const R = PX.w - 70; // right edge
    // header
    c.fillStyle = "#4B0919"; c.font = `700 40px ${fontStack}`; c.textAlign = "right";
    c.fillText(title, R, 78);
    c.fillStyle = "#6b6b6b"; c.font = `400 20px ${fontStack}`;
    c.fillText(`${rows.length} عميل · ${stamp}`, R, 122);
    if (pagesCount > 1) { c.textAlign = "left"; c.fillText(`صفحة ${p + 1} من ${pagesCount}`, 70, 122); }
    c.strokeStyle = "#4B0919"; c.lineWidth = 2;
    c.beginPath(); c.moveTo(70, 150); c.lineTo(R, 150); c.stroke();
    // column x (from right): name, phone, orders, spent, last, branch
    const cols = [R, R - 430, R - 640, R - 770, R - 930, R - 1120];
    const heads = ["الاسم", "الموبايل", "طلبات", "المصروف", "آخر طلب", "الفرع"];
    c.fillStyle = "#4B0919"; c.font = `700 20px ${fontStack}`; c.textAlign = "right";
    heads.forEach((h, i) => c.fillText(h, cols[i], 182));
    c.strokeStyle = "#d9cfd2"; c.lineWidth = 1;
    c.beginPath(); c.moveTo(70, 202); c.lineTo(R, 202); c.stroke();
    const slice = rows.slice(p * perPage, (p + 1) * perPage);
    let y = 238;
    slice.forEach((r, i) => {
      if (i % 2 === 1) { c.fillStyle = "#faf6f2"; c.fillRect(64, y - 20, R - 64 + 6, 44); }
      c.fillStyle = "#111"; c.font = `600 20px ${fontStack}`; c.textAlign = "right";
      c.fillText(clip(c, r.name || "من غير اسم", 400), cols[0], y);
      c.font = `400 19px ${fontStack}`;
      c.direction = "ltr"; c.textAlign = "left";
      c.fillText(r.phone || "—", cols[1] - 150, y);
      c.direction = "rtl"; c.textAlign = "right";
      c.fillText(String(r.orders || 0), cols[2], y);
      c.fillText(r.spent ? arNum(r.spent) + " ج.م" : "—", cols[3], y);
      c.font = `400 17px ${fontStack}`; c.fillStyle = "#555";
      c.fillText(r.last ? fmtDate(r.last) : "—", cols[4], y);
      c.fillText(clip(c, r.branch || "—", 170), cols[5], y);
      y += 44;
    });
    pages.push({ bytes: await jpegBytes(canvas), w: PX.w, h: PX.h });
  }
  return wrapJpegPdf(pages);
}

function clip(c, text, max) {
  let s = String(text || "");
  if (c.measureText(s).width <= max) return s;
  while (s.length > 1 && c.measureText(s + "…").width > max) s = s.slice(0, -1);
  return s + "…";
}

/* ---------------- download ---------------- */
export function saveBlob(name, data, type) {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
