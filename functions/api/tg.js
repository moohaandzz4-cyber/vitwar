/* Telegram alerts for a branch: one route, tokens held server-side.
   The bot token never reaches the browser or Firestore, where anyone could read
   it. Each branch's token is a secret on this project named TG_TOKEN_<BRANCH>,
   and the chat IDs are data the branch can change from its own panel, so a new
   branch or a new chat needs no code change. */

const json = (o, s = 200) =>
  new Response(JSON.stringify(o), {
    status: s,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

function envKey(branchId) {
  return "TG_TOKEN_" + String(branchId || "").toUpperCase().replace(/[^A-Z0-9_]/g, "");
}

function chatList(raw) {
  const out = [];
  for (const c of Array.isArray(raw) ? raw : []) {
    const s = String(c == null ? "" : c).trim();
    // a chat id is a number, or a @channel username
    if (/^-?\d{4,}$/.test(s) || /^@[A-Za-z][A-Za-z0-9_]{3,}$/.test(s)) {
      if (!out.includes(s)) out.push(s);
    }
  }
  return out.slice(0, 4);
}

async function sendMessage(token, chat, text) {
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: false }),
  });
  const j = await r.json().catch(() => ({}));
  return {
    kind: "text",
    chat,
    ok: !!j.ok,
    status: r.status,
    msgId: j.result && j.result.message_id,
    desc: j.description || j.error_code || "",
  };
}

async function sendPhoto(token, chat, dataUrl, caption) {
  const m = String(dataUrl).match(/^data:(image\/[a-z+]+);base64,(.+)$/i);
  if (!m) return { kind: "photo", chat, ok: false, desc: "bad-image" };
  let bytes;
  try {
    const bin = atob(m[2]);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  } catch (e) {
    return { kind: "photo", chat, ok: false, desc: "bad-base64" };
  }
  if (bytes.length > 9.5 * 1024 * 1024) return { kind: "photo", chat, ok: false, desc: "too-big" };
  const fd = new FormData();
  fd.append("chat_id", chat);
  fd.append("caption", caption);
  fd.append("photo", new Blob([bytes], { type: m[1] }), "transfer." + (m[1].split("/")[1] || "jpg"));
  const r = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, { method: "POST", body: fd });
  const j = await r.json().catch(() => ({}));
  return {
    kind: "photo",
    chat,
    ok: !!j.ok,
    status: r.status,
    msgId: j.result && j.result.message_id,
    desc: j.description || j.error_code || "",
  };
}

export async function onRequestPost({ request, env }) {
  const here = new URL(request.url).host;
  const from = request.headers.get("origin") || request.headers.get("referer") || "";
  if (from && !from.includes(here)) return json({ error: "bad-origin" }, 403);

  let body;
  try {
    body = await request.json();
  } catch (e) {
    return json({ error: "bad-json" }, 400);
  }
  const branchId = String(body.branchId || "");
  const token = env[envKey(branchId)];
  if (!token) return json({ error: "no-token", need: envKey(branchId) }, 501);

  const chats = chatList(body.chats);
  if (!chats.length) return json({ error: "no-chat" }, 400);

  const text = String(body.text || "").slice(0, 3500);
  if (!text) return json({ error: "empty" }, 400);

  const results = [];
  for (const chat of chats) results.push(await sendMessage(token, chat, text));

  if (body.photo) {
    const cap = String(body.caption || "صورة التحويل").slice(0, 900);
    for (const chat of chats) results.push(await sendPhoto(token, chat, body.photo, cap));
  }
  return json({ results });
}

/* A quiet check the owner side can call to see whether a branch is wired up,
   without exposing the token itself. */
export async function onRequestGet({ env }) {
  const out = {};
  for (const k of Object.keys(env || {})) {
    if (k.startsWith("TG_TOKEN_")) out[k.replace("TG_TOKEN_", "").toLowerCase()] = true;
  }
  return json({ tokens: out });
}
