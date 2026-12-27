/* A branch's takings, sent to its own people when the branch closes.
   The panel only asks; every number and every word in the message is built
   here, from the orders themselves.

   Two rules decide what the message says:
     - revenue counts accepted orders only. An order that is still waiting, or
       one the shop rejected, never became money.
     - rejected orders are counted and valued separately, so the two figures
       are never added into one number.

   Sent exactly once a day: before sending, the run claims a marker document
   under the branch. Creating that document is the claim, and only the caller
   that created it sends. A field on the branch cannot do this - two closes
   racing would both read the old value and both send. The marker is patched to
   sent once the message is away, and deleted if the send throws, so a later
   run can try again.

   Delivery is the route this project already has: the branch's own bot token
   and its own chat list, through /api/tg. */

import {
  json, egp, cairo, cairoMidnight, MONTHS_AR, dayLabel,
  splitText, rejectedText, methodBucket, PROJECT, API_KEY,
} from "./_core.js";

const FS = "https://firestore.googleapis.com/v1/projects/" + PROJECT + "/databases/(default)/documents";
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const PAGE = 300;
const MAX_PAGES = 40;

function val(v) {
  if (!v || typeof v !== "object") return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("booleanValue" in v) return !!v.booleanValue;
  if ("timestampValue" in v) return Date.parse(v.timestampValue);
  if ("nullValue" in v) return null;
  if ("mapValue" in v) return unpack((v.mapValue || {}).fields);
  if ("arrayValue" in v) return (((v.arrayValue || {}).values) || []).map(val);
  return null;
}

function unpack(f) {
  const o = {};
  for (const k of Object.keys(f || {})) o[k] = val(f[k]);
  return o;
}

const idOf = (d) => String((d && d.name) || "").split("/").pop();

/* Who is asking. The token is checked with Firebase, not decoded here: an
   unverified token is just text. */
async function whoIs(idToken) {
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

async function getDoc(idToken, path) {
  const r = await fetch(FS + "/" + path, { headers: { authorization: "Bearer " + idToken } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("read-" + r.status);
  const d = await r.json();
  return { id: idOf(d), ...unpack(d.fields) };
}

/* Every order this branch has, newest pages first by document order. The rules
   only let a branch account read its own branch, so the filter is the branch
   and the dates are judged here. */
async function branchOrders(idToken, branchId) {
  const out = [];
  let cursor = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const sq = {
      from: [{ collectionId: "vitwar_orders" }],
      where: {
        fieldFilter: {
          field: { fieldPath: "branchId" },
          op: "EQUAL",
          value: { stringValue: branchId },
        },
      },
      limit: PAGE,
    };
    if (cursor) sq.startAt = { values: [{ referenceValue: cursor }], before: false };
    const r = await fetch(FS + ":runQuery", {
      method: "POST",
      headers: { authorization: "Bearer " + idToken, "content-type": "application/json" },
      body: JSON.stringify({ structuredQuery: sq }),
    });
    if (!r.ok) throw new Error("query-" + r.status);
    const rows = await r.json().catch(() => []);
    const docs = [];
    for (const row of Array.isArray(rows) ? rows : []) {
      if (row && row.document) docs.push(row.document);
    }
    for (const d of docs) out.push({ id: idOf(d), ...unpack(d.fields) });
    if (docs.length < PAGE) break;
    cursor = docs[docs.length - 1].name;
  }
  return out;
}

/* When the shop said no. The order records it in its own history, so a rejection
   counts on the day it happened even when the order was placed days earlier. */
function rejectedAt(o) {
  const h = Array.isArray(o.history) ? o.history : [];
  for (let i = h.length - 1; i >= 0; i--) {
    const e = h[i];
    if (e && e.status === "rejected" && Number(e.at)) return Number(e.at);
  }
  return Number(o.updatedAt) || Number(o.createdAt) || 0;
}

const live = (o) => o && o.status !== "deleted";
const isRejected = (o) => o.status === "rejected";
const isAccepted = (o) => !["new", "rejected", "deleted"].includes(o.status);
const money = (o) => Number(o.total) || 0;

export function tally(list, from, to) {
  const b = { instapay: 0, cash: 0, other: 0, total: 0, count: 0, rejectedCount: 0, rejectedValue: 0 };
  for (const o of list) {
    if (!live(o)) continue;
    if (isAccepted(o)) {
      const at = Number(o.createdAt) || 0;
      if (at >= from && at < to) {
        const k = methodBucket(o);
        b[k] += money(o);
        b.total += money(o);
        b.count++;
      }
    } else if (isRejected(o)) {
      const at = rejectedAt(o);
      if (at >= from && at < to) {
        b.rejectedCount++;
        b.rejectedValue += money(o);
      }
    }
  }
  return b;
}

export function dailyText(p, b) {
  return "إيراد يوم " + dayLabel(p) + "\n" +
    "الإيراد اليومي " + egp(b.total) + " ج.م" +
    (splitText(b) ? " — " + splitText(b) : "") +
    " · " + b.count + " أوردر" +
    rejectedText(b.rejectedCount, b.rejectedValue);
}

export function monthlyText(p, b) {
  return "إيراد شهر " + MONTHS_AR[p.m - 1] + "\n" +
    "إجمالي الشهر " + egp(b.total) + " ج.م" +
    (splitText(b) ? " — " + splitText(b) : "") +
    " · " + b.count + " أوردر" +
    rejectedText(b.rejectedCount, b.rejectedValue);
}

/* Claim, send, confirm. Returns what happened, never throws past here. */
async function once(idToken, branchId, key, kind, text, chats, origin, nums) {
  const path = "vitwar_branches/" + branchId + "/pushReports";
  const claim = await fetch(FS + "/" + path + "?documentId=" + encodeURIComponent(key), {
    method: "POST",
    headers: { authorization: "Bearer " + idToken, "content-type": "application/json" },
    body: JSON.stringify({
      fields: {
        key: { stringValue: key },
        kind: { stringValue: kind },
        status: { stringValue: "claimed" },
        at: { integerValue: String(Date.now()) },
      },
    }),
  });
  if (claim.status === 409) return { key, sent: false, why: "already-sent" };
  if (!claim.ok) return { key, sent: false, why: "claim-" + claim.status };
  const claimed = await claim.json().catch(() => ({}));
  const name = String(claimed.name || "");

  let sent = false;
  let why = "";
  try {
    const r = await fetch(origin + "/api/tg", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ branchId, chats, text }),
    });
    const j = await r.json().catch(() => ({}));
    sent = !!(j && Array.isArray(j.results) && j.results.some((x) => x && x.ok));
    if (!sent) why = "tg-" + r.status;
  } catch (e) {
    why = "tg-threw";
  }

  const docPath = name
    ? name.replace("projects/" + PROJECT + "/databases/(default)/documents/", "")
    : path + "/" + encodeURIComponent(key);
  if (sent) {
    await fetch(FS + "/" + docPath + "?updateMask.fieldPaths=status&updateMask.fieldPaths=sentAt&updateMask.fieldPaths=total&updateMask.fieldPaths=count&updateMask.fieldPaths=rejectedCount&updateMask.fieldPaths=rejectedValue", {
      method: "PATCH",
      headers: { authorization: "Bearer " + idToken, "content-type": "application/json" },
      body: JSON.stringify({
        fields: {
          status: { stringValue: "sent" },
          sentAt: { integerValue: String(Date.now()) },
          total: { doubleValue: nums.total },
          count: { integerValue: String(nums.count) },
          rejectedCount: { integerValue: String(nums.rejectedCount) },
          rejectedValue: { doubleValue: nums.rejectedValue },
        },
      }),
    }).catch(() => {});
  } else {
    /* the claim is released so a later run can try again */
    await fetch(FS + "/" + docPath, {
      method: "DELETE",
      headers: { authorization: "Bearer " + idToken },
    }).catch(() => {});
  }
  return { key, sent, why };
}

export async function onRequestPost({ request, env }) {
  const auth = request.headers.get("authorization") || "";
  const idToken = auth.replace(/^Bearer\s+/i, "");
  if (!idToken) return json({ error: "no-token" }, 401);

  let body = {};
  try { body = await request.json(); } catch (e) { return json({ error: "bad-json" }, 400); }
  const branchId = String(body.branchId || "");
  if (!branchId) return json({ error: "no-branch" }, 400);

  const me = await whoIs(idToken);
  if (!me) return json({ error: "bad-token" }, 401);

  let staff = null;
  try { staff = await getDoc(idToken, "vitwar_staff/" + me.uid); } catch (e) { return json({ error: "staff-read" }, 502); }
  if (!staff) return json({ error: "not-staff" }, 403);
  const owner = staff.role === "owner";
  if (!owner && String(staff.branchId || "") !== branchId) return json({ error: "not-your-branch" }, 403);

  let branch = null;
  try { branch = await getDoc(idToken, "vitwar_branches/" + branchId); } catch (e) { return json({ error: "branch-read" }, 502); }
  if (!branch) return json({ error: "no-such-branch" }, 404);

  const chats = (Array.isArray(branch.tgChats) ? branch.tgChats : [])
    .map((x) => String(x == null ? "" : x).trim())
    .filter((x) => /^-?\d{4,}$/.test(x) || /^@[A-Za-z][A-Za-z0-9_]{3,}$/.test(x))
    .slice(0, 4);
  if (!chats.length) return json({ error: "no-chat", sent: false }, 409);

  let orders = [];
  try { orders = await branchOrders(idToken, branchId); } catch (e) { return json({ error: String(e.message || e) }, 502); }

  const now = Date.now();
  const p = cairo(now);
  const origin = new URL(request.url).origin;
  const out = {};

  /* the day: accepted money from today, rejections made today even when the
     order was placed earlier in the week */
  const dayStart = cairoMidnight(p.y, p.m, p.d);
  const dayEnd = cairoMidnight(p.y, p.m, p.d + 1);
  const d = tally(orders, dayStart, dayEnd);
  const dKey = "daily-" + p.y + "-" + String(p.m).padStart(2, "0") + "-" + String(p.d).padStart(2, "0");
  if (!d.count) {
    out.daily = { key: dKey, sent: false, why: "no-revenue" };
  } else {
    out.daily = await once(idToken, branchId, dKey, "daily", dailyText(p, d), chats, origin, d);
    out.daily.text = dailyText(p, d);
  }

  /* the month, in the same run */
  const mStart = cairoMidnight(p.y, p.m, 1);
  const m = tally(orders, mStart, dayEnd);
  const mKey = "monthly-" + p.y + "-" + String(p.m).padStart(2, "0");
  if (!m.count) {
    out.monthly = { key: mKey, sent: false, why: "no-revenue" };
  } else {
    out.monthly = await once(idToken, branchId, mKey, "monthly", monthlyText(p, m), chats, origin, m);
    out.monthly.text = monthlyText(p, m);
  }

  return json(out);
}
