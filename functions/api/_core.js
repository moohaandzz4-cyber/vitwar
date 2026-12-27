/* Shared helpers for the API routes.
   The numbers and the words for a branch's report are built here, on the
   server, so the phone never has to know how a pound is written or how a day
   is counted. One place for the money format means the daily message and the
   monthly message can never disagree. */

export const PROJECT = "mohand-e526f";
export const API_KEY = "AIzaSyB3NB597qrc-dV4Em0-iJ0fsM--OHxs6wc";
export const TZ = "Africa/Cairo";

export function json(o, s = 200) {
  return new Response(JSON.stringify(o), {
    status: s,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

/* 1,240 or 1,240.50: commas always, cents only when there are cents. */
export function egp(n) {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  const sign = v < 0 ? "-" : "";
  const a = Math.abs(v);
  const whole = Math.floor(a);
  const cents = Math.round((a - whole) * 100);
  const head = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return sign + (cents ? head + "." + String(cents).padStart(2, "0") : head);
}

const dtf = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ, hour12: false,
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit",
});

/* The clock on the wall in Cairo, whatever timezone the server thinks it is in. */
export function cairo(ms) {
  const p = {};
  for (const x of dtf.formatToParts(new Date(ms))) p[x.type] = x.value;
  return { y: +p.year, m: +p.month, d: +p.day, hh: +p.hour % 24, mm: +p.minute, ss: +p.second };
}

function offsetAt(ms) {
  const p = cairo(ms);
  return Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm, p.ss) - ms;
}

/* The instant Cairo's midnight began on a Cairo date. Egypt moves its clocks
   twice a year, so the offset is measured at that date, never assumed. */
export function cairoMidnight(y, m, d) {
  const guess = Date.UTC(y, m - 1, d, 0, 0, 0);
  const first = guess - offsetAt(guess);
  return guess - offsetAt(first);
}

export const MONTHS_AR = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
  "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];

/* 27/12 - the day the way it is written and spoken here. */
export const dayLabel = (p) => p.d + "/" + p.m;

/* "انستاباي 840 · كاش 400 · طريقة تانية 60": InstaPay first, then cash, and
   only the buckets that actually carry money. */
export function splitText(b) {
  const parts = [];
  if (b.instapay) parts.push("انستاباي " + egp(b.instapay));
  if (b.cash) parts.push("كاش " + egp(b.cash));
  if (b.other) parts.push("طريقة تانية " + egp(b.other));
  return parts.join(" · ");
}

/* " · مرفوض 3 بـ 250 ج.م", and nothing at all when nothing was rejected: a
   clean day reads clean instead of showing a zero. */
export function rejectedText(n, v) {
  return n ? " · مرفوض " + n + " بـ " + egp(v) + " ج.م" : "";
}

/* Which pocket the money went into. The order carries the method it was placed
   with; anything unrecognised is still money, just not a known method. */
export function methodBucket(o) {
  const raw = String((o && (o.paymentMethodId || o.payment)) || "").trim().toLowerCase();
  if (!raw) return "other";
  if (raw === "cash" || raw === "cod" || raw.indexOf("كاش") > -1) return "cash";
  if (raw.indexOf("instapay") > -1 || raw.indexOf("انستا") > -1) return "instapay";
  return "other";
}

/* ---------- the service account ----------
   Held as a Pages secret (FCM_SERVICE_ACCOUNT), server-side only: it is read
   here, inside the function, and never sent to a browser. It is the same
   credential the rules releases and the Firestore reads use, so there is one
   key to rotate and one place to revoke. */

export function serviceAccount(env) {
  const raw = String((env && (env.FCM_SERVICE_ACCOUNT || env.FIREBASE_SERVICE_ACCOUNT)) || "").trim();
  if (!raw) return null;
  const cands = [raw];
  try { cands.push(atob(raw)); } catch (e) {}
  for (const c of cands) {
    try { const j = JSON.parse(c); if (j && j.client_email && j.private_key) return j; } catch (e) {}
  }
  return null;
}

const b64u = (bytes) => {
  let s = "";
  const b = new Uint8Array(bytes);
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

let tokenCache = { key: "", until: 0, token: "" };

/* One OAuth token per worker instance, minted from the private key with Web
   Crypto: no library, no npm dependency, nothing to keep in sync. */
export async function accessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  if (tokenCache.key === sa.client_email && tokenCache.until - 60 > now) return tokenCache.token;
  const head = b64u(new TextEncoder().encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claim = b64u(new TextEncoder().encode(JSON.stringify({
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/cloud-platform",
    aud: "https://oauth2.googleapis.com/token",
    iat: now, exp: now + 3600,
  })));
  const pem = String(sa.private_key).replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const bin = atob(pem);
  const der = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) der[i] = bin.charCodeAt(i);
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(head + "." + claim));
  const assertion = head + "." + claim + "." + b64u(sig);
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  if (!r.ok) throw new Error("sa-token-" + r.status);
  const j = await r.json();
  tokenCache = { key: sa.client_email, until: now + (Number(j.expires_in) || 3600), token: j.access_token };
  return j.access_token;
}

/* Who is asking. Verified with Firebase, never decoded here: an unverified
   token is just text with a name on it. */
export async function whoIs(idToken) {
  const r = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + API_KEY, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ idToken }),
  });
  if (!r.ok) return null;
  const j = await r.json().catch(() => ({}));
  const u = (j.users || [])[0];
  return u ? { uid: u.localId, email: u.email || "" } : null;
}

/* Firestore values, written the way the REST API wants them. */
export const V = {
  s: (v) => ({ stringValue: String(v == null ? "" : v) }),
  n: (v) => ({ integerValue: String(Math.round(Number(v) || 0)) }),
  b: (v) => ({ booleanValue: !!v }),
  ts: (ms) => ({ timestampValue: new Date(ms).toISOString() }),
};

export async function saGet(sa, path) {
  const at = await accessToken(sa);
  const r = await fetch("https://firestore.googleapis.com/v1/projects/" + PROJECT + "/databases/(default)/documents/" + path, {
    headers: { authorization: "Bearer " + at },
  });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("fs-get-" + r.status);
  const d = await r.json();
  const out = { id: String(d.name || "").split("/").pop(), updateTime: d.updateTime };
  for (const k of Object.keys(d.fields || {})) out[k] = valueOf(d.fields[k]);
  return out;
}

export function valueOf(v) {
  if (!v || typeof v !== "object") return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("booleanValue" in v) return !!v.booleanValue;
  if ("timestampValue" in v) return Date.parse(v.timestampValue);
  if ("nullValue" in v) return null;
  if ("mapValue" in v) { const o = {}; const f = (v.mapValue || {}).fields || {}; for (const k of Object.keys(f)) o[k] = valueOf(f[k]); return o; }
  if ("arrayValue" in v) return (((v.arrayValue || {}).values) || []).map(valueOf);
  return null;
}

export async function saPatch(sa, path, fields, mask, precondition) {
  const at = await accessToken(sa);
  let url = "https://firestore.googleapis.com/v1/projects/" + PROJECT + "/databases/(default)/documents/" + path;
  const qs = [];
  for (const m of mask) qs.push("updateMask.fieldPaths=" + encodeURIComponent(m));
  if (precondition && precondition.updateTime) qs.push("currentDocument.updateTime=" + encodeURIComponent(precondition.updateTime));
  if (qs.length) url += "?" + qs.join("&");
  const r = await fetch(url, {
    method: "PATCH",
    headers: { authorization: "Bearer " + at, "content-type": "application/json" },
    body: JSON.stringify({ fields }),
  });
  return { ok: r.ok, status: r.status, body: r.ok ? null : await r.text().catch(() => "") };
}

export async function saDelete(sa, path) {
  const at = await accessToken(sa);
  const r = await fetch("https://firestore.googleapis.com/v1/projects/" + PROJECT + "/databases/(default)/documents/" + path, {
    method: "DELETE",
    headers: { authorization: "Bearer " + at },
  });
  return r.ok;
}

export async function saQuery(sa, collectionId, pageToken) {
  const at = await accessToken(sa);
  const sq = { from: [{ collectionId }], limit: 300 };
  if (pageToken) sq.startAt = { values: [{ referenceValue: pageToken }], before: false };
  const r = await fetch("https://firestore.googleapis.com/v1/projects/" + PROJECT + "/databases/(default)/documents:runQuery", {
    method: "POST",
    headers: { authorization: "Bearer " + at, "content-type": "application/json" },
    body: JSON.stringify({ structuredQuery: sq }),
  });
  if (!r.ok) throw new Error("fs-query-" + r.status);
  const rows = await r.json().catch(() => []);
  const docs = [];
  for (const row of Array.isArray(rows) ? rows : []) if (row && row.document) docs.push(row.document);
  return docs.map((d) => {
    const o = { id: String(d.name || "").split("/").pop(), _name: d.name };
    for (const k of Object.keys(d.fields || {})) o[k] = valueOf(d.fields[k]);
    return o;
  });
}

/* FCM v1. One message, one device. The answer says whether the token is dead,
   because a registry that keeps dead tokens grows until a send takes minutes. */
export async function fcmSend(sa, message) {
  const at = await accessToken(sa);
  const r = await fetch("https://fcm.googleapis.com/v1/projects/" + PROJECT + "/messages:send", {
    method: "POST",
    headers: { authorization: "Bearer " + at, "content-type": "application/json" },
    body: JSON.stringify({ message }),
  });
  const body = await r.json().catch(() => ({}));
  const err = body && body.error ? body.error : null;
  const codes = ((err && err.details) || []).map((d) => d && d.errorCode).filter(Boolean);
  return { ok: r.ok, status: r.status, code: codes[0] || "", message: (err && err.message) || "" };
}
