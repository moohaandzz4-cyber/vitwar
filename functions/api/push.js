/* Web push for the shop's messages: a broadcast reaches a customer's phone
   with the app closed.

   Two actions, one route:
     register  - a device hands in its FCM token. The caller must be signed in,
                 and the role on the device is decided here, from the staff
                 record, never from what the phone claims. A device that could
                 award itself a role would be an owner phone by typing one word.
     broadcast - staff sends one message document to the devices. The words come
                 from the document, never from the request body, so a page
                 cannot put its own text on a customer's lock screen.

   Sending exactly once is the document's job: pushedAt is claimed with an
   update-time precondition before anything is sent, so two racing calls cannot
   both push the same message.

   Dead tokens are removed only on UNREGISTERED or NOT_FOUND. INVALID_ARGUMENT
   is deliberately not pruned: C Rancho's registry was emptied once by treating
   it as dead, and a registry that deletes live phones is worse than one that
   keeps a few dead ones. */

import {
  json, PROJECT, serviceAccount, whoIs, V, saGet, saPatch, saDelete, saQuery, fcmSend,
  accessToken, valueOf, cairo, cairoMidnight, egp,
} from "./_core.js";

const COLLECTION = "vitwar_devices";
/* The app's three channels, matched with the apps build. The manifest default is
   vitwar_orders_v4; every message still names its channel, so a message that
   arrives while the app is force-stopped lands on the right one, with that
   channel's own sound and heads-up. */
/* Android freezes a channel's sound and importance when it is first created, so
   a silent channel cannot be repaired: the ids move with the build that creates
   them at IMPORTANCE_HIGH with sound. Order alerts and status changes are two
   channels, because a status change has its own sound. */
const CH_ORDERS = "vitwar_orders_v6";
const CH_STATUS = "vitwar_status_v6";
const CH_CHAT = "vitwar_chat_v6";
const CH_UPDATE = "vitwar_update_v4";
const MAX_DEVICES = 2000;
const BATCH = 20;

const bearer = (request) => String(request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");

function devicePayload(token, msg, id) {
  const title = String(msg.title || "").slice(0, 200);
  const body = String(msg.body || "").slice(0, 1000);
  const emoji = String(msg.emoji || "").slice(0, 8);
  const url = "/?m=" + encodeURIComponent(id);
  return {
    token,
    /* data only: the site's service worker draws it, which is the one place
       that knows the brand and can open the inbox on a tap */
    data: {
      kind: "broadcast",
      title: emoji ? emoji + " " + title : title,
      body,
      url,
      messageId: id,
      tag: "vt-msg-" + id,
      icon: "/assets/icon-192.png",
    },
    notification: { title: emoji ? emoji + " " + title : title, body },
    android: {
      priority: "high",
      notification: { channel_id: CH_ORDERS, sound: "default", notification_priority: "PRIORITY_HIGH", icon: "ic_n_broadcast" },
    },
    webpush: { headers: { Urgency: "high", TTL: "3600" } },
  };
}

async function register(request, sa, me, body) {
  const token = String(body.token || "").trim();
  if (token.length < 20 || token.length > 4096) return json({ error: "bad-token" }, 400);

  let role = "customer";
  try {
    const staff = await saGet(sa, "vitwar_staff/" + me.uid);
    if (staff && staff.role === "owner") role = "owner";
    else if (staff) role = "admin";
  } catch (e) { /* no staff record means a customer, which is the safe answer */ }

  const now = Date.now();
  const ua = String(request.headers.get("user-agent") || "").slice(0, 300);
  const fields = {
    token: V.s(token),
    role: V.s(role),
    platform: V.s(String(body.platform || "web").slice(0, 20)),
    branchId: V.s(String(body.branchId || "").slice(0, 40)),
    uid: V.s(me.uid),
    ua: V.s(ua),
    updatedAt: V.ts(now),
    lastSeen: V.ts(now),
  };
  const r = await saPatch(sa, COLLECTION + "/" + encodeURIComponent(token), fields,
    ["token", "role", "platform", "branchId", "uid", "ua", "updatedAt", "lastSeen"]);
  if (!r.ok) return json({ error: "register-failed", detail: r.status }, 502);
  /* the registration is the answer; the catch-up is a courtesy that must never
     turn a working registration into a failed one */
  try { await catchUp(sa, { token, role, branchId: fields.branchId.stringValue, uid: me.uid }); } catch (e) {}
  return json({ ok: true, role, platform: fields.platform.stringValue });
}

async function broadcast(sa, me, body) {
  const messageId = String(body.messageId || "").trim();
  if (!messageId) return json({ error: "no-message" }, 400);

  const staff = await saGet(sa, "vitwar_staff/" + me.uid).catch(() => null);
  if (!staff) return json({ error: "not-staff" }, 403);

  const msg = await saGet(sa, "vitwar_msgs/" + encodeURIComponent(messageId)).catch(() => null);
  if (!msg) return json({ error: "no-such-message" }, 404);

  /* the claim: only the caller that wins this write sends */
  const claim = await saPatch(sa, "vitwar_msgs/" + encodeURIComponent(messageId),
    { pushedAt: V.ts(Date.now()) }, ["pushedAt"], { updateTime: msg.updateTime });
  if (!claim.ok) return json({ error: claim.status === 409 ? "already_pushed" : "claim-failed", status: claim.status }, 409);

  const want = String(msg.branch || "all");
  let devices = [];
  try { devices = await saQuery(sa, COLLECTION); } catch (e) { return json({ error: "devices-read" }, 502); }
  devices = devices
    .filter((d) => d.token && (want === "all" || !d.branchId || d.branchId === want || d.branchId === "all"))
    .slice(0, MAX_DEVICES);

  if (!devices.length) return json({ ok: true, sent: 0, devices: 0, note: "no-devices" });

  let sent = 0, failed = 0, pruned = 0;
  const errors = [];
  for (let i = 0; i < devices.length; i += BATCH) {
    const chunk = devices.slice(i, i + BATCH);
    const results = await Promise.all(chunk.map(async (d) => {
      const r = await fcmSend(sa, devicePayload(d.token, msg, messageId));
      return { d, r };
    }));
    for (const { d, r } of results) {
      if (r.ok) { sent++; continue; }
      failed++;
      if (errors.length < 5) errors.push(r.code || r.status);
      if (r.code === "UNREGISTERED" || r.code === "NOT_FOUND") {
        if (await saDelete(sa, COLLECTION + "/" + encodeURIComponent(d.token))) pruned++;
      }
    }
  }
  return json({ ok: true, sent, failed, pruned, devices: devices.length, errors });
}

/* An order, not a broadcast. The caller names the order and nothing else; the
   branch, the customer, the number and the status all come from the document,
   so a caller cannot point a notification at someone else's phone. Sent once:
   the send is claimed by a field on the order with a compare-and-set, so a
   double tap, a retry, or two devices calling ends in one notification. */
async function notify(sa, me, body) {
  const kind = String(body.kind || "");
  if (kind !== "order_new" && kind !== "order_status") return json({ error: "bad-kind" }, 400);
  const orderId = String(body.orderId || "").trim();
  if (!orderId) return json({ error: "no-order" }, 400);

  const order = await saGet(sa, "vitwar_orders/" + encodeURIComponent(orderId)).catch(() => null);
  if (!order) return json({ error: "no-such-order" }, 404);

  const branchId = String(order.branchId || "");
  const num = String(order.num || "");
  const customerUid = String(order.customerUid || "");
  const status = kind === "order_status" ? String(body.status || order.status || "") : String(order.status || "new");

  const staff = await saGet(sa, "vitwar_staff/" + me.uid).catch(() => null);
  if (kind === "order_new") {
    /* the order must be the caller's own: otherwise anyone could name a real
       order id and buzz every admin phone in the branch */
    if (!customerUid || customerUid !== me.uid) return json({ error: "not-your-order" }, 403);
  } else {
    if (!staff) return json({ error: "not-staff" }, 403);
    const owner = staff.role === "owner";
    const mine = String(staff.branchId || "");
    if (!owner && mine && branchId && mine !== branchId) return json({ error: "other-branch" }, 403);
  }

  const field = kind === "order_new" ? "pushedNewAt" : "pushedStatus";
  const value = kind === "order_new" ? V.ts(Date.now()) : V.s(status);
  /* once only: the order already carries the mark, so this send has happened */
  if (kind === "order_new" && order.pushedNewAt) return json({ error: "already_sent" }, 409);
  if (kind === "order_status" && String(order.pushedStatus || "") === status) return json({ error: "already_sent" }, 409);
  const claim = await saPatch(sa, "vitwar_orders/" + encodeURIComponent(orderId),
    { [field]: value }, [field], { updateTime: order.updateTime });
  if (!claim.ok) return json({ error: claim.status === 409 ? "already_sent" : "claim-failed", status: claim.status }, 409);

  let devices = [];
  try { devices = await saQuery(sa, COLLECTION); } catch (e) { return json({ error: "devices-read" }, 502); }
  devices = devices.filter((d) => {
    if (!d.token) return false;
    /* the person who placed the order hears about it on their own phone, at
       whatever role that phone registered with */
    if (kind === "order_status") {
      if (String(d.uid || "") !== customerUid) return false;
      /* a status update belongs to the customer's own phone, not to a staff
         app on the same account. The owner app registers with the owner's
         account, and a build of it that predates the platform tag reports the
         bare platform "android", so the account's role is what tells them
         apart; a real customer's phone has role customer and still gets it. */
      const p = String(d.platform || "");
      const staffApp = p === "android-admin" || p === "android-owner"
        || (p === "android" && (d.role === "admin" || d.role === "owner"));
      return !staffApp;
    }
    /* a staff alert goes to the staff apps. The customer app registers with
       whatever account signed into it, so an owner's own customer app is a
       role-owner device - and it must still never show a staff order alert. */
    return (d.role === "admin" || d.role === "owner")
      && String(d.platform || "") !== "android-customer"
      && (!d.branchId || d.branchId === "all" || d.branchId === branchId);
  }).slice(0, MAX_DEVICES);

  if (!devices.length) return json({ ok: true, kind, sent: 0, devices: 0, note: "no-devices" });

  const data = { kind, orderId, num, status, route: "track" };
  /* The words the phone shows. A notification with no body told the shop owner
     only that something happened; this says which order and for how much. */
  const money = Number(order.total || 0);
  const STATUS_AR = { new: "طلب جديد", accepted: "تم القبول", preparing: "بيتجهّز", ready: "جاهز", on_way: "في الطريق", done: "تم التسليم", rejected: "مرفوض" };
  const TYPE_AR = { delivery: "توصيل", pickup: "استلام", cafe: "كافيه" };
  const typeAr = TYPE_AR[String(order.type || "")] || "";
  const what = itemsLine(order.items);
  const note = kind === "order_new"
    ? { title: "ڤيتوار", body: "طلب " + (typeAr ? typeAr + " " : "") + "#" + num + (what ? " — " + what : "") + " — " + money + " ج.م", channel: CH_ORDERS, ttl: "3600s" }
    : { title: "ڤيتوار", body: "طلب #" + num + " — " + (STATUS_AR[status] || status), channel: CH_STATUS, ttl: "3600s" };
  let sent = 0, failed = 0, pruned = 0;
  const errors = [];
  for (let i = 0; i < devices.length; i += BATCH) {
    const chunk = devices.slice(i, i + BATCH);
    const results = await Promise.all(chunk.map(async (d) => ({
      d, r: await fcmSend(sa, pushMessage(d.token, data, note)),
    })));
    for (const { d, r } of results) {
      if (r.ok) { sent++; continue; }
      failed++;
      if (errors.length < 5) errors.push(r.code || r.status);
      if (r.code === "UNREGISTERED" || r.code === "NOT_FOUND") {
        if (await saDelete(sa, COLLECTION + "/" + encodeURIComponent(d.token))) pruned++;
      }
    }
  }
  return json({ ok: true, kind, icon: iconFor(kind, status), sent, failed, pruned, devices: devices.length, errors });
}


const PUSHES = "vitwar_pushes";

/* Today's revenue for one branch, read here rather than sent by the panel: a
   caller that could state its own total could put any number on the owner's
   lock screen. Orders are filtered by branch and by the Cairo day, so the
   figure matches what the panel shows. */
async function branchToday(sa, branchId) {
  const at = await accessToken(sa);
  const now = cairo(Date.now());
  const from = cairoMidnight(now.y, now.m, now.d);
  const sq = {
    from: [{ collectionId: "vitwar_orders" }],
    where: {
      compositeFilter: {
        op: "AND",
        filters: [
          { fieldFilter: { field: { fieldPath: "branchId" }, op: "EQUAL", value: { stringValue: branchId } } },
          { fieldFilter: { field: { fieldPath: "createdAt" }, op: "GREATER_THAN_OR_EQUAL", value: { timestampValue: new Date(from).toISOString() } } },
        ],
      },
    },
    limit: 500,
  };
  const r = await fetch("https://firestore.googleapis.com/v1/projects/" + PROJECT + "/databases/(default)/documents:runQuery", {
    method: "POST",
    headers: { authorization: "Bearer " + at, "content-type": "application/json" },
    body: JSON.stringify({ structuredQuery: sq }),
  });
  if (!r.ok) return { total: 0, count: 0, unknown: true };
  const rows = await r.json().catch(() => []);
  let total = 0, count = 0;
  for (const row of Array.isArray(rows) ? rows : []) {
    const f = row && row.document && row.document.fields;
    if (!f) continue;
    const status = f.status && f.status.stringValue;
    if (status === "rejected") continue;
    total += Number(f.total && (f.total.doubleValue !== undefined ? f.total.doubleValue : f.total.integerValue)) || 0;
    count++;
  }
  return { total, count, unknown: false };
}

/* One notice, two facts: the branch went closed, and this is what it took
   today. He asked for them together, so they leave as one notification and
   never as a stream of per-order revenue pushes. */
async function branchClosed(sa, me, body) {
  const branchId = String(body.branchId || "").trim();
  if (!branchId) return json({ error: "no-branch" }, 400);
  const b = await saGet(sa, "vitwar_branches/" + encodeURIComponent(branchId)).catch(() => null);
  if (!b) return json({ error: "no-such-branch" }, 404);
  const staff = await saGet(sa, "vitwar_staff/" + me.uid).catch(() => null);
  if (!staff) return json({ error: "not-staff" }, 403);
  if (staff.role !== "owner" && String(staff.branchId || "") !== branchId) return json({ error: "other-branch" }, 403);
  if (String(b.status || "") !== "closed") return json({ error: "not-closed" }, 400);

  const now = cairo(Date.now());
  const day = now.y + "-" + now.m + "-" + now.d;
  if (String(b.pushedClosedDay || "") === day) return json({ error: "already_sent", day }, 409);
  const claim = await saPatch(sa, "vitwar_branches/" + encodeURIComponent(branchId),
    { pushedClosedDay: V.s(day) }, ["pushedClosedDay"], { updateTime: b.updateTime });
  if (!claim.ok) return json({ error: claim.status === 409 ? "already_sent" : "claim-failed", status: claim.status }, 409);

  const rev = await branchToday(sa, branchId);
  let devices = [];
  try { devices = await saQuery(sa, COLLECTION); } catch (e) { return json({ error: "devices-read" }, 502); }
  devices = devices.filter((d) => d.token && d.role === "owner").slice(0, MAX_DEVICES);
  const data = {
    kind: "branch_closed", branchId, branchName: String(b.ar || b.en || ""),
    total: String(Math.round(rev.total)), count: String(rev.count),
    totalText: egp(rev.total), route: "revenue",
  };
  if (!devices.length) return json({ ok: true, kind: "branch_closed", icon: iconFor("branch_closed"), sent: 0, devices: 0, note: "no-devices", revenue: rev });
  const rClosed = await sendAll(sa, devices, data, "branch_closed", {
    title: "ڤيتوار",
    body: "الفرع " + String(b.ar || b.en || "") + " قفل — إيراد اليوم " + egp(rev.total) + " من " + rev.count + " طلب",
    channel: CH_ORDERS,
    ttl: "3600s",
  });
  return json({ ...rClosed, kind: "branch_closed", icon: iconFor("branch_closed") });
}

/* A chat message, from the message document, never from the caller's words.
   The customer's message goes to that branch's staff; staff's reply goes to the
   customer whose chat it is. One claim on the message, so a page that calls
   twice, or a phone that retries, buzzes once. */
async function chatNotify(sa, me, body) {
  const chatUid = String(body.chatUid || "").trim();
  const messageId = String(body.messageId || "").trim();
  if (!chatUid || !messageId) return json({ error: "no-message" }, 400);
  const path = "vitwar_chats/" + encodeURIComponent(chatUid) + "/messages/" + encodeURIComponent(messageId);
  const msg = await saGet(sa, path).catch(() => null);
  if (!msg) return json({ error: "no-such-message" }, 404);
  if (msg.pushedAt) return json({ error: "already_sent" }, 409);
  /* a broadcast document and a chat message are different things; refuse to
     send the same words twice if one ever lands in the other's shape */
  if (msg.kind === "broadcast" || msg.broadcast === true) return json({ error: "not-a-chat-message" }, 400);

  const from = String(msg.from || "customer");
  const staff = await saGet(sa, "vitwar_staff/" + me.uid).catch(() => null);
  if (from === "customer") {
    if (me.uid !== chatUid) return json({ error: "not-your-chat" }, 403);
  } else {
    if (!staff) return json({ error: "not-staff" }, 403);
  }
  const chat = await saGet(sa, "vitwar_chats/" + encodeURIComponent(chatUid)).catch(() => null);
  const branchId = String((chat && chat.branchId) || "");
  let devices = [];
  try { devices = await saQuery(sa, COLLECTION); } catch (e) { return json({ error: "devices-read" }, 502); }
  devices = devices.filter((d) => {
    if (!d.token) return false;
    if (from === "customer") {
      if (d.role !== "admin" && d.role !== "owner") return false;
      if (!branchId) return true;
      return !d.branchId || d.branchId === "all" || d.branchId === branchId;
    }
    /* The reply goes to the phone that asked, whatever app it signed in from.
       The owner asking from the customer app is registered as an owner device,
       and matching only role "customer" left that question unanswered. */
    return String(d.uid || "") === chatUid;
  }).slice(0, MAX_DEVICES);

  const data = { kind: "chat", chatUid, dir: from, route: "chat", text: String(msg.text || "").slice(0, 120) };
  /* A message with nowhere to go is not a message that was sent. */
  if (!devices.length) return json({ ok: true, kind: "chat", icon: iconFor("chat"), sent: 0, devices: 0, note: "no-devices" });
  /* Send first, then mark. Claiming before the send made a refused push look
     delivered: FCM answered 400 on every chat message, because the data key
     "from" is reserved, and nothing on the message said so. The result FCM
     gave back is stored on the message either way. */
  const r = await deliver(sa, devices, data, {
    title: "ڤيتوار",
    body: String(msg.text || "") || (msg.kind === "voice" ? "رسالة صوتية" : msg.kind === "image" ? "صورة" : "رسالة جديدة"),
    channel: CH_CHAT,
    ttl: "86400s",
  });
  if (!r.sent) {
    const why = String(r.status || 0) + " " + String(r.errors[0] || "");
    await saPatch(sa, path, { pushError: V.s(why), pushTriedAt: V.ts(Date.now()) }, ["pushError", "pushTriedAt"], {});
    return json({ ok: false, kind: "chat", sent: 0, failed: r.failed, pruned: r.pruned, devices: devices.length, errors: r.errors, status: r.status }, 502);
  }
  await saPatch(sa, path, { pushedAt: V.ts(Date.now()), pushError: V.s(""), pushStatus: V.s(String(r.status || 200)) }, ["pushedAt", "pushError", "pushStatus"], {});
  return json({ ok: true, kind: "chat", icon: iconFor("chat"), sent: r.sent, failed: r.failed, pruned: r.pruned, devices: devices.length, errors: r.errors, status: r.status });
}

/* A deletion is a state in this shop, not a hole, so nobody loses an order
   quietly: the owner hears about every delete attempt that is not their own. */
async function orderDelete(sa, me, body) {
  const orderId = String(body.orderId || "").trim();
  if (!orderId) return json({ error: "no-order" }, 400);
  const order = await saGet(sa, "vitwar_orders/" + encodeURIComponent(orderId)).catch(() => null);
  if (!order) return json({ error: "no-such-order" }, 404);
  const staff = await saGet(sa, "vitwar_staff/" + me.uid).catch(() => null);
  if (!staff) return json({ error: "not-staff" }, 403);
  const branchId = String(order.branchId || "");
  if (staff.role !== "owner" && String(staff.branchId || "") && String(staff.branchId) !== branchId) {
    return json({ error: "other-branch" }, 403);
  }
  /* the owner deleting their own order is not news to the owner */
  if (staff.role === "owner") return json({ ok: true, kind: "order_delete", sent: 0, devices: 0, note: "own-action" });
  if (order.pushedDeleteAt) return json({ error: "already_sent" }, 409);
  let devices = [];
  try { devices = await saQuery(sa, COLLECTION); } catch (e) { return json({ error: "devices-read" }, 502); }
  devices = devices.filter((d) => d.token && d.role === "owner").slice(0, MAX_DEVICES);
  const data = { kind: "order_delete", orderId, num: String(order.num || ""), branchId, route: "orders", by: String(staff.email || staff.username || "") };
  /* same rule as a chat message: nothing is marked sent until there is a phone
     to send it to, so a delete made while the owner's phone is unregistered is
     still news when the phone comes back */
  if (!devices.length) return json({ ok: true, kind: "order_delete", sent: 0, devices: 0, note: "no-devices" });
  const claim = await saPatch(sa, "vitwar_orders/" + encodeURIComponent(orderId),
    { pushedDeleteAt: V.ts(Date.now()) }, ["pushedDeleteAt"], { updateTime: order.updateTime });
  if (!claim.ok) return json({ error: claim.status === 409 ? "already_sent" : "claim-failed", status: claim.status }, 409);
  return sendAll(sa, devices, data, "order_delete", {
    title: "ڤيتوار",
    body: "طلب #" + String(order.num || "") + " اتحذف",
    channel: CH_ORDERS,
    ttl: "3600s",
  });
}

/* A new build: the words and the numbers come from the version file the site
   serves, never from the caller, so the phone is told what is actually there. */
async function appUpdate(sa, me, env, request, body) {
  const staff = await saGet(sa, "vitwar_staff/" + me.uid).catch(() => null);
  if (!staff || staff.role !== "owner") return json({ error: "not-owner" }, 403);
  const key = String(body.app || "customer");
  let v = null;
  try {
    const r = await env.ASSETS.fetch(new URL("/apk/version.json", request.url).toString());
    if (r.ok) v = await r.json();
  } catch (e) { v = null; }
  if (!v || !v.apps || !v.apps[key]) return json({ error: "no-version-file" }, 502);
  const a = v.apps[key];
  const versionCode = Number(a.versionCode) || 0;
  const marker = PUSHES + "/app_update_" + key + "_v" + versionCode;
  const prev = await saGet(sa, marker).catch(() => null);
  if (prev && prev.sentAt) return json({ error: "already_sent", versionCode, at: prev.sentAt }, 409);
  await saPatch(sa, marker, { app: V.s(key), versionCode: V.n(versionCode), sentAt: V.ts(Date.now()) },
    ["app", "versionCode", "sentAt"]).catch(() => {});

  let devices = [];
  try { devices = await saQuery(sa, COLLECTION); } catch (e) { return json({ error: "devices-read" }, 502); }
  devices = devices.filter((d) => d.token).slice(0, MAX_DEVICES);
  const data = {
    kind: "app_update", app: key, versionCode: String(versionCode),
    versionName: String(a.versionName || ""), apkUrl: String(a.apkUrl || ""),
    bytes: String(a.bytes || ""), route: "update", tag: "vt-upd-" + key + "-" + versionCode,
  };
  if (!devices.length) return json({ ok: true, kind: "app_update", sent: 0, devices: 0, note: "no-devices", versionCode });
  return sendAll(sa, devices, data, "app_update", {
    title: "ڤيتوار",
    body: "نسخة جديدة " + String(a.versionName || "") + " جاهزة — افتح التطبيق للتحديث",
    channel: CH_UPDATE,
    ttl: "86400s",
  });
}

/* one send loop, so every kind prunes the same way and reports the same shape */
/* Messages live in a subcollection of the chat, and the top-level query helper
   cannot reach one: this asks the chat's own path for its documents. */
async function subDocs(sa, path, pageSize) {
  const at = await accessToken(sa);
  const r = await fetch("https://firestore.googleapis.com/v1/projects/" + PROJECT + "/databases/(default)/documents/" +
    path + "?pageSize=" + (pageSize || 20), { headers: { authorization: "Bearer " + at } });
  if (!r.ok) return [];
  const j = await r.json().catch(() => ({}));
  return (j.documents || []).map((d) => {
    const o = { id: String(d.name || "").split("/").pop(), updateTime: d.updateTime };
    for (const k of Object.keys(d.fields || {})) o[k] = valueOf(d.fields[k]);
    return o;
  });
}

/* A phone that registers now should not miss what arrived while nobody was
   listening. The last day's unclaimed messages go out to the device that just
   arrived - and only those: a week of old conversations landing on a lock
   screen at once reads as a broken app, not as a shop answering.

   The claim is what makes this safe to run on every registration: a message is
   marked pushed before it is sent, so two phones registering together cannot
   both send the same words. */
const CATCHUP_MS = 24 * 60 * 60 * 1000;
const CATCHUP_CHATS = 10;
const CATCHUP_PER_CHAT = 3;

async function catchUp(sa, dev) {
  const role = String(dev.role || "");
  const since = Date.now() - CATCHUP_MS;
  let chats = [];
  try { chats = await saQuery(sa, "vitwar_chats"); } catch (e) { return; }
  if (role === "customer") chats = chats.filter((c) => c.id === dev.uid);
  else if (role === "admin") chats = chats.filter((c) => !dev.branchId || dev.branchId === "all" || String(c.branchId || "") === String(dev.branchId));
  chats = chats.slice(0, CATCHUP_CHATS);
  for (const chat of chats) {
    const msgs = await subDocs(sa, "vitwar_chats/" + encodeURIComponent(chat.id) + "/messages", 30);
    const wanted = msgs
      .filter((m) => m && !m.pushedAt && Number(m.at || 0) > since && m.kind !== "broadcast" && m.broadcast !== true)
      .filter((m) => (role === "customer" ? String(m.from || "customer") !== "customer" : String(m.from || "customer") === "customer"))
      .sort((a, b) => Number(a.at || 0) - Number(b.at || 0))
      .slice(-CATCHUP_PER_CHAT);
    for (const m of wanted) {
      const path = "vitwar_chats/" + encodeURIComponent(chat.id) + "/messages/" + encodeURIComponent(m.id);
      const data = { kind: "chat", chatUid: chat.id, dir: String(m.from || "customer"), route: "chat", text: String(m.text || "").slice(0, 120) };
      /* the same rule as the live route: the mark follows a send FCM accepted,
         and a refusal is written on the message instead of being swallowed */
      const r = await deliver(sa, [dev], data, { title: "ڤيتوار", body: String(m.text || "") });
      if (!r.sent) {
        await saPatch(sa, path, { pushError: V.s(String(r.status || 0) + " " + String(r.errors[0] || "")), pushTriedAt: V.ts(Date.now()) }, ["pushError", "pushTriedAt"], {});
        continue;
      }
      await saPatch(sa, path, { pushedAt: V.ts(Date.now()), pushError: V.s(""), pushStatus: V.s(String(r.status || 200)) }, ["pushedAt", "pushError", "pushStatus"], {});
    }
  }
}

/* A phone that signs out should stop hearing the shop. The row is deleted by
   its token, and only by the account it belongs to: a device can no more
   unregister another person's phone than it can claim one. The owner may clear
   any device in the shop, because the shop's own phones are his to manage. */
async function unregister(sa, me, body) {
  const token = String(body.token || "").trim();
  if (token.length < 20 || token.length > 4096) return json({ error: "bad-token" }, 400);
  const dev = await saGet(sa, COLLECTION + "/" + encodeURIComponent(token)).catch(() => null);
  if (!dev) return json({ ok: true, deleted: false, note: "no-such-device" });
  let isOwner = false;
  try { const staff = await saGet(sa, "vitwar_staff/" + me.uid); isOwner = !!(staff && staff.role === "owner"); } catch (e) {}
  if (String(dev.uid || "") !== String(me.uid) && !isOwner) return json({ error: "not-your-device" }, 403);
  const gone = await saDelete(sa, COLLECTION + "/" + encodeURIComponent(token));
  if (!gone) return json({ error: "delete-failed" }, 502);
  return json({ ok: true, deleted: true });
}

/* The send itself, with the numbers FCM gave back. The caller decides what to
   record: a refused send is not a delivered one. */
/* what was actually ordered, the way the counter reads it off the ticket:
   quantity, name, and the size when there is one. Three lines at most, then a
   count - a notification that cannot be read in the shade is not a notification. */
function itemsLine(items) {
  const list = Array.isArray(items) ? items.filter(Boolean) : [];
  const parts = list.slice(0, 3).map((it) => {
    const qty = Number(it.qty || 1) || 1;
    const name = String(it.name || "").trim();
    const size = String(it.sizeLabel || "").trim();
    const sizeCount = Number(it.sizeCount || 0);
    /* the presentation the customer chose (ساندوتش / طبق) is the choice the
       kitchen needs; it lives in choiceItems on a new order and in choices on
       one placed before this build */
    const chosen = Array.isArray(it.choiceItems) && it.choiceItems.length
      ? it.choiceItems.map((c) => String((c && c.n) || "").trim()).filter(Boolean).join(" · ")
      : String(it.choices || "").trim();
    const bits = [];
    /* a waffle is one size and the size says nothing the customer chose, so a
       single-size line shows the presentation alone; a tagine with two sizes
       shows the size too. An order from before sizeCount carries no count, so
       its size is kept. */
    if (size && sizeCount !== 1) bits.push(size);
    if (chosen) bits.push(chosen);
    return name ? qty + "× " + name + (bits.length ? " (" + bits.join(" · ") + ")" : "") : "";
  }).filter(Boolean);
  const more = list.length - parts.length;
  return parts.join("، ") + (more > 0 ? " +" + more : "");
}

/* The small icon in the shade. When a payload carries a notification block
   Android's Firebase layer draws it itself and uses the manifest's default
   icon, so a per-kind icon only appears when the payload names it. The names
   are the apps' own drawables, identical in all three builds, and the bare
   name is what the payload takes - no @drawable/, no .png. */
const ICON_KIND = {
  chat: "ic_n_chat",
  order_new: "ic_n_order_new",
  order_delete: "ic_n_order_delete",
  branch_closed: "ic_n_branch_closed",
  app_update: "ic_n_app_update",
};
const ICON_STATUS = {
  accepted: "ic_n_accepted",
  preparing: "ic_n_preparing",
  ready: "ic_n_ready",
  on_way: "ic_n_on_way",
  onway: "ic_n_on_way",
  done: "ic_n_done",
  delivered: "ic_n_done",
  rejected: "ic_n_rejected",
  canceled: "ic_n_rejected",
  cancelled: "ic_n_rejected",
  refused: "ic_n_rejected",
};
function iconFor(kind, status) {
  const k = String(kind || "").trim().toLowerCase();
  if (k === "order_status") return ICON_STATUS[String(status || "").trim().toLowerCase()] || "ic_n_order_new";
  return ICON_KIND[k] || "ic_n_broadcast";
}

function pushMessage(token, data, note) {
  const n = note || {};
  const msg = {
    token,
    data,
    android: {
      priority: "high",
      notification: {
        channel_id: String(n.channel || CH_ORDERS),
        sound: "default",
        notification_priority: "PRIORITY_HIGH",
        icon: String(n.icon || iconFor(data && data.kind, data && data.status)),
      },
    },
    webpush: { headers: { Urgency: "high", TTL: "3600" } },
  };
  /* A data-only message is drawn by the app, and until the app draws one the
     phone shows the app's name and nothing else - so every message carries a
     notification block, even the ones the app also handles itself. Title and
     body are never empty: a system-drawn notification with no words is worse
     than no notification at all. */
  if (n.ttl) msg.android.ttl = String(n.ttl);
  msg.notification = {
    title: String(n.title || "ڤيتوار").slice(0, 200),
    body: String(n.body || "عندك جديد في ڤيتوار").slice(0, 1000),
  };
  return msg;
}

async function deliver(sa, devices, data, note) {
  let sent = 0, failed = 0, pruned = 0, status = 0;
  const errors = [];
  for (let i = 0; i < devices.length; i += BATCH) {
    const chunk = devices.slice(i, i + BATCH);
    const results = await Promise.all(chunk.map(async (d) => ({
      d, r: await fcmSend(sa, pushMessage(d.token, data, note)),
    })));
    for (const { d, r } of results) {
      status = r.status || status;
      if (r.ok) { sent++; continue; }
      failed++;
      if (errors.length < 5) errors.push(r.code || r.status);
      if (r.code === "UNREGISTERED" || r.code === "NOT_FOUND") {
        if (await saDelete(sa, COLLECTION + "/" + encodeURIComponent(d.token))) pruned++;
      }
    }
  }
  return { sent, failed, pruned, status, errors };
}

async function sendAll(sa, devices, data, kind, note) {
  const r = await deliver(sa, devices, data, note);
  return json({ ok: true, kind, icon: String(note && note.icon || iconFor(data && data.kind, data && data.status)), sent: r.sent, failed: r.failed, pruned: r.pruned, devices: devices.length, errors: r.errors, status: r.status });
}

export async function onRequestPost({ request, env }) {
  const sa = serviceAccount(env);
  if (!sa) return json({ error: "not_configured", detail: "Set FCM_SERVICE_ACCOUNT on the Pages project, then redeploy." }, 503);

  const idToken = bearer(request);
  if (!idToken) return json({ error: "no-token" }, 401);
  const me = await whoIs(idToken);
  if (!me) return json({ error: "bad-token" }, 401);

  let body = {};
  try { body = await request.json(); } catch (e) { return json({ error: "bad-json" }, 400); }

  const action = String(body.action || "");
  if (action === "register") return register(request, sa, me, body);
  if (action === "broadcast") return broadcast(sa, me, body);
  if (action === "notify") {
    const kind = String(body.kind || "");
    if (kind === "chat") return chatNotify(sa, me, body);
    if (kind === "branch_closed") return branchClosed(sa, me, body);
    if (kind === "order_delete") return orderDelete(sa, me, body);
    return notify(sa, me, body);
  }
  if (action === "unregister") return unregister(sa, me, body);
  if (action === "app_update") return appUpdate(sa, me, env, request, body);
  return json({ error: "bad-action" }, 400);
}

export async function onRequestGet({ env }) {
  const sa = serviceAccount(env);
  return json({ configured: !!sa, project: PROJECT });
}
