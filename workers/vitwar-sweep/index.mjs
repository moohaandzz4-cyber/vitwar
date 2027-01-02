/* vitwar-sweep — the backstop for order notifications.
 * The site fires order_new and order_status itself and claims each send on the
 * order. What it cannot cover is a phone that was offline, a tab closed mid
 * request, or a request that died before it reached the server. This worker
 * finds those orders and sends the missing notification.
 *   new     an order created in the last hour with no pushedNewAt
 *   status  an order whose status moved in the last hour and whose pushedStatus
 *           does not match the status it is in now
 * The claim is the same compare-and-set the API uses, so the worker and the
 * page can never both send the same one.
 */
const PROJECT = "vitwar-egypt";
const FS = "https://firestore.googleapis.com/v1/projects/" + PROJECT + "/databases/(default)/documents";
const COLLECTION = "vitwar_devices";
/* the app's channels, matched with the apps build */
const CH_ORDERS = "vitwar_orders_v5";
const CH_CHAT = "vitwar_chat_v5";
const CH_UPDATE = "vitwar_update_v4";
/* the app that a device is running. A customer app signed in with a staff
   account is still a customer app: it must never show a staff order alert. */
const CUSTOMER_APP = "android-customer";
const WINDOW_SECONDS = 3600;
const MAX_DEVICES = 2000;
const BATCH = 20;

const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json; charset=utf-8" } });
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const enc = new TextEncoder();

function pemToDer(pem) {
  const body = String(pem).replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const raw = atob(body);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out.buffer;
}

async function accessToken(sa, scope) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claim = b64url(enc.encode(JSON.stringify({ iss: sa.client_email, scope, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })));
  const key = await crypto.subtle.importKey("pkcs8", pemToDer(sa.private_key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(header + "." + claim));
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: header + "." + claim + "." + b64url(sig) }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error("token: " + (j.error_description || j.error || r.status));
  return j.access_token;
}

const V = { s: (v) => ({ stringValue: String(v) }), ts: (ms) => ({ timestampValue: new Date(ms).toISOString() }) };

function parseDoc(d) {
  const f = d.fields || {};
  const val = (x) => {
    if (!x) return null;
    if (x.stringValue !== undefined) return x.stringValue;
    if (x.integerValue !== undefined) return Number(x.integerValue);
    if (x.booleanValue !== undefined) return x.booleanValue;
    if (x.timestampValue !== undefined) return x.timestampValue;
    if (x.arrayValue) return (x.arrayValue.values || []).map(val);
    return null;
  };
  const out = { id: d.name.split("/").pop(), updateTime: d.updateTime };
  for (const k of Object.keys(f)) out[k] = val(f[k]);
  return out;
}

async function runQuery(token, structuredQuery) {
  const r = await fetch(FS + ":runQuery", { method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json" }, body: JSON.stringify({ structuredQuery }) });
  const rows = await r.json();
  if (!Array.isArray(rows)) throw new Error("query: " + JSON.stringify(rows).slice(0, 200));
  return rows.filter((x) => x.document).map((x) => parseDoc(x.document));
}

async function claimFields(token, id, fields, updateTime) {
  const mask = Object.keys(fields).map((f) => "updateMask.fieldPaths=" + encodeURIComponent(f)).join("&");
  const q = mask + "&currentDocument.updateTime=" + encodeURIComponent(updateTime);
  const r = await fetch(FS + "/vitwar_orders/" + encodeURIComponent(id) + "?" + q, {
    method: "PATCH", headers: { authorization: "Bearer " + token, "content-type": "application/json" }, body: JSON.stringify({ fields }),
  });
  return r.ok;
}

async function getDoc(token, path) {
  const r = await fetch(FS + "/" + path, { headers: { authorization: "Bearer " + token } });
  if (!r.ok) return null;
  return parseDoc(await r.json());
}

async function claim(token, id, field, value, updateTime) {
  const q = "updateMask.fieldPaths=" + encodeURIComponent(field) + "&currentDocument.updateTime=" + encodeURIComponent(updateTime);
  const r = await fetch(FS + "/vitwar_orders/" + encodeURIComponent(id) + "?" + q, {
    method: "PATCH", headers: { authorization: "Bearer " + token, "content-type": "application/json" }, body: JSON.stringify({ fields: { [field]: value } }),
  });
  return r.ok;
}

async function devices(token) {
  const r = await fetch(FS + "/" + COLLECTION + "?pageSize=300", { headers: { authorization: "Bearer " + token } });
  const j = await r.json();
  return (j.documents || []).map(parseDoc).filter((d) => d.token).slice(0, MAX_DEVICES);
}

async function fcm(token, payload) {
  const r = await fetch("https://fcm.googleapis.com/v1/projects/" + PROJECT + "/messages:send", {
    method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json" }, body: JSON.stringify({ message: payload }),
  });
  return { ok: r.ok };
}

/* a plain JS value back into the shape the REST API writes. Only what an order
   carries is handled: strings, numbers, booleans, arrays and maps. */
function toVal(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === "string") return { stringValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === "boolean") return { booleanValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toVal) } };
  if (typeof v === "object") {
    const fields = {};
    for (const k of Object.keys(v)) fields[k] = toVal(v[k]);
    return { mapValue: { fields } };
  }
  return { nullValue: null };
}

/* the small icon in the shade, from the apps' own drawables: the payload has
   to name it or Android draws the manifest default */
let lastIcons = {};
const ICON_KIND = { chat: "ic_n_chat", order_new: "ic_n_order_new", order_delete: "ic_n_order_delete", branch_closed: "ic_n_branch_closed", app_update: "ic_n_app_update" };
const ICON_STATUS = { accepted: "ic_n_accepted", preparing: "ic_n_preparing", ready: "ic_n_ready", on_way: "ic_n_on_way", onway: "ic_n_on_way", done: "ic_n_done", delivered: "ic_n_done", rejected: "ic_n_rejected", canceled: "ic_n_rejected", cancelled: "ic_n_rejected", refused: "ic_n_rejected" };
function iconFor(kind, status) {
  const k = String(kind || "").trim().toLowerCase();
  if (k === "order_status") return ICON_STATUS[String(status || "").trim().toLowerCase()] || "ic_n_order_new";
  return ICON_KIND[k] || "ic_n_broadcast";
}

const dataOf = (kind, o, status) => ({ kind, orderId: o.id, num: String(o.num || ""), status, route: "track" });

/* The words, and the channel they land on. A data-only message is drawn by the
   app, and until the app draws one the phone shows the app's name alone - the
   same reason /api/push carries a notification block on every kind. */
const STATUS_AR = { new: "طلب جديد", accepted: "تم القبول", preparing: "بيتجهّز", ready: "جاهز", on_way: "في الطريق", done: "تم التسليم", rejected: "مرفوض" };
const TYPE_AR = { delivery: "توصيل", pickup: "استلام", cafe: "كافيه" };
/* quantity, name and size for each line, three at most, then a count */
function itemsLine(items) {
  const list = Array.isArray(items) ? items.filter(Boolean) : [];
  const parts = list.slice(0, 3).map((it) => {
    const qty = Number(it.qty || 1) || 1;
    const name = String(it.name || "").trim();
    const size = String(it.sizeLabel || "").trim();
    const sizeCount = Number(it.sizeCount || 0);
    const chosen = Array.isArray(it.choiceItems) && it.choiceItems.length
      ? it.choiceItems.map((c) => String((c && c.n) || "").trim()).filter(Boolean).join(" · ")
      : String(it.choices || "").trim();
    const bits = [];
    if (size && sizeCount !== 1) bits.push(size);
    if (chosen) bits.push(chosen);
    return name ? qty + "× " + name + (bits.length ? " (" + bits.join(" · ") + ")" : "") : "";
  }).filter(Boolean);
  const more = list.length - parts.length;
  return parts.join("، ") + (more > 0 ? " +" + more : "");
}
function noteOf(kind, o, status) {
  if (kind === "order_status") return { title: "ڤيتوار", body: "طلب #" + String(o.num || "") + " — " + (STATUS_AR[status] || status), icon: iconFor("order_status", status) };
  const t = TYPE_AR[String(o.type || "")] || "";
  const what = itemsLine(o.items);
  return { title: "ڤيتوار", body: "طلب " + (t ? t + " " : "") + "#" + String(o.num || "") + (what ? " — " + what : "") + " — " + Number(o.total || 0) + " ج.م", icon: iconFor("order_new") };
}

async function sendTo(token, list, data, note) {
  let sent = 0, failed = 0;
  lastIcons[String((data && data.kind) || "")] = String((note && note.icon) || iconFor(data && data.kind, data && data.status));
  const n = note || {};
  const msg = (d) => ({
    token: d.token,
    data,
    android: {
      priority: "high",
      ttl: "3600s",
      notification: { channel_id: n.channel || CH_ORDERS, sound: "default", notification_priority: "PRIORITY_HIGH", icon: String(n.icon || iconFor(data && data.kind, data && data.status)) },
    },
    webpush: { headers: { Urgency: "high", TTL: "3600" } },
    notification: { title: String(n.title || "ڤيتوار"), body: String(n.body || "عندك جديد في ڤيتوار") },
  });
  for (let i = 0; i < list.length; i += BATCH) {
    const res = await Promise.all(list.slice(i, i + BATCH).map((d) => fcm(token, msg(d))));
    for (const r of res) { if (r.ok) sent++; else failed++; }
  }
  return { sent, failed };
}

async function sweep(env) {
  const sa = JSON.parse(env.FIREBASE_SA);
  const token = await accessToken(sa, "https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging");
  const sinceMs = Date.now() - WINDOW_SECONDS * 1000;
  const out = { new: 0, status: 0, sent: 0, failed: 0, scanned: 0 };
  const devs = await devices(token);

  const fresh = await runQuery(token, {
    from: [{ collectionId: "vitwar_orders" }],
    where: { fieldFilter: { field: { fieldPath: "createdAt" }, op: "GREATER_THAN_OR_EQUAL", value: V.ts(sinceMs) } },
    orderBy: [{ field: { fieldPath: "createdAt" }, direction: "DESCENDING" }],
    limit: 100,
  });
  out.scanned += fresh.length;

  /* ---- auto-accept: an order nobody answered inside the owner's window is
     accepted by the shop, exactly as a manual accept would leave it. The claim
     is a compare-and-set on updateTime, so this worker, a second copy of it and
     a branch panel can never accept the same order twice. */
  out.accepted = 0;
  let autoSec = 60;
  try {
    const st = await getDoc(token, "vitwar_settings/app");
    const raw = st && st.autoAcceptSec;
    autoSec = (raw === undefined || raw === null || raw === "") ? 60 : Math.max(0, Math.min(900, Number(raw) || 0));
  } catch (e) { autoSec = 60; }
  out.autoSec = autoSec;
  if (autoSec > 0) {
    for (const o of fresh) {
      if (String(o.status || "") !== "new") continue;
      const born = Date.parse(String(o.createdAt || "")) || 0;
      if (!born || Date.now() - born < autoSec * 1000) continue;
      const history = [...(o.history || []), { status: "accepted", at: Date.now() }];
      const ok = await claimFields(token, o.id, {
        status: { stringValue: "accepted" },
        seen: { booleanValue: true },
        updatedAt: { timestampValue: new Date().toISOString() },
        history: toVal(history),
      }, o.updateTime);
      if (!ok) continue;
      o.status = "accepted";        /* the status pass below sees it and pushes */
      o.pushedStatus = "";
      out.accepted++;
    }
  }

  for (const o of fresh) {
    if (o.pushedNewAt) continue;
    const branchId = String(o.branchId || "");
    const targets = devs.filter((d) => (d.role === "admin" || d.role === "owner")
      && String(d.platform || "") !== CUSTOMER_APP
      && (!d.branchId || d.branchId === "all" || d.branchId === branchId));
    if (!targets.length) continue;
    if (!(await claim(token, o.id, "pushedNewAt", V.ts(Date.now()), o.updateTime))) continue;
    const r = await sendTo(token, targets, dataOf("order_new", o, String(o.status || "new")), { ...noteOf("order_new", o, ""), channel: CH_ORDERS });
    out.new++; out.sent += r.sent; out.failed += r.failed;
  }

  const moved = await runQuery(token, {
    from: [{ collectionId: "vitwar_orders" }],
    where: { fieldFilter: { field: { fieldPath: "updatedAt" }, op: "GREATER_THAN_OR_EQUAL", value: V.ts(sinceMs) } },
    orderBy: [{ field: { fieldPath: "updatedAt" }, direction: "DESCENDING" }],
    limit: 100,
  });
  out.scanned += moved.length;
  for (const o of moved) {
    const status = String(o.status || "");
    if (!status || String(o.pushedStatus || "") === status) continue;
    /* the customer's own phones, whatever app they run: a status update is
       theirs, and a staff app on the same account is not the customer */
    const targets = devs.filter((d) => {
      if (String(d.uid || "") !== String(o.customerUid || "")) return false;
      const p = String(d.platform || "");
      return !(p === "android-admin" || p === "android-owner"
        || (p === "android" && (d.role === "admin" || d.role === "owner")));
    });
    if (!targets.length) continue;
    if (!(await claim(token, o.id, "pushedStatus", V.s(status), o.updateTime))) continue;
    const r = await sendTo(token, targets, dataOf("order_status", o, status), { ...noteOf("order_status", o, status), channel: CH_ORDERS });
    out.status++; out.sent += r.sent; out.failed += r.failed;
  }
  out.icons = lastIcons;
  return out;
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(sweep(env).then((r) => console.log("sweep " + JSON.stringify(r))).catch((e) => console.error("sweep failed: " + e.message)));
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/run" && request.method === "POST") {
      const key = request.headers.get("x-cron-key") || "";
      if (!env.CRON_KEY || key !== env.CRON_KEY) return json({ error: "forbidden" }, 403);
      try { return json(await sweep(env)); } catch (e) { return json({ error: e.message }, 500); }
    }
    return json({ service: "vitwar-sweep", project: PROJECT });
  },
};
