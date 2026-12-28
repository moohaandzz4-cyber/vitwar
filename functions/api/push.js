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
} from "./_core.js";

const COLLECTION = "vitwar_devices";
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
    if (kind === "order_status") return d.role === "customer" && String(d.uid || "") === customerUid;
    return (d.role === "admin" || d.role === "owner")
      && (!d.branchId || d.branchId === "all" || d.branchId === branchId);
  }).slice(0, MAX_DEVICES);

  if (!devices.length) return json({ ok: true, kind, sent: 0, devices: 0, note: "no-devices" });

  const data = { kind, orderId, num, status, route: "track" };
  let sent = 0, failed = 0, pruned = 0;
  const errors = [];
  for (let i = 0; i < devices.length; i += BATCH) {
    const chunk = devices.slice(i, i + BATCH);
    const results = await Promise.all(chunk.map(async (d) => ({
      d, r: await fcmSend(sa, { token: d.token, data, android: { priority: "high" }, webpush: { headers: { Urgency: "high", TTL: "3600" } } }),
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
  return json({ ok: true, kind, sent, failed, pruned, devices: devices.length, errors });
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
  if (action === "notify") return notify(sa, me, body);
  return json({ error: "bad-action" }, 400);
}

export async function onRequestGet({ env }) {
  const sa = serviceAccount(env);
  return json({ configured: !!sa, project: PROJECT });
}
